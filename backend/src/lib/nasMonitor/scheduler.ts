import fs from 'fs';
import cron, { ScheduledTask } from 'node-cron';
import { prisma } from '../prisma';
import { checkBackupJobFromDestinationPath, pollNasProfileReadOnly } from './collector';

let nasMonitorTask: ScheduledTask | null = null;
let isRunning = false;
let lastProfilePollAt = 0;

function isJobDueForCheck(job: {
  checkIntervalMin?: number;
  dailyCheckTime?: string | null;
  lastEndTime: Date | null;
}): boolean {
  const now = new Date();
  if (job.dailyCheckTime && /^\d{2}:\d{2}$/.test(job.dailyCheckTime)) {
    const [hh, mm] = job.dailyCheckTime.split(':').map(Number);
    const todayScheduled = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
      hh,
      mm,
      0,
      0,
    );
    if (now < todayScheduled) return false;
    if (job.lastEndTime && job.lastEndTime >= todayScheduled) return false;
    return true;
  }

  const intervalMs = Math.max(1, job.checkIntervalMin ?? 15) * 60_000;
  if (!job.lastEndTime) return true;
  return now.getTime() - job.lastEndTime.getTime() >= intervalMs;
}

export async function runScheduledNasMonitorTick(): Promise<void> {
  if (isRunning) return;
  isRunning = true;
  try {
    const nowMs = Date.now();
    const shouldPollProfiles = nowMs - lastProfilePollAt >= 15 * 60_000;

    if (shouldPollProfiles) {
      lastProfilePollAt = nowMs;
      const profiles = await prisma.nasMonitorProfile.findMany({
        where: { isEnabled: true },
        select: { id: true },
      });
      for (const profile of profiles) {
        await pollNasProfileReadOnly(profile.id).catch(() => undefined);
      }
    }

    const jobs = await prisma.nasBackupJob.findMany({
      where: { isEnabled: true },
      select: {
        id: true,
        destinationPath: true,
        checkIntervalMin: true,
        dailyCheckTime: true,
        maxFileAgeHours: true,
        lastEndTime: true,
      },
    });

    for (const job of jobs) {
      if (!isJobDueForCheck(job)) continue;
      const isUncOrLocal =
        job.destinationPath.startsWith('\\\\') ||
        /^[A-Za-z]:[\\/]/.test(job.destinationPath) ||
        fs.existsSync(job.destinationPath);
      if (isUncOrLocal) {
        await checkBackupJobFromDestinationPath(job.id, job.maxFileAgeHours || 24).catch(() => undefined);
      }
    }
  } finally {
    isRunning = false;
  }
}

export function startNasMonitorScheduler(): void {
  if (nasMonitorTask) {
    nasMonitorTask.stop();
    nasMonitorTask = null;
  }
  // Check every 1 minute which jobs are due according to their checkIntervalMin / dailyCheckTime
  nasMonitorTask = cron.schedule('* * * * *', () => {
    void runScheduledNasMonitorTick();
  });
}
