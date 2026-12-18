import { Router, Request } from 'express';
import {
  AuditResult,
  DeviceCategory,
  Prisma,
  RoleCode,
  ServerHealthState,
  ServerPlatform,
  ServerPollMethod,
} from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate } from '../middleware/auth';
import { getPermittedSiteIds, requireRoles } from '../middleware/rbac';
import { encryptSecret, generateRandomToken, hashToken } from '../lib/crypto';
import { escapeCsvValue } from '../lib/excel';
import { recordAuditLog } from '../lib/audit';
import { collectLocalServerTelemetry, generateAgentScript } from '../lib/serverMonitor/collector';
import { evaluateAndStoreHostMetrics, getServerMonitorConfig } from '../lib/serverMonitor/evaluator';
import { sendTestChannelNotification } from '../lib/serverMonitor/notifier';

const router = Router();

const telemetryIngestSchema = z.object({
  hostname: z.string().max(150).optional().nullable(),
  osVersion: z.string().max(255).optional().nullable(),
  cpuPct: z.number().min(0).max(100),
  ramPct: z.number().min(0).max(100),
  ramUsedGb: z.number().min(0).max(100000),
  ramTotalGb: z.number().min(0).max(100000),
  disks: z
    .array(
      z.object({
        mount: z.string().min(1).max(120),
        totalGb: z.number().min(0),
        usedGb: z.number().min(0),
        freeGb: z.number().min(0),
        freePct: z.number().min(0).max(100),
      }),
    )
    .default([]),
  nics: z
    .array(
      z.object({
        name: z.string().min(1).max(120),
        linkUp: z.boolean(),
        speedMbps: z.number().min(0),
        rxMbps: z.number().min(0),
        txMbps: z.number().min(0),
        utilPct: z.number().min(0).max(100),
      }),
    )
    .default([]),
});

function extractHostToken(req: Request): string | null {
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  const hdr = req.headers['x-agent-token'];
  if (typeof hdr === 'string' && hdr.trim()) {
    return hdr.trim();
  }
  return null;
}

// Public Agent Telemetry Ingest (authenticated via host token nims_srv_...)
router.post('/ingest', async (req, res, next) => {
  try {
    const rawToken = extractHostToken(req);
    if (!rawToken || !rawToken.startsWith('nims_srv_')) {
      res.status(401).json({ error: 'Valid server monitor agent token is required' });
      return;
    }
    const tokenHash = hashToken(rawToken);
    const host = await prisma.serverMonitorHost.findUnique({ where: { tokenHash } });
    if (!host) {
      res.status(401).json({ error: 'Invalid server monitor agent token' });
      return;
    }
    if (!host.isEnabled) {
      res.status(403).json({ error: 'Host monitoring is disabled' });
      return;
    }

    const parsed = telemetryIngestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid telemetry payload', details: parsed.error.flatten() });
      return;
    }

    const result = await evaluateAndStoreHostMetrics(host.id, parsed.data);
    res.json({
      ok: true,
      hostId: host.id,
      healthState: result.healthState,
      pollIntervalSec: host.pollIntervalSec,
      collectedAt: result.sample.collectedAt,
    });
  } catch (err) {
    next(err);
  }
});

// Allow any authenticated user who has canViewServerMonitor on at least one site (SUPER_ADMIN always allowed)
router.use(authenticate);
router.use((req, res, next) => {
  const permitted = getPermittedSiteIds(req.user!, 'canViewServerMonitor');
  if (permitted !== null && permitted.length === 0) {
    res.status(403).json({ error: 'Access denied: Server Monitor permission required' });
    return;
  }
  const allowedEdit: RoleCode[] = [
    RoleCode.SUPER_ADMIN,
    RoleCode.SITE_ADMIN,
    RoleCode.NETWORK_ENGINEER,
  ];
  if (req.method !== 'GET' && !allowedEdit.includes(req.user!.roleCode)) {
    res.status(403).json({ error: 'Read-only role cannot modify Server Monitor resources' });
    return;
  }
  next();
});

function getScopedSiteFilter(req: Request, requestedSiteId?: string): { siteIds?: string[]; error?: string } {
  const permitted = getPermittedSiteIds(req.user!, 'canViewServerMonitor');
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

const registerHostSchema = z.object({
  deviceId: z.string().min(1),
  platform: z.nativeEnum(ServerPlatform).default(ServerPlatform.WINDOWS_SERVER),
  pollMethod: z.nativeEnum(ServerPollMethod).default(ServerPollMethod.PUSH_AGENT),
  pollIntervalSec: z.number().int().min(2).max(3600).default(60),
});

const alertOverridesSchema = z
  .object({
    cpuWarningPct: z.number().int().min(10).max(99).optional().nullable(),
    cpuWarningDurationMin: z.number().int().min(1).max(240).optional().nullable(),
    cpuCriticalPct: z.number().int().min(20).max(100).optional().nullable(),
    cpuCriticalDurationMin: z.number().int().min(1).max(240).optional().nullable(),
    ramWarningPct: z.number().int().min(10).max(99).optional().nullable(),
    ramCriticalPct: z.number().int().min(20).max(100).optional().nullable(),
    diskFreeWarningPct: z.number().int().min(1).max(90).optional().nullable(),
    diskFreeWarningGb: z.number().int().min(1).max(10000).optional().nullable(),
    diskFreeCriticalPct: z.number().int().min(1).max(80).optional().nullable(),
    diskFreeCriticalGb: z.number().int().min(1).max(5000).optional().nullable(),
  })
  .nullable()
  .optional();

const updateHostSchema = z.object({
  platform: z.nativeEnum(ServerPlatform).optional(),
  pollMethod: z.nativeEnum(ServerPollMethod).optional(),
  pollIntervalSec: z.number().int().min(2).max(3600).optional(),
  alertMuted: z.boolean().optional(),
  isEnabled: z.boolean().optional(),
  alertOverridesJson: alertOverridesSchema,
});

const updateConfigSchema = z.object({
  cpuWarningPct: z.number().int().min(10).max(99),
  cpuWarningDurationMin: z.number().int().min(1).max(240),
  cpuCriticalPct: z.number().int().min(20).max(100),
  cpuCriticalDurationMin: z.number().int().min(1).max(240),
  ramWarningPct: z.number().int().min(10).max(99),
  ramCriticalPct: z.number().int().min(20).max(100),
  diskFreeWarningPct: z.number().int().min(1).max(90),
  diskFreeWarningGb: z.number().int().min(1).max(10000),
  diskFreeCriticalPct: z.number().int().min(1).max(80),
  diskFreeCriticalGb: z.number().int().min(1).max(5000),
  nicUtilWarningPct: z.number().int().min(10).max(99),
  nicUtilCriticalPct: z.number().int().min(20).max(100),
  alertCooldownHours: z.number().int().min(1).max(168),
  telegramEnabled: z.boolean(),
  telegramBotToken: z.string().max(300).optional().nullable(),
  telegramChatId: z.string().max(100).optional().nullable(),
  discordEnabled: z.boolean(),
  discordWebhookUrl: z.string().max(500).optional().nullable(),
  lineEnabled: z.boolean(),
  lineChannelToken: z.string().max(500).optional().nullable(),
  lineTargetId: z.string().max(120).optional().nullable(),
  emailEnabled: z.boolean().default(false),
  smtpHost: z.string().max(200).optional().nullable(),
  smtpPort: z.number().int().min(1).max(65535).default(587),
  smtpSecure: z.boolean().default(false),
  smtpUser: z.string().max(200).optional().nullable(),
  smtpPass: z.string().max(300).optional().nullable(),
  smtpFrom: z.union([z.string().email().max(200), z.literal('')]).optional().nullable(),
  smtpRecipients: z.array(z.string().email().max(200)).max(20).default([]),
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

    const [hosts, candidateDevices, openAlerts, recentNotifs, sites] = await Promise.all([
      prisma.serverMonitorHost.findMany({
        where: siteWhere,
        include: {
          device: {
            include: { site: { select: { id: true, siteCode: true, siteName: true } } },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.device.findMany({
        where: {
          ...siteWhere,
          category: { in: [DeviceCategory.SERVER, DeviceCategory.ESXI, DeviceCategory.VM] },
        },
        include: { site: { select: { id: true, siteCode: true, siteName: true } } },
        orderBy: { name: 'asc' },
      }),
      prisma.serverResourceAlert.findMany({
        where: { ...siteWhere, status: { in: ['OPEN', 'ACKNOWLEDGED'] } },
        include: { host: { include: { device: { select: { name: true, managementIp: true } } } } },
        orderBy: { detectedAt: 'desc' },
        take: 100,
      }),
      prisma.serverNotificationLog.findMany({
        where: siteWhere,
        orderBy: { createdAt: 'desc' },
        take: 60,
      }),
      prisma.site.findMany({
        where: scope.siteIds ? { id: { in: scope.siteIds } } : {},
        select: { id: true, siteCode: true, siteName: true },
        orderBy: { siteCode: 'asc' },
      }),
    ]);

    const registeredIds = new Set(hosts.map((h) => h.deviceId));
    const unregisteredDevices = candidateDevices.filter((d) => !registeredIds.has(d.id));
    const safeHosts = hosts.map(({ tokenHash: _hash, ...rest }) => rest);

    const healthyCount = safeHosts.filter((h) => h.healthState === 'HEALTHY').length;
    const warningCount = safeHosts.filter((h) => h.healthState === 'WARNING').length;
    const criticalCount = safeHosts.filter((h) => h.healthState === 'CRITICAL').length;
    const offlineCount = safeHosts.filter((h) => h.healthState === 'OFFLINE').length;

    res.json({
      sites,
      kpis: {
        totalHosts: safeHosts.length,
        healthyCount,
        warningCount,
        criticalCount,
        offlineCount,
        openAlerts: openAlerts.length,
      },
      hosts: safeHosts,
      unregisteredDevices,
      openAlerts,
      recentNotifs,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/hosts/:id/history', async (req, res, next) => {
  try {
    const host = await prisma.serverMonitorHost.findUnique({
      where: { id: getParamId(req) },
      include: { device: { select: { name: true, managementIp: true, siteId: true } } },
    });
    if (!host) {
      res.status(404).json({ error: 'Server monitor host not found' });
      return;
    }
    const scope = getScopedSiteFilter(req, host.siteId);
    if (scope.error) {
      res.status(403).json({ error: scope.error });
      return;
    }

    const rawLimit = Number(req.query.limit ?? 60);
    const limit = Number.isFinite(rawLimit) ? Math.max(10, Math.min(240, Math.round(rawLimit))) : 60;

    const samples = await prisma.serverMetricSample.findMany({
      where: { hostId: host.id },
      orderBy: { collectedAt: 'desc' },
      take: limit,
    });

    res.json({
      host: { ...host, tokenHash: undefined },
      samples: samples.reverse(),
    });
  } catch (err) {
    next(err);
  }
});

function formatTelemetryDisksSummary(disksJson: Prisma.JsonValue | null): string {
  if (!Array.isArray(disksJson) || disksJson.length === 0) return '-';
  return disksJson
    .map((d) => {
      const obj = d as Record<string, unknown>;
      const mount = String(obj.mount ?? '');
      const freeGb = Number(obj.freeGb ?? 0).toFixed(1);
      const freePct = Number(obj.freePct ?? 0).toFixed(1);
      return `${mount} ${freeGb}GB (${freePct}%)`;
    })
    .join(' | ');
}

function formatTelemetryNicsSummary(nicsJson: Prisma.JsonValue | null): string {
  if (!Array.isArray(nicsJson) || nicsJson.length === 0) return '-';
  return nicsJson
    .map((n) => {
      const obj = n as Record<string, unknown>;
      const name = String(obj.name ?? '');
      const rx = Number(obj.rxMbps ?? 0).toFixed(1);
      const tx = Number(obj.txMbps ?? 0).toFixed(1);
      const util = Number(obj.utilPct ?? 0).toFixed(1);
      return `${name} RX:${rx} TX:${tx}Mbps (${util}%)`;
    })
    .join(' | ');
}

router.get('/logs', async (req, res, next) => {
  try {
    const requestedSiteId = typeof req.query.siteId === 'string' && req.query.siteId ? req.query.siteId : undefined;
    const scope = getScopedSiteFilter(req, requestedSiteId);
    if (scope.error) {
      res.status(403).json({ error: scope.error });
      return;
    }

    const hostId = typeof req.query.hostId === 'string' && req.query.hostId ? req.query.hostId : undefined;
    const rawHealth = typeof req.query.healthState === 'string' ? req.query.healthState.toUpperCase() : '';
    const healthState = Object.values(ServerHealthState).includes(rawHealth as ServerHealthState)
      ? (rawHealth as ServerHealthState)
      : undefined;

    const fromRaw = typeof req.query.from === 'string' && req.query.from ? new Date(req.query.from) : undefined;
    const toRaw = typeof req.query.to === 'string' && req.query.to ? new Date(req.query.to) : undefined;
    const collectedAt: Prisma.DateTimeFilter = {};
    if (fromRaw && !Number.isNaN(fromRaw.getTime())) collectedAt.gte = fromRaw;
    if (toRaw && !Number.isNaN(toRaw.getTime())) collectedAt.lte = toRaw;

    const where: Prisma.ServerMetricSampleWhereInput = {
      ...(scope.siteIds ? { siteId: { in: scope.siteIds } } : {}),
      ...(hostId ? { hostId } : {}),
      ...(healthState ? { healthState } : {}),
      ...(Object.keys(collectedAt).length > 0 ? { collectedAt } : {}),
    };

    const isCsv = String(req.query.export || '').toLowerCase() === 'csv';
    if (isCsv) {
      const rows = await prisma.serverMetricSample.findMany({
        where,
        include: {
          host: {
            select: {
              id: true,
              platform: true,
              pollMethod: true,
              hostname: true,
              device: {
                select: {
                  name: true,
                  managementIp: true,
                  site: { select: { siteCode: true, siteName: true } },
                },
              },
            },
          },
        },
        orderBy: { collectedAt: 'desc' },
        take: 2000,
      });

      const headers = [
        'Collected At',
        'Site',
        'Server Name',
        'Hostname',
        'IP Address',
        'Platform',
        'Health State',
        'CPU %',
        'RAM %',
        'RAM Used GB',
        'RAM Total GB',
        'Min Disk Free %',
        'Min Disk Free GB',
        'Disks Detail',
        'NIC RX Mbps',
        'NIC TX Mbps',
        'NIC Max Util %',
        'NICs Detail',
      ];
      const csvLines = [headers.join(',')];
      for (const r of rows) {
        csvLines.push(
          [
            r.collectedAt.toISOString(),
            r.host?.device?.site?.siteCode ?? '',
            r.host?.device?.name ?? '',
            r.host?.hostname ?? '',
            r.host?.device?.managementIp ?? '',
            r.host?.platform ?? '',
            r.healthState,
            r.cpuPct.toFixed(1),
            r.ramPct.toFixed(1),
            r.ramUsedGb.toFixed(2),
            r.ramTotalGb.toFixed(2),
            r.minDiskFreePct.toFixed(1),
            r.minDiskFreeGb.toFixed(1),
            formatTelemetryDisksSummary(r.disks),
            r.netRxMbps.toFixed(2),
            r.netTxMbps.toFixed(2),
            r.netUtilPct.toFixed(1),
            formatTelemetryNicsSummary(r.nics),
          ]
            .map(escapeCsvValue)
            .join(','),
        );
      }

      const fileDate = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="nims-server-logs-${fileDate}.csv"`);
      res.send(`\uFEFF${csvLines.join('\r\n')}`);
      return;
    }

    const rawPage = Number(req.query.page ?? 1);
    const rawPageSize = Number(req.query.pageSize ?? 50);
    const pageSize = Number.isFinite(rawPageSize) ? Math.max(10, Math.min(200, Math.round(rawPageSize))) : 50;
    const requestedPage = Number.isFinite(rawPage) ? Math.max(1, Math.round(rawPage)) : 1;

    const total = await prisma.serverMetricSample.count({ where });
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(requestedPage, totalPages);

    const logs = await prisma.serverMetricSample.findMany({
      where,
      include: {
        host: {
          select: {
            id: true,
            platform: true,
            pollMethod: true,
            hostname: true,
            device: {
              select: {
                name: true,
                managementIp: true,
                site: { select: { siteCode: true, siteName: true } },
              },
            },
          },
        },
      },
      orderBy: { collectedAt: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });

    res.json({
      logs,
      pagination: {
        page,
        pageSize,
        total,
        totalPages,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/hosts', async (req, res, next) => {
  try {
    const parsed = registerHostSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid host payload', details: parsed.error.flatten() });
      return;
    }

    const device = await prisma.device.findUnique({ where: { id: parsed.data.deviceId } });
    if (
      !device ||
      !(
        [DeviceCategory.SERVER, DeviceCategory.ESXI, DeviceCategory.VM] as DeviceCategory[]
      ).includes(device.category)
    ) {
      res.status(404).json({ error: 'Device must be SERVER, ESXI, or VM in NIMS Inventory' });
      return;
    }

    const scope = getScopedSiteFilter(req, device.siteId);
    if (scope.error) {
      res.status(403).json({ error: scope.error });
      return;
    }

    const existing = await prisma.serverMonitorHost.findUnique({ where: { deviceId: device.id } });
    if (existing) {
      res.status(409).json({ error: 'Host is already registered in Server Monitor' });
      return;
    }

    const rawToken = `nims_srv_${generateRandomToken(24)}`;
    const tokenPrefix = rawToken.slice(0, 16);
    const tokenHash = hashToken(rawToken);

    const host = await prisma.serverMonitorHost.create({
      data: {
        deviceId: device.id,
        siteId: device.siteId,
        platform: parsed.data.platform,
        pollMethod: parsed.data.pollMethod,
        pollIntervalSec: parsed.data.pollIntervalSec,
        tokenPrefix,
        tokenHash,
      },
    });

    // If SELF_LOCAL, collect initial telemetry immediately
    if (host.pollMethod === 'SELF_LOCAL') {
      const telemetry = await collectLocalServerTelemetry().catch(() => null);
      if (telemetry) {
        await evaluateAndStoreHostMetrics(host.id, telemetry).catch(() => undefined);
      }
    }

    await recordAuditLog({
      req,
      userId: req.user!.id,
      username: req.user!.username,
      action: 'SERVER_MONITOR_HOST_REGISTERED',
      module: 'SERVER_MONITOR',
      siteId: device.siteId,
      deviceId: device.id,
      deviceName: device.name,
      result: AuditResult.SUCCESS,
      details: { platform: host.platform, pollMethod: host.pollMethod },
    });

    const { tokenHash: _removed, ...safeHost } = host;
    res.status(201).json({ host: safeHost, ingestToken: rawToken });
  } catch (err) {
    next(err);
  }
});

router.patch('/hosts/:id', async (req, res, next) => {
  try {
    const parsed = updateHostSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid host update payload' });
      return;
    }
    const existing = await prisma.serverMonitorHost.findUnique({
      where: { id: getParamId(req) },
      include: { device: { select: { id: true, name: true, site: { select: { siteCode: true } } } } },
    });
    if (!existing) {
      res.status(404).json({ error: 'Server monitor host not found' });
      return;
    }
    const scope = getScopedSiteFilter(req, existing.siteId);
    if (scope.error) {
      res.status(403).json({ error: scope.error });
      return;
    }

    const updateData: Record<string, unknown> = { ...parsed.data };
    if ('alertOverridesJson' in parsed.data) {
      const raw = parsed.data.alertOverridesJson;
      if (!raw) {
        updateData.alertOverridesJson = Prisma.JsonNull;
      } else {
        const cleaned = Object.fromEntries(
          Object.entries(raw).filter(([, v]) => typeof v === 'number' && Number.isFinite(v)),
        );
        updateData.alertOverridesJson = Object.keys(cleaned).length > 0 ? cleaned : Prisma.JsonNull;
      }
    }

    const updated = await prisma.serverMonitorHost.update({
      where: { id: existing.id },
      data: updateData,
    });

    const changeParts: string[] = [];
    if ('alertOverridesJson' in parsed.data) {
      const prevOv = (existing.alertOverridesJson as Record<string, unknown> | null) || {};
      const nextOv = (updated.alertOverridesJson as Record<string, unknown> | null) || null;
      if (!nextOv || Object.keys(nextOv).length === 0) {
        changeParts.push('รีเซ็ตเกณฑ์เฉพาะเครื่องกลับไปใช้ค่ากลาง');
      } else {
        const allKeys = Array.from(new Set([...Object.keys(prevOv), ...Object.keys(nextOv)]));
        const diffs = allKeys
          .filter((k) => prevOv[k] !== nextOv[k])
          .map((k) => `${k}: ${prevOv[k] ?? 'ค่ากลาง'}→${nextOv[k] ?? 'ค่ากลาง'}`);
        changeParts.push(
          diffs.length > 0 ? `เกณฑ์เฉพาะเครื่อง (${diffs.join(', ')})` : 'บันทึกเกณฑ์เฉพาะเครื่อง',
        );
      }
    }
    if ('alertMuted' in parsed.data && parsed.data.alertMuted !== existing.alertMuted) {
      changeParts.push(updated.alertMuted ? 'ปิดการแจ้งเตือน' : 'เปิดการแจ้งเตือน');
    }
    if ('pollIntervalSec' in parsed.data && parsed.data.pollIntervalSec !== existing.pollIntervalSec) {
      changeParts.push(`รอบดึงข้อมูล: ${existing.pollIntervalSec}s→${updated.pollIntervalSec}s`);
    }

    await recordAuditLog({
      req,
      userId: req.user!.id,
      username: req.user!.username,
      action:
        'alertOverridesJson' in parsed.data
          ? 'SERVER_MONITOR_HOST_THRESHOLDS_UPDATED'
          : 'SERVER_MONITOR_HOST_UPDATED',
      module: 'SERVER_MONITOR',
      siteId: existing.siteId,
      siteCode: existing.device?.site?.siteCode,
      deviceId: existing.deviceId,
      deviceName: existing.device?.name,
      result: AuditResult.SUCCESS,
      details: {
        reason: changeParts.join(' • ') || 'อัปเดตการตั้งค่าเครื่อง',
        before: {
          alertMuted: existing.alertMuted,
          pollIntervalSec: existing.pollIntervalSec,
          alertOverridesJson: existing.alertOverridesJson,
        },
        after: {
          alertMuted: updated.alertMuted,
          pollIntervalSec: updated.pollIntervalSec,
          alertOverridesJson: updated.alertOverridesJson,
        },
      },
    });

    const { tokenHash: _removed, ...safeHost } = updated;
    res.json({ host: safeHost });
  } catch (err) {
    next(err);
  }
});

router.post('/hosts/:id/poll-local', async (req, res, next) => {
  try {
    const host = await prisma.serverMonitorHost.findUnique({ where: { id: getParamId(req) } });
    if (!host) {
      res.status(404).json({ error: 'Server monitor host not found' });
      return;
    }
    const scope = getScopedSiteFilter(req, host.siteId);
    if (scope.error) {
      res.status(403).json({ error: scope.error });
      return;
    }
    const telemetry = await collectLocalServerTelemetry();
    const result = await evaluateAndStoreHostMetrics(host.id, telemetry);
    res.json({ healthState: result.healthState, sample: result.sample });
  } catch (err) {
    next(err);
  }
});

router.post('/hosts/:id/agent-script', async (req, res, next) => {
  try {
    const schema = z.object({
      osType: z.enum(['windows', 'windows-service', 'linux', 'esxi']).default('windows'),
      serverUrl: z.string().min(4).max(300),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid agent script request' });
      return;
    }

    const host = await prisma.serverMonitorHost.findUnique({
      where: { id: getParamId(req) },
      include: { device: { select: { name: true } } },
    });
    if (!host) {
      res.status(404).json({ error: 'Host not found' });
      return;
    }
    const scope = getScopedSiteFilter(req, host.siteId);
    if (scope.error) {
      res.status(403).json({ error: scope.error });
      return;
    }

    // Rotate fresh token when downloading a fresh installer script so it works out of the box
    const rawToken = `nims_srv_${generateRandomToken(24)}`;
    await prisma.serverMonitorHost.update({
      where: { id: host.id },
      data: {
        tokenPrefix: rawToken.slice(0, 16),
        tokenHash: hashToken(rawToken),
      },
    });

    const script = generateAgentScript({
      osType: parsed.data.osType,
      serverUrl: parsed.data.serverUrl,
      token: rawToken,
      hostName: host.device.name,
      pollIntervalSec: host.pollIntervalSec,
    });
    res.json({ ...script, tokenPrefix: rawToken.slice(0, 16) });
  } catch (err) {
    next(err);
  }
});

router.delete('/hosts/:id', async (req, res, next) => {
  try {
    const host = await prisma.serverMonitorHost.findUnique({ where: { id: getParamId(req) } });
    if (!host) {
      res.status(404).json({ error: 'Host not found' });
      return;
    }
    const scope = getScopedSiteFilter(req, host.siteId);
    if (scope.error) {
      res.status(403).json({ error: scope.error });
      return;
    }
    await prisma.serverMonitorHost.delete({ where: { id: host.id } });
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

router.patch('/alerts/:id/status', async (req, res, next) => {
  try {
    const schema = z.object({ status: z.enum(['OPEN', 'ACKNOWLEDGED', 'RESOLVED']) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid status' });
      return;
    }
    const existing = await prisma.serverResourceAlert.findUnique({ where: { id: getParamId(req) } });
    if (!existing) {
      res.status(404).json({ error: 'Alert not found' });
      return;
    }
    const scope = getScopedSiteFilter(req, existing.siteId);
    if (scope.error) {
      res.status(403).json({ error: scope.error });
      return;
    }
    const now = new Date();
    const updated = await prisma.serverResourceAlert.update({
      where: { id: existing.id },
      data: {
        status: parsed.data.status,
        ...(parsed.data.status === 'ACKNOWLEDGED'
          ? { acknowledgedBy: req.user!.username, acknowledgedAt: now }
          : {}),
        ...(parsed.data.status === 'RESOLVED'
          ? { resolvedBy: req.user!.username, resolvedAt: now }
          : {}),
      },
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
    const result = await prisma.serverResourceAlert.updateMany({
      where: { ...siteWhere, status: { in: ['OPEN', 'ACKNOWLEDGED'] } },
      data: { status: 'RESOLVED', resolvedBy: req.user!.username, resolvedAt: new Date() },
    });
    res.json({ resolvedCount: result.count });
  } catch (err) {
    next(err);
  }
});

router.get('/config', async (_req, res, next) => {
  try {
    const cfg = await getServerMonitorConfig();
    res.json({
      config: {
        id: cfg.id,
        cpuWarningPct: cfg.cpuWarningPct,
        cpuWarningDurationMin: cfg.cpuWarningDurationMin,
        cpuCriticalPct: cfg.cpuCriticalPct,
        cpuCriticalDurationMin: cfg.cpuCriticalDurationMin,
        ramWarningPct: cfg.ramWarningPct,
        ramCriticalPct: cfg.ramCriticalPct,
        diskFreeWarningPct: cfg.diskFreeWarningPct,
        diskFreeWarningGb: cfg.diskFreeWarningGb,
        diskFreeCriticalPct: cfg.diskFreeCriticalPct,
        diskFreeCriticalGb: cfg.diskFreeCriticalGb,
        nicUtilWarningPct: cfg.nicUtilWarningPct,
        nicUtilCriticalPct: cfg.nicUtilCriticalPct,
        alertCooldownHours: cfg.alertCooldownHours,
        telegramEnabled: cfg.telegramEnabled,
        telegramChatId: cfg.telegramChatId,
        hasTelegramToken: Boolean(cfg.telegramBotTokenEnc),
        discordEnabled: cfg.discordEnabled,
        hasDiscordWebhook: Boolean(cfg.discordWebhookUrlEnc),
        lineEnabled: cfg.lineEnabled,
        lineTargetId: cfg.lineTargetId,
        hasLineToken: Boolean(cfg.lineChannelTokenEnc),
        emailEnabled: cfg.emailEnabled,
        smtpHost: cfg.smtpHost,
        smtpPort: cfg.smtpPort,
        smtpSecure: cfg.smtpSecure,
        smtpUser: cfg.smtpUser,
        hasSmtpPass: Boolean(cfg.smtpPassEnc),
        smtpFrom: cfg.smtpFrom,
        smtpRecipients: cfg.smtpRecipients,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.put(
  '/config',
  requireRoles(RoleCode.SUPER_ADMIN, RoleCode.SITE_ADMIN),
  async (req, res, next) => {
    try {
      const parsed = updateConfigSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid server monitor config', details: parsed.error.flatten() });
        return;
      }

      const d = parsed.data;
      const existing = await getServerMonitorConfig();
      const updated = await prisma.serverMonitorConfig.update({
        where: { id: existing.id },
        data: {
          cpuWarningPct: d.cpuWarningPct,
          cpuWarningDurationMin: d.cpuWarningDurationMin,
          cpuCriticalPct: d.cpuCriticalPct,
          cpuCriticalDurationMin: d.cpuCriticalDurationMin,
          ramWarningPct: d.ramWarningPct,
          ramCriticalPct: d.ramCriticalPct,
          diskFreeWarningPct: d.diskFreeWarningPct,
          diskFreeWarningGb: d.diskFreeWarningGb,
          diskFreeCriticalPct: d.diskFreeCriticalPct,
          diskFreeCriticalGb: d.diskFreeCriticalGb,
          nicUtilWarningPct: d.nicUtilWarningPct,
          nicUtilCriticalPct: d.nicUtilCriticalPct,
          alertCooldownHours: d.alertCooldownHours,
          telegramEnabled: d.telegramEnabled,
          telegramChatId: d.telegramChatId ?? null,
          ...(d.telegramBotToken && d.telegramBotToken.trim()
            ? { telegramBotTokenEnc: encryptSecret(d.telegramBotToken.trim()) }
            : {}),
          discordEnabled: d.discordEnabled,
          ...(d.discordWebhookUrl && d.discordWebhookUrl.trim()
            ? { discordWebhookUrlEnc: encryptSecret(d.discordWebhookUrl.trim()) }
            : {}),
          lineEnabled: d.lineEnabled,
          lineTargetId: d.lineTargetId ?? null,
          ...(d.lineChannelToken && d.lineChannelToken.trim()
            ? { lineChannelTokenEnc: encryptSecret(d.lineChannelToken.trim()) }
            : {}),
          emailEnabled: d.emailEnabled,
          smtpHost: d.smtpHost?.trim() || null,
          smtpPort: d.smtpPort,
          smtpSecure: d.smtpSecure,
          smtpUser: d.smtpUser?.trim() || null,
          ...(d.smtpPass && d.smtpPass.trim()
            ? { smtpPassEnc: encryptSecret(d.smtpPass.trim()) }
            : {}),
          smtpFrom: d.smtpFrom?.trim() || null,
          smtpRecipients: d.smtpRecipients,
        },
      });

      await recordAuditLog({
        req,
        userId: req.user!.id,
        username: req.user!.username,
        action: 'SERVER_MONITOR_CONFIG_UPDATED',
        module: 'SERVER_MONITOR',
        result: AuditResult.SUCCESS,
        details: {
          telegramEnabled: updated.telegramEnabled,
          discordEnabled: updated.discordEnabled,
          lineEnabled: updated.lineEnabled,
          emailEnabled: updated.emailEnabled,
        },
      });

      res.json({ saved: true });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/config/test-channel',
  requireRoles(RoleCode.SUPER_ADMIN, RoleCode.SITE_ADMIN),
  async (req, res, next) => {
    try {
      const schema = z.object({ channel: z.enum(['TELEGRAM', 'DISCORD', 'LINE', 'EMAIL']) });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid channel' });
        return;
      }
      const result = await sendTestChannelNotification(parsed.data.channel);
      if (!result.ok) {
        res.status(400).json({ error: result.error || 'Channel test failed' });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
