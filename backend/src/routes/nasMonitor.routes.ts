import fs from 'fs';
import path from 'path';
import { Router, Request } from 'express';
import {
  AuditResult,
  DeviceCategory,
  NasAlertStatus,
  NasBackupMethod,
  NasBackupResult,
  NasMonitorProtocol,
  NasPlatform,
  RoleCode,
} from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate } from '../middleware/auth';
import { getPermittedSiteIds, requireRoles } from '../middleware/rbac';
import { recordAuditLog } from '../lib/audit';
import { encryptSecret } from '../lib/crypto';
import {
  assertReadOnlyMonitoringAccount,
  checkBackupJobFromDestinationPath,
  collectStorageFromPathReadOnly,
  ensureUncShareAccessible,
  pollNasProfileReadOnly,
} from '../lib/nasMonitor/collector';
import {
  evaluateBackupRunAnomalies,
  evaluateSecurityEvent,
  evaluateStorageHealth,
  getMonitorConfig,
} from '../lib/nasMonitor/anomalyDetector';
import { runReadOnlyIntegrityCheck } from '../lib/nasMonitor/integrityVerifier';
import {
  generateOfflineNasReport,
  NasReportFormat,
  NasReportType,
} from '../lib/nasMonitor/reportGenerator';

const router = Router();

// Allow any authenticated user who has canViewNasMonitor on at least one site (SUPER_ADMIN always allowed)
router.use(authenticate);
router.use((req, res, next) => {
  const permitted = getPermittedSiteIds(req.user!, 'canViewNasMonitor');
  if (permitted !== null && permitted.length === 0) {
    res.status(403).json({ error: 'Access denied: NAS Backup Monitor permission required' });
    return;
  }
  // Mutating operations still require operational roles (SUPER_ADMIN, SITE_ADMIN, NETWORK_ENGINEER)
  const editRoles: RoleCode[] = [
    RoleCode.SUPER_ADMIN,
    RoleCode.SITE_ADMIN,
    RoleCode.NETWORK_ENGINEER,
  ];
  if (
    req.method !== 'GET' &&
    req.path !== '/test-path' &&
    !editRoles.includes(req.user!.roleCode)
  ) {
    res.status(403).json({ error: 'Read-only role cannot modify NBSM resources' });
    return;
  }
  next();
});

function getScopedSiteFilter(req: Request, requestedSiteId?: string): { siteIds?: string[]; error?: string } {
  const permitted = getPermittedSiteIds(req.user!, 'canViewNasMonitor');
  if (permitted !== null) {
    if (requestedSiteId) {
      if (!permitted.includes(requestedSiteId)) {
        return { error: 'Access denied to requested site' };
      }
      return { siteIds: [requestedSiteId] };
    }
    return { siteIds: permitted };
  }
  if (requestedSiteId) {
    return { siteIds: [requestedSiteId] };
  }
  return {};
}

function getParamId(req: Request): string {
  const raw = req.params.id;
  return Array.isArray(raw) ? raw[0] : raw;
}

const registerNasSchema = z.object({
  deviceId: z.string().min(1),
  platform: z.nativeEnum(NasPlatform),
  hostname: z.string().max(150).optional().nullable(),
  firmwareVersion: z.string().max(100).optional().nullable(),
  department: z.string().max(120).optional().nullable(),
  backupRole: z.enum(['SOURCE', 'DESTINATION', 'BOTH']).default('SOURCE'),
  monitoringProtocol: z.nativeEnum(NasMonitorProtocol),
  readOnlyUsername: z.string().max(100).optional().nullable(),
  monitoringSecret: z.string().max(500).optional().nullable(),
  pollIntervalSec: z.number().int().min(60).max(86400).default(300),
  isEnabled: z.boolean().default(true),
});

const backupJobSchema = z.object({
  siteId: z.string().min(1),
  sourceNasId: z.string().optional().nullable(),
  destinationNasId: z.string().optional().nullable(),
  jobName: z.string().min(1).max(160),
  sourceName: z.string().min(1).max(160),
  destinationName: z.string().min(1).max(160),
  sourcePath: z.string().min(1).max(400),
  destinationPath: z.string().min(1).max(400),
  fileNamePattern: z.string().max(160).optional().nullable(),
  backupType: z.nativeEnum(NasBackupMethod).default(NasBackupMethod.HYPER_BACKUP),
  scheduleCron: z.string().min(3).max(60).default('0 2 * * *'),
  checkIntervalMin: z.number().int().min(1).max(10080).default(15),
  dailyCheckTime: z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .optional()
    .nullable(),
  maxFileAgeHours: z.number().int().min(1).max(720).default(24),
  expectedMaxDurationMin: z.number().int().min(1).max(2880).default(120),
});

const backupRunSchema = z.object({
  jobId: z.string().min(1),
  status: z.nativeEnum(NasBackupResult),
  startTime: z.string().datetime().optional(),
  endTime: z.string().datetime().optional().nullable(),
  durationSec: z.number().int().min(0).optional().nullable(),
  sizeBytes: z.number().min(0).optional().nullable(),
  transferSpeedMbps: z.number().min(0).optional().nullable(),
  filesTransferred: z.number().int().min(0).optional().nullable(),
  errorMessage: z.string().max(1000).optional().nullable(),
});

const storageSnapshotSchema = z.object({
  nasProfileId: z.string().min(1),
  raidStatus: z.string().min(1).max(80).default('HEALTHY'),
  diskHealth: z.string().min(1).max(80).default('NORMAL'),
  smartStatus: z.string().min(1).max(80).default('PASSED'),
  maxDiskTempC: z.number().int().min(0).max(120).optional().nullable(),
  storagePoolStatus: z.string().min(1).max(80).default('ONLINE'),
  volumeStatus: z.string().min(1).max(80).default('NORMAL'),
  totalCapacityBytes: z.number().positive(),
  usedBytes: z.number().min(0),
  snapshotUsageBytes: z.number().min(0).default(0),
  snapshotCount: z.number().int().min(0).default(0),
});

const securityEventSchema = z.object({
  siteId: z.string().min(1),
  nasProfileId: z.string().optional().nullable(),
  nasName: z.string().min(1).max(160),
  eventType: z.enum([
    'FILE_ACTIVITY',
    'LOGIN_ATTEMPT',
    'SNAPSHOT_DELETED',
    'CONFIG_CHANGED',
    'DESTINATION_CHANGED',
  ]),
  modifiedCount: z.number().int().min(0).optional(),
  deletedCount: z.number().int().min(0).optional(),
  failedLoginCount: z.number().int().min(0).optional(),
  observedExtensions: z.array(z.string().max(32)).optional(),
  details: z.string().max(1000).optional(),
});

const integrityVerifySchema = z.object({
  nasProfileId: z.string().min(1),
  jobId: z.string().optional().nullable(),
  targetPath: z.string().min(1).max(400),
  sampleLimit: z.number().int().min(1).max(2000).optional(),
  reportedEntries: z
    .array(
      z.object({
        relativePath: z.string().min(1),
        sizeBytes: z.number().min(0),
        sha256: z.string().min(16).max(128),
      }),
    )
    .optional(),
});

const configUpdateSchema = z.object({
  storageWarningPct: z.number().int().min(30).max(95),
  storageHighPct: z.number().int().min(40).max(98),
  storageCriticalPct: z.number().int().min(50).max(99),
  backupSizeDropPct: z.number().int().min(5).max(95),
  backupSizeSpikePct: z.number().int().min(110).max(1000),
  backupDurationSpikePct: z.number().int().min(110).max(1000),
  failedLoginThreshold: z.number().int().min(2).max(100),
  massFileChangeThreshold: z.number().int().min(10).max(100000),
  suspiciousExtensions: z.array(z.string().min(2).max(32)).min(1),
  integritySampleLimit: z.number().int().min(10).max(2000),
  smtpEnabled: z.boolean(),
  smtpHost: z.string().max(200).optional().nullable(),
  smtpPort: z.number().int().min(1).max(65535).default(25),
  smtpFrom: z.string().max(200).optional().nullable(),
  smtpRecipients: z.array(z.string().email()).default([]),
  syslogEnabled: z.boolean(),
  syslogHost: z.string().max(200).optional().nullable(),
  syslogPort: z.number().int().min(1).max(65535).default(514),
});

router.get('/dashboard', async (req, res, next) => {
  try {
    const requestedSiteId = typeof req.query.siteId === 'string' && req.query.siteId ? req.query.siteId : undefined;
    const scope = getScopedSiteFilter(req, requestedSiteId);
    if (scope.error) {
      res.status(403).json({ error: scope.error });
      return;
    }
    const siteWhere = scope.siteIds ? { siteId: { in: scope.siteIds } } : {};

    const [profiles, jobs, recentRuns, openAlerts, latestIntegrity, sites] = await Promise.all([
      prisma.nasMonitorProfile.findMany({
        where: siteWhere,
        include: {
          device: { select: { id: true, name: true, status: true, managementIp: true, siteId: true } },
          storageSnapshots: { orderBy: { collectedAt: 'desc' }, take: 1 },
        },
      }),
      prisma.nasBackupJob.findMany({ where: siteWhere }),
      prisma.nasBackupRun.findMany({
        where: siteWhere,
        include: { job: { select: { jobName: true, sourceName: true, destinationName: true } } },
        orderBy: { startTime: 'desc' },
        take: 15,
      }),
      prisma.nasSecurityAlert.findMany({
        where: { ...siteWhere, status: { in: ['OPEN', 'ACKNOWLEDGED', 'INVESTIGATING'] } },
        orderBy: { detectedAt: 'desc' },
        take: 20,
      }),
      prisma.nasIntegrityRun.findMany({
        where: siteWhere,
        orderBy: { startedAt: 'desc' },
        take: 10,
      }),
      prisma.site.findMany({
        where: scope.siteIds ? { id: { in: scope.siteIds } } : {},
        select: { id: true, siteCode: true, siteName: true },
        orderBy: { siteCode: 'asc' },
      }),
    ]);

    const onlineNas = profiles.filter((p) => p.device.status === 'ONLINE').length;
    const offlineNas = profiles.filter((p) => p.device.status === 'OFFLINE').length;
    const backupSuccess = jobs.filter((j) => j.lastStatus === 'SUCCESS').length;
    const backupFailed = jobs.filter((j) => j.lastStatus === 'FAILED').length;
    const backupRunning = jobs.filter((j) => j.lastStatus === 'RUNNING').length;

    let totalCapacityBytes = 0;
    let usedStorageBytes = 0;
    let raidWorst = 'HEALTHY';
    let diskWorst = 'NORMAL';
    for (const p of profiles) {
      const snap = p.storageSnapshots[0];
      if (snap) {
        totalCapacityBytes += snap.totalCapacityBytes;
        usedStorageBytes += snap.usedBytes;
        if (snap.raidStatus.toUpperCase().includes('DEGRAD') || snap.raidStatus.toUpperCase().includes('FAIL')) {
          raidWorst = snap.raidStatus;
        }
        if (snap.diskHealth.toUpperCase() !== 'NORMAL' && snap.diskHealth.toUpperCase() !== 'HEALTHY') {
          diskWorst = snap.diskHealth;
        }
      }
    }

    const lastSuccessRun = jobs
      .map((j) => j.lastSuccessAt)
      .filter((d): d is Date => d != null)
      .sort((a, b) => b.getTime() - a.getTime())[0];

    const backupAgeHours = lastSuccessRun
      ? Math.round(((Date.now() - lastSuccessRun.getTime()) / 3600000) * 10) / 10
      : null;

    const latestIntegrityStatus = latestIntegrity[0]?.status ?? 'PENDING';

    res.json({
      sites,
      kpis: {
        totalNas: profiles.length,
        onlineNas,
        offlineNas,
        backupSuccess,
        backupFailed,
        backupRunning,
        lastBackupTime: lastSuccessRun ? lastSuccessRun.toISOString() : null,
        backupAgeHours,
        totalCapacityBytes,
        usedStorageBytes,
        availableStorageBytes: Math.max(0, totalCapacityBytes - usedStorageBytes),
        raidStatus: profiles.length === 0 ? 'NO_DATA' : raidWorst,
        diskHealth: profiles.length === 0 ? 'NO_DATA' : diskWorst,
        integrityStatus: latestIntegrityStatus,
        openSecurityAlerts: openAlerts.length,
        criticalAlerts: openAlerts.filter((a) => a.severity === 'CRITICAL').length,
      },
      recentRuns,
      openAlerts,
      profiles,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/nas', async (req, res, next) => {
  try {
    const requestedSiteId = typeof req.query.siteId === 'string' && req.query.siteId ? req.query.siteId : undefined;
    const scope = getScopedSiteFilter(req, requestedSiteId);
    if (scope.error) {
      res.status(403).json({ error: scope.error });
      return;
    }
    const siteWhere = scope.siteIds ? { siteId: { in: scope.siteIds } } : {};

    const [profiles, nasDevices] = await Promise.all([
      prisma.nasMonitorProfile.findMany({
        where: siteWhere,
        include: {
          device: {
            include: {
              site: { select: { id: true, siteCode: true, siteName: true } },
            },
          },
          storageSnapshots: { orderBy: { collectedAt: 'desc' }, take: 1 },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.device.findMany({
        where: { ...siteWhere, category: DeviceCategory.NAS },
        include: { site: { select: { id: true, siteCode: true, siteName: true } } },
        orderBy: { name: 'asc' },
      }),
    ]);

    const registeredIds = new Set(profiles.map((p) => p.deviceId));
    const unregisteredDevices = nasDevices.filter((d) => !registeredIds.has(d.id));

    // Strip secretEncrypted before sending response
    const safeProfiles = profiles.map(({ secretEncrypted: _secret, ...rest }) => ({
      ...rest,
      hasSecretConfigured: Boolean(_secret),
    }));

    res.json({ profiles: safeProfiles, unregisteredDevices });
  } catch (err) {
    next(err);
  }
});

router.post('/nas', async (req, res, next) => {
  try {
    const parsed = registerNasSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid NAS profile payload', details: parsed.error.flatten() });
      return;
    }

    const data = parsed.data;
    try {
      assertReadOnlyMonitoringAccount(data.readOnlyUsername);
    } catch (policyErr) {
      res.status(400).json({ error: policyErr instanceof Error ? policyErr.message : 'Policy violation' });
      return;
    }

    const device = await prisma.device.findUnique({ where: { id: data.deviceId } });
    if (!device || device.category !== DeviceCategory.NAS) {
      res.status(404).json({ error: 'NAS device not found in NIMS Inventory' });
      return;
    }

    const scope = getScopedSiteFilter(req, device.siteId);
    if (scope.error) {
      res.status(403).json({ error: scope.error });
      return;
    }

    const secretEncrypted = data.monitoringSecret ? encryptSecret(data.monitoringSecret) : undefined;

    const existing = await prisma.nasMonitorProfile.findUnique({ where: { deviceId: device.id } });
    const profile = existing
      ? await prisma.nasMonitorProfile.update({
          where: { id: existing.id },
          data: {
            platform: data.platform,
            hostname: data.hostname ?? null,
            firmwareVersion: data.firmwareVersion ?? null,
            department: data.department ?? null,
            backupRole: data.backupRole,
            monitoringProtocol: data.monitoringProtocol,
            readOnlyUsername: data.readOnlyUsername ?? null,
            ...(secretEncrypted ? { secretEncrypted } : {}),
            pollIntervalSec: data.pollIntervalSec,
            isEnabled: data.isEnabled,
          },
        })
      : await prisma.nasMonitorProfile.create({
          data: {
            deviceId: device.id,
            siteId: device.siteId,
            platform: data.platform,
            hostname: data.hostname ?? null,
            firmwareVersion: data.firmwareVersion ?? null,
            department: data.department ?? null,
            backupRole: data.backupRole,
            monitoringProtocol: data.monitoringProtocol,
            readOnlyUsername: data.readOnlyUsername ?? null,
            secretEncrypted: secretEncrypted ?? null,
            pollIntervalSec: data.pollIntervalSec,
            isEnabled: data.isEnabled,
          },
        });

    await recordAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      action: existing ? 'NAS_MONITOR_UPDATED' : 'NAS_MONITOR_REGISTERED',
      module: 'NBSM',
      siteId: device.siteId,
      deviceId: device.id,
      deviceName: device.name,
      req,
      result: AuditResult.SUCCESS,
      details: {
        platform: data.platform,
        protocol: data.monitoringProtocol,
        backupRole: data.backupRole,
        readOnlyUsername: data.readOnlyUsername,
      },
    });

    const { secretEncrypted: _removed, ...safeProfile } = profile;
    res.status(existing ? 200 : 201).json({ profile: safeProfile });
  } catch (err) {
    next(err);
  }
});

router.patch('/nas/:id', async (req, res, next) => {
  try {
    const schema = z.object({
      name: z.string().min(1).max(160).optional(),
      managementIp: z.string().max(100).optional().nullable(),
      platform: z.nativeEnum(NasPlatform).optional(),
      backupRole: z.enum(['SOURCE', 'DESTINATION', 'BOTH']).optional(),
      monitoringProtocol: z.nativeEnum(NasMonitorProtocol).optional(),
      readOnlyUsername: z.string().max(100).optional().nullable(),
      monitoringSecret: z.string().max(500).optional().nullable(),
      department: z.string().max(120).optional().nullable(),
      storageAlertMuted: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid NAS update payload', details: parsed.error.flatten() });
      return;
    }

    const profile = await prisma.nasMonitorProfile.findUnique({
      where: { id: getParamId(req) },
      include: { device: true },
    });
    if (!profile) {
      res.status(404).json({ error: 'NAS monitor profile not found' });
      return;
    }

    const scope = getScopedSiteFilter(req, profile.siteId);
    if (scope.error) {
      res.status(403).json({ error: scope.error });
      return;
    }

    const data = parsed.data;
    if (data.readOnlyUsername !== undefined) {
      try {
        assertReadOnlyMonitoringAccount(data.readOnlyUsername);
      } catch (policyErr) {
        res.status(400).json({ error: policyErr instanceof Error ? policyErr.message : 'Policy violation' });
        return;
      }
    }

    if (data.name !== undefined || data.managementIp !== undefined) {
      await prisma.device.update({
        where: { id: profile.deviceId },
        data: {
          ...(data.name !== undefined ? { name: data.name.trim() } : {}),
          ...(data.managementIp !== undefined
            ? { managementIp: data.managementIp ? data.managementIp.trim() : null }
            : {}),
        },
      });
    }

    const secretEncrypted =
      data.monitoringSecret && data.monitoringSecret.trim()
        ? encryptSecret(data.monitoringSecret.trim())
        : undefined;

    const updated = await prisma.nasMonitorProfile.update({
      where: { id: profile.id },
      data: {
        ...(data.platform !== undefined ? { platform: data.platform } : {}),
        ...(data.backupRole !== undefined ? { backupRole: data.backupRole } : {}),
        ...(data.monitoringProtocol !== undefined ? { monitoringProtocol: data.monitoringProtocol } : {}),
        ...(data.readOnlyUsername !== undefined ? { readOnlyUsername: data.readOnlyUsername } : {}),
        ...(data.department !== undefined ? { department: data.department } : {}),
        ...(data.storageAlertMuted !== undefined ? { storageAlertMuted: data.storageAlertMuted } : {}),
        ...(secretEncrypted ? { secretEncrypted } : {}),
      },
    });

    await recordAuditLog({
      req,
      userId: req.user!.id,
      username: req.user!.username,
      action: 'NAS_MONITOR_UPDATED',
      module: 'NBSM',
      siteId: profile.siteId,
      deviceId: profile.deviceId,
      deviceName: data.name ?? profile.device.name,
      result: AuditResult.SUCCESS,
      details: {
        managementIp: data.managementIp ?? profile.device.managementIp,
        platform: updated.platform,
        protocol: updated.monitoringProtocol,
      },
    });

    const { secretEncrypted: _removed, ...safeProfile } = updated;
    res.json({ profile: safeProfile });
  } catch (err) {
    next(err);
  }
});

router.post('/nas/:id/poll', async (req, res, next) => {
  try {
    const profile = await prisma.nasMonitorProfile.findUnique({ where: { id: getParamId(req) } });
    if (!profile) {
      res.status(404).json({ error: 'NAS monitor profile not found' });
      return;
    }
    const scope = getScopedSiteFilter(req, profile.siteId);
    if (scope.error) {
      res.status(403).json({ error: scope.error });
      return;
    }
    const state = await pollNasProfileReadOnly(profile.id);
    res.json({ id: profile.id, monitoringStatus: state });
  } catch (err) {
    next(err);
  }
});

router.get('/backups', async (req, res, next) => {
  try {
    const requestedSiteId = typeof req.query.siteId === 'string' && req.query.siteId ? req.query.siteId : undefined;
    const scope = getScopedSiteFilter(req, requestedSiteId);
    if (scope.error) {
      res.status(403).json({ error: scope.error });
      return;
    }
    const siteWhere = scope.siteIds ? { siteId: { in: scope.siteIds } } : {};

    const [jobs, runs] = await Promise.all([
      prisma.nasBackupJob.findMany({ where: siteWhere, orderBy: { updatedAt: 'desc' } }),
      prisma.nasBackupRun.findMany({
        where: siteWhere,
        include: { job: { select: { jobName: true, sourceName: true, destinationName: true, backupType: true } } },
        orderBy: { startTime: 'desc' },
        take: 100,
      }),
    ]);

    res.json({ jobs, runs });
  } catch (err) {
    next(err);
  }
});

router.post('/backups/jobs', async (req, res, next) => {
  try {
    const parsed = backupJobSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid backup job payload', details: parsed.error.flatten() });
      return;
    }
    const scope = getScopedSiteFilter(req, parsed.data.siteId);
    if (scope.error) {
      res.status(403).json({ error: scope.error });
      return;
    }

    const job = await prisma.nasBackupJob.create({
      data: {
        siteId: parsed.data.siteId,
        sourceNasId: parsed.data.sourceNasId ?? null,
        destinationNasId: parsed.data.destinationNasId ?? null,
        jobName: parsed.data.jobName,
        sourceName: parsed.data.sourceName,
        destinationName: parsed.data.destinationName,
        sourcePath: parsed.data.sourcePath,
        destinationPath: parsed.data.destinationPath,
        fileNamePattern: parsed.data.fileNamePattern?.trim() || null,
        backupType: parsed.data.backupType,
        scheduleCron: parsed.data.scheduleCron,
        checkIntervalMin: parsed.data.checkIntervalMin,
        dailyCheckTime: parsed.data.dailyCheckTime ?? null,
        maxFileAgeHours: parsed.data.maxFileAgeHours,
        expectedMaxDurationMin: parsed.data.expectedMaxDurationMin,
      },
    });

    await recordAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      action: 'NAS_BACKUP_JOB_CREATED',
      module: 'NBSM',
      siteId: job.siteId,
      req,
      result: AuditResult.SUCCESS,
      details: { jobId: job.id, jobName: job.jobName },
    });

    res.status(201).json({ job });
  } catch (err) {
    next(err);
  }
});

router.patch('/backups/jobs/:id', async (req, res, next) => {
  try {
    const schema = z.object({
      jobName: z.string().min(1).max(160).optional(),
      sourceName: z.string().min(1).max(160).optional(),
      destinationName: z.string().min(1).max(160).optional(),
      sourcePath: z.string().min(1).max(400).optional(),
      destinationPath: z.string().min(1).max(400).optional(),
      fileNamePattern: z.string().max(160).optional().nullable(),
      backupType: z.nativeEnum(NasBackupMethod).optional(),
      checkIntervalMin: z.number().int().min(1).max(10080).optional(),
      dailyCheckTime: z
        .string()
        .regex(/^\d{2}:\d{2}$/)
        .optional()
        .nullable(),
      maxFileAgeHours: z.number().int().min(1).max(720).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid backup job update payload', details: parsed.error.flatten() });
      return;
    }

    const existing = await prisma.nasBackupJob.findUnique({ where: { id: getParamId(req) } });
    if (!existing) {
      res.status(404).json({ error: 'Backup job not found' });
      return;
    }
    const scope = getScopedSiteFilter(req, existing.siteId);
    if (scope.error) {
      res.status(403).json({ error: scope.error });
      return;
    }

    const updated = await prisma.nasBackupJob.update({
      where: { id: existing.id },
      data: {
        ...(parsed.data.jobName !== undefined ? { jobName: parsed.data.jobName.trim() } : {}),
        ...(parsed.data.sourceName !== undefined ? { sourceName: parsed.data.sourceName.trim() } : {}),
        ...(parsed.data.destinationName !== undefined ? { destinationName: parsed.data.destinationName.trim() } : {}),
        ...(parsed.data.sourcePath !== undefined ? { sourcePath: parsed.data.sourcePath.trim() } : {}),
        ...(parsed.data.destinationPath !== undefined ? { destinationPath: parsed.data.destinationPath.trim() } : {}),
        ...(parsed.data.fileNamePattern !== undefined
          ? { fileNamePattern: parsed.data.fileNamePattern?.trim() || null }
          : {}),
        ...(parsed.data.backupType !== undefined ? { backupType: parsed.data.backupType } : {}),
        ...(parsed.data.checkIntervalMin !== undefined
          ? { checkIntervalMin: parsed.data.checkIntervalMin }
          : {}),
        ...(parsed.data.dailyCheckTime !== undefined
          ? { dailyCheckTime: parsed.data.dailyCheckTime || null }
          : {}),
        ...(parsed.data.maxFileAgeHours !== undefined
          ? { maxFileAgeHours: parsed.data.maxFileAgeHours }
          : {}),
      },
    });

    await recordAuditLog({
      req,
      userId: req.user!.id,
      username: req.user!.username,
      action: 'NAS_BACKUP_JOB_UPDATED',
      module: 'NBSM',
      siteId: existing.siteId,
      result: AuditResult.SUCCESS,
      details: { jobId: updated.id, jobName: updated.jobName, destinationPath: updated.destinationPath },
    });

    res.json({ job: updated });
  } catch (err) {
    next(err);
  }
});

router.delete('/backups/jobs/:id', async (req, res, next) => {
  try {
    const job = await prisma.nasBackupJob.findUnique({ where: { id: getParamId(req) } });
    if (!job) {
      res.status(404).json({ error: 'Backup job not found' });
      return;
    }
    const scope = getScopedSiteFilter(req, job.siteId);
    if (scope.error) {
      res.status(403).json({ error: scope.error });
      return;
    }

    await prisma.nasBackupJob.delete({ where: { id: job.id } });

    await recordAuditLog({
      req,
      userId: req.user!.id,
      username: req.user!.username,
      action: 'NAS_BACKUP_JOB_DELETED',
      module: 'NBSM',
      siteId: job.siteId,
      result: AuditResult.SUCCESS,
      details: { jobId: job.id, jobName: job.jobName },
    });

    res.json({ deleted: true, id: job.id });
  } catch (err) {
    next(err);
  }
});

router.post('/backups/jobs/:id/check', async (req, res, next) => {
  try {
    const job = await prisma.nasBackupJob.findUnique({ where: { id: getParamId(req) } });
    if (!job) {
      res.status(404).json({ error: 'Backup job not found' });
      return;
    }
    const scope = getScopedSiteFilter(req, job.siteId);
    if (scope.error) {
      res.status(403).json({ error: scope.error });
      return;
    }

    const maxAgeHours =
      typeof req.body?.maxAgeHours === 'number' && req.body.maxAgeHours > 0
        ? req.body.maxAgeHours
        : job.maxFileAgeHours || 24;
    const result = await checkBackupJobFromDestinationPath(job.id, maxAgeHours);

    await recordAuditLog({
      req,
      userId: req.user!.id,
      username: req.user!.username,
      action: 'NAS_BACKUP_JOB_CHECKED',
      module: 'NBSM',
      siteId: job.siteId,
      result: AuditResult.SUCCESS,
      details: { jobId: job.id, status: result.job.lastStatus, destinationPath: job.destinationPath },
    });

    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/backups/runs', async (req, res, next) => {
  try {
    const parsed = backupRunSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid backup run payload', details: parsed.error.flatten() });
      return;
    }
    const job = await prisma.nasBackupJob.findUnique({ where: { id: parsed.data.jobId } });
    if (!job) {
      res.status(404).json({ error: 'Backup job not found' });
      return;
    }
    const scope = getScopedSiteFilter(req, job.siteId);
    if (scope.error) {
      res.status(403).json({ error: scope.error });
      return;
    }

    const startTime = parsed.data.startTime ? new Date(parsed.data.startTime) : new Date();
    const endTime = parsed.data.endTime ? new Date(parsed.data.endTime) : new Date();

    const anomalyFlags = await evaluateBackupRunAnomalies({
      jobId: job.id,
      siteId: job.siteId,
      jobName: job.jobName,
      status: parsed.data.status,
      durationSec: parsed.data.durationSec,
      sizeBytes: parsed.data.sizeBytes,
      errorMessage: parsed.data.errorMessage,
      destinationNasId: job.destinationNasId,
    });

    const run = await prisma.nasBackupRun.create({
      data: {
        jobId: job.id,
        siteId: job.siteId,
        status: parsed.data.status,
        startTime,
        endTime,
        durationSec: parsed.data.durationSec ?? null,
        sizeBytes: parsed.data.sizeBytes ?? null,
        transferSpeedMbps: parsed.data.transferSpeedMbps ?? null,
        filesTransferred: parsed.data.filesTransferred ?? null,
        errorMessage: parsed.data.errorMessage ?? null,
        anomalyFlags,
      },
    });

    await prisma.nasBackupJob.update({
      where: { id: job.id },
      data: {
        lastStatus: parsed.data.status,
        lastStartTime: startTime,
        lastEndTime: endTime,
        lastDurationSec: parsed.data.durationSec ?? null,
        lastSizeBytes: parsed.data.sizeBytes ?? null,
        lastTransferSpeedMbps: parsed.data.transferSpeedMbps ?? null,
        lastErrorMessage: parsed.data.errorMessage ?? null,
        ...(parsed.data.status === 'SUCCESS' ? { lastSuccessAt: endTime } : {}),
        ...(parsed.data.status === 'FAILED' ? { lastFailedAt: endTime } : {}),
      },
    });

    res.status(201).json({ run, anomalyFlags });
  } catch (err) {
    next(err);
  }
});

router.get('/storage', async (req, res, next) => {
  try {
    const requestedSiteId = typeof req.query.siteId === 'string' && req.query.siteId ? req.query.siteId : undefined;
    const scope = getScopedSiteFilter(req, requestedSiteId);
    if (scope.error) {
      res.status(403).json({ error: scope.error });
      return;
    }
    const siteWhere = scope.siteIds ? { siteId: { in: scope.siteIds } } : {};

    const [profiles, recentSnapshots] = await Promise.all([
      prisma.nasMonitorProfile.findMany({
        where: siteWhere,
        include: {
          device: { select: { id: true, name: true, managementIp: true, model: true, vendor: true } },
          storageSnapshots: { orderBy: { collectedAt: 'desc' }, take: 1 },
        },
      }),
      prisma.nasStorageSnapshot.findMany({
        where: siteWhere,
        orderBy: { collectedAt: 'desc' },
        take: 100,
      }),
    ]);

    res.json({
      profiles: profiles.map(({ secretEncrypted: _s, ...rest }) => rest),
      recentSnapshots,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/storage/snapshots', async (req, res, next) => {
  try {
    const parsed = storageSnapshotSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid storage snapshot payload', details: parsed.error.flatten() });
      return;
    }

    const profile = await prisma.nasMonitorProfile.findUnique({
      where: { id: parsed.data.nasProfileId },
      include: { device: { select: { name: true } } },
    });
    if (!profile) {
      res.status(404).json({ error: 'NAS monitor profile not found' });
      return;
    }
    const scope = getScopedSiteFilter(req, profile.siteId);
    if (scope.error) {
      res.status(403).json({ error: scope.error });
      return;
    }

    const freeBytes = Math.max(0, parsed.data.totalCapacityBytes - parsed.data.usedBytes);
    const usagePercent = Math.min(100, (parsed.data.usedBytes / parsed.data.totalCapacityBytes) * 100);

    const healthLevel = await evaluateStorageHealth({
      siteId: profile.siteId,
      nasProfileId: profile.id,
      nasName: profile.device.name,
      usagePercent,
      raidStatus: parsed.data.raidStatus,
      smartStatus: parsed.data.smartStatus,
      maxDiskTempC: parsed.data.maxDiskTempC,
    });

    const snapshot = await prisma.nasStorageSnapshot.create({
      data: {
        nasProfileId: profile.id,
        siteId: profile.siteId,
        raidStatus: parsed.data.raidStatus,
        diskHealth: parsed.data.diskHealth,
        smartStatus: parsed.data.smartStatus,
        maxDiskTempC: parsed.data.maxDiskTempC ?? null,
        storagePoolStatus: parsed.data.storagePoolStatus,
        volumeStatus: parsed.data.volumeStatus,
        totalCapacityBytes: parsed.data.totalCapacityBytes,
        usedBytes: parsed.data.usedBytes,
        freeBytes,
        usagePercent,
        snapshotUsageBytes: parsed.data.snapshotUsageBytes,
        snapshotCount: parsed.data.snapshotCount,
        healthLevel,
      },
    });

    await prisma.nasMonitorProfile.update({
      where: { id: profile.id },
      data: { monitoringStatus: healthLevel, lastCheckAt: new Date() },
    });

    res.status(201).json({ snapshot });
  } catch (err) {
    next(err);
  }
});

router.post('/storage/collect-path', async (req, res, next) => {
  try {
    const schema = z.object({
      nasProfileId: z.string().min(1),
      sharePath: z.string().min(1).max(400),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid storage path payload' });
      return;
    }

    const profile = await prisma.nasMonitorProfile.findUnique({ where: { id: parsed.data.nasProfileId } });
    if (!profile) {
      res.status(404).json({ error: 'NAS monitor profile not found' });
      return;
    }
    const scope = getScopedSiteFilter(req, profile.siteId);
    if (scope.error) {
      res.status(403).json({ error: scope.error });
      return;
    }

    const snapshot = await collectStorageFromPathReadOnly(profile.id, parsed.data.sharePath.trim());
    res.status(201).json({ snapshot });
  } catch (err) {
    next(err);
  }
});

router.get('/alerts', async (req, res, next) => {
  try {
    const requestedSiteId = typeof req.query.siteId === 'string' && req.query.siteId ? req.query.siteId : undefined;
    const scope = getScopedSiteFilter(req, requestedSiteId);
    if (scope.error) {
      res.status(403).json({ error: scope.error });
      return;
    }
    const siteWhere = scope.siteIds ? { siteId: { in: scope.siteIds } } : {};

    const [alerts, notifications] = await Promise.all([
      prisma.nasSecurityAlert.findMany({
        where: siteWhere,
        orderBy: { detectedAt: 'desc' },
        take: 150,
      }),
      prisma.nasNotificationLog.findMany({
        where: siteWhere,
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    ]);

    res.json({ alerts, notifications });
  } catch (err) {
    next(err);
  }
});

router.post('/alerts/events', async (req, res, next) => {
  try {
    const parsed = securityEventSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid security event payload', details: parsed.error.flatten() });
      return;
    }
    const scope = getScopedSiteFilter(req, parsed.data.siteId);
    if (scope.error) {
      res.status(403).json({ error: scope.error });
      return;
    }

    const alert = await evaluateSecurityEvent(parsed.data);
    res.status(201).json({ triggered: Boolean(alert), alert });
  } catch (err) {
    next(err);
  }
});

router.patch('/alerts/:id/status', async (req, res, next) => {
  try {
    const bodySchema = z.object({
      status: z.nativeEnum(NasAlertStatus),
      resolutionNotes: z.string().max(1000).optional(),
    });
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid alert status payload' });
      return;
    }

    const existing = await prisma.nasSecurityAlert.findUnique({ where: { id: getParamId(req) } });
    if (!existing) {
      res.status(404).json({ error: 'Security alert not found' });
      return;
    }
    const scope = getScopedSiteFilter(req, existing.siteId);
    if (scope.error) {
      res.status(403).json({ error: scope.error });
      return;
    }

    const now = new Date();
    const updated = await prisma.nasSecurityAlert.update({
      where: { id: existing.id },
      data: {
        status: parsed.data.status,
        resolutionNotes: parsed.data.resolutionNotes ?? existing.resolutionNotes,
        ...(parsed.data.status === 'ACKNOWLEDGED'
          ? { acknowledgedBy: req.user!.username, acknowledgedAt: now }
          : {}),
        ...(parsed.data.status === 'RESOLVED'
          ? { resolvedBy: req.user!.username, resolvedAt: now }
          : {}),
      },
    });

    await recordAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      action: 'NAS_ALERT_STATUS_UPDATED',
      module: 'NBSM',
      siteId: existing.siteId,
      req,
      result: AuditResult.SUCCESS,
      details: { alertId: existing.id, previousStatus: existing.status, newStatus: parsed.data.status },
    });

    res.json({ alert: updated });
  } catch (err) {
    next(err);
  }
});

router.post('/alerts/resolve-all', async (req, res, next) => {
  try {
    const requestedSiteId = typeof req.query.siteId === 'string' && req.query.siteId ? req.query.siteId : undefined;
    const scope = getScopedSiteFilter(req, requestedSiteId);
    if (scope.error) {
      res.status(403).json({ error: scope.error });
      return;
    }
    const siteWhere = scope.siteIds ? { siteId: { in: scope.siteIds } } : {};
    const now = new Date();
    const result = await prisma.nasSecurityAlert.updateMany({
      where: { ...siteWhere, status: { in: ['OPEN', 'ACKNOWLEDGED', 'INVESTIGATING'] } },
      data: {
        status: 'RESOLVED',
        resolvedBy: req.user!.username,
        resolvedAt: now,
        resolutionNotes: 'Bulk resolved by administrator',
      },
    });
    res.json({ resolvedCount: result.count });
  } catch (err) {
    next(err);
  }
});

router.get('/integrity', async (req, res, next) => {
  try {
    const requestedSiteId = typeof req.query.siteId === 'string' && req.query.siteId ? req.query.siteId : undefined;
    const scope = getScopedSiteFilter(req, requestedSiteId);
    if (scope.error) {
      res.status(403).json({ error: scope.error });
      return;
    }
    const siteWhere = scope.siteIds ? { siteId: { in: scope.siteIds } } : {};

    const runs = await prisma.nasIntegrityRun.findMany({
      where: siteWhere,
      include: { nasProfile: { include: { device: { select: { name: true, managementIp: true } } } } },
      orderBy: { startedAt: 'desc' },
      take: 100,
    });
    res.json({ runs });
  } catch (err) {
    next(err);
  }
});

router.post('/integrity/verify', async (req, res, next) => {
  try {
    const parsed = integrityVerifySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid integrity verification payload', details: parsed.error.flatten() });
      return;
    }
    const profile = await prisma.nasMonitorProfile.findUnique({ where: { id: parsed.data.nasProfileId } });
    if (!profile) {
      res.status(404).json({ error: 'NAS monitor profile not found' });
      return;
    }
    const scope = getScopedSiteFilter(req, profile.siteId);
    if (scope.error) {
      res.status(403).json({ error: scope.error });
      return;
    }

    await ensureUncShareAccessible(parsed.data.targetPath, profile.siteId);
    const localReadOnlyDir = fs.existsSync(parsed.data.targetPath) ? parsed.data.targetPath : undefined;
    const run = await runReadOnlyIntegrityCheck({
      siteId: profile.siteId,
      nasProfileId: profile.id,
      jobId: parsed.data.jobId,
      targetPath: parsed.data.targetPath,
      localReadOnlyDir,
      sampleLimit: parsed.data.sampleLimit,
      reportedEntries: parsed.data.reportedEntries,
    });

    await recordAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      action: 'NAS_INTEGRITY_VERIFIED',
      module: 'NBSM',
      siteId: profile.siteId,
      req,
      result: AuditResult.SUCCESS,
      details: { runId: run.id, status: run.status, targetPath: run.targetPath },
    });

    res.status(201).json({ run });
  } catch (err) {
    next(err);
  }
});

router.delete('/integrity/:id', async (req, res, next) => {
  try {
    const run = await prisma.nasIntegrityRun.findUnique({ where: { id: getParamId(req) } });
    if (!run) {
      res.status(404).json({ error: 'Integrity run not found' });
      return;
    }
    const scope = getScopedSiteFilter(req, run.siteId);
    if (scope.error) {
      res.status(403).json({ error: scope.error });
      return;
    }

    await prisma.nasIntegrityRun.delete({ where: { id: run.id } });
    res.json({ deleted: true, id: run.id });
  } catch (err) {
    next(err);
  }
});

router.post('/test-path', async (req, res, next) => {
  try {
    const schema = z.object({
      targetPath: z.string().min(1).max(500),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid targetPath' });
      return;
    }

    const targetPath = parsed.data.targetPath.trim();
    const access = await ensureUncShareAccessible(targetPath);
    if (!access.accessible) {
      res.status(404).json({
        accessible: false,
        targetPath,
        error:
          access.detail ||
          'Path not found or inaccessible from NIMS Backend Server (check SMB credentials or mapped drive).',
      });
      return;
    }

    const stat = fs.statSync(targetPath);
    if (!stat.isDirectory()) {
      res.status(400).json({
        accessible: false,
        targetPath,
        error: 'Target path exists but is not a directory.',
      });
      return;
    }

    const cfg = await getMonitorConfig();
    const suspiciousExts = new Set(cfg.suspiciousExtensions.map((e) => e.toLowerCase()));
    const entries = fs.readdirSync(targetPath, { withFileTypes: true });
    const sampleItems: Array<{
      name: string;
      fullPath: string;
      type: 'dir' | 'file';
      sizeBytes?: number;
      modifiedAt?: string;
    }> = [];
    const suspiciousFound: string[] = [];

    for (const entry of entries.slice(0, 200)) {
      const full = path.join(targetPath, entry.name);
      try {
        const s = fs.statSync(full);
        const ext = path.extname(entry.name).toLowerCase();
        if (entry.isFile() && ext && suspiciousExts.has(ext)) {
          suspiciousFound.push(entry.name);
        }
        sampleItems.push({
          name: entry.name,
          fullPath: full,
          type: entry.isDirectory() ? 'dir' : 'file',
          sizeBytes: entry.isFile() ? s.size : undefined,
          modifiedAt: s.mtime.toISOString(),
        });
      } catch {
        sampleItems.push({
          name: entry.name,
          fullPath: full,
          type: entry.isDirectory() ? 'dir' : 'file',
        });
      }
    }

    sampleItems.sort((a, b) => {
      if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

    const parentCandidate = path.dirname(targetPath);
    const parentPath = parentCandidate && parentCandidate !== targetPath ? parentCandidate : null;

    res.json({
      accessible: true,
      readOnlyMode: true,
      targetPath,
      parentPath,
      totalTopLevelEntries: entries.length,
      suspiciousFilesFound: suspiciousFound,
      sampleItems,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/reports/export', async (req, res, next) => {
  try {
    const type = (req.query.type as NasReportType) || 'DAILY_BACKUP';
    const format = (req.query.format as NasReportFormat) || 'pdf';
    const requestedSiteId = typeof req.query.siteId === 'string' && req.query.siteId ? req.query.siteId : undefined;

    const validTypes: NasReportType[] = [
      'DAILY_BACKUP',
      'WEEKLY_BACKUP',
      'MONTHLY_BACKUP',
      'BACKUP_FAILURE',
      'NAS_STORAGE',
      'SECURITY_INCIDENT',
      'BACKUP_INTEGRITY',
    ];
    const validFormats: NasReportFormat[] = ['pdf', 'csv', 'xlsx'];

    if (!validTypes.includes(type) || !validFormats.includes(format)) {
      res.status(400).json({ error: 'Invalid report type or format' });
      return;
    }

    const scope = getScopedSiteFilter(req, requestedSiteId);
    if (scope.error) {
      res.status(403).json({ error: scope.error });
      return;
    }

    const report = await generateOfflineNasReport(type, format, scope.siteIds);

    await recordAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      action: 'NAS_REPORT_DOWNLOADED',
      module: 'NBSM',
      siteId: requestedSiteId ?? null,
      req,
      result: AuditResult.SUCCESS,
      details: { type, format, fileName: report.fileName },
    });

    res.setHeader('Content-Type', report.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${report.fileName}"`);
    res.send(report.buffer);
  } catch (err) {
    next(err);
  }
});

router.get('/config', async (_req, res, next) => {
  try {
    const config = await getMonitorConfig();
    res.json({ config });
  } catch (err) {
    next(err);
  }
});

router.put(
  '/config',
  requireRoles(RoleCode.SUPER_ADMIN, RoleCode.SITE_ADMIN),
  async (req, res, next) => {
    try {
      const parsed = configUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid config payload', details: parsed.error.flatten() });
        return;
      }

      const existing = await getMonitorConfig();
      const updated = await prisma.nasMonitorConfig.update({
        where: { id: existing.id },
        data: parsed.data,
      });

      await recordAuditLog({
        userId: req.user!.id,
        username: req.user!.username,
        action: 'NAS_MONITOR_CONFIG_UPDATED',
        module: 'NBSM',
        req,
        result: AuditResult.SUCCESS,
        details: {
          storageThresholds: [
            parsed.data.storageWarningPct,
            parsed.data.storageHighPct,
            parsed.data.storageCriticalPct,
          ],
          smtpEnabled: parsed.data.smtpEnabled,
          syslogEnabled: parsed.data.syslogEnabled,
        },
      });

      res.json({ config: updated });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
