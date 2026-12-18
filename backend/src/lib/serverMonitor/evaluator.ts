import { Prisma, ServerHealthState } from '@prisma/client';
import { prisma } from '../prisma';
import { dispatchServerAlertNotification } from './notifier';

export interface DiskMetricInput {
  mount: string;
  totalGb: number;
  usedGb: number;
  freeGb: number;
  freePct: number;
}

export interface NicMetricInput {
  name: string;
  linkUp: boolean;
  speedMbps: number;
  rxMbps: number;
  txMbps: number;
  utilPct: number;
}

export interface ServerTelemetryInput {
  hostname?: string | null;
  osVersion?: string | null;
  cpuPct: number;
  ramPct: number;
  ramUsedGb: number;
  ramTotalGb: number;
  disks: DiskMetricInput[];
  nics: NicMetricInput[];
}

export async function getServerMonitorConfig() {
  const cfg = await prisma.serverMonitorConfig.findUnique({ where: { key: 'default' } });
  if (cfg) return cfg;
  return prisma.serverMonitorConfig.create({ data: { key: 'default' } });
}

async function raiseServerAlert(params: {
  siteId: string;
  hostId: string;
  hostName: string;
  hostIp?: string | null;
  severity: 'WARNING' | 'CRITICAL';
  metricType: 'CPU' | 'RAM' | 'DISK' | 'NIC' | 'OFFLINE';
  title: string;
  message: string;
  currentValue: string;
  thresholdValue: string;
  cooldownHours: number;
  muted: boolean;
}) {
  if (params.muted) return null;

  const cooldownMs = Math.max(1, params.cooldownHours) * 3600 * 1000;
  const recentDup = await prisma.serverResourceAlert.findFirst({
    where: {
      hostId: params.hostId,
      metricType: params.metricType,
      severity: params.severity,
      detectedAt: { gte: new Date(Date.now() - cooldownMs) },
    },
    orderBy: { detectedAt: 'desc' },
  });
  if (recentDup) return recentDup;

  const alert = await prisma.serverResourceAlert.create({
    data: {
      siteId: params.siteId,
      hostId: params.hostId,
      severity: params.severity,
      status: 'OPEN',
      metricType: params.metricType,
      title: params.title,
      message: params.message,
      currentValue: params.currentValue,
      thresholdValue: params.thresholdValue,
      channelsSent: ['DASHBOARD'],
    },
  });

  void dispatchServerAlertNotification({
    siteId: params.siteId,
    alertId: alert.id,
    severity: params.severity,
    hostName: params.hostName,
    hostIp: params.hostIp,
    metricType: params.metricType,
    subject: params.title,
    message: params.message,
  })
    .then(async (sentChannels) => {
      if (sentChannels.length > 1) {
        await prisma.serverResourceAlert
          .update({
            where: { id: alert.id },
            data: { channelsSent: sentChannels },
          })
          .catch(() => undefined);
      }
    })
    .catch(() => undefined);

  return alert;
}

function mergeHostThresholds<T extends Record<string, any>>(globalCfg: T, rawOverrides: unknown): T {
  if (!rawOverrides || typeof rawOverrides !== 'object' || Array.isArray(rawOverrides)) {
    return globalCfg;
  }
  const src = rawOverrides as Record<string, unknown>;
  const merged = { ...globalCfg } as Record<string, any>;
  const keys = [
    'cpuWarningPct',
    'cpuWarningDurationMin',
    'cpuCriticalPct',
    'cpuCriticalDurationMin',
    'ramWarningPct',
    'ramCriticalPct',
    'diskFreeWarningPct',
    'diskFreeWarningGb',
    'diskFreeCriticalPct',
    'diskFreeCriticalGb',
  ];
  for (const k of keys) {
    const val = src[k];
    if (typeof val === 'number' && Number.isFinite(val)) {
      merged[k] = val;
    }
  }
  return merged as T;
}

/**
 * Evaluates CPU (with sustained duration windows), RAM, Disk Free (% and GB), and Network Adapters.
 * Persists a ServerMetricSample and updates ServerMonitorHost.
 */
export async function evaluateAndStoreHostMetrics(hostId: string, payload: ServerTelemetryInput) {
  const host = await prisma.serverMonitorHost.findUnique({
    where: { id: hostId },
    include: { device: { select: { name: true, managementIp: true } } },
  });
  if (!host) throw new Error('Server monitor host not found');

  const globalCfg = await getServerMonitorConfig();
  const cfg = mergeHostThresholds(globalCfg, host.alertOverridesJson);
  const now = new Date();
  let healthState: ServerHealthState = 'HEALTHY';

  // 1. CPU Utilization with sustained duration (e.g. >80% for >=15m, >95% for >=5m)
  let nextWarnSince: Date | null = host.cpuWarnHighSince;
  let nextCritSince: Date | null = host.cpuCritHighSince;

  if (payload.cpuPct > cfg.cpuCriticalPct) {
    nextCritSince = host.cpuCritHighSince ?? now;
    nextWarnSince = host.cpuWarnHighSince ?? now;
    const elapsedMin = (now.getTime() - nextCritSince.getTime()) / 60000;
    if (elapsedMin >= cfg.cpuCriticalDurationMin) {
      healthState = 'CRITICAL';
      await raiseServerAlert({
        siteId: host.siteId,
        hostId: host.id,
        hostName: host.device.name,
        hostIp: host.device.managementIp,
        severity: 'CRITICAL',
        metricType: 'CPU',
        title: `CPU Critical (${payload.cpuPct.toFixed(1)}%): ${host.device.name}`,
        message: `CPU utilization stayed above ${cfg.cpuCriticalPct}% for ${elapsedMin.toFixed(1)} min (threshold ${cfg.cpuCriticalDurationMin} min).`,
        currentValue: `${payload.cpuPct.toFixed(1)}%`,
        thresholdValue: `>${cfg.cpuCriticalPct}% (${cfg.cpuCriticalDurationMin}m)`,
        cooldownHours: cfg.alertCooldownHours,
        muted: host.alertMuted,
      });
    } else {
      healthState = 'WARNING';
    }
  } else if (payload.cpuPct > cfg.cpuWarningPct) {
    nextCritSince = null;
    nextWarnSince = host.cpuWarnHighSince ?? now;
    const elapsedMin = (now.getTime() - nextWarnSince.getTime()) / 60000;
    if (elapsedMin >= cfg.cpuWarningDurationMin) {
      if (healthState === 'HEALTHY') healthState = 'WARNING';
      await raiseServerAlert({
        siteId: host.siteId,
        hostId: host.id,
        hostName: host.device.name,
        hostIp: host.device.managementIp,
        severity: 'WARNING',
        metricType: 'CPU',
        title: `CPU Warning (${payload.cpuPct.toFixed(1)}%): ${host.device.name}`,
        message: `CPU utilization stayed above ${cfg.cpuWarningPct}% for ${elapsedMin.toFixed(1)} min (threshold ${cfg.cpuWarningDurationMin} min).`,
        currentValue: `${payload.cpuPct.toFixed(1)}%`,
        thresholdValue: `>${cfg.cpuWarningPct}% (${cfg.cpuWarningDurationMin}m)`,
        cooldownHours: cfg.alertCooldownHours,
        muted: host.alertMuted,
      });
    }
  } else {
    nextWarnSince = null;
    nextCritSince = null;
  }

  // 2. RAM Usage %
  if (payload.ramPct > cfg.ramCriticalPct) {
    healthState = 'CRITICAL';
    await raiseServerAlert({
      siteId: host.siteId,
      hostId: host.id,
      hostName: host.device.name,
      hostIp: host.device.managementIp,
      severity: 'CRITICAL',
      metricType: 'RAM',
      title: `RAM Critical (${payload.ramPct.toFixed(1)}%): ${host.device.name}`,
      message: `RAM ทั้งหมด ${payload.ramTotalGb.toFixed(1)} GB | ใช้ไป ${payload.ramUsedGb.toFixed(1)} GB (${payload.ramPct.toFixed(1)}%) | ว่างเหลือ ${Math.max(0, payload.ramTotalGb - payload.ramUsedGb).toFixed(1)} GB (เกณฑ์ >${cfg.ramCriticalPct}%)`,
      currentValue: `${payload.ramPct.toFixed(1)}%`,
      thresholdValue: `>${cfg.ramCriticalPct}%`,
      cooldownHours: cfg.alertCooldownHours,
      muted: host.alertMuted,
    });
  } else if (payload.ramPct > cfg.ramWarningPct) {
    if (healthState === 'HEALTHY') healthState = 'WARNING';
    await raiseServerAlert({
      siteId: host.siteId,
      hostId: host.id,
      hostName: host.device.name,
      hostIp: host.device.managementIp,
      severity: 'WARNING',
      metricType: 'RAM',
      title: `RAM Warning (${payload.ramPct.toFixed(1)}%): ${host.device.name}`,
      message: `RAM ทั้งหมด ${payload.ramTotalGb.toFixed(1)} GB | ใช้ไป ${payload.ramUsedGb.toFixed(1)} GB (${payload.ramPct.toFixed(1)}%) | ว่างเหลือ ${Math.max(0, payload.ramTotalGb - payload.ramUsedGb).toFixed(1)} GB (เกณฑ์ >${cfg.ramWarningPct}%)`,
      currentValue: `${payload.ramPct.toFixed(1)}%`,
      thresholdValue: `>${cfg.ramWarningPct}%`,
      cooldownHours: cfg.alertCooldownHours,
      muted: host.alertMuted,
    });
  }

  // 3. Disk Space Free (<5% and <10GB Critical, <15% and <50GB Warning)
  let minDiskFreePct = 100;
  let minDiskFreeGb = 999999;
  for (const d of payload.disks) {
    if (d.freePct < minDiskFreePct) minDiskFreePct = d.freePct;
    if (d.freeGb < minDiskFreeGb) minDiskFreeGb = d.freeGb;
    const usedPct = Math.max(0, 100 - d.freePct);
    const diskDetail = `Drive ${d.mount} — ทั้งหมด ${d.totalGb.toFixed(1)} GB | ใช้ไป ${d.usedGb.toFixed(1)} GB (${usedPct.toFixed(1)}%) | ว่างเหลือ ${d.freeGb.toFixed(1)} GB (${d.freePct.toFixed(1)}%)`;

    if (d.freePct < cfg.diskFreeCriticalPct && d.freeGb < cfg.diskFreeCriticalGb) {
      healthState = 'CRITICAL';
      await raiseServerAlert({
        siteId: host.siteId,
        hostId: host.id,
        hostName: host.device.name,
        hostIp: host.device.managementIp,
        severity: 'CRITICAL',
        metricType: 'DISK',
        title: `Disk Critical on ${host.device.name} (${d.mount})`,
        message: diskDetail,
        currentValue: `${d.freeGb.toFixed(1)} GB (${d.freePct.toFixed(1)}%)`,
        thresholdValue: `<${cfg.diskFreeCriticalPct}% and <${cfg.diskFreeCriticalGb}GB`,
        cooldownHours: cfg.alertCooldownHours,
        muted: host.alertMuted,
      });
    } else if (d.freePct < cfg.diskFreeWarningPct && d.freeGb < cfg.diskFreeWarningGb) {
      if (healthState === 'HEALTHY') healthState = 'WARNING';
      await raiseServerAlert({
        siteId: host.siteId,
        hostId: host.id,
        hostName: host.device.name,
        hostIp: host.device.managementIp,
        severity: 'WARNING',
        metricType: 'DISK',
        title: `Disk Warning on ${host.device.name} (${d.mount})`,
        message: diskDetail,
        currentValue: `${d.freeGb.toFixed(1)} GB (${d.freePct.toFixed(1)}%)`,
        thresholdValue: `<${cfg.diskFreeWarningPct}% and <${cfg.diskFreeWarningGb}GB`,
        cooldownHours: cfg.alertCooldownHours,
        muted: host.alertMuted,
      });
    }
  }
  if (payload.disks.length === 0) {
    minDiskFreePct = 0;
    minDiskFreeGb = 0;
  }

  // 4. Network Adapters
  let netRxMbps = 0;
  let netTxMbps = 0;
  let maxNicUtilPct = 0;
  for (const nic of payload.nics) {
    netRxMbps += nic.rxMbps;
    netTxMbps += nic.txMbps;
    if (nic.utilPct > maxNicUtilPct) maxNicUtilPct = nic.utilPct;

    if (nic.utilPct >= cfg.nicUtilCriticalPct) {
      healthState = 'CRITICAL';
      await raiseServerAlert({
        siteId: host.siteId,
        hostId: host.id,
        hostName: host.device.name,
        hostIp: host.device.managementIp,
        severity: 'CRITICAL',
        metricType: 'NIC',
        title: `Network Saturation (${nic.utilPct.toFixed(1)}%): ${host.device.name} (${nic.name})`,
        message: `Adapter ${nic.name} utilization reached ${nic.utilPct.toFixed(1)}% (RX ${nic.rxMbps.toFixed(1)} / TX ${nic.txMbps.toFixed(1)} Mbps).`,
        currentValue: `${nic.utilPct.toFixed(1)}%`,
        thresholdValue: `>=${cfg.nicUtilCriticalPct}%`,
        cooldownHours: cfg.alertCooldownHours,
        muted: host.alertMuted,
      });
    } else if (nic.utilPct >= cfg.nicUtilWarningPct) {
      if (healthState === 'HEALTHY') healthState = 'WARNING';
    }
  }

  const metricsJson = {
    disks: payload.disks,
    nics: payload.nics,
  } as unknown as Prisma.InputJsonValue;

  const [sample, updatedHost] = await Promise.all([
    prisma.serverMetricSample.create({
      data: {
        hostId: host.id,
        siteId: host.siteId,
        cpuPct: payload.cpuPct,
        ramPct: payload.ramPct,
        ramUsedGb: payload.ramUsedGb,
        ramTotalGb: payload.ramTotalGb,
        minDiskFreePct,
        minDiskFreeGb,
        netRxMbps,
        netTxMbps,
        netUtilPct: maxNicUtilPct,
        disks: payload.disks as unknown as Prisma.InputJsonValue,
        nics: payload.nics as unknown as Prisma.InputJsonValue,
        healthState,
        collectedAt: now,
      },
    }),
    prisma.serverMonitorHost.update({
      where: { id: host.id },
      data: {
        ...(payload.hostname ? { hostname: payload.hostname } : {}),
        ...(payload.osVersion ? { osVersion: payload.osVersion } : {}),
        cpuWarnHighSince: nextWarnSince,
        cpuCritHighSince: nextCritSince,
        lastCpuPct: payload.cpuPct,
        lastRamPct: payload.ramPct,
        lastRamUsedGb: payload.ramUsedGb,
        lastRamTotalGb: payload.ramTotalGb,
        lastDiskFreePct: minDiskFreePct,
        lastDiskFreeGb: minDiskFreeGb,
        lastNetRxMbps: netRxMbps,
        lastNetTxMbps: netTxMbps,
        lastNetUtilPct: maxNicUtilPct,
        healthState,
        lastMetricsJson: metricsJson,
        lastReportAt: now,
      },
    }),
  ]);

  return { host: updatedHost, sample, healthState };
}
