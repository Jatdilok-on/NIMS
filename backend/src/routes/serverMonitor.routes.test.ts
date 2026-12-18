import { afterEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { RoleCode } from '@prisma/client';
import { createApp } from '../app';
import { env } from '../config/env';
import { hashToken } from '../lib/crypto';
import { prisma } from '../lib/prisma';
import { generateAgentScript } from '../lib/serverMonitor/collector';
import { encodeMimeHeaderUtf8, formatBatchedAlertPayload } from '../lib/serverMonitor/notifier';

function mockSession(
  userId: string,
  roleCode: RoleCode,
  sitePermissions: Array<Record<string, unknown>> = [],
) {
  const rawJwt = jwt.sign(
    { sub: userId, sid: `sess-${userId}`, role: roleCode },
    env.jwtSecret,
    { expiresIn: '1h' },
  );
  const sessionSpy = vi.spyOn(prisma.session, 'findUnique').mockResolvedValue({
    id: `sess-${userId}`,
    userId,
    tokenHash: hashToken(rawJwt),
    ipAddress: '127.0.0.1',
    userAgent: 'vitest',
    expiresAt: new Date(Date.now() + 3600_000),
    revokedAt: null,
    createdAt: new Date(),
    user: {
      id: userId,
      username: `user-${userId}`,
      email: `${userId}@nims.local`,
      fullName: 'Test User',
      passwordHash: 'hash',
      roleId: `role-${roleCode}`,
      mustChangePassword: false,
      isActive: true,
      lastLoginAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      role: {
        id: `role-${roleCode}`,
        code: roleCode,
        name: roleCode,
        description: null,
        isSystem: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      sitePermissions,
    },
  } as never);
  return { rawJwt, sessionSpy };
}

describe('Server & ESXi Resource Monitor Collector & Logs API', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('generates Windows, Linux, and ESXi telemetry agent scripts with bearer token', () => {
    const win = generateAgentScript({
      osType: 'windows',
      serverUrl: 'https://191.20.110.191:3000',
      token: 'nims_srv_testtoken123',
      hostName: 'ERP-SRV01',
      pollIntervalSec: 15,
    });
    expect(win.fileName).toContain('ERP-SRV01');
    expect(win.content).toContain('https://191.20.110.191:3000/api/server-monitor/ingest');
    expect(win.content).toContain('nims_srv_testtoken123');
    expect(win.content).toContain('$IntervalSec = 15');
    expect(win.content).toContain('$resp.pollIntervalSec');

    const linux = generateAgentScript({
      osType: 'linux',
      serverUrl: 'https://191.20.110.191:3000',
      token: 'nims_srv_linux123',
      hostName: 'LNX-DB01',
      pollIntervalSec: 2,
    });
    expect(linux.content).toContain('INTERVAL_SEC=2');
    expect(linux.content).toContain('pollIntervalSec');
    expect(linux.content).toContain('-ge 2');

    const esxi = generateAgentScript({
      osType: 'esxi',
      serverUrl: 'https://191.20.110.191:3000/',
      token: 'nims_srv_esxi456',
      hostName: 'ESXI-01',
      pollIntervalSec: 120,
    });
    expect(esxi.content).toContain('Get-VMHost');
    expect(esxi.content).toContain('nims_srv_esxi456');
    expect(esxi.content).toContain('$IntervalSec = 120');

    const svc = generateAgentScript({
      osType: 'windows-service',
      serverUrl: 'https://191.20.110.191:3000',
      token: 'nims_srv_svc789',
      hostName: 'GLPI-IT-SERVER',
      pollIntervalSec: 30,
    });
    expect(svc.fileName).toBe('install-nims-agent-service-GLPI-IT-SERVER.bat');
    expect(svc.content).toContain('schtasks /Create /TN "NIMS Server Resource Agent"');
    expect(svc.content).toContain('ExecutionTimeLimit ([TimeSpan]::Zero)');
    expect(svc.content).toContain('RestartCount 3');
  });

  it('returns paginated CPU/RAM/Disk/NIC telemetry logs, enforces IP_VIEWER block, and neutralizes CSV formulas', async () => {
    const app = createApp();
    const viewer = mockSession('viewer-srv-1', RoleCode.IP_VIEWER);
    const denied = await request(app)
      .get('/api/server-monitor/logs')
      .set('Authorization', `Bearer ${viewer.rawJwt}`);
    expect(denied.status).toBe(403);
    viewer.sessionSpy.mockRestore();

    const admin = mockSession('admin-srv-1', RoleCode.SUPER_ADMIN);
    const sampleTime = new Date('2026-12-01T01:15:00.000Z');
    const mockRows = [
      {
        id: 'smp-1',
        hostId: 'host-1',
        siteId: 'site-1',
        cpuPct: 12.4,
        ramPct: 25.0,
        ramUsedGb: 4.0,
        ramTotalGb: 16.0,
        minDiskFreePct: 47.9,
        minDiskFreeGb: 47.6,
        netRxMbps: 0.2,
        netTxMbps: 0.1,
        netUtilPct: 0.1,
        disks: [{ mount: 'C:', totalGb: 99.4, usedGb: 51.8, freeGb: 47.6, freePct: 47.9 }],
        nics: [{ name: 'Ethernet0', linkUp: true, speedMbps: 1000, rxMbps: 0.2, txMbps: 0.1, utilPct: 0.1 }],
        healthState: 'WARNING',
        collectedAt: sampleTime,
        host: {
          id: 'host-1',
          platform: 'WINDOWS_SERVER',
          pollMethod: 'PUSH_AGENT',
          hostname: '=cmd|calc!A0',
          device: {
            name: 'GLPI-IT Server AMW',
            managementIp: '191.20.110.9',
            site: { siteCode: 'AMW-SERVER', siteName: 'AMW Server Room' },
          },
        },
      },
    ];

    vi.spyOn(prisma.serverMetricSample, 'count').mockResolvedValue(1);
    vi.spyOn(prisma.serverMetricSample, 'findMany').mockResolvedValue(mockRows as never);

    const jsonRes = await request(app)
      .get('/api/server-monitor/logs?hostId=host-1&page=1&pageSize=25')
      .set('Authorization', `Bearer ${admin.rawJwt}`);
    expect(jsonRes.status).toBe(200);
    expect(jsonRes.body.logs).toHaveLength(1);
    expect(jsonRes.body.logs[0].cpuPct).toBe(12.4);
    expect(jsonRes.body.logs[0].disks[0].mount).toBe('C:');
    expect(jsonRes.body.pagination.total).toBe(1);

    const csvRes = await request(app)
      .get('/api/server-monitor/logs?export=csv')
      .set('Authorization', `Bearer ${admin.rawJwt}`);
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.text).toContain("'=cmd|calc!A0");
    expect(csvRes.text).toContain('C: 47.6GB (47.9%)');
  });

  it('blocks users lacking canViewServerMonitor and restricts read-only roles to GET requests', async () => {
    const app = createApp();
    const deniedEng = mockSession('eng-no-srv', RoleCode.NETWORK_ENGINEER, [
      {
        id: 'p-1',
        userId: 'eng-no-srv',
        siteId: 'site-1',
        canViewInventory: true,
        canEditInventory: true,
        canViewDiagram: true,
        canEditDiagram: true,
        canViewIpam: true,
        canEditIpam: true,
        canViewDocuments: true,
        canEditDocuments: true,
        canDeleteDocuments: false,
        canViewCredentials: false,
        canEditCredentials: false,
        canViewMaintenance: true,
        canEditMaintenance: true,
        canViewNasMonitor: true,
        canViewServerMonitor: false,
        canManageSite: false,
      },
    ]);
    const deniedRes = await request(app)
      .get('/api/server-monitor/logs')
      .set('Authorization', `Bearer ${deniedEng.rawJwt}`);
    expect(deniedRes.status).toBe(403);
    deniedEng.sessionSpy.mockRestore();

    const viewerGranted = mockSession('viewer-srv-ok', RoleCode.VIEWER, [
      {
        id: 'p-2',
        userId: 'viewer-srv-ok',
        siteId: 'site-1',
        canViewInventory: true,
        canEditInventory: false,
        canViewDiagram: true,
        canEditDiagram: false,
        canViewIpam: true,
        canEditIpam: false,
        canViewDocuments: true,
        canEditDocuments: false,
        canDeleteDocuments: false,
        canViewCredentials: false,
        canEditCredentials: false,
        canViewMaintenance: true,
        canEditMaintenance: false,
        canViewNasMonitor: false,
        canViewServerMonitor: true,
        canManageSite: false,
      },
    ]);
    vi.spyOn(prisma.serverMetricSample, 'count').mockResolvedValue(0);
    vi.spyOn(prisma.serverMetricSample, 'findMany').mockResolvedValue([] as never);

    const allowedGet = await request(app)
      .get('/api/server-monitor/logs')
      .set('Authorization', `Bearer ${viewerGranted.rawJwt}`);
    expect(allowedGet.status).toBe(200);

    const blockedPost = await request(app)
      .post('/api/server-monitor/hosts')
      .set('Authorization', `Bearer ${viewerGranted.rawJwt}`)
      .send({ deviceId: 'dev-1' });
    expect(blockedPost.status).toBe(403);
  });

  it('encodes Thai SMTP subjects in UTF-8 MIME and validates EMAIL test-channel config', async () => {
    expect(encodeMimeHeaderUtf8('[NIMS] Test Alert\r\nBcc: x')).toBe('[NIMS] Test Alert Bcc: x');
    const thaiSubj = encodeMimeHeaderUtf8('🔴 แจ้งเตือน CPU สูง');
    expect(thaiSubj.startsWith('=?UTF-8?B?')).toBe(true);
    expect(thaiSubj.endsWith('?=')).toBe(true);

    const app = createApp();
    const admin = mockSession('admin-email-test', RoleCode.SUPER_ADMIN);
    vi.spyOn(prisma.serverMonitorConfig, 'findUnique').mockResolvedValue({
      id: 'cfg-1',
      key: 'default',
      smtpHost: null,
      smtpFrom: null,
      smtpRecipients: [],
    } as never);

    const res = await request(app)
      .post('/api/server-monitor/config/test-channel')
      .set('Authorization', `Bearer ${admin.rawJwt}`)
      .send({ channel: 'EMAIL' });
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('SMTP Host');
  });

  it('bundles multiple server alerts into a single multi-server digest message', () => {
    const batch = formatBatchedAlertPayload([
      {
        severity: 'CRITICAL',
        hostName: 'WCS-ServerAMW',
        hostIp: '191.20.110.7',
        metricType: 'DISK',
        subject: 'Disk C: critical',
        message: 'Disk C: เหลือ 4.2 GB (3.8%)',
      },
      {
        severity: 'WARNING',
        hostName: 'SQL-ServerAMW',
        hostIp: '191.20.110.4',
        metricType: 'RAM',
        subject: 'RAM high',
        message: 'RAM Usage 88.5% (เกณฑ์ 85%)',
      },
    ]);
    expect(batch.highestSeverity).toBe('CRITICAL');
    expect(batch.hostCount).toBe(2);
    expect(batch.subject).toContain('2 รายการ');
    expect(batch.subject).toContain('2 เครื่อง');
    expect(batch.fullText).toContain('1. 🔴 [CRITICAL] WCS-ServerAMW (191.20.110.7) [DISK]');
    expect(batch.fullText).toContain('2. 🟡 [WARNING] SQL-ServerAMW (191.20.110.4) [RAM]');
    expect(batch.html).toContain('<!DOCTYPE html>');
    expect(batch.html).toContain('WCS-ServerAMW');
    expect(batch.html).toContain('SQL-ServerAMW');
    expect(batch.html).toContain('CRITICAL ALERT');
  });
});
