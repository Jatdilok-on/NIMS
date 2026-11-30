import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { NasIntegrityStatus, Prisma } from '@prisma/client';
import { prisma } from '../prisma';
import { dispatchNasAlertNotification } from './notifier';

interface ManifestEntry {
  relativePath: string;
  sizeBytes: number;
  sha256: string;
}

function hashFileReadOnly(filePath: string): Promise<{ sizeBytes: number; sha256: string }> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    let sizeBytes = 0;
    const stream = fs.createReadStream(filePath, { flags: 'r' });
    stream.on('data', (chunk) => {
      sizeBytes += chunk.length;
      hash.update(chunk);
    });
    stream.on('end', () => resolve({ sizeBytes, sha256: hash.digest('hex') }));
    stream.on('error', reject);
  });
}

function walkReadOnlyBounded(rootDir: string, limit: number): string[] {
  const results: string[] = [];
  const stack: string[] = [rootDir];

  while (stack.length > 0 && results.length < limit) {
    const current = stack.pop()!;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (results.length >= limit) break;
      if (entry.name === '@Recycle' || entry.name === '@Recently-Snapshot' || entry.name === '#recycle') {
        continue;
      }
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (entry.isFile()) {
        results.push(full);
      }
    }
  }
  return results;
}

/**
 * Executes a read-only, bounded integrity verification run.
 * Compares against the previous verified manifest for the same NAS + targetPath.
 */
export async function runReadOnlyIntegrityCheck(params: {
  siteId: string;
  nasProfileId: string;
  jobId?: string | null;
  targetPath: string;
  localReadOnlyDir?: string;
  reportedEntries?: ManifestEntry[];
  sampleLimit?: number;
}) {
  const cfg = await prisma.nasMonitorConfig.findUnique({ where: { key: 'default' } });
  const limit = Math.min(Math.max(params.sampleLimit ?? cfg?.integritySampleLimit ?? 250, 1), 2000);
  const startedAt = new Date();

  let entries: ManifestEntry[] = [];

  if (params.localReadOnlyDir && fs.existsSync(params.localReadOnlyDir)) {
    const files = walkReadOnlyBounded(params.localReadOnlyDir, limit);
    for (const file of files) {
      const { sizeBytes, sha256 } = await hashFileReadOnly(file);
      entries.push({
        relativePath: path.relative(params.localReadOnlyDir, file).replace(/\\/g, '/'),
        sizeBytes,
        sha256,
      });
    }
  } else if (params.reportedEntries && params.reportedEntries.length > 0) {
    entries = params.reportedEntries.slice(0, limit);
  }

  entries.sort((a, b) => a.relativePath.localeCompare(b.relativePath));
  const totalSizeBytes = entries.reduce((sum, e) => sum + e.sizeBytes, 0);
  const manifestHashSha256 = crypto
    .createHash('sha256')
    .update(JSON.stringify(entries))
    .digest('hex');

  const previousRun = await prisma.nasIntegrityRun.findFirst({
    where: {
      nasProfileId: params.nasProfileId,
      targetPath: params.targetPath,
      status: { in: ['VERIFIED', 'MISSING_FILES', 'CORRUPTED', 'UNEXPECTED_CHANGES'] },
    },
    orderBy: { startedAt: 'desc' },
  });

  let status: NasIntegrityStatus = 'VERIFIED';
  let expectedFileCount = entries.length;
  let missingFilesCount = 0;
  let corruptedFilesCount = 0;
  let unexpectedChangesCount = 0;
  const missingSamples: string[] = [];
  const corruptedSamples: string[] = [];
  const unexpectedSamples: string[] = [];

  const prevManifest = (previousRun?.findings as { entries?: ManifestEntry[] } | null)?.entries;
  if (previousRun && Array.isArray(prevManifest) && prevManifest.length > 0 && entries.length > 0) {
    expectedFileCount = prevManifest.length;
    const currentMap = new Map(entries.map((e) => [e.relativePath, e]));
    const prevMap = new Map(prevManifest.map((e) => [e.relativePath, e]));

    for (const [rel, prevItem] of prevMap.entries()) {
      const cur = currentMap.get(rel);
      if (!cur) {
        missingFilesCount += 1;
        if (missingSamples.length < 20) missingSamples.push(rel);
      } else if (cur.sha256 !== prevItem.sha256 || cur.sizeBytes !== prevItem.sizeBytes) {
        corruptedFilesCount += 1;
        if (corruptedSamples.length < 20) corruptedSamples.push(rel);
      }
    }

    for (const rel of currentMap.keys()) {
      if (!prevMap.has(rel)) {
        unexpectedChangesCount += 1;
        if (unexpectedSamples.length < 20) unexpectedSamples.push(rel);
      }
    }

    if (corruptedFilesCount > 0) status = 'CORRUPTED';
    else if (missingFilesCount > 0) status = 'MISSING_FILES';
    else if (unexpectedChangesCount > 0) status = 'UNEXPECTED_CHANGES';
  }

  const run = await prisma.nasIntegrityRun.create({
    data: {
      siteId: params.siteId,
      nasProfileId: params.nasProfileId,
      jobId: params.jobId ?? null,
      targetPath: params.targetPath,
      status,
      totalFilesChecked: entries.length,
      expectedFileCount,
      missingFilesCount,
      corruptedFilesCount,
      unexpectedChangesCount,
      totalSizeBytes,
      manifestHashSha256,
      sampleLimit: limit,
      findings: {
        entries: entries.slice(0, limit) as unknown as Prisma.InputJsonValue,
        missingSamples,
        corruptedSamples,
        unexpectedSamples,
      },
      startedAt,
      completedAt: new Date(),
    },
  });

  if (status === 'CORRUPTED' || status === 'MISSING_FILES') {
    const alert = await prisma.nasSecurityAlert.create({
      data: {
        siteId: params.siteId,
        nasProfileId: params.nasProfileId,
        jobId: params.jobId ?? null,
        severity: 'CRITICAL',
        category: 'INTEGRITY_MISMATCH',
        title: `Backup Integrity Verification Failed (${status})`,
        description: `Path ${params.targetPath}: ${missingFilesCount} missing, ${corruptedFilesCount} corrupted/modified files.`,
        evidence: { runId: run.id, missingSamples, corruptedSamples },
      },
    });
    await dispatchNasAlertNotification({
      siteId: params.siteId,
      alertId: alert.id,
      severity: 'CRITICAL',
      subject: `[CRITICAL] Backup Integrity Issue (${status})`,
      message: alert.description,
    });
  }

  return run;
}
