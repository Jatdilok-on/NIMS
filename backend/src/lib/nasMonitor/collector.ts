import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { NasBackupResult, NasMonitorState } from '@prisma/client';
import { prisma } from '../prisma';
import { decryptSecret } from '../crypto';
import { evaluateBackupRunAnomalies, evaluateStorageHealth } from './anomalyDetector';

const FORBIDDEN_ADMIN_USERNAMES = new Set(['root', 'admin', 'administrator', 'sysadmin', 'sa']);

export function assertReadOnlyMonitoringAccount(username?: string | null): void {
  if (!username) return;
  if (FORBIDDEN_ADMIN_USERNAMES.has(username.trim().toLowerCase())) {
    throw new Error(
      `Security policy violation: "${username}" is not permitted. Use a dedicated read-only monitoring account.`,
    );
  }
}

/**
 * Ensures a Windows UNC path (\\host\share\...) is accessible by authenticating with the
 * registered Read-Only NAS credentials if fs.existsSync initially returns false.
 */
export async function ensureUncShareAccessible(
  targetPath: string,
  siteId?: string,
): Promise<{ accessible: boolean; detail?: string }> {
  if (fs.existsSync(targetPath)) {
    return { accessible: true };
  }
  if (process.platform !== 'win32') {
    return { accessible: false, detail: `Path unreachable: ${targetPath}` };
  }

  const uncMatch = targetPath.match(/^\\\\([^\\]+)\\([^\\]+)/);
  if (!uncMatch) {
    return { accessible: false, detail: `Path unreachable: ${targetPath}` };
  }

  const host = uncMatch[1];
  const shareRoot = `\\\\${host}\\${uncMatch[2]}`;

  const profiles = await prisma.nasMonitorProfile.findMany({
    where: {
      ...(siteId ? { siteId } : {}),
      isEnabled: true,
      readOnlyUsername: { not: null },
      secretEncrypted: { not: null },
    },
    include: { device: { select: { managementIp: true } } },
  });

  // Prefer profile whose managementIp matches the UNC host
  profiles.sort((a, b) => {
    const aMatch = a.device.managementIp === host ? 0 : 1;
    const bMatch = b.device.managementIp === host ? 0 : 1;
    return aMatch - bMatch;
  });

  let lastErr = '';
  for (const profile of profiles) {
    if (!profile.readOnlyUsername || !profile.secretEncrypted) continue;
    try {
      const secret = decryptSecret(profile.secretEncrypted);
      if (!secret) continue;
      execFileSync(
        'net',
        ['use', shareRoot, secret, `/user:${profile.readOnlyUsername}`, '/persistent:no'],
        { timeout: 6000, stdio: 'pipe' },
      );
      if (fs.existsSync(targetPath)) {
        return { accessible: true };
      }
    } catch (err) {
      const stderr = (err as { stderr?: Buffer })?.stderr?.toString('utf8')?.trim();
      lastErr = stderr || (err instanceof Error ? err.message : 'net use failed');
    }
  }

  return {
    accessible: false,
    detail: lastErr
      ? `Destination path unreachable: ${targetPath} (${lastErr})`
      : `Destination path unreachable: ${targetPath}`,
  };
}

/**
 * Performs a non-destructive, read-only health check on a registered NAS profile
 * using NIMS device telemetry & latest storage/backup state.
 */
export async function pollNasProfileReadOnly(nasProfileId: string): Promise<NasMonitorState> {
  const profile = await prisma.nasMonitorProfile.findUnique({
    where: { id: nasProfileId },
    include: {
      device: { select: { id: true, name: true, status: true, managementIp: true, siteId: true } },
    },
  });

  if (!profile) {
    throw new Error('NAS monitor profile not found');
  }

  let nextState: NasMonitorState = 'HEALTHY';
  let lastError: string | null = null;

  if (profile.device.status === 'OFFLINE') {
    nextState = 'CRITICAL';
    lastError = 'NAS device is unreachable / OFFLINE in NIMS telemetry';
  } else {
    // Try auto-collecting storage stats from matching UNC/local backup destination path if available
    const matchingJob = await prisma.nasBackupJob.findFirst({
      where: {
        siteId: profile.siteId,
        isEnabled: true,
        ...(profile.device.managementIp
          ? { destinationPath: { contains: profile.device.managementIp } }
          : {}),
      },
    });
    if (matchingJob && fs.existsSync(matchingJob.destinationPath)) {
      await collectStorageFromPathReadOnly(profile.id, matchingJob.destinationPath).catch(() => undefined);
    }

    const latestStorage = await prisma.nasStorageSnapshot.findFirst({
      where: { nasProfileId: profile.id },
      orderBy: { collectedAt: 'desc' },
    });
    if (latestStorage) {
      nextState = await evaluateStorageHealth({
        siteId: profile.siteId,
        nasProfileId: profile.id,
        nasName: profile.device.name,
        usagePercent: latestStorage.usagePercent,
        raidStatus: latestStorage.raidStatus,
        smartStatus: latestStorage.smartStatus,
        maxDiskTempC: latestStorage.maxDiskTempC,
      });
    } else if (profile.device.status === 'UNKNOWN') {
      nextState = 'UNKNOWN';
    }
  }

  await prisma.nasMonitorProfile.update({
    where: { id: profile.id },
    data: {
      monitoringStatus: nextState,
      lastCheckAt: new Date(),
      lastError,
    },
  });

  return nextState;
}

/**
 * Collects real storage capacity (total/used/free) from a Read-Only SMB/UNC/local path via fs.statfsSync.
 */
export async function collectStorageFromPathReadOnly(nasProfileId: string, sharePath: string) {
  const profile = await prisma.nasMonitorProfile.findUnique({
    where: { id: nasProfileId },
    include: { device: { select: { name: true } } },
  });
  if (!profile) {
    throw new Error('NAS monitor profile not found');
  }
  if (!fs.existsSync(sharePath)) {
    const access = await ensureUncShareAccessible(sharePath, profile.siteId);
    if (!access.accessible) {
      throw new Error(access.detail || `Storage path unreachable: ${sharePath}`);
    }
  }

  const stat = fs.statfsSync(sharePath);
  const totalCapacityBytes = Number(stat.blocks) * Number(stat.bsize);
  const freeBytes = Number(stat.bavail) * Number(stat.bsize);
  const usedBytes = Math.max(0, totalCapacityBytes - freeBytes);
  const usagePercent = totalCapacityBytes > 0 ? Math.min(100, (usedBytes / totalCapacityBytes) * 100) : 0;

  const healthLevel = await evaluateStorageHealth({
    siteId: profile.siteId,
    nasProfileId: profile.id,
    nasName: profile.device.name,
    usagePercent,
    raidStatus: 'ONLINE (SMB Share)',
    smartStatus: 'N/A (Share)',
  });

  const snapshot = await prisma.nasStorageSnapshot.create({
    data: {
      nasProfileId: profile.id,
      siteId: profile.siteId,
      raidStatus: 'ONLINE (SMB Share)',
      diskHealth: 'NORMAL',
      smartStatus: 'N/A (Share)',
      storagePoolStatus: 'ONLINE',
      volumeStatus: 'NORMAL',
      totalCapacityBytes,
      usedBytes,
      freeBytes,
      usagePercent,
      healthLevel,
    },
  });

  await prisma.nasMonitorProfile.update({
    where: { id: profile.id },
    data: { monitoringStatus: healthLevel, lastCheckAt: new Date(), lastError: null },
  });

  return snapshot;
}

function matchesFilenamePattern(fileName: string, pattern?: string | null): boolean {
  if (!pattern || !pattern.trim()) return true;
  const trimmed = pattern.trim();
  const hasWildcard = trimmed.includes('*') || trimmed.includes('?');
  if (!hasWildcard) {
    return fileName.toLowerCase().includes(trimmed.toLowerCase());
  }
  const escaped = trimmed
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*')
    .replace(/\?/g, '.');
  return new RegExp(`^${escaped}$`, 'i').test(fileName);
}

function extractDateTimeFromFilename(fileName: string, fallbackMtime: Date): Date | null {
  // Match YYYY-MM-DD or YYYY_MM_DD or YYYYMMDD with optional time HH-mm(-ss) or HHmm
  const sepMatch = fileName.match(
    /(20\d{2})[-_](\d{2})[-_](\d{2})(?:[T_\- ](\d{2})[-_:]?(\d{2})(?:[-_:]?(\d{2}))?)?/,
  );
  const compactMatch = !sepMatch
    ? fileName.match(/(20\d{2})(\d{2})(\d{2})(?:[T_\- ]?(\d{2})(\d{2})(\d{2})?)?/)
    : null;
  const m = sepMatch || compactMatch;
  if (!m) return null;

  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  if (m[4] !== undefined && m[5] !== undefined) {
    const hour = Number(m[4]);
    const min = Number(m[5]);
    const sec = m[6] !== undefined ? Number(m[6]) : 0;
    if (hour <= 23 && min <= 59 && sec <= 59) {
      return new Date(year, month - 1, day, hour, min, sec);
    }
  }

  // Date-only in filename: if mtime is on the same calendar day, use mtime; otherwise end-of-day
  if (
    fallbackMtime.getFullYear() === year &&
    fallbackMtime.getMonth() === month - 1 &&
    fallbackMtime.getDate() === day
  ) {
    return fallbackMtime;
  }
  return new Date(year, month - 1, day, 23, 59, 59);
}

function scanDestinationFolderReadOnly(
  rootDir: string,
  fileNamePattern?: string | null,
  maxEntries = 500,
): {
  fileCount: number;
  totalSizeBytes: number;
  newestMtime: Date | null;
  latestMatchedFile: string | null;
  latestFileDate: Date | null;
  matchedFiles: Array<{ name: string; sizeBytes: number; modifiedAt: string }>;
} {
  let fileCount = 0;
  let totalSizeBytes = 0;
  let newestMtime: Date | null = null;
  let latestMatchedFile: string | null = null;
  let latestFileDate: Date | null = null;
  const matchedFiles: Array<{ name: string; sizeBytes: number; modifiedAt: string }> = [];
  const stack: string[] = [rootDir];
  let visited = 0;

  while (stack.length > 0 && visited < maxEntries) {
    const current = stack.pop()!;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (visited >= maxEntries) break;
      if (entry.name === '@Recycle' || entry.name === '@Recently-Snapshot' || entry.name === '#recycle') {
        continue;
      }
      visited += 1;
      const full = path.join(current, entry.name);
      try {
        const stat = fs.statSync(full);
        if (entry.isDirectory()) {
          stack.push(full);
        } else if (entry.isFile()) {
          if (!matchesFilenamePattern(entry.name, fileNamePattern)) {
            continue;
          }
          fileCount += 1;
          totalSizeBytes += stat.size;
          const parsedDate = extractDateTimeFromFilename(entry.name, stat.mtime);
          const effectiveDate = parsedDate ?? stat.mtime;
          matchedFiles.push({
            name: entry.name,
            sizeBytes: stat.size,
            modifiedAt: effectiveDate.toISOString(),
          });
          if (!latestFileDate || effectiveDate > latestFileDate) {
            latestFileDate = effectiveDate;
            newestMtime = stat.mtime;
            latestMatchedFile = entry.name;
          }
        }
      } catch {
        // ignore unreadable item
      }
    }
  }

  matchedFiles.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));

  return {
    fileCount,
    totalSizeBytes,
    newestMtime,
    latestMatchedFile,
    latestFileDate,
    matchedFiles: matchedFiles.slice(0, 20),
  };
}

/**
 * Checks a Backup Job by inspecting its destination folder in read-only mode
 * to verify whether new/updated backup files matching fileNamePattern appeared within maxAgeHours (default 24h).
 */
export async function checkBackupJobFromDestinationPath(jobId: string, maxAgeHours = 24) {
  const job = await prisma.nasBackupJob.findUnique({ where: { id: jobId } });
  if (!job) {
    throw new Error('Backup job not found');
  }

  const now = new Date();
  let status: NasBackupResult = 'FAILED';
  let errorMessage: string | null = null;
  let sizeBytes = 0;
  let filesTransferred = 0;
  let latestTime: Date | null = null;
  let matchedFile: string | null = null;
  let matchedFiles: Array<{ name: string; sizeBytes: number; modifiedAt: string }> = [];

  const access = await ensureUncShareAccessible(job.destinationPath, job.siteId);
  if (!access.accessible) {
    status = 'FAILED';
    errorMessage = access.detail || `Destination path unreachable: ${job.destinationPath}`;
  } else {
    const scan = scanDestinationFolderReadOnly(job.destinationPath, job.fileNamePattern);
    sizeBytes = scan.totalSizeBytes;
    filesTransferred = scan.fileCount;
    latestTime = scan.latestFileDate ?? scan.newestMtime;
    matchedFile = scan.latestMatchedFile;
    matchedFiles = scan.matchedFiles;

    if (!latestTime || filesTransferred === 0) {
      status = 'FAILED';
      errorMessage = job.fileNamePattern
        ? `No files matching "${job.fileNamePattern}" found in ${job.destinationPath}`
        : `No backup files found in ${job.destinationPath}`;
    } else {
      const ageHours = (now.getTime() - latestTime.getTime()) / 3600000;
      if (ageHours <= maxAgeHours) {
        status = 'SUCCESS';
        errorMessage = matchedFile ? `Matched: ${matchedFile}` : null;
      } else {
        status = 'FAILED';
        errorMessage = `No new backup within ${maxAgeHours}h (latest: ${matchedFile || 'unknown'} @ ${latestTime.toISOString()})`;
      }
    }
  }

  const anomalyFlags = await evaluateBackupRunAnomalies({
    jobId: job.id,
    siteId: job.siteId,
    jobName: job.jobName,
    status,
    sizeBytes,
    errorMessage,
    destinationNasId: job.destinationNasId,
  });

  const run = await prisma.nasBackupRun.create({
    data: {
      jobId: job.id,
      siteId: job.siteId,
      status,
      startTime: now,
      endTime: now,
      durationSec: 0,
      sizeBytes,
      filesTransferred,
      errorMessage,
      anomalyFlags,
    },
  });

  const updatedJob = await prisma.nasBackupJob.update({
    where: { id: job.id },
    data: {
      lastStatus: status,
      lastStartTime: now,
      lastEndTime: now,
      lastSizeBytes: sizeBytes,
      lastErrorMessage: errorMessage,
      ...(status === 'SUCCESS' ? { lastSuccessAt: latestTime ?? now } : { lastFailedAt: now }),
    },
  });

  return { job: updatedJob, run, latestFileTime: latestTime, matchedFiles };
}
