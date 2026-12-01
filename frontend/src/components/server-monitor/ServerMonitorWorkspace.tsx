'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bell,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  Cpu,
  Download,
  HardDrive,
  Lock,
  MemoryStick,
  Network,
  Pause,
  Play,
  Plus,
  RefreshCw,
  ScrollText,
  Search,
  Send,
  Server,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '@/lib/auth-context';
import { apiFetch, ApiError } from '@/lib/api';
import { formatThaiTimeDate } from '@/lib/dateFormat';
import { SearchableSelect } from '@/components/common/SearchableSelect';

type TabKey = 'hosts' | 'logs' | 'alerts' | 'settings' | 'guide';

interface DiskMetric {
  mount: string;
  totalGb: number;
  usedGb: number;
  freeGb: number;
  freePct: number;
}

interface NicMetric {
  name: string;
  linkUp: boolean;
  speedMbps: number;
  rxMbps: number;
  txMbps: number;
  utilPct: number;
}

interface ServerHostItem {
  id: string;
  deviceId: string;
  siteId: string;
  platform: 'WINDOWS_SERVER' | 'VMWARE_ESXI' | 'WINDOWS_VM' | 'LINUX_VM' | 'PHYSICAL_SERVER';
  pollMethod: 'PUSH_AGENT' | 'SELF_LOCAL' | 'ESXI_API' | 'SNMP';
  hostname: string | null;
  osVersion: string | null;
  tokenPrefix: string;
  alertMuted: boolean;
  isEnabled: boolean;
  pollIntervalSec: number;
  lastCpuPct: number | null;
  lastRamPct: number | null;
  lastRamUsedGb: number | null;
  lastRamTotalGb: number | null;
  lastDiskFreePct: number | null;
  lastDiskFreeGb: number | null;
  lastNetRxMbps: number | null;
  lastNetTxMbps: number | null;
  lastNetUtilPct: number | null;
  healthState: 'HEALTHY' | 'WARNING' | 'CRITICAL' | 'OFFLINE' | 'UNKNOWN';
  lastMetricsJson: { disks?: DiskMetric[]; nics?: NicMetric[] } | null;
  lastReportAt: string | null;
  device: {
    id: string;
    name: string;
    category: string;
    managementIp: string | null;
    site?: { id: string; siteCode: string; siteName: string };
  };
}

interface UnregisteredDevice {
  id: string;
  name: string;
  category: string;
  managementIp: string | null;
  site: { id: string; siteCode: string; siteName: string };
}

interface ServerAlertItem {
  id: string;
  severity: 'WARNING' | 'CRITICAL';
  status: 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED';
  metricType: string;
  title: string;
  message: string;
  currentValue: string | null;
  thresholdValue: string | null;
  channelsSent: string[];
  detectedAt: string;
  host?: { device?: { name: string; managementIp: string | null } };
}

interface ServerNotifLog {
  id: string;
  channel: string;
  severity: string;
  subject: string;
  deliveryStatus: string;
  errorMessage: string | null;
  createdAt: string;
}

interface ServerSamplePoint {
  id: string;
  cpuPct: number;
  ramPct: number;
  minDiskFreePct: number;
  netUtilPct: number;
  collectedAt: string;
}

interface ServerTelemetryLogRow {
  id: string;
  hostId: string;
  cpuPct: number;
  ramPct: number;
  ramUsedGb: number;
  ramTotalGb: number;
  minDiskFreePct: number;
  minDiskFreeGb: number;
  netRxMbps: number;
  netTxMbps: number;
  netUtilPct: number;
  disks: DiskMetric[] | null;
  nics: NicMetric[] | null;
  healthState: ServerHostItem['healthState'];
  collectedAt: string;
  host?: {
    id: string;
    platform: string;
    pollMethod: string;
    hostname: string | null;
    device?: {
      name: string;
      managementIp: string | null;
      site?: { siteCode: string; siteName: string };
    };
  };
}

interface ServerConfigState {
  cpuWarningPct: number;
  cpuWarningDurationMin: number;
  cpuCriticalPct: number;
  cpuCriticalDurationMin: number;
  ramWarningPct: number;
  ramCriticalPct: number;
  diskFreeWarningPct: number;
  diskFreeWarningGb: number;
  diskFreeCriticalPct: number;
  diskFreeCriticalGb: number;
  nicUtilWarningPct: number;
  nicUtilCriticalPct: number;
  alertCooldownHours: number;
  telegramEnabled: boolean;
  telegramChatId: string | null;
  hasTelegramToken: boolean;
  discordEnabled: boolean;
  hasDiscordWebhook: boolean;
  lineEnabled: boolean;
  lineTargetId: string | null;
  hasLineToken: boolean;
  emailEnabled: boolean;
  smtpHost: string | null;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser: string | null;
  hasSmtpPass: boolean;
  smtpFrom: string | null;
  smtpRecipients: string[];
}

function stateBadge(state: string): string {
  const s = state.toUpperCase();
  if (s === 'HEALTHY' || s === 'RESOLVED' || s === 'SENT') {
    return 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30';
  }
  if (s === 'WARNING' || s === 'ACKNOWLEDGED') {
    return 'bg-amber-500/15 text-amber-400 border-amber-500/30';
  }
  if (s === 'CRITICAL' || s === 'OFFLINE' || s === 'OPEN' || s === 'FAILED') {
    return 'bg-rose-500/15 text-rose-400 border-rose-500/30';
  }
  return 'bg-slate-500/15 text-slate-400 border-slate-500/30';
}

function barColorClass(pct: number, warnAt: number, critAt: number, invertFree = false): string {
  if (invertFree) {
    if (pct < critAt) return 'bg-rose-500';
    if (pct < warnAt) return 'bg-amber-500';
    return 'bg-emerald-500';
  }
  if (pct >= critAt) return 'bg-rose-500';
  if (pct >= warnAt) return 'bg-amber-500';
  return 'bg-sky-500';
}

export function ServerMonitorWorkspace() {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<TabKey>('hosts');
  const [selectedSiteId, setSelectedSiteId] = useState('');
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  const [sites, setSites] = useState<Array<{ id: string; siteCode: string; siteName: string }>>([]);
  const [kpis, setKpis] = useState({
    totalHosts: 0,
    healthyCount: 0,
    warningCount: 0,
    criticalCount: 0,
    offlineCount: 0,
    openAlerts: 0,
  });
  const [hosts, setHosts] = useState<ServerHostItem[]>([]);
  const [unregistered, setUnregistered] = useState<UnregisteredDevice[]>([]);
  const [alerts, setAlerts] = useState<ServerAlertItem[]>([]);
  const [notifLogs, setNotifLogs] = useState<ServerNotifLog[]>([]);
  const [config, setConfig] = useState<ServerConfigState | null>(null);

  // Live real-time UI state
  const [liveEnabled, setLiveEnabled] = useState(true);
  const [liveRefreshMs, setLiveRefreshMs] = useState(2000);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [historyLimit, setHistoryLimit] = useState(60);

  // Server Telemetry Logs state
  const [telemetryLogs, setTelemetryLogs] = useState<ServerTelemetryLogRow[]>([]);
  const [logsPagination, setLogsPagination] = useState({ page: 1, pageSize: 50, total: 0, totalPages: 1 });
  const [logsLoading, setLogsLoading] = useState(false);
  const [logHostFilter, setLogHostFilter] = useState('');
  const [logHealthFilter, setLogHealthFilter] = useState('');
  const [logWindowPreset, setLogWindowPreset] = useState<'all' | '15m' | '1h' | '24h' | '7d'>('all');
  const [logPage, setLogPage] = useState(1);
  const [logPageSize, setLogPageSize] = useState(50);

  // Add host form
  const [regDeviceId, setRegDeviceId] = useState('');
  const [regSearchQuery, setRegSearchQuery] = useState('');
  const [regDropdownOpen, setRegDropdownOpen] = useState(false);
  const regPickerRef = useRef<HTMLDivElement | null>(null);
  const [regPlatform, setRegPlatform] = useState<ServerHostItem['platform']>('WINDOWS_SERVER');
  const [regPollMethod, setRegPollMethod] = useState<ServerHostItem['pollMethod']>('PUSH_AGENT');
  const [regIntervalSec, setRegIntervalSec] = useState(60);

  // Host chart modal/panel
  const [selectedHostHistory, setSelectedHostHistory] = useState<{
    hostId: string;
    hostName: string;
    pollIntervalSec: number;
    samples: Array<{ collectedAt: string; time: string; cpu: number; ram: number; net: number }>;
  } | null>(null);

  const refreshInFlightRef = useRef(false);
  const selectedHistoryMetaRef = useRef<{ hostId: string; hostName: string; pollIntervalSec: number } | null>(null);
  const historyLimitRef = useRef(historyLimit);

  useEffect(() => {
    selectedHistoryMetaRef.current = selectedHostHistory
      ? {
          hostId: selectedHostHistory.hostId,
          hostName: selectedHostHistory.hostName,
          pollIntervalSec: selectedHostHistory.pollIntervalSec,
        }
      : null;
  }, [selectedHostHistory]);

  useEffect(() => {
    historyLimitRef.current = historyLimit;
  }, [historyLimit]);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (regPickerRef.current && !regPickerRef.current.contains(e.target as Node)) {
        setRegDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, []);

  // Secret inputs (never returned by backend, only entered when updating)
  const [telegramTokenInput, setTelegramTokenInput] = useState('');
  const [discordWebhookInput, setDiscordWebhookInput] = useState('');
  const [lineTokenInput, setLineTokenInput] = useState('');
  const [smtpPassInput, setSmtpPassInput] = useState('');
  const [smtpRecipientsInput, setSmtpRecipientsInput] = useState('');

  const canAccess =
    user?.roleCode === 'SUPER_ADMIN' ||
    Boolean(
      user?.sitePermissions?.some(
        (p) =>
          p.canViewServerMonitor === true ||
          (p.canViewServerMonitor == null &&
            (user.roleCode === 'SITE_ADMIN' || user.roleCode === 'NETWORK_ENGINEER')),
      ),
    );
  const canEdit =
    user?.roleCode === 'SUPER_ADMIN' ||
    user?.roleCode === 'SITE_ADMIN' ||
    user?.roleCode === 'NETWORK_ENGINEER';
  const canEditConfig = user?.roleCode === 'SUPER_ADMIN' || user?.roleCode === 'SITE_ADMIN';

  const querySuffix = selectedSiteId ? `?siteId=${encodeURIComponent(selectedSiteId)}` : '';

  const mapHistorySamples = useCallback(
    (samples: ServerSamplePoint[]) =>
      samples.map((s) => ({
        collectedAt: s.collectedAt,
        time: formatThaiTimeDate(s.collectedAt).slice(0, 8),
        cpu: Number(s.cpuPct.toFixed(1)),
        ram: Number(s.ramPct.toFixed(1)),
        net: Number(s.netUtilPct.toFixed(1)),
      })),
    [],
  );

  const loadAll = useCallback(
    async (opts?: { silent?: boolean; includeConfig?: boolean }) => {
      if (!canAccess) return;
      const silent = Boolean(opts?.silent);
      const includeConfig = opts?.includeConfig ?? !silent;
      if (silent && refreshInFlightRef.current) return;

      refreshInFlightRef.current = true;
      if (!silent) {
        setLoading(true);
        setErrorMsg(null);
      }

      try {
        const activeChartMeta = selectedHistoryMetaRef.current;
        const [dash, cfgRes, histRes] = await Promise.all([
          apiFetch<{
            sites: Array<{ id: string; siteCode: string; siteName: string }>;
            kpis: typeof kpis;
            hosts: ServerHostItem[];
            unregisteredDevices: UnregisteredDevice[];
            openAlerts: ServerAlertItem[];
            recentNotifs: ServerNotifLog[];
          }>(`/server-monitor/dashboard${querySuffix}`),
          includeConfig
            ? apiFetch<{ config: ServerConfigState }>('/server-monitor/config')
            : Promise.resolve(null),
          activeChartMeta
            ? apiFetch<{ samples: ServerSamplePoint[] }>(
                `/server-monitor/hosts/${activeChartMeta.hostId}/history?limit=${historyLimitRef.current}`,
              ).catch(() => null)
            : Promise.resolve(null),
        ]);

        setSites(dash.sites);
        setKpis(dash.kpis);
        setHosts(dash.hosts);
        setUnregistered(dash.unregisteredDevices);
        setAlerts(dash.openAlerts);
        setNotifLogs(dash.recentNotifs);
        if (cfgRes) {
          setConfig(cfgRes.config);
          setSmtpRecipientsInput((cfgRes.config.smtpRecipients || []).join(', '));
        }
        if (dash.unregisteredDevices.length > 0) {
          setRegDeviceId((prev) => prev || dash.unregisteredDevices[0].id);
        }
        if (activeChartMeta && histRes) {
          const freshHost = dash.hosts.find((x) => x.id === activeChartMeta.hostId);
          setSelectedHostHistory((curr) =>
            curr && curr.hostId === activeChartMeta.hostId
              ? {
                  hostId: activeChartMeta.hostId,
                  hostName: freshHost?.device.name ?? curr.hostName,
                  pollIntervalSec: freshHost?.pollIntervalSec ?? curr.pollIntervalSec,
                  samples: mapHistorySamples(histRes.samples),
                }
              : curr,
          );
        }
        setLastSyncedAt(new Date());
      } catch (err) {
        if (!silent) {
          setErrorMsg(err instanceof ApiError ? err.message : 'ไม่สามารถโหลดข้อมูล Server Monitor ได้');
        }
      } finally {
        refreshInFlightRef.current = false;
        if (!silent) {
          setLoading(false);
        }
      }
    },
    [canAccess, querySuffix, mapHistorySamples],
  );

  const buildLogsQueryString = useCallback(
    (exportCsv = false) => {
      const params = new URLSearchParams();
      if (selectedSiteId) params.set('siteId', selectedSiteId);
      if (logHostFilter) params.set('hostId', logHostFilter);
      if (logHealthFilter) params.set('healthState', logHealthFilter);
      if (logWindowPreset !== 'all') {
        const msMap: Record<string, number> = {
          '15m': 15 * 60 * 1000,
          '1h': 60 * 60 * 1000,
          '24h': 24 * 60 * 60 * 1000,
          '7d': 7 * 24 * 60 * 60 * 1000,
        };
        const delta = msMap[logWindowPreset];
        if (delta) {
          params.set('from', new Date(Date.now() - delta).toISOString());
        }
      }
      if (exportCsv) {
        params.set('export', 'csv');
      } else {
        params.set('page', String(logPage));
        params.set('pageSize', String(logPageSize));
      }
      return params.toString();
    },
    [selectedSiteId, logHostFilter, logHealthFilter, logWindowPreset, logPage, logPageSize],
  );

  const loadTelemetryLogs = useCallback(
    async (silent = false) => {
      if (!canAccess) return;
      if (!silent) setLogsLoading(true);
      try {
        const qs = buildLogsQueryString(false);
        const res = await apiFetch<{
          logs: ServerTelemetryLogRow[];
          pagination: { page: number; pageSize: number; total: number; totalPages: number };
        }>(`/server-monitor/logs?${qs}`);
        setTelemetryLogs(res.logs);
        setLogsPagination(res.pagination);
      } catch (err) {
        if (!silent) {
          setErrorMsg(err instanceof ApiError ? err.message : 'ไม่สามารถโหลด Log สถานะ Server ได้');
        }
      } finally {
        if (!silent) setLogsLoading(false);
      }
    },
    [canAccess, buildLogsQueryString],
  );

  useEffect(() => {
    if (activeTab === 'logs') {
      void loadTelemetryLogs(false);
    }
  }, [activeTab, loadTelemetryLogs]);

  useEffect(() => {
    void loadAll({ silent: false, includeConfig: true });
  }, [loadAll]);

  useEffect(() => {
    if (!canAccess || !liveEnabled) return;
    const runLiveTick = () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      void loadAll({ silent: true, includeConfig: false });
      if (activeTab === 'logs' && logPage === 1) {
        void loadTelemetryLogs(true);
      }
    };
    const timer = window.setInterval(runLiveTick, liveRefreshMs);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        runLiveTick();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [canAccess, liveEnabled, liveRefreshMs, loadAll, activeTab, logPage, loadTelemetryLogs]);

  if (!canAccess) {
    return (
      <div className="p-6 max-w-3xl mx-auto">
        <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-6 flex items-start gap-4">
          <Lock className="w-6 h-6 text-rose-400 shrink-0" />
          <div>
            <h2 className="text-lg font-semibold text-rose-300">ไม่มีสิทธิ์เข้าถึง</h2>
            <p className="text-sm text-[var(--nims-muted)] mt-1">
              คุณยังไม่มีสิทธิ์เข้าถึงหน้า Monitor Server / ESXi / VM (ต้องเปิดสิทธิ์ View Server อย่างน้อย 1 Site ในหน้า Users & RBAC)
            </p>
          </div>
        </div>
      </div>
    );
  }

  async function handleRegisterHost(e: React.FormEvent) {
    e.preventDefault();
    if (!regDeviceId) return;
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      await apiFetch('/server-monitor/hosts', {
        method: 'POST',
        body: JSON.stringify({
          deviceId: regDeviceId,
          platform: regPlatform,
          pollMethod: regPollMethod,
          pollIntervalSec: Number(regIntervalSec),
        }),
      });
      setNoticeMsg('ลงทะเบียนเครื่องสำหรับ Monitor เรียบร้อยแล้ว');
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'ไม่สามารถลงทะเบียนเครื่องได้');
    }
  }

  async function handlePollLocal(hostId: string, hostName: string) {
    setErrorMsg(null);
    try {
      await apiFetch(`/server-monitor/hosts/${hostId}/poll-local`, { method: 'POST' });
      setNoticeMsg(`ดึงค่า CPU / RAM / Disk / Network ล่าสุดจาก ${hostName} เรียบร้อยแล้ว`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'ดึงค่า Telemetry ไม่สำเร็จ');
    }
  }

  async function fetchHostHistory(
    hostId: string,
    hostName: string,
    pollIntervalSec: number,
    limitOverride?: number,
  ) {
    setErrorMsg(null);
    const limit = limitOverride ?? historyLimit;
    try {
      const res = await apiFetch<{ samples: ServerSamplePoint[] }>(
        `/server-monitor/hosts/${hostId}/history?limit=${limit}`,
      );
      setSelectedHostHistory({
        hostId,
        hostName,
        pollIntervalSec,
        samples: mapHistorySamples(res.samples),
      });
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'ไม่สามารถโหลดกราฟย้อนหลังได้');
    }
  }

  async function handleViewHistory(host: ServerHostItem) {
    await fetchHostHistory(host.id, host.device.name, host.pollIntervalSec ?? 60);
  }

  async function handleDownloadScript(
    host: ServerHostItem,
    osType: 'windows' | 'windows-service' | 'linux' | 'esxi',
  ) {
    setErrorMsg(null);
    try {
      const serverUrl = typeof window !== 'undefined' ? window.location.origin : 'https://localhost:3000';
      const res = await apiFetch<{ fileName: string; content: string }>(
        `/server-monitor/hosts/${host.id}/agent-script`,
        {
          method: 'POST',
          body: JSON.stringify({ osType, serverUrl }),
        },
      );
      const blob = new Blob([res.content], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = res.fileName;
      a.click();
      URL.revokeObjectURL(url);
      setNoticeMsg(`ดาวน์โหลดสคริปต์ Agent (${res.fileName}) พร้อม Token ใหม่เรียบร้อยแล้ว`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'ไม่สามารถสร้างสคริปต์ Agent ได้');
    }
  }

  async function handleChangeHostInterval(host: ServerHostItem, seconds: number) {
    setErrorMsg(null);
    try {
      await apiFetch(`/server-monitor/hosts/${host.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ pollIntervalSec: seconds }),
      });
      setNoticeMsg(
        `อัปเดตรอบดึงข้อมูลของ ${host.device.name} เป็นทุก ${seconds >= 60 ? `${seconds / 60} นาที` : `${seconds} วินาที`} (Agent จะรับค่าใหม่ในรอบถัดไปอัตโนมัติ)`,
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'ไม่สามารถเปลี่ยนรอบเวลาได้');
    }
  }

  async function handleToggleMute(host: ServerHostItem) {
    setErrorMsg(null);
    try {
      await apiFetch(`/server-monitor/hosts/${host.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ alertMuted: !host.alertMuted }),
      });
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'ไม่สามารถเปลี่ยนสถานะแจ้งเตือนได้');
    }
  }

  async function handleDeleteHost(host: ServerHostItem) {
    if (!window.confirm(`ยืนยันลบการ Monitor เครื่อง "${host.device.name}"?`)) return;
    setErrorMsg(null);
    try {
      await apiFetch(`/server-monitor/hosts/${host.id}`, { method: 'DELETE' });
      setNoticeMsg(`ลบเครื่อง "${host.device.name}" ออกจาก Server Monitor แล้ว`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'ไม่สามารถลบเครื่องได้');
    }
  }

  async function handleAlertAction(id: string, status: 'ACKNOWLEDGED' | 'RESOLVED') {
    setErrorMsg(null);
    try {
      await apiFetch(`/server-monitor/alerts/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'อัปเดตสถานะไม่สำเร็จ');
    }
  }

  async function handleResolveAll() {
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ resolvedCount: number }>(
        `/server-monitor/alerts/resolve-all${querySuffix}`,
        { method: 'POST' },
      );
      setNoticeMsg(`ปิดเคสแจ้งเตือนทั้งหมดแล้ว (${res.resolvedCount} รายการ)`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'ไม่สามารถปิดเคสทั้งหมดได้');
    }
  }

  async function handleSaveConfig(e: React.FormEvent) {
    e.preventDefault();
    if (!config) return;
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const recipients = smtpRecipientsInput
        .split(/[\r\n,;]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      await apiFetch('/server-monitor/config', {
        method: 'PUT',
        body: JSON.stringify({
          cpuWarningPct: Number(config.cpuWarningPct),
          cpuWarningDurationMin: Number(config.cpuWarningDurationMin),
          cpuCriticalPct: Number(config.cpuCriticalPct),
          cpuCriticalDurationMin: Number(config.cpuCriticalDurationMin),
          ramWarningPct: Number(config.ramWarningPct),
          ramCriticalPct: Number(config.ramCriticalPct),
          diskFreeWarningPct: Number(config.diskFreeWarningPct),
          diskFreeWarningGb: Number(config.diskFreeWarningGb),
          diskFreeCriticalPct: Number(config.diskFreeCriticalPct),
          diskFreeCriticalGb: Number(config.diskFreeCriticalGb),
          nicUtilWarningPct: Number(config.nicUtilWarningPct),
          nicUtilCriticalPct: Number(config.nicUtilCriticalPct),
          alertCooldownHours: Number(config.alertCooldownHours),
          telegramEnabled: config.telegramEnabled,
          telegramChatId: config.telegramChatId || null,
          ...(telegramTokenInput.trim() ? { telegramBotToken: telegramTokenInput.trim() } : {}),
          discordEnabled: config.discordEnabled,
          ...(discordWebhookInput.trim() ? { discordWebhookUrl: discordWebhookInput.trim() } : {}),
          lineEnabled: config.lineEnabled,
          lineTargetId: config.lineTargetId || null,
          ...(lineTokenInput.trim() ? { lineChannelToken: lineTokenInput.trim() } : {}),
          emailEnabled: config.emailEnabled,
          smtpHost: config.smtpHost || null,
          smtpPort: Number(config.smtpPort || 587),
          smtpSecure: Boolean(config.smtpSecure),
          smtpUser: config.smtpUser || null,
          ...(smtpPassInput.trim() ? { smtpPass: smtpPassInput.trim() } : {}),
          smtpFrom: config.smtpFrom || null,
          smtpRecipients: recipients,
        }),
      });
      setTelegramTokenInput('');
      setDiscordWebhookInput('');
      setLineTokenInput('');
      setSmtpPassInput('');
      setNoticeMsg('บันทึกเกณฑ์แจ้งเตือนและช่องทางส่ง (Telegram / Discord / LINE / Email) เรียบร้อยแล้ว');
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'บันทึกการตั้งค่าไม่สำเร็จ');
    }
  }

  async function handleExportLogsCsv() {
    setErrorMsg(null);
    try {
      const qs = buildLogsQueryString(true);
      const res = await fetch(`/api/server-monitor/logs?${qs}`, { credentials: 'include' });
      if (!res.ok) throw new Error(`Export failed (${res.status})`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `nims-server-logs-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Export CSV ไม่สำเร็จ');
    }
  }

  async function handleTestChannel(channel: 'TELEGRAM' | 'DISCORD' | 'LINE' | 'EMAIL') {
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      await apiFetch('/server-monitor/config/test-channel', {
        method: 'POST',
        body: JSON.stringify({ channel }),
      });
      setNoticeMsg(
        channel === 'EMAIL'
          ? 'ส่งอีเมลทดสอบสำเร็จแล้ว! เช็กใน Inbox ได้เลย'
          : `ส่งข้อความทดสอบเข้า ${channel} สำเร็จแล้ว! เช็กในกลุ่มแชทได้เลย`,
      );
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : `ส่งทดสอบ ${channel} ไม่สำเร็จ`);
    }
  }

  return (
    <div className="p-4 sm:p-6 space-y-5 max-w-[1600px] mx-auto">
      {/* Header */}
      <div className="rounded-2xl border border-[var(--nims-border)] bg-gradient-to-br from-indigo-500/10 via-[var(--nims-surface)] to-sky-500/10 p-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-400">
              <Server className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight">
                มอนิเตอร์ Server / ESXi / VM (Resource Monitor)
              </h1>
              <p className="text-xs sm:text-sm text-[var(--nims-muted)]">
                ติดตาม CPU, RAM, Disk Free, Network Adapter (%) พร้อมแจ้งเตือนเข้า Telegram / Discord / LINE / Email (SMTP)
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setLiveEnabled((v) => !v)}
              title={liveEnabled ? 'คลิกเพื่อพักการอัปเดต Real-time ชั่วคราว' : 'คลิกเพื่อเปิดอัปเดต Real-time'}
              className={`h-9 px-3 rounded-xl border text-xs sm:text-sm font-medium inline-flex items-center gap-2 transition-colors ${
                liveEnabled
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                  : 'border-[var(--nims-border)] bg-[var(--nims-surface)] text-[var(--nims-muted)] hover:text-white'
              }`}
            >
              {liveEnabled ? (
                <>
                  <span className="relative flex h-2 w-2">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-400" />
                  </span>
                  <span>Real-time LIVE</span>
                  <Pause className="w-3.5 h-3.5 opacity-80" />
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5 text-sky-400" />
                  <span>Real-time พักไว้</span>
                </>
              )}
            </button>

            <SearchableSelect
              value={String(liveRefreshMs)}
              onChange={(next) => setLiveRefreshMs(Number(next))}
              clearable={false}
              showSearchIcon={false}
              headerTitle="ความถี่อัปเดตหน้าจอ"
              title="ความถี่ในการอัปเดตหน้าจอและกราฟ"
              className="min-w-[175px]"
              inputClassName="h-9 text-xs sm:text-sm"
              options={[
                { value: '2000', label: 'หน้าจอรีเฟรชทุก 2 วินาที' },
                { value: '3000', label: 'หน้าจอรีเฟรชทุก 3 วินาที' },
                { value: '5000', label: 'หน้าจอรีเฟรชทุก 5 วินาที' },
                { value: '10000', label: 'หน้าจอรีเฟรชทุก 10 วินาที' },
              ]}
            />

            {lastSyncedAt && (
              <span className="text-[11px] text-[var(--nims-muted)] font-mono px-2">
                ซิงค์ล่าสุด {formatThaiTimeDate(lastSyncedAt).slice(0, 8)}
              </span>
            )}

            <SearchableSelect
              value={selectedSiteId}
              onChange={setSelectedSiteId}
              clearValue=""
              headerTitle="เลือก Site"
              placeholder="ทุก Site ที่มีสิทธิ์"
              className="min-w-[210px]"
              inputClassName="h-9 text-sm"
              options={[
                { value: '', label: 'ทุก Site ที่มีสิทธิ์' },
                ...sites.map((s) => ({
                  value: s.id,
                  badge: s.siteCode,
                  label: s.siteName,
                  searchText: `${s.siteCode} ${s.siteName}`,
                })),
              ]}
            />

            <button
              type="button"
              onClick={() => void loadAll({ silent: false, includeConfig: true })}
              className="h-9 px-3 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-surface)] hover:bg-white/5 text-sm inline-flex items-center gap-1.5"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              รีเฟรช
            </button>
          </div>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-1.5 rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] p-1.5">
        {[
          { key: 'hosts' as TabKey, label: 'สถานะ Server / ESXi / VM', icon: Cpu },
          { key: 'logs' as TabKey, label: 'Log สถานะ Server (CPU/RAM/Disk/NIC)', icon: ScrollText },
          { key: 'alerts' as TabKey, label: 'การแจ้งเตือน & ประวัติส่ง', icon: Bell },
          { key: 'settings' as TabKey, label: 'เกณฑ์เตือน & Telegram / Discord / LINE / Email', icon: Settings },
          { key: 'guide' as TabKey, label: 'วิธีติดตั้ง Agent & สร้าง Bot ฟรี', icon: BookOpen },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`px-3 py-2 rounded-xl text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 transition-all ${
                active
                  ? 'bg-sky-500/20 text-sky-400 border border-sky-500/40'
                  : 'text-[var(--nims-muted)] hover:text-[var(--nims-text)] hover:bg-white/5 border border-transparent'
              }`}
            >
              <Icon className="w-4 h-4" />
              {tab.label}
              {tab.key === 'alerts' && kpis.openAlerts > 0 && (
                <span className="ml-1 px-1.5 rounded-full text-[10px] bg-rose-500 text-white font-bold">
                  {kpis.openAlerts}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}
      {noticeMsg && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{noticeMsg}</span>
        </div>
      )}

      {/* TAB 1: HOSTS */}
      {activeTab === 'hosts' && (
        <div className="space-y-5">
          {/* KPIs */}
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <div className="rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] p-4">
              <div className="text-xs text-[var(--nims-muted)]">เครื่องที่ Monitor</div>
              <div className="text-2xl font-bold mt-1">{kpis.totalHosts}</div>
            </div>
            <div className="rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] p-4">
              <div className="text-xs text-[var(--nims-muted)]">ปกติ (Healthy)</div>
              <div className="text-2xl font-bold text-emerald-400 mt-1">{kpis.healthyCount}</div>
            </div>
            <div className="rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] p-4">
              <div className="text-xs text-[var(--nims-muted)]">Warning (เหลือง)</div>
              <div className="text-2xl font-bold text-amber-400 mt-1">{kpis.warningCount}</div>
            </div>
            <div className="rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] p-4">
              <div className="text-xs text-[var(--nims-muted)]">Critical (แดง)</div>
              <div className="text-2xl font-bold text-rose-400 mt-1">{kpis.criticalCount}</div>
            </div>
            <div className="rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] p-4">
              <div className="text-xs text-[var(--nims-muted)]">Offline / Alerts</div>
              <div className="text-2xl font-bold text-slate-300 mt-1">
                {kpis.offlineCount} / <span className="text-rose-400">{kpis.openAlerts}</span>
              </div>
            </div>
          </div>

          {/* Register Form */}
          {canEdit && (() => {
            const formatDeviceOption = (d: UnregisteredDevice) =>
              `[${d.site.siteCode}] ${d.name} (${d.category} • ${d.managementIp || 'No IP'})`;
            const selectedRegDevice = unregistered.find((d) => d.id === regDeviceId) ?? null;
            const q = regSearchQuery.trim().toLowerCase();
            const filteredUnregistered = q
              ? unregistered.filter((d) =>
                  `${d.site.siteCode} ${d.site.siteName} ${d.name} ${d.category} ${d.managementIp || ''}`
                    .toLowerCase()
                    .includes(q),
                )
              : unregistered;

            return (
              <form
                onSubmit={handleRegisterHost}
                className="rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] p-5 space-y-3"
              >
                <div className="flex items-center gap-2 text-sm font-semibold">
                  <Plus className="w-4 h-4 text-sky-400" />
                  เพิ่มเครื่อง Server / ESXi / VM จากคลังอุปกรณ์ NIMS
                </div>
                <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
                  <div ref={regPickerRef} className="relative md:col-span-2">
                    <div className="relative flex items-center">
                      <Search className="w-3.5 h-3.5 text-[var(--nims-muted)] absolute left-3 pointer-events-none" />
                      <input
                        type="text"
                        value={
                          regDropdownOpen
                            ? regSearchQuery
                            : selectedRegDevice
                              ? formatDeviceOption(selectedRegDevice)
                              : regSearchQuery
                        }
                        onFocus={() => {
                          setRegDropdownOpen(true);
                          setRegSearchQuery('');
                        }}
                        onChange={(e) => {
                          setRegSearchQuery(e.target.value);
                          if (!regDropdownOpen) setRegDropdownOpen(true);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') setRegDropdownOpen(false);
                        }}
                        placeholder="-- พิมพ์ค้นหาชื่อ / IP / Site หรือคลิกเลือกเครื่อง --"
                        className="h-9 w-full rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] pl-8 pr-14 text-sm focus:outline-none focus:ring-1 focus:ring-sky-500"
                      />
                      <div className="absolute right-1.5 flex items-center gap-0.5">
                        {(regSearchQuery || regDeviceId) && (
                          <button
                            type="button"
                            onClick={() => {
                              setRegDeviceId('');
                              setRegSearchQuery('');
                              setRegDropdownOpen(true);
                            }}
                            title="ล้างการเลือก"
                            className="p-1 rounded hover:bg-white/10 text-[var(--nims-muted)] hover:text-[var(--nims-text)]"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            if (!regDropdownOpen) setRegSearchQuery('');
                            setRegDropdownOpen((v) => !v);
                          }}
                          title="เปิด/ปิดรายการ"
                          className="p-1 rounded hover:bg-white/10 text-[var(--nims-muted)] hover:text-[var(--nims-text)]"
                        >
                          <ChevronDown className={`w-4 h-4 transition-transform ${regDropdownOpen ? 'rotate-180' : ''}`} />
                        </button>
                      </div>
                    </div>

                    {regDropdownOpen && (
                      <div className="absolute z-30 mt-1 w-full rounded-xl border border-[var(--nims-border)] bg-[var(--nims-surface)] shadow-xl overflow-hidden">
                        <div className="px-3 py-1.5 text-[11px] text-[var(--nims-muted)] border-b border-[var(--nims-border)] bg-[var(--nims-bg)]/50 flex justify-between">
                          <span>เลือกเครื่องที่ยังไม่ได้ Monitor</span>
                          <span>พบ {filteredUnregistered.length} / {unregistered.length}</span>
                        </div>
                        <div className="max-h-64 overflow-y-auto divide-y divide-[var(--nims-border)]/40">
                          {filteredUnregistered.length === 0 ? (
                            <div className="px-3 py-4 text-xs text-center text-[var(--nims-muted)]">
                              ไม่พบเครื่องที่ตรงกับคำค้นหา
                            </div>
                          ) : (
                            filteredUnregistered.map((d) => {
                              const active = d.id === regDeviceId;
                              return (
                                <button
                                  key={d.id}
                                  type="button"
                                  onClick={() => {
                                    setRegDeviceId(d.id);
                                    setRegSearchQuery('');
                                    setRegDropdownOpen(false);
                                    if (d.category === 'ESXI') setRegPlatform('VMWARE_ESXI');
                                  }}
                                  className={`w-full text-left px-3 py-2 text-xs sm:text-sm hover:bg-sky-500/10 flex items-center justify-between gap-2 ${
                                    active ? 'bg-sky-500/15 text-sky-400 font-medium' : ''
                                  }`}
                                >
                                  <span className="truncate">
                                    <span className="font-mono text-xs text-sky-400">[{d.site.siteCode}]</span>{' '}
                                    {d.name}
                                  </span>
                                  <span className="text-[11px] font-mono text-[var(--nims-muted)] shrink-0">
                                    {d.category} • {d.managementIp || 'No IP'}
                                  </span>
                                </button>
                              );
                            })
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                <SearchableSelect
                  value={regPlatform}
                  onChange={(next) => setRegPlatform(next as ServerHostItem['platform'])}
                  clearable={false}
                  showSearchIcon={false}
                  headerTitle="Platform"
                  options={[
                    { value: 'WINDOWS_SERVER', label: 'Windows Server' },
                    { value: 'VMWARE_ESXI', label: 'VMware ESXi Host' },
                    { value: 'WINDOWS_VM', label: 'Windows VM' },
                    { value: 'LINUX_VM', label: 'Linux VM' },
                    { value: 'PHYSICAL_SERVER', label: 'Physical Server' },
                  ]}
                />
                <SearchableSelect
                  value={regPollMethod}
                  onChange={(next) => setRegPollMethod(next as ServerHostItem['pollMethod'])}
                  clearable={false}
                  showSearchIcon={false}
                  headerTitle="วิธีส่งข้อมูล"
                  options={[
                    { value: 'PUSH_AGENT', label: 'Remote Agent' },
                    { value: 'SELF_LOCAL', label: 'เครื่อง NIMS เอง (Local)' },
                  ]}
                />
                <div className="flex gap-2">
                  <SearchableSelect
                    value={String(regIntervalSec)}
                    onChange={(next) => setRegIntervalSec(Number(next))}
                    clearable={false}
                    showSearchIcon={false}
                    headerTitle="รอบการดึงข้อมูล"
                    className="flex-1"
                    options={[
                      { value: '2', label: 'ทุก 2 วินาที (Real-time)' },
                      { value: '3', label: 'ทุก 3 วินาที' },
                      { value: '5', label: 'ทุก 5 วินาที' },
                      { value: '10', label: 'ทุก 10 วินาที' },
                      { value: '15', label: 'ทุก 15 วินาที' },
                      { value: '30', label: 'ทุก 30 วินาที' },
                      { value: '60', label: 'ทุก 1 นาที' },
                      { value: '300', label: 'ทุก 5 นาที' },
                      { value: '900', label: 'ทุก 15 นาที' },
                    ]}
                  />
                  <button
                    type="submit"
                    disabled={!regDeviceId}
                    className="h-9 px-4 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white text-sm font-medium shrink-0"
                  >
                    เพิ่มเครื่อง
                  </button>
                  </div>
                </div>
              </form>
            );
          })()}

          {/* Real-time History Chart */}
          {selectedHostHistory && (() => {
            const latestPoint =
              selectedHostHistory.samples.length > 0
                ? selectedHostHistory.samples[selectedHostHistory.samples.length - 1]
                : null;
            return (
              <div className="rounded-2xl border border-sky-500/40 bg-[var(--nims-surface)] p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h3 className="text-sm font-semibold text-sky-400">
                      กราฟ Real-time: {selectedHostHistory.hostName}
                    </h3>
                    {liveEnabled ? (
                      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                        <span className="relative flex h-1.5 w-1.5">
                          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                          <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-emerald-400" />
                        </span>
                        LIVE
                      </span>
                    ) : (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                        PAUSED
                      </span>
                    )}
                    {latestPoint && (
                      <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                        <span className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30">
                          CPU {latestPoint.cpu.toFixed(1)}%
                        </span>
                        <span className="px-2 py-0.5 rounded bg-purple-500/15 text-purple-300 border border-purple-500/30">
                          RAM {latestPoint.ram.toFixed(1)}%
                        </span>
                        <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                          NIC {latestPoint.net.toFixed(1)}%
                        </span>
                        <span className="text-[var(--nims-muted)]">({latestPoint.time})</span>
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <SearchableSelect
                      value={String(historyLimit)}
                      onChange={(next) => {
                        const nextLimit = Number(next);
                        setHistoryLimit(nextLimit);
                        void fetchHostHistory(
                          selectedHostHistory.hostId,
                          selectedHostHistory.hostName,
                          selectedHostHistory.pollIntervalSec,
                          nextLimit,
                        );
                      }}
                      clearable={false}
                      showSearchIcon={false}
                      headerTitle="จำนวนจุดบนกราฟ"
                      className="min-w-[125px]"
                      inputClassName="!h-8 !rounded-lg !text-xs"
                      options={[
                        { value: '30', label: '30 จุดล่าสุด' },
                        { value: '60', label: '60 จุดล่าสุด' },
                        { value: '120', label: '120 จุดล่าสุด' },
                        { value: '240', label: '240 จุดล่าสุด' },
                      ]}
                    />
                    <button
                      type="button"
                      onClick={() => setSelectedHostHistory(null)}
                      className="text-xs px-2.5 py-1 rounded-lg border border-[var(--nims-border)] text-[var(--nims-muted)] hover:text-white"
                    >
                      ปิดกราฟ
                    </button>
                  </div>
                </div>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={selectedHostHistory.samples}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" />
                      <XAxis dataKey="time" tick={{ fontSize: 11 }} minTickGap={16} />
                      <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} unit="%" />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#0f172a',
                          borderColor: 'rgba(148,163,184,0.2)',
                          borderRadius: '10px',
                          color: '#f8fafc',
                        }}
                      />
                      <Legend />
                      <Area
                        type="monotone"
                        dataKey="cpu"
                        name="CPU %"
                        stroke="#38bdf8"
                        fill="#38bdf8"
                        fillOpacity={0.18}
                        isAnimationActive={false}
                      />
                      <Area
                        type="monotone"
                        dataKey="ram"
                        name="RAM %"
                        stroke="#a855f7"
                        fill="#a855f7"
                        fillOpacity={0.15}
                        isAnimationActive={false}
                      />
                      <Area
                        type="monotone"
                        dataKey="net"
                        name="NIC %"
                        stroke="#10b981"
                        fill="#10b981"
                        fillOpacity={0.15}
                        isAnimationActive={false}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>
            );
          })()}

          {/* Host Cards */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {hosts.map((h) => {
              const cpu = h.lastCpuPct ?? 0;
              const ram = h.lastRamPct ?? 0;
              const disks = h.lastMetricsJson?.disks || [];
              const nics = h.lastMetricsJson?.nics || [];

              return (
                <div
                  key={h.id}
                  className="rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] p-5 space-y-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-base">{h.device.name}</span>
                        <span className="text-[11px] px-2 py-0.5 rounded bg-white/5 border border-[var(--nims-border)]">
                          {h.platform}
                        </span>
                      </div>
                      <div className="text-xs text-[var(--nims-muted)] mt-0.5 font-mono">
                        {h.device.site?.siteCode} • {h.device.managementIp || '-'} •{' '}
                        {h.osVersion || h.hostname || h.pollMethod}
                      </div>
                    </div>
                    <span className={`text-xs px-2.5 py-1 rounded-lg border font-semibold ${stateBadge(h.healthState)}`}>
                      {h.healthState}
                    </span>
                  </div>

                  {/* CPU & RAM */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="rounded-xl bg-[var(--nims-bg)]/60 border border-[var(--nims-border)] p-3 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="inline-flex items-center gap-1.5 text-[var(--nims-muted)]">
                          <Cpu className="w-3.5 h-3.5 text-sky-400" />
                          CPU Utilization
                        </span>
                        <span className="font-bold text-sm">{cpu.toFixed(1)}%</span>
                      </div>
                      <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                        <div
                          className={`h-full transition-all duration-300 ${barColorClass(cpu, config?.cpuWarningPct ?? 80, config?.cpuCriticalPct ?? 95)}`}
                          style={{ width: `${Math.min(100, cpu)}%` }}
                        />
                      </div>
                    </div>

                    <div className="rounded-xl bg-[var(--nims-bg)]/60 border border-[var(--nims-border)] p-3 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="inline-flex items-center gap-1.5 text-[var(--nims-muted)]">
                          <MemoryStick className="w-3.5 h-3.5 text-purple-400" />
                          RAM Usage
                        </span>
                        <span className="font-bold text-sm">
                          {ram.toFixed(1)}%{' '}
                          <span className="text-[11px] font-normal text-[var(--nims-muted)]">
                            ({h.lastRamUsedGb?.toFixed(1) ?? 0}/{h.lastRamTotalGb?.toFixed(1) ?? 0} GB)
                          </span>
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                        <div
                          className={`h-full transition-all duration-300 ${barColorClass(ram, config?.ramWarningPct ?? 85, config?.ramCriticalPct ?? 95)}`}
                          style={{ width: `${Math.min(100, ram)}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Disks */}
                  <div className="space-y-1.5 text-xs">
                    <div className="flex items-center gap-1.5 text-[var(--nims-muted)] font-medium">
                      <HardDrive className="w-3.5 h-3.5 text-amber-400" />
                      Disk Drives / Datastores
                    </div>
                    {disks.length === 0 ? (
                      <div className="text-[var(--nims-muted)]">ยังไม่มีข้อมูล Disk</div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {disks.map((d) => {
                          const usedPct = Math.max(0, 100 - d.freePct);
                          return (
                            <div key={d.mount} className="rounded-lg border border-[var(--nims-border)] bg-[var(--nims-bg)]/40 p-2.5">
                              <div className="flex justify-between mb-1">
                                <span className="font-mono font-semibold">{d.mount}</span>
                                <span>
                                  ว่าง {d.freeGb.toFixed(1)} GB ({d.freePct.toFixed(1)}%)
                                </span>
                              </div>
                              <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                                <div
                                  className={`h-full ${barColorClass(
                                    d.freePct,
                                    config?.diskFreeWarningPct ?? 15,
                                    config?.diskFreeCriticalPct ?? 5,
                                    true,
                                  )}`}
                                  style={{ width: `${Math.min(100, usedPct)}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Network Adapters */}
                  <div className="space-y-1.5 text-xs">
                    <div className="flex items-center gap-1.5 text-[var(--nims-muted)] font-medium">
                      <Network className="w-3.5 h-3.5 text-emerald-400" />
                      Network Adapters
                    </div>
                    {nics.length === 0 ? (
                      <div className="text-[var(--nims-muted)]">ยังไม่มีข้อมูล Network Adapter</div>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {nics.map((n) => (
                          <div
                            key={n.name}
                            className="rounded-lg border border-[var(--nims-border)] bg-[var(--nims-bg)]/40 px-2.5 py-1.5 font-mono text-[11px]"
                          >
                            <span className={n.linkUp ? 'text-emerald-400' : 'text-rose-400'}>
                              ● {n.name}
                            </span>{' '}
                            ({n.speedMbps} Mbps) • ↓{n.rxMbps.toFixed(1)} ↑{n.txMbps.toFixed(1)} Mbps ({n.utilPct.toFixed(1)}%)
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="pt-2 border-t border-[var(--nims-border)] flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2 text-[var(--nims-muted)]">
                      {liveEnabled && h.lastReportAt && h.healthState !== 'OFFLINE' && (
                        <span className="relative flex h-2 w-2" title="กำลังติดตามแบบ Real-time">
                          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                          <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-400" />
                        </span>
                      )}
                      <span>อัปเดตล่าสุด: {formatThaiTimeDate(h.lastReportAt)}</span>
                      <span>•</span>
                      {canEdit ? (
                        <SearchableSelect
                          value={String(h.pollIntervalSec ?? 60)}
                          onChange={(next) => void handleChangeHostInterval(h, Number(next))}
                          clearable={false}
                          showSearchIcon={false}
                          headerTitle="ปรับความถี่การดึงข้อมูล"
                          title="ปรับความถี่การดึงข้อมูล"
                          className="min-w-[165px]"
                          inputClassName="!h-7 !rounded-lg !text-xs !text-sky-400 font-medium"
                          options={[
                            { value: '2', label: 'ดึงทุก 2 วินาที (Real-time)' },
                            { value: '3', label: 'ดึงทุก 3 วินาที' },
                            { value: '5', label: 'ดึงทุก 5 วินาที' },
                            { value: '10', label: 'ดึงทุก 10 วินาที' },
                            { value: '15', label: 'ดึงทุก 15 วินาที' },
                            { value: '30', label: 'ดึงทุก 30 วินาที' },
                            { value: '60', label: 'ดึงทุก 1 นาที' },
                            { value: '180', label: 'ดึงทุก 3 นาที' },
                            { value: '300', label: 'ดึงทุก 5 นาที' },
                            { value: '900', label: 'ดึงทุก 15 นาที' },
                            { value: '1800', label: 'ดึงทุก 30 นาที' },
                          ]}
                        />
                      ) : (
                        <span className="text-sky-400">
                          ดึงทุก {(h.pollIntervalSec ?? 60) >= 60 ? `${(h.pollIntervalSec ?? 60) / 60} นาที` : `${h.pollIntervalSec ?? 60} วินาที`}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleViewHistory(h)}
                        className="px-2.5 py-1 rounded-lg border border-sky-500/30 bg-sky-500/10 text-sky-400 hover:bg-sky-500/20 inline-flex items-center gap-1"
                      >
                        <Activity className="w-3.5 h-3.5" /> กราฟ
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setLogHostFilter(h.id);
                          setLogPage(1);
                          setActiveTab('logs');
                        }}
                        className="px-2.5 py-1 rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20 inline-flex items-center gap-1"
                      >
                        <ScrollText className="w-3.5 h-3.5" /> ดู Log
                      </button>
                      {canEdit && h.pollMethod === 'SELF_LOCAL' && (
                        <button
                          type="button"
                          onClick={() => void handlePollLocal(h.id, h.device.name)}
                          className="px-2.5 py-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20"
                        >
                          ดึงค่าเดี๋ยวนี้
                        </button>
                      )}
                      {canEdit && h.pollMethod !== 'SELF_LOCAL' && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              void handleDownloadScript(
                                h,
                                h.platform === 'VMWARE_ESXI'
                                  ? 'esxi'
                                  : h.platform === 'LINUX_VM'
                                    ? 'linux'
                                    : 'windows',
                              )
                            }
                            className="px-2.5 py-1 rounded-lg border border-indigo-500/30 bg-indigo-500/10 text-indigo-400 hover:bg-indigo-500/20 inline-flex items-center gap-1"
                          >
                            <Download className="w-3.5 h-3.5" /> โหลด Script
                          </button>
                          {h.platform !== 'VMWARE_ESXI' && h.platform !== 'LINUX_VM' && (
                            <button
                              type="button"
                              onClick={() => void handleDownloadScript(h, 'windows-service')}
                              className="px-2.5 py-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20 inline-flex items-center gap-1"
                            >
                              <Download className="w-3.5 h-3.5" /> ติดตั้ง Service พื้นหลัง (.bat)
                            </button>
                          )}
                        </>
                      )}
                      {canEdit && (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleToggleMute(h)}
                            className="px-2.5 py-1 rounded-lg border border-[var(--nims-border)] hover:bg-white/5"
                          >
                            {h.alertMuted ? 'เปิดเตือน' : 'ปิดเตือน'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteHost(h)}
                            className="px-2 py-1 rounded-lg border border-rose-500/30 text-rose-400 hover:bg-rose-500/10"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}

            {hosts.length === 0 && (
              <div className="col-span-full rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] p-8 text-center text-xs text-[var(--nims-muted)]">
                ยังไม่มีเครื่องในระบบ Monitor — เลือกเครื่องประเภท SERVER / ESXI / VM จากช่องด้านบนเพื่อเริ่มใช้งาน
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 1.5: TELEMETRY LOGS */}
      {activeTab === 'logs' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <SearchableSelect
                value={logHostFilter}
                onChange={(next) => {
                  setLogHostFilter(next);
                  setLogPage(1);
                }}
                clearValue=""
                headerTitle="เลือกเครื่อง Server / ESXi / VM"
                placeholder="ทุกเครื่อง Server / ESXi / VM"
                className="min-w-[230px]"
                inputClassName="h-9 text-xs sm:text-sm"
                options={[
                  { value: '', label: 'ทุกเครื่อง Server / ESXi / VM' },
                  ...hosts.map((h) => ({
                    value: h.id,
                    label: h.device.name,
                    meta: h.device.managementIp || '-',
                    searchText: `${h.device.name} ${h.device.managementIp || ''}`,
                  })),
                ]}
              />

              <SearchableSelect
                value={logHealthFilter}
                onChange={(next) => {
                  setLogHealthFilter(next);
                  setLogPage(1);
                }}
                clearValue=""
                headerTitle="สถานะ"
                placeholder="ทุกสถานะ"
                className="min-w-[155px]"
                inputClassName="h-9 text-xs sm:text-sm"
                options={[
                  { value: '', label: 'ทุกสถานะ' },
                  { value: 'HEALTHY', label: 'HEALTHY (ปกติ)' },
                  { value: 'WARNING', label: 'WARNING (เหลือง)' },
                  { value: 'CRITICAL', label: 'CRITICAL (แดง)' },
                ]}
              />

              <SearchableSelect
                value={logWindowPreset}
                onChange={(next) => {
                  setLogWindowPreset(next as 'all' | '15m' | '1h' | '24h' | '7d');
                  setLogPage(1);
                }}
                clearable={false}
                showSearchIcon={false}
                headerTitle="ช่วงเวลา"
                className="min-w-[215px]"
                inputClassName="h-9 text-xs sm:text-sm"
                options={[
                  { value: 'all', label: 'ข้อมูลย้อนหลังทั้งหมด (สูงสุด 7 วัน)' },
                  { value: '15m', label: '15 นาทีล่าสุด' },
                  { value: '1h', label: '1 ชั่วโมงล่าสุด' },
                  { value: '24h', label: '24 ชั่วโมงล่าสุด' },
                  { value: '7d', label: '7 วันล่าสุด' },
                ]}
              />

              <SearchableSelect
                value={String(logPageSize)}
                onChange={(next) => {
                  setLogPageSize(Number(next));
                  setLogPage(1);
                }}
                clearable={false}
                showSearchIcon={false}
                headerTitle="จำนวนแถว/หน้า"
                className="min-w-[125px]"
                inputClassName="h-9 text-xs sm:text-sm"
                options={[
                  { value: '25', label: '25 แถว/หน้า' },
                  { value: '50', label: '50 แถว/หน้า' },
                  { value: '100', label: '100 แถว/หน้า' },
                  { value: '200', label: '200 แถว/หน้า' },
                ]}
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void loadTelemetryLogs(false)}
                className="h-9 px-3 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] hover:bg-white/5 text-xs sm:text-sm inline-flex items-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${logsLoading ? 'animate-spin' : ''}`} />
                โหลด Log ใหม่
              </button>
              <button
                type="button"
                onClick={() => void handleExportLogsCsv()}
                className="h-9 px-3 rounded-xl border border-emerald-500/30 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25 text-xs sm:text-sm inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                Export CSV
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] overflow-x-auto">
            <div className="p-4 border-b border-[var(--nims-border)] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <span>ประวัติค่าทรัพยากรเครื่อง (CPU / RAM / Disk / Network)</span>
                {liveEnabled && logPage === 1 && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                    LIVE
                  </span>
                )}
              </div>
              <span className="text-xs text-[var(--nims-muted)]">
                ทั้งหมด {logsPagination.total.toLocaleString()} รายการ • เก็บย้อนหลัง 7 วัน
              </span>
            </div>

            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--nims-border)] text-[var(--nims-muted)] bg-[var(--nims-bg)]/40">
                <tr>
                  <th className="p-3 whitespace-nowrap">เวลา (พ.ศ.)</th>
                  <th className="p-3 whitespace-nowrap">เครื่อง / IP</th>
                  <th className="p-3 whitespace-nowrap">สถานะ</th>
                  <th className="p-3 whitespace-nowrap">CPU</th>
                  <th className="p-3 whitespace-nowrap">RAM</th>
                  <th className="p-3">Disk Free (ทุกไดรฟ์)</th>
                  <th className="p-3">Network Adapters</th>
                </tr>
              </thead>
              <tbody>
                {telemetryLogs.map((row) => {
                  const disks = Array.isArray(row.disks) ? row.disks : [];
                  const nics = Array.isArray(row.nics) ? row.nics : [];
                  return (
                    <tr key={row.id} className="border-b border-[var(--nims-border)]/50 hover:bg-white/[0.02] align-top">
                      <td className="p-3 font-mono whitespace-nowrap">{formatThaiTimeDate(row.collectedAt)}</td>
                      <td className="p-3 whitespace-nowrap">
                        <div className="font-semibold text-[var(--nims-text)]">
                          {row.host?.device?.name || row.host?.hostname || '-'}
                        </div>
                        <div className="text-[11px] font-mono text-[var(--nims-muted)]">
                          {row.host?.device?.site?.siteCode ? `${row.host.device.site.siteCode} • ` : ''}
                          {row.host?.device?.managementIp || '-'}
                        </div>
                      </td>
                      <td className="p-3 whitespace-nowrap">
                        <span className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${stateBadge(row.healthState)}`}>
                          {row.healthState}
                        </span>
                      </td>
                      <td className="p-3 font-mono whitespace-nowrap font-semibold text-sky-400">
                        {row.cpuPct.toFixed(1)}%
                      </td>
                      <td className="p-3 font-mono whitespace-nowrap">
                        <span className="font-semibold text-purple-400">{row.ramPct.toFixed(1)}%</span>{' '}
                        <span className="text-[11px] text-[var(--nims-muted)]">
                          ({row.ramUsedGb.toFixed(1)}/{row.ramTotalGb.toFixed(1)} GB)
                        </span>
                      </td>
                      <td className="p-3 font-mono text-[11px] min-w-[200px]">
                        {disks.length === 0 ? (
                          <span className="text-[var(--nims-muted)]">
                            ต่ำสุด {row.minDiskFreeGb.toFixed(1)} GB ({row.minDiskFreePct.toFixed(1)}%)
                          </span>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {disks.map((d) => (
                              <span
                                key={d.mount}
                                className="px-1.5 py-0.5 rounded bg-[var(--nims-bg)] border border-[var(--nims-border)]"
                              >
                                <b className="text-amber-400">{d.mount}</b> {d.freeGb.toFixed(1)}GB ({d.freePct.toFixed(1)}%)
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="p-3 font-mono text-[11px] min-w-[220px]">
                        {nics.length === 0 ? (
                          <span>
                            ↓{row.netRxMbps.toFixed(1)} ↑{row.netTxMbps.toFixed(1)} Mbps ({row.netUtilPct.toFixed(1)}%)
                          </span>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {nics.map((n) => (
                              <span
                                key={n.name}
                                className="px-1.5 py-0.5 rounded bg-[var(--nims-bg)] border border-[var(--nims-border)]"
                              >
                                <span className={n.linkUp ? 'text-emerald-400' : 'text-rose-400'}>●</span> {n.name} ↓{n.rxMbps.toFixed(1)} ↑{n.txMbps.toFixed(1)} Mbps ({n.utilPct.toFixed(1)}%)
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {telemetryLogs.length === 0 && (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-xs text-[var(--nims-muted)]">
                      {logsLoading ? 'กำลังโหลดข้อมูล Log...' : 'ยังไม่มี Log ในช่วงเวลา/เงื่อนไขที่เลือก'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>

            {logsPagination.totalPages > 1 && (
              <div className="p-3 border-t border-[var(--nims-border)] flex items-center justify-between text-xs">
                <span className="text-[var(--nims-muted)]">
                  หน้า {logsPagination.page} / {logsPagination.totalPages}
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={logPage <= 1}
                    onClick={() => setLogPage((p) => Math.max(1, p - 1))}
                    className="px-3 py-1 rounded-lg border border-[var(--nims-border)] disabled:opacity-40 hover:bg-white/5"
                  >
                    ก่อนหน้า
                  </button>
                  <button
                    type="button"
                    disabled={logPage >= logsPagination.totalPages}
                    onClick={() => setLogPage((p) => Math.min(logsPagination.totalPages, p + 1))}
                    className="px-3 py-1 rounded-lg border border-[var(--nims-border)] disabled:opacity-40 hover:bg-white/5"
                  >
                    ถัดไป
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: ALERTS & DELIVERY LOG */}
      {activeTab === 'alerts' && (
        <div className="space-y-5">
          <div className="rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] overflow-x-auto">
            <div className="p-4 border-b border-[var(--nims-border)] flex items-center justify-between">
              <span className="text-sm font-semibold">รายการแจ้งเตือนที่เปิดอยู่</span>
              {canEdit && alerts.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleResolveAll()}
                  className="text-xs px-3 py-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                >
                  ปิดเคสทั้งหมด
                </button>
              )}
            </div>
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="border-b border-[var(--nims-border)] text-[var(--nims-muted)]">
                <tr>
                  <th className="p-3.5">เวลาที่ตรวจพบ</th>
                  <th className="p-3.5">ระดับ</th>
                  <th className="p-3.5">เครื่อง / หัวข้อ</th>
                  <th className="p-3.5">ค่าจริง / เกณฑ์</th>
                  <th className="p-3.5">ช่องทางที่ส่ง</th>
                  <th className="p-3.5">จัดการ</th>
                </tr>
              </thead>
              <tbody>
                {alerts.map((a) => (
                  <tr key={a.id} className="border-b border-[var(--nims-border)]/60">
                    <td className="p-3.5 text-xs">{formatThaiTimeDate(a.detectedAt)}</td>
                    <td className="p-3.5">
                      <span className={`text-xs px-2 py-0.5 rounded border ${stateBadge(a.severity)}`}>{a.severity}</span>
                    </td>
                    <td className="p-3.5">
                      <div className="font-semibold">{a.title}</div>
                      <div className="text-xs text-[var(--nims-muted)]">{a.message}</div>
                    </td>
                    <td className="p-3.5 font-mono text-xs">
                      {a.currentValue} <span className="text-[var(--nims-muted)]">({a.thresholdValue})</span>
                    </td>
                    <td className="p-3.5 text-xs">{a.channelsSent.join(', ')}</td>
                    <td className="p-3.5 flex gap-1.5">
                      {canEdit && a.status === 'OPEN' && (
                        <button
                          type="button"
                          onClick={() => void handleAlertAction(a.id, 'ACKNOWLEDGED')}
                          className="px-2.5 py-1 rounded-lg border border-amber-500/30 text-amber-400 text-xs"
                        >
                          รับทราบ
                        </button>
                      )}
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => void handleAlertAction(a.id, 'RESOLVED')}
                          className="px-2.5 py-1 rounded-lg border border-emerald-500/30 text-emerald-400 text-xs"
                        >
                          ปิดเคส
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {alerts.length === 0 && (
                  <tr>
                    <td colSpan={6} className="p-6 text-center text-xs text-[var(--nims-muted)]">
                      ไม่พบการแจ้งเตือนค้างอยู่
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] overflow-x-auto">
            <div className="p-4 border-b border-[var(--nims-border)] text-sm font-semibold">
              ประวัติการส่งแจ้งเตือน (Telegram / Discord / LINE)
            </div>
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--nims-border)] text-[var(--nims-muted)]">
                <tr>
                  <th className="p-3">เวลา</th>
                  <th className="p-3">ช่องทาง</th>
                  <th className="p-3">หัวข้อ</th>
                  <th className="p-3">ผลลัพธ์</th>
                </tr>
              </thead>
              <tbody>
                {notifLogs.map((n) => (
                  <tr key={n.id} className="border-b border-[var(--nims-border)]/50">
                    <td className="p-3">{formatThaiTimeDate(n.createdAt)}</td>
                    <td className="p-3 font-semibold">{n.channel}</td>
                    <td className="p-3">
                      {n.subject}
                      {n.errorMessage && <div className="text-rose-400">{n.errorMessage}</div>}
                    </td>
                    <td className="p-3">
                      <span className={`px-2 py-0.5 rounded border ${stateBadge(n.deliveryStatus)}`}>{n.deliveryStatus}</span>
                    </td>
                  </tr>
                ))}
                {notifLogs.length === 0 && (
                  <tr>
                    <td colSpan={4} className="p-6 text-center text-[var(--nims-muted)]">
                      ยังไม่มีประวัติการส่งข้อความแจ้งเตือน
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: THRESHOLDS & TELEGRAM / DISCORD / LINE SETTINGS */}
      {activeTab === 'settings' && config && (
        <form onSubmit={handleSaveConfig} className="space-y-5 max-w-5xl">
          <div className="rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] p-5 space-y-4">
            <h3 className="text-sm font-semibold">เกณฑ์การแจ้งเตือนทรัพยากร (Alert Thresholds)</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-sm">
              <label className="space-y-1">
                <span className="text-xs text-[var(--nims-muted)]">CPU Warning (%)</span>
                <input
                  type="number"
                  disabled={!canEditConfig}
                  value={config.cpuWarningPct}
                  onChange={(e) => setConfig({ ...config, cpuWarningPct: Number(e.target.value) })}
                  className="w-full h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3"
                />
              </label>
              <label className="space-y-1">
                <span className="text-xs text-[var(--nims-muted)]">CPU Warning นานเกิน (นาที)</span>
                <input
                  type="number"
                  disabled={!canEditConfig}
                  value={config.cpuWarningDurationMin}
                  onChange={(e) => setConfig({ ...config, cpuWarningDurationMin: Number(e.target.value) })}
                  className="w-full h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3"
                />
              </label>
              <label className="space-y-1">
                <span className="text-xs text-[var(--nims-muted)]">CPU Critical (%)</span>
                <input
                  type="number"
                  disabled={!canEditConfig}
                  value={config.cpuCriticalPct}
                  onChange={(e) => setConfig({ ...config, cpuCriticalPct: Number(e.target.value) })}
                  className="w-full h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3"
                />
              </label>
              <label className="space-y-1">
                <span className="text-xs text-[var(--nims-muted)]">CPU Critical นานเกิน (นาที)</span>
                <input
                  type="number"
                  disabled={!canEditConfig}
                  value={config.cpuCriticalDurationMin}
                  onChange={(e) => setConfig({ ...config, cpuCriticalDurationMin: Number(e.target.value) })}
                  className="w-full h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3"
                />
              </label>

              <label className="space-y-1">
                <span className="text-xs text-[var(--nims-muted)]">RAM Warning (%)</span>
                <input
                  type="number"
                  disabled={!canEditConfig}
                  value={config.ramWarningPct}
                  onChange={(e) => setConfig({ ...config, ramWarningPct: Number(e.target.value) })}
                  className="w-full h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3"
                />
              </label>
              <label className="space-y-1">
                <span className="text-xs text-[var(--nims-muted)]">RAM Critical (%)</span>
                <input
                  type="number"
                  disabled={!canEditConfig}
                  value={config.ramCriticalPct}
                  onChange={(e) => setConfig({ ...config, ramCriticalPct: Number(e.target.value) })}
                  className="w-full h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3"
                />
              </label>
              <label className="space-y-1">
                <span className="text-xs text-[var(--nims-muted)]">Disk Free Warning (&lt;% / &lt;GB)</span>
                <div className="flex gap-2">
                  <input
                    type="number"
                    disabled={!canEditConfig}
                    value={config.diskFreeWarningPct}
                    onChange={(e) => setConfig({ ...config, diskFreeWarningPct: Number(e.target.value) })}
                    className="w-1/2 h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3"
                  />
                  <input
                    type="number"
                    disabled={!canEditConfig}
                    value={config.diskFreeWarningGb}
                    onChange={(e) => setConfig({ ...config, diskFreeWarningGb: Number(e.target.value) })}
                    className="w-1/2 h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3"
                  />
                </div>
              </label>
              <label className="space-y-1">
                <span className="text-xs text-[var(--nims-muted)]">Disk Free Critical (&lt;% / &lt;GB)</span>
                <div className="flex gap-2">
                  <input
                    type="number"
                    disabled={!canEditConfig}
                    value={config.diskFreeCriticalPct}
                    onChange={(e) => setConfig({ ...config, diskFreeCriticalPct: Number(e.target.value) })}
                    className="w-1/2 h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3"
                  />
                  <input
                    type="number"
                    disabled={!canEditConfig}
                    value={config.diskFreeCriticalGb}
                    onChange={(e) => setConfig({ ...config, diskFreeCriticalGb: Number(e.target.value) })}
                    className="w-1/2 h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3"
                  />
                </div>
              </label>

              <label className="space-y-1">
                <span className="text-xs text-[var(--nims-muted)]">เตือนซ้ำไม่เกิน (ชม./ครั้ง)</span>
                <input
                  type="number"
                  disabled={!canEditConfig}
                  value={config.alertCooldownHours}
                  onChange={(e) => setConfig({ ...config, alertCooldownHours: Number(e.target.value) })}
                  className="w-full h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3"
                />
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Telegram */}
            <div className="rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-sm text-sky-400">Telegram Bot (ฟรีตลอด 100%)</span>
                <input
                  type="checkbox"
                  disabled={!canEditConfig}
                  checked={config.telegramEnabled}
                  onChange={(e) => setConfig({ ...config, telegramEnabled: e.target.checked })}
                />
              </div>
              <input
                type="password"
                disabled={!canEditConfig}
                value={telegramTokenInput}
                onChange={(e) => setTelegramTokenInput(e.target.value)}
                placeholder={config.hasTelegramToken ? 'ตั้งค่า Token แล้ว (กรอกใหม่หากต้องการเปลี่ยน)' : 'Bot Token จาก @BotFather'}
                className="w-full h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3 text-xs"
              />
              <input
                type="text"
                disabled={!canEditConfig}
                value={config.telegramChatId || ''}
                onChange={(e) => setConfig({ ...config, telegramChatId: e.target.value })}
                placeholder="Chat ID / Group ID (เช่น -100123456)"
                className="w-full h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3 text-xs font-mono"
              />
              {canEditConfig && (
                <button
                  type="button"
                  onClick={() => void handleTestChannel('TELEGRAM')}
                  className="w-full h-8 rounded-lg border border-sky-500/30 bg-sky-500/10 text-sky-400 text-xs inline-flex items-center justify-center gap-1.5"
                >
                  <Send className="w-3.5 h-3.5" /> ทดสอบส่ง Telegram
                </button>
              )}
            </div>

            {/* Discord */}
            <div className="rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-sm text-indigo-400">Discord Webhook (ฟรีตลอด 100%)</span>
                <input
                  type="checkbox"
                  disabled={!canEditConfig}
                  checked={config.discordEnabled}
                  onChange={(e) => setConfig({ ...config, discordEnabled: e.target.checked })}
                />
              </div>
              <input
                type="password"
                disabled={!canEditConfig}
                value={discordWebhookInput}
                onChange={(e) => setDiscordWebhookInput(e.target.value)}
                placeholder={config.hasDiscordWebhook ? 'ตั้งค่า Webhook แล้ว (กรอกใหม่หากต้องการเปลี่ยน)' : 'https://discord.com/api/webhooks/...'}
                className="w-full h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3 text-xs"
              />
              <div className="text-[11px] text-[var(--nims-muted)] h-9 flex items-center">
                ส่ง Alert สีเหลือง/แดงเข้าห้องแชททีม IT ทันที
              </div>
              {canEditConfig && (
                <button
                  type="button"
                  onClick={() => void handleTestChannel('DISCORD')}
                  className="w-full h-8 rounded-lg border border-indigo-500/30 bg-indigo-500/10 text-indigo-400 text-xs inline-flex items-center justify-center gap-1.5"
                >
                  <Send className="w-3.5 h-3.5" /> ทดสอบส่ง Discord
                </button>
              )}
            </div>

            {/* LINE Messaging API */}
            <div className="rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-sm text-emerald-400">LINE Messaging API</span>
                <input
                  type="checkbox"
                  disabled={!canEditConfig}
                  checked={config.lineEnabled}
                  onChange={(e) => setConfig({ ...config, lineEnabled: e.target.checked })}
                />
              </div>
              <input
                type="password"
                disabled={!canEditConfig}
                value={lineTokenInput}
                onChange={(e) => setLineTokenInput(e.target.value)}
                placeholder={config.hasLineToken ? 'ตั้งค่า Token แล้ว (กรอกใหม่หากต้องการเปลี่ยน)' : 'Channel Access Token (Long-lived)'}
                className="w-full h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3 text-xs"
              />
              <input
                type="text"
                disabled={!canEditConfig}
                value={config.lineTargetId || ''}
                onChange={(e) => setConfig({ ...config, lineTargetId: e.target.value })}
                placeholder="Group ID / User ID (เช่น Cxxxx...)"
                className="w-full h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3 text-xs font-mono"
              />
              {canEditConfig && (
                <button
                  type="button"
                  onClick={() => void handleTestChannel('LINE')}
                  className="w-full h-8 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-400 text-xs inline-flex items-center justify-center gap-1.5"
                >
                  <Send className="w-3.5 h-3.5" /> ทดสอบส่ง LINE
                </button>
              )}
            </div>

            {/* Email (SMTP) */}
            <div className="rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-sm text-amber-400">Email (SMTP / Mail Server)</span>
                <input
                  type="checkbox"
                  disabled={!canEditConfig}
                  checked={config.emailEnabled}
                  onChange={(e) => setConfig({ ...config, emailEnabled: e.target.checked })}
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  disabled={!canEditConfig}
                  value={config.smtpHost || ''}
                  onChange={(e) => setConfig({ ...config, smtpHost: e.target.value })}
                  placeholder="SMTP Host (เช่น smtp.company.local)"
                  className="col-span-2 h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3 text-xs font-mono"
                />
                <input
                  type="number"
                  disabled={!canEditConfig}
                  value={config.smtpPort ?? 587}
                  onChange={(e) => setConfig({ ...config, smtpPort: Number(e.target.value) })}
                  placeholder="Port"
                  className="h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3 text-xs font-mono"
                />
              </div>
              <label className="flex items-center gap-2 text-[11px] text-[var(--nims-muted)]">
                <input
                  type="checkbox"
                  disabled={!canEditConfig}
                  checked={Boolean(config.smtpSecure)}
                  onChange={(e) => setConfig({ ...config, smtpSecure: e.target.checked })}
                />
                <span>ใช้ SSL/TLS ตรง (Port 465) — ถ้า Port 587 ระบบจะใช้ STARTTLS ให้อัตโนมัติ</span>
              </label>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  disabled={!canEditConfig}
                  value={config.smtpUser || ''}
                  onChange={(e) => setConfig({ ...config, smtpUser: e.target.value })}
                  placeholder="SMTP User (ถ้ามี)"
                  className="h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3 text-xs"
                />
                <input
                  type="password"
                  disabled={!canEditConfig}
                  value={smtpPassInput}
                  onChange={(e) => setSmtpPassInput(e.target.value)}
                  placeholder={config.hasSmtpPass ? 'ตั้งค่ารหัสแล้ว (กรอกใหม่ถ้าเปลี่ยน)' : 'SMTP Password'}
                  className="h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3 text-xs"
                />
              </div>
              <input
                type="email"
                disabled={!canEditConfig}
                value={config.smtpFrom || ''}
                onChange={(e) => setConfig({ ...config, smtpFrom: e.target.value })}
                placeholder="อีเมลผู้ส่ง (เช่น nims-alert@company.co.th)"
                className="w-full h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3 text-xs font-mono"
              />
              <input
                type="text"
                disabled={!canEditConfig}
                value={smtpRecipientsInput}
                onChange={(e) => setSmtpRecipientsInput(e.target.value)}
                placeholder="อีเมลผู้รับ คั่นด้วย , (เช่น it@company.co.th, noc@company.co.th)"
                className="w-full h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3 text-xs font-mono"
              />
              {canEditConfig && (
                <button
                  type="button"
                  onClick={() => void handleTestChannel('EMAIL')}
                  className="w-full h-8 rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-400 text-xs inline-flex items-center justify-center gap-1.5"
                >
                  <Send className="w-3.5 h-3.5" /> ทดสอบส่ง Email
                </button>
              )}
            </div>
          </div>

          {canEditConfig && (
            <button type="submit" className="h-10 px-6 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-sm font-medium">
              บันทึกการตั้งค่าทั้งหมด
            </button>
          )}
        </form>
      )}

      {/* TAB 4: GUIDE */}
      {activeTab === 'guide' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-w-5xl text-xs sm:text-sm">
          <div className="rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] p-5 space-y-2.5">
            <h3 className="font-bold text-sky-400">1. วิธีสร้างแจ้งเตือนฟรีตลอดด้วย Telegram (แนะนำ)</h3>
            <ol className="list-decimal list-inside space-y-1.5 text-[var(--nims-muted)]">
              <li>เปิด Telegram ค้นหา <b>@BotFather</b> แล้วพิมพ์ <code>/newbot</code> เพื่อรับ <b>Bot Token</b></li>
              <li>ดึง Bot เข้ากลุ่มทีม IT แล้วพิมพ์ข้อความอะไรก็ได้ 1 ครั้ง</li>
              <li>เปิด URL <code>https://api.telegram.org/bot&lt;TOKEN&gt;/getUpdates</code> เพื่อดูค่า <b>chat.id</b> (เช่น <code>-100...</code>)</li>
              <li>นำ Bot Token + Chat ID มาใส่ในแท็บตั้งค่า แล้วกด <b>ทดสอบส่ง Telegram</b> (ฟรีกี่ข้อความก็ได้ตลอดชีพ)</li>
            </ol>
          </div>
          <div className="rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] p-5 space-y-2.5">
            <h3 className="font-bold text-indigo-400">2. วิธีติดตั้ง Agent บน Windows Server / VM / ESXi</h3>
            <ol className="list-decimal list-inside space-y-1.5 text-[var(--nims-muted)]">
              <li>เพิ่มเครื่องในแท็บ <b>คลังอุปกรณ์ Network</b> (หมวด <code>SERVER</code>, <code>ESXI</code>, หรือ <code>VM</code>)</li>
              <li>ลงทะเบียนเครื่องในหน้านี้ แล้วกดปุ่ม <b>โหลด Agent</b> เพื่อรับไฟล์ <code>.ps1</code> / <code>.sh</code> พร้อม Token</li>
              <li>รันไฟล์ Agent บนเครื่องปลายทาง (ส่งค่า CPU, RAM, Disk, Network Adapter เข้า NIMS ทุก 60 วินาที)</li>
              <li>หากเป็นตัวเครื่อง NIMS Server เอง เลือกโหมด <b>เครื่อง NIMS เอง (Local)</b> ระบบจะดึงค่าอัตโนมัติทุกนาทีทันที</li>
            </ol>
          </div>
        </div>
      )}
    </div>
  );
}
