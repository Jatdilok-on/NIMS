import { prisma } from '../prisma';
import { collectLocalServerTelemetry } from './collector';
import { evaluateAndStoreHostMetrics } from './evaluator';

let serverMonitorTimer: ReturnType<typeof setInterval> | null = null;
let isPolling = false;
let lastPruneAt = 0;

export async function runServerMonitorTick(): Promise<void> {
  if (isPolling) return;
  isPolling = true;
  try {
    const now = new Date();
    const hosts = await prisma.serverMonitorHost.findMany({
      where: { isEnabled: true },
      select: { id: true, pollMethod: true, pollIntervalSec: true, lastReportAt: true, healthState: true },
    });

    const dueLocal = hosts.filter((h) => {
      if (h.pollMethod !== 'SELF_LOCAL') return false;
      if (!h.lastReportAt) return true;
      const intervalMs = Math.max(2, h.pollIntervalSec || 60) * 1000;
      return now.getTime() - h.lastReportAt.getTime() >= intervalMs;
    });

    if (dueLocal.length > 0) {
      const telemetry = await collectLocalServerTelemetry();
      for (const h of dueLocal) {
        await evaluateAndStoreHostMetrics(h.id, telemetry).catch(() => undefined);
      }
    }

    // Mark push-agent hosts offline dynamically if silent > max(180s, pollIntervalSec * 4)
    const staleIds = hosts
      .filter((h) => {
        if (h.pollMethod === 'SELF_LOCAL' || !h.lastReportAt || h.healthState === 'OFFLINE') return false;
        const staleMs = Math.max(180_000, (h.pollIntervalSec || 60) * 4000);
        return now.getTime() - h.lastReportAt.getTime() > staleMs;
      })
      .map((h) => h.id);

    if (staleIds.length > 0) {
      await prisma.serverMonitorHost.updateMany({
        where: { id: { in: staleIds } },
        data: { healthState: 'OFFLINE' },
      });
    }

    // Prune raw metric samples older than 7 days once every 30 minutes to keep DB compact
    if (now.getTime() - lastPruneAt > 30 * 60 * 1000) {
      lastPruneAt = now.getTime();
      const cutoff = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      await prisma.serverMetricSample
        .deleteMany({ where: { collectedAt: { lt: cutoff } } })
        .catch(() => undefined);
    }
  } finally {
    isPolling = false;
  }
}

export function startServerMonitorScheduler(): void {
  if (serverMonitorTimer) {
    clearInterval(serverMonitorTimer);
    serverMonitorTimer = null;
  }
  serverMonitorTimer = setInterval(() => {
    void runServerMonitorTick();
  }, 2000);
}
