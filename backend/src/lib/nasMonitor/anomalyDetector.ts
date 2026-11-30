import { NasAlertSeverity, NasBackupResult, NasMonitorState, Prisma } from '@prisma/client';
import { prisma } from '../prisma';
import { dispatchNasAlertNotification } from './notifier';

const DEFAULT_SUSPICIOUS_EXTS = ['.locked', '.encrypted', '.crypt', '.lockbit', '.akira', '.ryuk'];

export async function getMonitorConfig() {
  const cfg = await prisma.nasMonitorConfig.findUnique({ where: { key: 'default' } });
  if (cfg) return cfg;
  return prisma.nasMonitorConfig.create({
    data: {
      key: 'default',
      suspiciousExtensions: DEFAULT_SUSPICIOUS_EXTS,
    },
  });
}

async function raiseAlert(params: {
  siteId: string;
  nasProfileId?: string | null;
  jobId?: string | null;
  severity: NasAlertSeverity;
  category: string;
  title: string;
  description: string;
  evidence?: Prisma.InputJsonValue;
  cooldownHours?: number;
}) {
  const cooldownMs = (params.cooldownHours ?? 24) * 3600 * 1000;
  const recentDuplicate = await prisma.nasSecurityAlert.findFirst({
    where: {
      siteId: params.siteId,
      nasProfileId: params.nasProfileId ?? null,
      jobId: params.jobId ?? null,
      category: params.category,
      detectedAt: { gte: new Date(Date.now() - cooldownMs) },
    },
    orderBy: { detectedAt: 'desc' },
  });
  if (recentDuplicate) {
    return recentDuplicate;
  }

  const alert = await prisma.nasSecurityAlert.create({
    data: {
      siteId: params.siteId,
      nasProfileId: params.nasProfileId ?? null,
      jobId: params.jobId ?? null,
      severity: params.severity,
      category: params.category,
      title: params.title,
      description: params.description,
      evidence: params.evidence ?? undefined,
      requiresHumanReview: true,
    },
  });

  await dispatchNasAlertNotification({
    siteId: params.siteId,
    alertId: alert.id,
    severity: params.severity,
    subject: `[${params.severity}] ${params.title}`,
    message: params.description,
  });

  return alert;
}

/**
 * Evaluates a backup run against baseline size, duration, and failure rules.
 * Strictly read-only: generates alerts for human review, never modifies backup data.
 */
export async function evaluateBackupRunAnomalies(params: {
  jobId: string;
  siteId: string;
  jobName: string;
  status: NasBackupResult;
  durationSec?: number | null;
  sizeBytes?: number | null;
  errorMessage?: string | null;
  destinationNasId?: string | null;
}): Promise<string[]> {
  const cfg = await getMonitorConfig();
  const flags: string[] = [];

  if (params.status === 'FAILED') {
    flags.push('BACKUP_FAILED');
    await raiseAlert({
      siteId: params.siteId,
      nasProfileId: params.destinationNasId ?? null,
      jobId: params.jobId,
      severity: 'CRITICAL',
      category: 'BACKUP_FAILURE',
      title: `NAS Backup Failed: ${params.jobName}`,
      description: params.errorMessage || `Backup job "${params.jobName}" failed during execution.`,
      evidence: { jobId: params.jobId, status: params.status },
    });
  }

  const previousSuccessRuns = await prisma.nasBackupRun.findMany({
    where: { jobId: params.jobId, status: 'SUCCESS', sizeBytes: { not: null } },
    orderBy: { startTime: 'desc' },
    take: 5,
  });

  if (previousSuccessRuns.length > 0 && params.sizeBytes != null && params.sizeBytes > 0) {
    const avgSize =
      previousSuccessRuns.reduce((sum, r) => sum + (r.sizeBytes || 0), 0) / previousSuccessRuns.length;

    if (avgSize > 0) {
      const pctOfAvg = (params.sizeBytes / avgSize) * 100;
      if (pctOfAvg < 100 - cfg.backupSizeDropPct) {
        flags.push('SIZE_SUDDEN_DECREASE');
        await raiseAlert({
          siteId: params.siteId,
          nasProfileId: params.destinationNasId ?? null,
          jobId: params.jobId,
          severity: 'HIGH',
          category: 'SIZE_ANOMALY',
          title: `Backup Size Suddenly Decreased: ${params.jobName}`,
          description: `Backup size dropped to ${pctOfAvg.toFixed(1)}% of recent baseline average.`,
          evidence: { currentBytes: params.sizeBytes, baselineAvgBytes: Math.round(avgSize) },
        });
      } else if (pctOfAvg > cfg.backupSizeSpikePct) {
        flags.push('SIZE_SUDDEN_INCREASE');
        await raiseAlert({
          siteId: params.siteId,
          nasProfileId: params.destinationNasId ?? null,
          jobId: params.jobId,
          severity: 'WARNING',
          category: 'SIZE_ANOMALY',
          title: `Backup Size Suddenly Increased: ${params.jobName}`,
          description: `Backup size spiked to ${pctOfAvg.toFixed(1)}% of recent baseline average (possible mass encryption/new data).`,
          evidence: { currentBytes: params.sizeBytes, baselineAvgBytes: Math.round(avgSize) },
        });
      }
    }
  }

  if (previousSuccessRuns.length > 0 && params.durationSec != null && params.durationSec > 0) {
    const validDurations = previousSuccessRuns.filter((r) => (r.durationSec || 0) > 0);
    if (validDurations.length > 0) {
      const avgDur =
        validDurations.reduce((sum, r) => sum + (r.durationSec || 0), 0) / validDurations.length;
      if (avgDur > 0 && (params.durationSec / avgDur) * 100 > cfg.backupDurationSpikePct) {
        flags.push('DURATION_UNUSUALLY_LONG');
        await raiseAlert({
          siteId: params.siteId,
          nasProfileId: params.destinationNasId ?? null,
          jobId: params.jobId,
          severity: 'WARNING',
          category: 'BACKUP_DURATION',
          title: `Backup Duration Unusually Long: ${params.jobName}`,
          description: `Backup took ${params.durationSec}s vs baseline average ${Math.round(avgDur)}s.`,
          evidence: { durationSec: params.durationSec, baselineAvgSec: Math.round(avgDur) },
        });
      }
    }
  }

  return flags;
}

/**
 * Evaluates storage capacity and RAID/SMART health against configurable thresholds (70/80/90).
 */
export async function evaluateStorageHealth(params: {
  siteId: string;
  nasProfileId: string;
  nasName: string;
  usagePercent: number;
  raidStatus: string;
  smartStatus: string;
  maxDiskTempC?: number | null;
}): Promise<NasMonitorState> {
  const [cfg, profile] = await Promise.all([
    getMonitorConfig(),
    prisma.nasMonitorProfile.findUnique({
      where: { id: params.nasProfileId },
      select: { storageAlertMuted: true },
    }),
  ]);
  const isMuted = Boolean(profile?.storageAlertMuted);
  let level: NasMonitorState = 'HEALTHY';

  if (params.usagePercent >= cfg.storageCriticalPct) {
    level = 'CRITICAL';
    if (!isMuted) {
      await raiseAlert({
        siteId: params.siteId,
        nasProfileId: params.nasProfileId,
        severity: 'CRITICAL',
        category: 'STORAGE_CAPACITY',
        title: `Storage Capacity Critical (${params.usagePercent.toFixed(1)}%): ${params.nasName}`,
        description: `NAS storage usage exceeded critical threshold (${cfg.storageCriticalPct}%).`,
        evidence: { usagePercent: params.usagePercent, threshold: cfg.storageCriticalPct },
        cooldownHours: 24,
      });
    }
  } else if (params.usagePercent >= cfg.storageHighPct) {
    level = 'CRITICAL_WARNING';
    if (!isMuted) {
      await raiseAlert({
        siteId: params.siteId,
        nasProfileId: params.nasProfileId,
        severity: 'HIGH',
        category: 'STORAGE_CAPACITY',
        title: `Storage Capacity Above ${cfg.storageHighPct}%: ${params.nasName}`,
        description: `NAS storage usage is at ${params.usagePercent.toFixed(1)}%.`,
        evidence: { usagePercent: params.usagePercent, threshold: cfg.storageHighPct },
        cooldownHours: 24,
      });
    }
  } else if (params.usagePercent >= cfg.storageWarningPct) {
    level = 'WARNING';
  }

  const raidUpper = params.raidStatus.toUpperCase();
  if (raidUpper.includes('DEGRAD') || raidUpper.includes('FAIL') || raidUpper.includes('CRASH')) {
    level = 'CRITICAL';
    if (!isMuted) {
      await raiseAlert({
        siteId: params.siteId,
        nasProfileId: params.nasProfileId,
        severity: 'CRITICAL',
        category: 'RAID_DEGRADATION',
        title: `RAID Degradation Detected: ${params.nasName}`,
        description: `RAID status reported as "${params.raidStatus}".`,
        evidence: { raidStatus: params.raidStatus, smartStatus: params.smartStatus },
        cooldownHours: 24,
      });
    }
  }

  if (params.maxDiskTempC != null && params.maxDiskTempC >= 55) {
    if (level === 'HEALTHY') level = 'WARNING';
    if (!isMuted) {
      await raiseAlert({
        siteId: params.siteId,
        nasProfileId: params.nasProfileId,
        severity: params.maxDiskTempC >= 62 ? 'CRITICAL' : 'WARNING',
        category: 'DISK_TEMPERATURE',
        title: `High Disk Temperature (${params.maxDiskTempC}°C): ${params.nasName}`,
        description: `Maximum disk temperature reached ${params.maxDiskTempC}°C.`,
        evidence: { maxDiskTempC: params.maxDiskTempC },
        cooldownHours: 24,
      });
    }
  }

  return level;
}

/**
 * Evaluates ransomware-related telemetry events (suspicious extensions, mass file changes, failed logins, snapshot deletions).
 * Never deletes suspicious files or modifies NAS settings.
 */
export async function evaluateSecurityEvent(params: {
  siteId: string;
  nasProfileId?: string | null;
  nasName: string;
  eventType:
    | 'FILE_ACTIVITY'
    | 'LOGIN_ATTEMPT'
    | 'SNAPSHOT_DELETED'
    | 'CONFIG_CHANGED'
    | 'DESTINATION_CHANGED';
  modifiedCount?: number;
  deletedCount?: number;
  failedLoginCount?: number;
  observedExtensions?: string[];
  details?: string;
}) {
  const cfg = await getMonitorConfig();
  const suspiciousList = (cfg.suspiciousExtensions.length > 0 ? cfg.suspiciousExtensions : DEFAULT_SUSPICIOUS_EXTS).map(
    (e) => e.toLowerCase(),
  );

  if (params.eventType === 'FILE_ACTIVITY') {
    const matchedExts = (params.observedExtensions || []).filter((ext) =>
      suspiciousList.includes(ext.toLowerCase()),
    );
    if (matchedExts.length > 0) {
      return raiseAlert({
        siteId: params.siteId,
        nasProfileId: params.nasProfileId,
        severity: 'CRITICAL',
        category: 'RANSOMWARE_EXTENSION',
        title: `Suspicious File Extension Detected on ${params.nasName}`,
        description: `Detected suspicious ransomware-like extensions: ${matchedExts.join(', ')}. Human investigation required.`,
        evidence: { matchedExtensions: matchedExts, details: params.details },
      });
    }

    const totalChurn = (params.modifiedCount || 0) + (params.deletedCount || 0);
    if (totalChurn >= cfg.massFileChangeThreshold) {
      return raiseAlert({
        siteId: params.siteId,
        nasProfileId: params.nasProfileId,
        severity: 'CRITICAL',
        category: 'MASS_FILE_CHANGE',
        title: `Suspicious File Modification Detected on ${params.nasName}`,
        description: `Mass file churn detected (${params.modifiedCount || 0} modified, ${params.deletedCount || 0} deleted; threshold ${cfg.massFileChangeThreshold}).`,
        evidence: { modifiedCount: params.modifiedCount, deletedCount: params.deletedCount },
      });
    }
  }

  if (params.eventType === 'LOGIN_ATTEMPT' && (params.failedLoginCount || 0) >= cfg.failedLoginThreshold) {
    return raiseAlert({
      siteId: params.siteId,
      nasProfileId: params.nasProfileId,
      severity: 'HIGH',
      category: 'LOGIN_ANOMALY',
      title: `Multiple Failed NAS Login Attempts: ${params.nasName}`,
      description: `${params.failedLoginCount} failed login attempts detected (threshold ${cfg.failedLoginThreshold}).`,
      evidence: { failedLoginCount: params.failedLoginCount, details: params.details },
    });
  }

  if (params.eventType === 'SNAPSHOT_DELETED') {
    return raiseAlert({
      siteId: params.siteId,
      nasProfileId: params.nasProfileId,
      severity: 'CRITICAL',
      category: 'SNAPSHOT_DELETION',
      title: `Snapshot Deletion Detected: ${params.nasName}`,
      description: params.details || 'A NAS snapshot deletion event was observed. Investigate immediately.',
    });
  }

  if (params.eventType === 'CONFIG_CHANGED' || params.eventType === 'DESTINATION_CHANGED') {
    return raiseAlert({
      siteId: params.siteId,
      nasProfileId: params.nasProfileId,
      severity: 'HIGH',
      category: params.eventType,
      title: `Unexpected Backup Configuration Change: ${params.nasName}`,
      description: params.details || `Unexpected ${params.eventType.toLowerCase()} detected.`,
    });
  }

  return null;
}
