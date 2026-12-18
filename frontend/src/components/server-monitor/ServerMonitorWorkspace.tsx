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
  MoreHorizontal,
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
import { useI18n } from '@/lib/i18n';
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

interface HostAlertOverrides {
  cpuWarningPct?: number | null;
  cpuWarningDurationMin?: number | null;
  cpuCriticalPct?: number | null;
  cpuCriticalDurationMin?: number | null;
  ramWarningPct?: number | null;
  ramCriticalPct?: number | null;
  diskFreeWarningPct?: number | null;
  diskFreeWarningGb?: number | null;
  diskFreeCriticalPct?: number | null;
  diskFreeCriticalGb?: number | null;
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
  alertOverridesJson?: HostAlertOverrides | null;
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
    if (pct < critAt) return 'bg-gradient-to-r from-rose-500 to-red-400 shadow-[0_0_8px_rgba(244,63,94,0.45)]';
    if (pct < warnAt) return 'bg-gradient-to-r from-amber-500 to-yellow-400 shadow-[0_0_8px_rgba(245,158,11,0.35)]';
    return 'bg-gradient-to-r from-emerald-500 to-teal-400';
  }
  if (pct >= critAt) return 'bg-gradient-to-r from-rose-500 to-red-400 shadow-[0_0_8px_rgba(244,63,94,0.45)]';
  if (pct >= warnAt) return 'bg-gradient-to-r from-amber-500 to-yellow-400 shadow-[0_0_8px_rgba(245,158,11,0.35)]';
  return 'bg-gradient-to-r from-sky-500 to-cyan-400';
}

export function ServerMonitorWorkspace() {
  const { user } = useAuth();
  const { lang } = useI18n();
  const isTh = lang === 'th';
  const tx = (th: string, en: string, zh?: string, ja?: string) => {
    if (lang === 'th') return th;
    if (lang === 'zh') return zh || en;
    if (lang === 'ja') return ja || en;
    return en;
  };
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

  // Host cards search & filter
  const [hostSearch, setHostSearch] = useState('');
  const [hostHealthFilter, setHostHealthFilter] = useState<'ALL' | 'HEALTHY' | 'WARNING' | 'CRITICAL' | 'OFFLINE'>('ALL');
  const [hostPlatformFilter, setHostPlatformFilter] = useState<'ALL' | ServerHostItem['platform']>('ALL');
  const [deleteTargetHost, setDeleteTargetHost] = useState<ServerHostItem | null>(null);
  const [deletingHost, setDeletingHost] = useState(false);
  const [overrideTargetHost, setOverrideTargetHost] = useState<ServerHostItem | null>(null);
  const [overrideForm, setOverrideForm] = useState<Record<string, string>>({});
  const [savingOverrides, setSavingOverrides] = useState(false);
  const [openActionMenuId, setOpenActionMenuId] = useState<string | null>(null);

  useEffect(() => {
    if (!openActionMenuId) return;
    const onDocMouseDown = (e: MouseEvent) => {
      if (e.target instanceof Element && e.target.closest('[data-host-action-menu]')) {
        return;
      }
      setOpenActionMenuId(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenActionMenuId(null);
    };
    document.addEventListener('mousedown', onDocMouseDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocMouseDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [openActionMenuId]);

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
      setNoticeMsg(tx('ลงทะเบียนเครื่องสำหรับ Monitor เรียบร้อยแล้ว', 'Host registered for monitoring.'));
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : tx('ไม่สามารถลงทะเบียนเครื่องได้', 'Failed to register host'));
    }
  }

  async function handlePollLocal(hostId: string, hostName: string) {
    setErrorMsg(null);
    try {
      await apiFetch(`/server-monitor/hosts/${hostId}/poll-local`, { method: 'POST' });
      setNoticeMsg(tx(`ดึงค่า CPU / RAM / Disk / Network ล่าสุดจาก ${hostName} เรียบร้อยแล้ว`, `Polled latest CPU / RAM / Disk / Network metrics from ${hostName}.`));
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : tx('ดึงค่า Telemetry ไม่สำเร็จ', 'Failed to poll telemetry'));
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
      setErrorMsg(err instanceof ApiError ? err.message : tx('ไม่สามารถโหลดกราฟย้อนหลังได้', 'Failed to load history chart'));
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
      const blob = new Blob([res.content], { type: 'application/octet-stream' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = res.fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 5000);
      setNoticeMsg(tx(`ดาวน์โหลดสคริปต์ Agent (${res.fileName}) พร้อม Token ใหม่เรียบร้อยแล้ว`, `Downloaded Agent script (${res.fileName}) with a new token.`));
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : tx('ไม่สามารถสร้างสคริปต์ Agent ได้', 'Failed to generate agent script'));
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
        tx(
          `อัปเดตรอบดึงข้อมูลของ ${host.device.name} เป็นทุก ${seconds >= 60 ? `${seconds / 60} นาที` : `${seconds} วินาที`} (Agent จะรับค่าใหม่ในรอบถัดไปอัตโนมัติ)`,
          `Updated poll interval for ${host.device.name} to every ${seconds >= 60 ? `${seconds / 60}m` : `${seconds}s`} (Agent picks it up on next cycle).`,
        ),
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : tx('ไม่สามารถเปลี่ยนรอบเวลาได้', 'Failed to update poll interval'));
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
      setErrorMsg(err instanceof ApiError ? err.message : tx('ไม่สามารถเปลี่ยนสถานะแจ้งเตือนได้', 'Failed to toggle alert mute'));
    }
  }

  function openOverrideModal(host: ServerHostItem) {
    const ov = host.alertOverridesJson || {};
    const keys: (keyof HostAlertOverrides)[] = [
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
    const nextForm: Record<string, string> = {};
    for (const k of keys) {
      const val = ov[k];
      nextForm[k] = typeof val === 'number' && Number.isFinite(val) ? String(val) : '';
    }
    setOverrideForm(nextForm);
    setOverrideTargetHost(host);
  }

  async function handleSaveHostOverrides(resetAll = false) {
    if (!overrideTargetHost) return;
    setErrorMsg(null);
    setSavingOverrides(true);
    try {
      let payload: HostAlertOverrides | null = null;
      if (!resetAll) {
        const cleaned: Record<string, number> = {};
        for (const [k, raw] of Object.entries(overrideForm)) {
          const trimmed = raw.trim();
          if (!trimmed) continue;
          const num = Number(trimmed);
          if (Number.isFinite(num)) {
            cleaned[k] = Math.round(num);
          }
        }
        payload = Object.keys(cleaned).length > 0 ? (cleaned as HostAlertOverrides) : null;
      }
      await apiFetch(`/server-monitor/hosts/${overrideTargetHost.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ alertOverridesJson: payload }),
      });
      setNoticeMsg(
        resetAll || !payload
          ? tx(
              `รีเซ็ต "${overrideTargetHost.device.name}" กลับไปใช้เกณฑ์กลางแล้ว`,
              `Reset "${overrideTargetHost.device.name}" to global alert thresholds.`,
            )
          : tx(
              `บันทึกเกณฑ์เฉพาะเครื่อง "${overrideTargetHost.device.name}" แล้ว`,
              `Saved custom thresholds for "${overrideTargetHost.device.name}".`,
            ),
      );
      setOverrideTargetHost(null);
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : tx('ไม่สามารถบันทึกเกณฑ์เฉพาะเครื่องได้', 'Failed to save host thresholds'));
    } finally {
      setSavingOverrides(false);
    }
  }

  async function handleConfirmDeleteHost() {
    if (!deleteTargetHost) return;
    setErrorMsg(null);
    setDeletingHost(true);
    try {
      await apiFetch(`/server-monitor/hosts/${deleteTargetHost.id}`, { method: 'DELETE' });
      setNoticeMsg(
        tx(
          `ลบเครื่อง "${deleteTargetHost.device.name}" ออกจาก Server Monitor แล้ว`,
          `Removed "${deleteTargetHost.device.name}" from Server Monitor.`,
        ),
      );
      setDeleteTargetHost(null);
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : tx('ไม่สามารถลบเครื่องได้', 'Failed to delete host'));
    } finally {
      setDeletingHost(false);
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
      setErrorMsg(err instanceof ApiError ? err.message : tx('อัปเดตสถานะไม่สำเร็จ', 'Failed to update alert status'));
    }
  }

  async function handleResolveAll() {
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ resolvedCount: number }>(
        `/server-monitor/alerts/resolve-all${querySuffix}`,
        { method: 'POST' },
      );
      setNoticeMsg(tx(`ปิดเคสแจ้งเตือนทั้งหมดแล้ว (${res.resolvedCount} รายการ)`, `Resolved all open alerts (${res.resolvedCount} items).`));
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : tx('ไม่สามารถปิดเคสทั้งหมดได้', 'Failed to resolve all alerts'));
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
      setNoticeMsg(tx('บันทึกเกณฑ์แจ้งเตือนและช่องทางส่ง (Telegram / Discord / LINE / Email) เรียบร้อยแล้ว', 'Saved alert thresholds and notification channels (Telegram / Discord / LINE / Email).'));
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : tx('บันทึกการตั้งค่าไม่สำเร็จ', 'Failed to save configuration'));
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
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : tx('Export CSV ไม่สำเร็จ', 'Failed to export CSV'));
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
          ? tx('ส่งอีเมลทดสอบสำเร็จแล้ว! เช็กใน Inbox ได้เลย', 'Test email sent successfully! Please check your Inbox.')
          : tx(`ส่งข้อความทดสอบเข้า ${channel} สำเร็จแล้ว! เช็กในกลุ่มแชทได้เลย`, `Test notification sent to ${channel} successfully!`),
      );
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : tx(`ส่งทดสอบ ${channel} ไม่สำเร็จ`, `Failed to send test to ${channel}`));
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
                {tx(
                  'มอนิเตอร์ Server / ESXi / VM (Resource Monitor)',
                  'Server / ESXi / VM Resource Monitor',
                  '服务器 / ESXi / VM 资源监控',
                  'サーバー / ESXi / VM リソース監視',
                )}
              </h1>
              <p className="text-xs sm:text-sm text-[var(--nims-muted)]">
                {tx(
                  'ติดตาม CPU, RAM, Disk Free, Network Adapter (%) พร้อมแจ้งเตือนเข้า Telegram / Discord / LINE / Email (SMTP)',
                  'Monitor CPU, RAM, Disk Free, and Network Adapter (%) with alerts to Telegram / Discord / LINE / Email (SMTP)',
                  '实时监控 CPU、内存、可用磁盘、网卡 (%)，支持 Telegram / Discord / LINE / Email (SMTP) 告警',
                  'CPU・RAM・ディスク空き容量・ネットワーク (%) を監視し、Telegram / Discord / LINE / Email (SMTP) へ通知',
                )}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setLiveEnabled((v) => !v)}
              title={
                liveEnabled
                  ? tx('คลิกเพื่อพักการอัปเดต Real-time ชั่วคราว', 'Click to pause real-time updates', '点击暂停实时更新', 'クリックしてリアルタイム更新を一時停止')
                  : tx('คลิกเพื่อเปิดอัปเดต Real-time', 'Click to resume real-time updates', '点击恢复实时更新', 'クリックしてリアルタイム更新を再開')
              }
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
                  <span>{tx('Real-time พักไว้', 'Real-time Paused', '实时更新已暂停', 'リアルタイム一時停止')}</span>
                </>
              )}
            </button>

            <SearchableSelect
              value={String(liveRefreshMs)}
              onChange={(next) => setLiveRefreshMs(Number(next))}
              clearable={false}
              showSearchIcon={false}
              headerTitle={tx('ความถี่อัปเดตหน้าจอ', 'Screen Refresh Rate', '界面刷新频率', '画面更新間隔')}
              title={tx('ความถี่ในการอัปเดตหน้าจอและกราฟ', 'Screen & chart refresh interval', '画面与图表刷新间隔', '画面・グラフ更新間隔')}
              className="min-w-[175px]"
              inputClassName="h-9 text-xs sm:text-sm"
              options={[
                { value: '2000', label: tx('หน้าจอรีเฟรชทุก 2 วินาที', 'Refresh every 2s', '每 2 秒刷新', '2秒ごとに更新') },
                { value: '3000', label: tx('หน้าจอรีเฟรชทุก 3 วินาที', 'Refresh every 3s', '每 3 秒刷新', '3秒ごとに更新') },
                { value: '5000', label: tx('หน้าจอรีเฟรชทุก 5 วินาที', 'Refresh every 5s', '每 5 秒刷新', '5秒ごとに更新') },
                { value: '10000', label: tx('หน้าจอรีเฟรชทุก 10 วินาที', 'Refresh every 10s', '每 10 秒刷新', '10秒ごとに更新') },
              ]}
            />

            {lastSyncedAt && (
              <span className="text-[11px] text-[var(--nims-muted)] font-mono px-2">
                {tx('ซิงค์ล่าสุด', 'Synced', '最近同步', '最終同期')} {formatThaiTimeDate(lastSyncedAt).slice(0, 8)}
              </span>
            )}

            <SearchableSelect
              value={selectedSiteId}
              onChange={setSelectedSiteId}
              clearValue=""
              headerTitle={tx('เลือก Site', 'Select Site', '选择站点', 'サイトを選択')}
              placeholder={tx('ทุก Site ที่มีสิทธิ์', 'All Permitted Sites', '所有有权限站点', '許可された全サイト')}
              className="min-w-[210px]"
              inputClassName="h-9 text-sm"
              options={[
                { value: '', label: tx('ทุก Site ที่มีสิทธิ์', 'All Permitted Sites', '所有有权限站点', '許可された全サイト') },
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
              {tx('รีเฟรช', 'Refresh', '刷新', '更新')}
            </button>
          </div>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-1.5 rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] p-1.5">
        {[
          { key: 'hosts' as TabKey, label: tx('สถานะ Server / ESXi / VM', 'Hosts Status (Server / ESXi / VM)', '主机状态 (Server / ESXi / VM)', 'ホスト状態 (Server / ESXi / VM)'), icon: Cpu },
          { key: 'logs' as TabKey, label: tx('Log สถานะ Server (CPU/RAM/Disk/NIC)', 'Telemetry Logs (CPU/RAM/Disk/NIC)', '资源日志 (CPU/RAM/Disk/NIC)', 'テレメトリログ (CPU/RAM/Disk/NIC)'), icon: ScrollText },
          { key: 'alerts' as TabKey, label: tx('การแจ้งเตือน & ประวัติส่ง', 'Alerts & Delivery Logs', '告警与发送记录', 'アラート・送信履歴'), icon: Bell },
          { key: 'settings' as TabKey, label: tx('เกณฑ์เตือน & Telegram / Discord / LINE / Email', 'Thresholds & Alert Channels', '告警阈值与通知渠道', 'しきい値・通知設定'), icon: Settings },
          { key: 'guide' as TabKey, label: tx('วิธีติดตั้ง Agent & สร้าง Bot ฟรี', 'Agent Setup & Bot Guide', 'Agent 安装与机器人配置指南', 'Agent 導入・Bot 設定ガイド'), icon: BookOpen },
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
            <button
              type="button"
              onClick={() => setHostHealthFilter('ALL')}
              className={`text-left rounded-2xl border bg-[var(--nims-surface)] p-4 transition cursor-pointer ${
                hostHealthFilter === 'ALL'
                  ? 'border-sky-500/60 ring-1 ring-sky-500/30'
                  : 'border-[var(--nims-border)] hover:border-sky-500/40'
              }`}
            >
              <div className="text-xs text-[var(--nims-muted)]">{tx('เครื่องที่ Monitor', 'Monitored Hosts', '监控主机数', '監視ホスト数')}</div>
              <div className="text-2xl font-bold mt-1">{kpis.totalHosts}</div>
            </button>
            <button
              type="button"
              onClick={() => setHostHealthFilter((prev) => (prev === 'HEALTHY' ? 'ALL' : 'HEALTHY'))}
              className={`text-left rounded-2xl border bg-[var(--nims-surface)] p-4 transition cursor-pointer ${
                hostHealthFilter === 'HEALTHY'
                  ? 'border-emerald-500/60 ring-1 ring-emerald-500/30'
                  : 'border-[var(--nims-border)] hover:border-emerald-500/40'
              }`}
            >
              <div className="text-xs text-[var(--nims-muted)]">{tx('ปกติ (Healthy)', 'Healthy', '正常 (Healthy)', '正常 (Healthy)')}</div>
              <div className="text-2xl font-bold text-emerald-400 mt-1">{kpis.healthyCount}</div>
            </button>
            <button
              type="button"
              onClick={() => setHostHealthFilter((prev) => (prev === 'WARNING' ? 'ALL' : 'WARNING'))}
              className={`text-left rounded-2xl border bg-[var(--nims-surface)] p-4 transition cursor-pointer ${
                hostHealthFilter === 'WARNING'
                  ? 'border-amber-500/60 ring-1 ring-amber-500/30'
                  : 'border-[var(--nims-border)] hover:border-amber-500/40'
              }`}
            >
              <div className="text-xs text-[var(--nims-muted)]">{tx('Warning (เหลือง)', 'Warning', '警告 (Warning)', '警告 (Warning)')}</div>
              <div className="text-2xl font-bold text-amber-400 mt-1">{kpis.warningCount}</div>
            </button>
            <button
              type="button"
              onClick={() => setHostHealthFilter((prev) => (prev === 'CRITICAL' ? 'ALL' : 'CRITICAL'))}
              className={`text-left rounded-2xl border bg-[var(--nims-surface)] p-4 transition cursor-pointer ${
                hostHealthFilter === 'CRITICAL'
                  ? 'border-rose-500/60 ring-1 ring-rose-500/30'
                  : 'border-[var(--nims-border)] hover:border-rose-500/40'
              }`}
            >
              <div className="text-xs text-[var(--nims-muted)]">{tx('Critical (แดง)', 'Critical', '严重 (Critical)', '危険 (Critical)')}</div>
              <div className="text-2xl font-bold text-rose-400 mt-1">{kpis.criticalCount}</div>
            </button>
            <button
              type="button"
              onClick={() => setHostHealthFilter((prev) => (prev === 'OFFLINE' ? 'ALL' : 'OFFLINE'))}
              className={`text-left rounded-2xl border bg-[var(--nims-surface)] p-4 transition cursor-pointer ${
                hostHealthFilter === 'OFFLINE'
                  ? 'border-slate-400/60 ring-1 ring-slate-400/30'
                  : 'border-[var(--nims-border)] hover:border-slate-400/40'
              }`}
            >
              <div className="text-xs text-[var(--nims-muted)]">Offline / Alerts</div>
              <div className="text-2xl font-bold text-slate-300 mt-1">
                {kpis.offlineCount} / <span className="text-rose-400">{kpis.openAlerts}</span>
              </div>
            </button>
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
                  {tx('เพิ่มเครื่อง Server / ESXi / VM จากคลังอุปกรณ์ NIMS', 'Add Server / ESXi / VM from NIMS Inventory', '从 NIMS 设备库添加 Server / ESXi / VM', 'NIMS 資産台帳から Server / ESXi / VM を追加')}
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
                        placeholder={tx('-- พิมพ์ค้นหาชื่อ / IP / Site หรือคลิกเลือกเครื่อง --', '-- Search name / IP / Site or select host --')}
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
                            title={tx('ล้างการเลือก', 'Clear selection')}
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
                          title={tx('เปิด/ปิดรายการ', 'Toggle list')}
                          className="p-1 rounded hover:bg-white/10 text-[var(--nims-muted)] hover:text-[var(--nims-text)]"
                        >
                          <ChevronDown className={`w-4 h-4 transition-transform ${regDropdownOpen ? 'rotate-180' : ''}`} />
                        </button>
                      </div>
                    </div>

                    {regDropdownOpen && (
                      <div className="absolute z-30 mt-1 w-full rounded-xl border border-[var(--nims-border)] bg-[var(--nims-surface)] shadow-xl overflow-hidden">
                        <div className="px-3 py-1.5 text-[11px] text-[var(--nims-muted)] border-b border-[var(--nims-border)] bg-[var(--nims-bg)]/50 flex justify-between">
                          <span>{tx('เลือกเครื่องที่ยังไม่ได้ Monitor', 'Select unregistered host')}</span>
                          <span>{tx('พบ', 'Found')} {filteredUnregistered.length} / {unregistered.length}</span>
                        </div>
                        <div className="max-h-64 overflow-y-auto divide-y divide-[var(--nims-border)]/40">
                          {filteredUnregistered.length === 0 ? (
                            <div className="px-3 py-4 text-xs text-center text-[var(--nims-muted)]">
                              {tx('ไม่พบเครื่องที่ตรงกับคำค้นหา', 'No matching hosts found')}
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
                  headerTitle={tx('วิธีส่งข้อมูล', 'Collection Method')}
                  options={[
                    { value: 'PUSH_AGENT', label: 'Remote Agent' },
                    { value: 'SELF_LOCAL', label: tx('เครื่อง NIMS เอง (Local)', 'NIMS Host (Local)') },
                  ]}
                />
                <div className="flex gap-2">
                  <SearchableSelect
                    value={String(regIntervalSec)}
                    onChange={(next) => setRegIntervalSec(Number(next))}
                    clearable={false}
                    showSearchIcon={false}
                    headerTitle={tx('รอบการดึงข้อมูล', 'Poll Interval')}
                    className="flex-1"
                    options={[
                      { value: '2', label: tx('ทุก 2 วินาที (Real-time)', 'Every 2s (Real-time)') },
                      { value: '3', label: tx('ทุก 3 วินาที', 'Every 3s') },
                      { value: '5', label: tx('ทุก 5 วินาที', 'Every 5s') },
                      { value: '10', label: tx('ทุก 10 วินาที', 'Every 10s') },
                      { value: '15', label: tx('ทุก 15 วินาที', 'Every 15s') },
                      { value: '30', label: tx('ทุก 30 วินาที', 'Every 30s') },
                      { value: '60', label: tx('ทุก 1 นาที', 'Every 1m') },
                      { value: '300', label: tx('ทุก 5 นาที', 'Every 5m') },
                      { value: '900', label: tx('ทุก 15 นาที', 'Every 15m') },
                    ]}
                  />
                  <button
                    type="submit"
                    disabled={!regDeviceId}
                    className="h-9 px-4 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white text-sm font-medium shrink-0"
                  >
                    {tx('เพิ่มเครื่อง', 'Add Host', '添加主机', 'ホスト追加')}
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
                      {tx('กราฟ Real-time:', 'Real-time Chart:')} {selectedHostHistory.hostName}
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
                      headerTitle={tx('จำนวนจุดบนกราฟ', 'Chart Data Points')}
                      className="min-w-[125px]"
                      inputClassName="!h-8 !rounded-lg !text-xs"
                      options={[
                        { value: '30', label: tx('30 จุดล่าสุด', 'Last 30 points') },
                        { value: '60', label: tx('60 จุดล่าสุด', 'Last 60 points') },
                        { value: '120', label: tx('120 จุดล่าสุด', 'Last 120 points') },
                        { value: '240', label: tx('240 จุดล่าสุด', 'Last 240 points') },
                      ]}
                    />
                    <button
                      type="button"
                      onClick={() => setSelectedHostHistory(null)}
                      className="text-xs px-2.5 py-1 rounded-lg border border-[var(--nims-border)] text-[var(--nims-muted)] hover:text-white"
                    >
                      {tx('ปิดกราฟ', 'Close')}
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

          {/* Host Search & Filter Bar */}
          {(() => {
            const q = hostSearch.trim().toLowerCase();
            const filteredHosts = hosts.filter((h) => {
              if (hostHealthFilter !== 'ALL' && h.healthState !== hostHealthFilter) return false;
              if (hostPlatformFilter !== 'ALL' && h.platform !== hostPlatformFilter) return false;
              if (!q) return true;
              const haystack = [
                h.device.name,
                h.device.managementIp || '',
                h.device.site?.siteCode || '',
                h.device.site?.siteName || '',
                h.platform,
                h.healthState,
                h.hostname || '',
                h.osVersion || '',
              ]
                .join(' ')
                .toLowerCase();
              return haystack.includes(q);
            });
            const hasActiveFilter =
              Boolean(q) || hostHealthFilter !== 'ALL' || hostPlatformFilter !== 'ALL';

            return (
              <>
                <div className="rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] p-3 flex flex-wrap items-center gap-2.5">
                  <div className="relative flex-1 min-w-[220px]">
                    <Search className="w-4 h-4 text-[var(--nims-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={hostSearch}
                      onChange={(e) => setHostSearch(e.target.value)}
                      placeholder={tx(
                        'ค้นหาชื่อ Server / IP / OS / Site...',
                        'Search host name / IP / OS / Site...',
                        '搜索主机名 / IP / 系统 / 站点...',
                        'ホスト名 / IP / OS / サイトを検索...',
                      )}
                      className="w-full h-9 pl-9 pr-8 rounded-xl border border-[var(--nims-border)] bg-transparent text-xs focus:outline-none focus:border-sky-500"
                    />
                    {hostSearch && (
                      <button
                        type="button"
                        onClick={() => setHostSearch('')}
                        aria-label="Clear search"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--nims-muted)] hover:text-[var(--nims-text)] cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <select
                    value={hostHealthFilter}
                    onChange={(e) =>
                      setHostHealthFilter(
                        e.target.value as 'ALL' | 'HEALTHY' | 'WARNING' | 'CRITICAL' | 'OFFLINE',
                      )
                    }
                    aria-label="Filter by health status"
                    className="h-9 px-3 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-surface)] text-xs focus:outline-none focus:border-sky-500 cursor-pointer"
                  >
                    <option value="ALL">{tx('ทุกสถานะ', 'All Status', '全部状态', 'すべての状態')}</option>
                    <option value="HEALTHY">HEALTHY ({kpis.healthyCount})</option>
                    <option value="WARNING">WARNING ({kpis.warningCount})</option>
                    <option value="CRITICAL">CRITICAL ({kpis.criticalCount})</option>
                    <option value="OFFLINE">OFFLINE ({kpis.offlineCount})</option>
                  </select>

                  <select
                    value={hostPlatformFilter}
                    onChange={(e) =>
                      setHostPlatformFilter(
                        e.target.value as 'ALL' | ServerHostItem['platform'],
                      )
                    }
                    aria-label="Filter by platform"
                    className="h-9 px-3 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-surface)] text-xs focus:outline-none focus:border-sky-500 cursor-pointer"
                  >
                    <option value="ALL">{tx('ทุก Platform', 'All Platforms', '全部平台', 'すべて')}</option>
                    <option value="WINDOWS_SERVER">Windows Server</option>
                    <option value="WINDOWS_VM">Windows VM</option>
                    <option value="LINUX_VM">Linux VM / Server</option>
                    <option value="VMWARE_ESXI">VMware ESXi</option>
                    <option value="PHYSICAL_SERVER">Physical Server</option>
                  </select>

                  <div className="flex items-center gap-2 ml-auto text-xs text-[var(--nims-muted)]">
                    <span>
                      {tx(
                        `แสดง ${filteredHosts.length} / ${hosts.length} เครื่อง`,
                        `Showing ${filteredHosts.length} / ${hosts.length}`,
                        `显示 ${filteredHosts.length} / ${hosts.length}`,
                        `${filteredHosts.length} / ${hosts.length} 件`,
                      )}
                    </span>
                    {hasActiveFilter && (
                      <button
                        type="button"
                        onClick={() => {
                          setHostSearch('');
                          setHostHealthFilter('ALL');
                          setHostPlatformFilter('ALL');
                        }}
                        className="px-2.5 py-1 rounded-lg border border-[var(--nims-border)] hover:bg-slate-500/10 text-xs text-[var(--nims-text)] cursor-pointer"
                      >
                        {tx('ล้างตัวกรอง', 'Reset', '重置', 'リセット')}
                      </button>
                    )}
                  </div>
                </div>

                {/* Host Cards */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {filteredHosts.map((h) => {
              const cpu = h.lastCpuPct ?? 0;
              const ram = h.lastRamPct ?? 0;
              const disks = h.lastMetricsJson?.disks || [];
              const nics = h.lastMetricsJson?.nics || [];
              const ov = h.alertOverridesJson;
              const hasCustomOverrides = Boolean(ov && Object.values(ov).some((v) => typeof v === 'number'));
              const effCpuWarn = ov?.cpuWarningPct ?? config?.cpuWarningPct ?? 80;
              const effCpuCrit = ov?.cpuCriticalPct ?? config?.cpuCriticalPct ?? 95;
              const effRamWarn = ov?.ramWarningPct ?? config?.ramWarningPct ?? 85;
              const effRamCrit = ov?.ramCriticalPct ?? config?.ramCriticalPct ?? 95;
              const effDiskWarnPct = ov?.diskFreeWarningPct ?? config?.diskFreeWarningPct ?? 15;
              const effDiskWarnGb = ov?.diskFreeWarningGb ?? config?.diskFreeWarningGb ?? 50;
              const effDiskCritPct = ov?.diskFreeCriticalPct ?? config?.diskFreeCriticalPct ?? 5;
              const effDiskCritGb = ov?.diskFreeCriticalGb ?? config?.diskFreeCriticalGb ?? 10;

              return (
                <div
                  key={h.id}
                  className="rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] p-5 space-y-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-base">{h.device.name}</span>
                        <span className="text-[11px] px-2 py-0.5 rounded bg-white/5 border border-[var(--nims-border)]">
                          {h.platform}
                        </span>
                        {hasCustomOverrides && (
                          <span
                            title={tx('เครื่องนี้ตั้งเกณฑ์แจ้งเตือนแยกจากค่ากลาง', 'This host uses custom alert thresholds')}
                            className="text-[11px] px-2 py-0.5 rounded bg-sky-500/15 border border-sky-500/30 text-sky-400 font-semibold"
                          >
                            {tx('เกณฑ์เฉพาะเครื่อง', 'Custom Alert')}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-[var(--nims-muted)] mt-0.5 font-mono flex flex-wrap items-center gap-1.5">
                        <span>
                          {h.device.site?.siteCode} • {h.device.managementIp || '-'} •{' '}
                          {(h.osVersion || h.hostname || h.pollMethod).split(/\s*(?:•|\||â€¢)\s*/)[0]}
                        </span>
                        {(h.osVersion || '')
                          .split(/\s*(?:•|\||â€¢)\s*/)
                          .slice(1)
                          .map((part, idx) => (
                            <span
                              key={idx}
                              className="px-1.5 py-0.5 rounded bg-sky-500/10 border border-sky-500/25 text-sky-400 text-[10px] font-semibold"
                            >
                              {part}
                            </span>
                          ))}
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
                          className={`h-full transition-all duration-300 ${barColorClass(cpu, effCpuWarn, effCpuCrit)}`}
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
                          className={`h-full transition-all duration-300 ${barColorClass(ram, effRamWarn, effRamCrit)}`}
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
                      <div className="text-[var(--nims-muted)]">{tx('ยังไม่มีข้อมูล Disk', 'No disk data yet')}</div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {disks.map((d) => {
                          const usedPct = Math.max(0, 100 - d.freePct);
                          const isDiskCrit = d.freePct < effDiskCritPct && d.freeGb < effDiskCritGb;
                          const isDiskWarn = !isDiskCrit && d.freePct < effDiskWarnPct && d.freeGb < effDiskWarnGb;
                          return (
                            <div key={d.mount} className="rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)]/45 p-3 space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-mono font-bold text-xs text-[var(--nims-text)]">{d.mount}</span>
                                <span
                                  className={`px-2 py-0.5 rounded-md border text-[11px] font-mono font-semibold ${
                                    isDiskCrit
                                      ? 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                                      : isDiskWarn
                                        ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                                        : 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                                  }`}
                                >
                                  {tx('ว่าง', 'Free', '可用', '空き')} {d.freeGb.toFixed(1)} GB ({d.freePct.toFixed(1)}%)
                                </span>
                              </div>
                              <div className="h-2 rounded-full bg-slate-200/70 dark:bg-white/10 overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all duration-300 ${
                                    isDiskCrit
                                      ? 'bg-gradient-to-r from-rose-500 to-red-400 shadow-[0_0_8px_rgba(244,63,94,0.45)]'
                                      : isDiskWarn
                                        ? 'bg-gradient-to-r from-amber-500 to-yellow-400 shadow-[0_0_8px_rgba(245,158,11,0.35)]'
                                        : 'bg-gradient-to-r from-emerald-500 to-teal-400'
                                  }`}
                                  style={{ width: `${Math.min(100, usedPct)}%` }}
                                />
                              </div>
                              <div className="flex items-center justify-between text-[11px] font-mono text-[var(--nims-muted)]">
                                <span>
                                  {tx('ใช้แล้ว', 'Used', '已用', '使用済')}: <b className="text-[var(--nims-text)]">{d.usedGb.toFixed(1)} GB</b> ({usedPct.toFixed(1)}%)
                                </span>
                                <span>
                                  {tx('ทั้งหมด', 'Total', '总计', '合計')}: <b className="text-[var(--nims-text)]">{d.totalGb.toFixed(1)} GB</b>
                                </span>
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
                      <div className="text-[var(--nims-muted)]">{tx('ยังไม่มีข้อมูล Network Adapter', 'No network adapter data yet')}</div>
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
                        <span className="relative flex h-2 w-2" title={tx('กำลังติดตามแบบ Real-time', 'Real-time tracking active')}>
                          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                          <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-400" />
                        </span>
                      )}
                      <span>{tx('อัปเดตล่าสุด:', 'Last updated:', '最后更新:', '最終更新:')} {formatThaiTimeDate(h.lastReportAt)}</span>
                      <span>•</span>
                      {canEdit ? (
                        <SearchableSelect
                          value={String(h.pollIntervalSec ?? 60)}
                          onChange={(next) => void handleChangeHostInterval(h, Number(next))}
                          clearable={false}
                          showSearchIcon={false}
                          headerTitle={tx('ปรับความถี่การดึงข้อมูล', 'Poll Interval')}
                          title={tx('ปรับความถี่การดึงข้อมูล', 'Adjust poll interval')}
                          className="min-w-[165px]"
                          inputClassName="!h-7 !rounded-lg !text-xs !text-sky-400 font-medium"
                          options={[
                            { value: '2', label: tx('ดึงทุก 2 วินาที (Real-time)', 'Poll every 2s (Real-time)') },
                            { value: '3', label: tx('ดึงทุก 3 วินาที', 'Poll every 3s') },
                            { value: '5', label: tx('ดึงทุก 5 วินาที', 'Poll every 5s') },
                            { value: '10', label: tx('ดึงทุก 10 วินาที', 'Poll every 10s') },
                            { value: '15', label: tx('ดึงทุก 15 วินาที', 'Poll every 15s') },
                            { value: '30', label: tx('ดึงทุก 30 วินาที', 'Poll every 30s') },
                            { value: '60', label: tx('ดึงทุก 1 นาที', 'Poll every 1m') },
                            { value: '180', label: tx('ดึงทุก 3 นาที', 'Poll every 3m') },
                            { value: '300', label: tx('ดึงทุก 5 นาที', 'Poll every 5m') },
                            { value: '900', label: tx('ดึงทุก 15 นาที', 'Poll every 15m') },
                            { value: '1800', label: tx('ดึงทุก 30 นาที', 'Poll every 30m') },
                          ]}
                        />
                      ) : (
                        <span className="text-sky-400">
                          {tx('ดึงทุก', 'Every')} {(h.pollIntervalSec ?? 60) >= 60 ? `${(h.pollIntervalSec ?? 60) / 60} ${tx('นาที', 'm')}` : `${h.pollIntervalSec ?? 60} ${tx('วินาที', 's')}`}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleViewHistory(h)}
                        className="px-2.5 py-1 rounded-lg border border-sky-500/30 bg-sky-500/10 text-sky-600 dark:text-sky-400 hover:bg-sky-500/20 inline-flex items-center gap-1 cursor-pointer transition"
                      >
                        <Activity className="w-3.5 h-3.5" /> {tx('กราฟ', 'Chart', '图表', 'グラフ')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setLogHostFilter(h.id);
                          setLogPage(1);
                          setActiveTab('logs');
                        }}
                        className="px-2.5 py-1 rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-300 hover:bg-amber-500/20 inline-flex items-center gap-1 cursor-pointer transition"
                      >
                        <ScrollText className="w-3.5 h-3.5" /> {tx('ดู Log', 'Logs', '日志', 'ログ')}
                      </button>
                      {canEdit && h.pollMethod === 'SELF_LOCAL' && (
                        <button
                          type="button"
                          onClick={() => void handlePollLocal(h.id, h.device.name)}
                          className="px-2.5 py-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/20 cursor-pointer transition"
                        >
                          {tx('ดึงค่าเดี๋ยวนี้', 'Poll Now', '立即采集', '今すぐ取得')}
                        </button>
                      )}
                      {canEdit && (
                        <div className="relative" data-host-action-menu="true">
                          <button
                            type="button"
                            onClick={() =>
                              setOpenActionMenuId((prev) => (prev === h.id ? null : h.id))
                            }
                            aria-label="More host actions"
                            title={tx('เมนูจัดการเครื่อง', 'Host Actions', '主机操作', 'ホスト操作')}
                            className="px-2 py-1 rounded-lg border border-[var(--nims-border)] bg-[var(--nims-surface)] text-[var(--nims-muted)] hover:text-[var(--nims-text)] hover:bg-slate-500/10 inline-flex items-center cursor-pointer transition"
                          >
                            <MoreHorizontal className="w-4 h-4" />
                          </button>

                          {openActionMenuId === h.id && (
                            <div className="absolute right-0 bottom-full mb-1.5 w-56 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl py-1.5 z-50 text-xs">
                              {h.pollMethod !== 'SELF_LOCAL' && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenActionMenuId(null);
                                      void handleDownloadScript(
                                        h,
                                        h.platform === 'VMWARE_ESXI'
                                          ? 'esxi'
                                          : h.platform === 'LINUX_VM'
                                            ? 'linux'
                                            : 'windows',
                                      );
                                    }}
                                    className="w-full text-left px-3 py-2 hover:bg-slate-500/10 flex items-center gap-2 text-indigo-600 dark:text-indigo-400 cursor-pointer"
                                  >
                                    <Download className="w-3.5 h-3.5 shrink-0" />
                                    <span>{tx('โหลด Script', 'Download Script', '下载脚本', 'スクリプト取得')}</span>
                                  </button>
                                  {h.platform !== 'VMWARE_ESXI' && h.platform !== 'LINUX_VM' && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenActionMenuId(null);
                                        void handleDownloadScript(h, 'windows-service');
                                      }}
                                      className="w-full text-left px-3 py-2 hover:bg-slate-500/10 flex items-center gap-2 text-emerald-600 dark:text-emerald-400 cursor-pointer"
                                    >
                                      <Download className="w-3.5 h-3.5 shrink-0" />
                                      <span>{tx('ติดตั้ง Service พื้นหลัง (.bat)', 'Install Service (.bat)', '安装后台服务 (.bat)', 'サービス導入 (.bat)')}</span>
                                    </button>
                                  )}
                                </>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenActionMenuId(null);
                                  openOverrideModal(h);
                                }}
                                className="w-full text-left px-3 py-2 hover:bg-slate-500/10 flex items-center gap-2 text-[var(--nims-text)] cursor-pointer"
                              >
                                <Settings className="w-3.5 h-3.5 shrink-0 text-sky-500" />
                                <span>{tx('ตั้งเกณฑ์เฉพาะเครื่อง', 'Custom Thresholds', '自定义阈值', '個別しきい値')}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenActionMenuId(null);
                                  void handleToggleMute(h);
                                }}
                                className="w-full text-left px-3 py-2 hover:bg-slate-500/10 flex items-center gap-2 text-[var(--nims-text)] cursor-pointer"
                              >
                                <Bell className="w-3.5 h-3.5 shrink-0 text-[var(--nims-muted)]" />
                                <span>
                                  {h.alertMuted
                                    ? tx('เปิดการแจ้งเตือน', 'Unmute Alerts', '取消静音', '通知再開')
                                    : tx('ปิดการแจ้งเตือน', 'Mute Alerts', '静音', '通知停止')}
                                </span>
                              </button>
                              <div className="my-1 border-t border-[var(--nims-border)]" />
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenActionMenuId(null);
                                  setDeleteTargetHost(h);
                                }}
                                className="w-full text-left px-3 py-2 hover:bg-rose-500/10 flex items-center gap-2 text-rose-500 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5 shrink-0" />
                                <span>{tx('ลบออกจาก Monitor', 'Remove Host', '移除主机', '監視から削除')}</span>
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}

            {hosts.length === 0 && (
              <div className="col-span-full rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] p-8 text-center text-xs text-[var(--nims-muted)]">
                {tx(
                  'ยังไม่มีเครื่องในระบบ Monitor — เลือกเครื่องประเภท SERVER / ESXI / VM จากช่องด้านบนเพื่อเริ่มใช้งาน',
                  'No monitored hosts yet — select a SERVER / ESXI / VM device above to get started.',
                )}
              </div>
            )}
            {hosts.length > 0 && filteredHosts.length === 0 && (
              <div className="col-span-full rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] p-8 text-center text-xs text-[var(--nims-muted)]">
                {tx(
                  'ไม่พบเครื่องที่ตรงกับคำค้นหาหรือตัวกรองที่เลือก',
                  'No hosts match the current search or filters.',
                  '没有符合搜索或筛选条件的主机',
                  '検索またはフィルター条件に一致するホストがありません',
                )}
              </div>
            )}
          </div>
              </>
            );
          })()}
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
                headerTitle={tx('เลือกเครื่อง Server / ESXi / VM', 'Select Host')}
                placeholder={tx('ทุกเครื่อง Server / ESXi / VM', 'All Hosts (Server / ESXi / VM)')}
                className="min-w-[230px]"
                inputClassName="h-9 text-xs sm:text-sm"
                options={[
                  { value: '', label: tx('ทุกเครื่อง Server / ESXi / VM', 'All Hosts (Server / ESXi / VM)') },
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
                headerTitle={tx('สถานะ', 'Health Status')}
                placeholder={tx('ทุกสถานะ', 'All Statuses')}
                className="min-w-[155px]"
                inputClassName="h-9 text-xs sm:text-sm"
                options={[
                  { value: '', label: tx('ทุกสถานะ', 'All Statuses') },
                  { value: 'HEALTHY', label: tx('HEALTHY (ปกติ)', 'HEALTHY') },
                  { value: 'WARNING', label: tx('WARNING (เหลือง)', 'WARNING') },
                  { value: 'CRITICAL', label: tx('CRITICAL (แดง)', 'CRITICAL') },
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
                headerTitle={tx('ช่วงเวลา', 'Time Window')}
                className="min-w-[215px]"
                inputClassName="h-9 text-xs sm:text-sm"
                options={[
                  { value: 'all', label: tx('ข้อมูลย้อนหลังทั้งหมด (สูงสุด 7 วัน)', 'All History (up to 7 days)') },
                  { value: '15m', label: tx('15 นาทีล่าสุด', 'Last 15 minutes') },
                  { value: '1h', label: tx('1 ชั่วโมงล่าสุด', 'Last 1 hour') },
                  { value: '24h', label: tx('24 ชั่วโมงล่าสุด', 'Last 24 hours') },
                  { value: '7d', label: tx('7 วันล่าสุด', 'Last 7 days') },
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
                headerTitle={tx('จำนวนแถว/หน้า', 'Rows / Page')}
                className="min-w-[125px]"
                inputClassName="h-9 text-xs sm:text-sm"
                options={[
                  { value: '25', label: tx('25 แถว/หน้า', '25 rows/page') },
                  { value: '50', label: tx('50 แถว/หน้า', '50 rows/page') },
                  { value: '100', label: tx('100 แถว/หน้า', '100 rows/page') },
                  { value: '200', label: tx('200 แถว/หน้า', '200 rows/page') },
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
                {tx('โหลด Log ใหม่', 'Reload Logs')}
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
                <span>{tx('ประวัติค่าทรัพยากรเครื่อง (CPU / RAM / Disk / Network)', 'Host Resource Telemetry History (CPU / RAM / Disk / Network)')}</span>
                {liveEnabled && logPage === 1 && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                    LIVE
                  </span>
                )}
              </div>
              <span className="text-xs text-[var(--nims-muted)]">
                {tx('ทั้งหมด', 'Total')} {logsPagination.total.toLocaleString()} {tx('รายการ • เก็บย้อนหลัง 7 วัน', 'records • 7-day retention')}
              </span>
            </div>

            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--nims-border)] text-[var(--nims-muted)] bg-[var(--nims-bg)]/40">
                <tr>
                  <th className="p-3 whitespace-nowrap">{tx('เวลา (พ.ศ.)', 'Timestamp')}</th>
                  <th className="p-3 whitespace-nowrap">{tx('เครื่อง / IP', 'Host / IP')}</th>
                  <th className="p-3 whitespace-nowrap">{tx('สถานะ', 'Status')}</th>
                  <th className="p-3 whitespace-nowrap">CPU</th>
                  <th className="p-3 whitespace-nowrap">RAM</th>
                  <th className="p-3">{tx('Disk Free (ทุกไดรฟ์)', 'Disk Free (All Drives)')}</th>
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
                            {tx('ต่ำสุด', 'Min')} {row.minDiskFreeGb.toFixed(1)} GB ({row.minDiskFreePct.toFixed(1)}%)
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
                      {logsLoading
                        ? tx('กำลังโหลดข้อมูล Log...', 'Loading telemetry logs...')
                        : tx('ยังไม่มี Log ในช่วงเวลา/เงื่อนไขที่เลือก', 'No logs found for the selected filter/window.')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>

            {logsPagination.totalPages > 1 && (
              <div className="p-3 border-t border-[var(--nims-border)] flex items-center justify-between text-xs">
                <span className="text-[var(--nims-muted)]">
                  {tx('หน้า', 'Page')} {logsPagination.page} / {logsPagination.totalPages}
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={logPage <= 1}
                    onClick={() => setLogPage((p) => Math.max(1, p - 1))}
                    className="px-3 py-1 rounded-lg border border-[var(--nims-border)] disabled:opacity-40 hover:bg-white/5"
                  >
                    {tx('ก่อนหน้า', 'Previous')}
                  </button>
                  <button
                    type="button"
                    disabled={logPage >= logsPagination.totalPages}
                    onClick={() => setLogPage((p) => Math.min(logsPagination.totalPages, p + 1))}
                    className="px-3 py-1 rounded-lg border border-[var(--nims-border)] disabled:opacity-40 hover:bg-white/5"
                  >
                    {tx('ถัดไป', 'Next')}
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
              <span className="text-sm font-semibold">{tx('รายการแจ้งเตือนที่เปิดอยู่', 'Open Alerts')}</span>
              {canEdit && alerts.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleResolveAll()}
                  className="text-xs px-3 py-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                >
                  {tx('ปิดเคสทั้งหมด', 'Resolve All')}
                </button>
              )}
            </div>
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="border-b border-[var(--nims-border)] text-[var(--nims-muted)]">
                <tr>
                  <th className="p-3.5">{tx('เวลาที่ตรวจพบ', 'Detected At')}</th>
                  <th className="p-3.5">{tx('ระดับ', 'Severity')}</th>
                  <th className="p-3.5">{tx('เครื่อง / หัวข้อ', 'Host / Title')}</th>
                  <th className="p-3.5">{tx('ค่าจริง / เกณฑ์', 'Value / Threshold')}</th>
                  <th className="p-3.5">{tx('ช่องทางที่ส่ง', 'Channels')}</th>
                  <th className="p-3.5">{tx('จัดการ', 'Actions')}</th>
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
                          {tx('รับทราบ', 'Acknowledge')}
                        </button>
                      )}
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => void handleAlertAction(a.id, 'RESOLVED')}
                          className="px-2.5 py-1 rounded-lg border border-emerald-500/30 text-emerald-400 text-xs"
                        >
                          {tx('ปิดเคส', 'Resolve')}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {alerts.length === 0 && (
                  <tr>
                    <td colSpan={6} className="p-6 text-center text-xs text-[var(--nims-muted)]">
                      {tx('ไม่พบการแจ้งเตือนค้างอยู่', 'No open alerts')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] overflow-x-auto">
            <div className="p-4 border-b border-[var(--nims-border)] text-sm font-semibold">
              {tx('ประวัติการส่งแจ้งเตือน (Telegram / Discord / LINE / Email)', 'Notification Delivery Logs (Telegram / Discord / LINE / Email)')}
            </div>
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--nims-border)] text-[var(--nims-muted)]">
                <tr>
                  <th className="p-3">{tx('เวลา', 'Time')}</th>
                  <th className="p-3">{tx('ช่องทาง', 'Channel')}</th>
                  <th className="p-3">{tx('หัวข้อ', 'Subject')}</th>
                  <th className="p-3">{tx('ผลลัพธ์', 'Status')}</th>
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
                      {tx('ยังไม่มีประวัติการส่งข้อความแจ้งเตือน', 'No notification delivery logs yet')}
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
            <h3 className="text-sm font-semibold">{tx('เกณฑ์การแจ้งเตือนทรัพยากร (Alert Thresholds)', 'Resource Alert Thresholds')}</h3>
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
                <span className="text-xs text-[var(--nims-muted)]">{tx('CPU Warning นานเกิน (นาที)', 'CPU Warning Duration (min)')}</span>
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
                <span className="text-xs text-[var(--nims-muted)]">{tx('CPU Critical นานเกิน (นาที)', 'CPU Critical Duration (min)')}</span>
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
                <span className="text-xs text-[var(--nims-muted)]">{tx('เตือนซ้ำไม่เกิน (ชม./ครั้ง)', 'Alert Cooldown (hours)')}</span>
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
                <span className="font-semibold text-sm text-sky-400">{tx('Telegram Bot (ฟรีตลอด 100%)', 'Telegram Bot (100% Free)')}</span>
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
                placeholder={config.hasTelegramToken ? tx('ตั้งค่า Token แล้ว (กรอกใหม่หากต้องการเปลี่ยน)', 'Token saved (enter new to replace)') : tx('Bot Token จาก @BotFather', 'Bot Token from @BotFather')}
                className="w-full h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3 text-xs"
              />
              <input
                type="text"
                disabled={!canEditConfig}
                value={config.telegramChatId || ''}
                onChange={(e) => setConfig({ ...config, telegramChatId: e.target.value })}
                placeholder={tx('Chat ID / Group ID (เช่น -100123456)', 'Chat ID / Group ID (e.g. -100123456)')}
                className="w-full h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3 text-xs font-mono"
              />
              {canEditConfig && (
                <button
                  type="button"
                  onClick={() => void handleTestChannel('TELEGRAM')}
                  className="w-full h-8 rounded-lg border border-sky-500/30 bg-sky-500/10 text-sky-400 text-xs inline-flex items-center justify-center gap-1.5"
                >
                  <Send className="w-3.5 h-3.5" /> {tx('ทดสอบส่ง Telegram', 'Test Telegram')}
                </button>
              )}
            </div>

            {/* Discord */}
            <div className="rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-sm text-indigo-400">{tx('Discord Webhook (ฟรีตลอด 100%)', 'Discord Webhook (100% Free)')}</span>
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
                placeholder={config.hasDiscordWebhook ? tx('ตั้งค่า Webhook แล้ว (กรอกใหม่หากต้องการเปลี่ยน)', 'Webhook saved (enter new to replace)') : 'https://discord.com/api/webhooks/...'}
                className="w-full h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3 text-xs"
              />
              <div className="text-[11px] text-[var(--nims-muted)] h-9 flex items-center">
                {tx('ส่ง Alert สีเหลือง/แดงเข้าห้องแชททีม IT ทันที', 'Send Warning/Critical alerts directly to your IT Discord channel')}
              </div>
              {canEditConfig && (
                <button
                  type="button"
                  onClick={() => void handleTestChannel('DISCORD')}
                  className="w-full h-8 rounded-lg border border-indigo-500/30 bg-indigo-500/10 text-indigo-400 text-xs inline-flex items-center justify-center gap-1.5"
                >
                  <Send className="w-3.5 h-3.5" /> {tx('ทดสอบส่ง Discord', 'Test Discord')}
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
                placeholder={config.hasLineToken ? tx('ตั้งค่า Token แล้ว (กรอกใหม่หากต้องการเปลี่ยน)', 'Token saved (enter new to replace)') : 'Channel Access Token (Long-lived)'}
                className="w-full h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3 text-xs"
              />
              <input
                type="text"
                disabled={!canEditConfig}
                value={config.lineTargetId || ''}
                onChange={(e) => setConfig({ ...config, lineTargetId: e.target.value })}
                placeholder={tx('Group ID / User ID (เช่น Cxxxx...)', 'Group ID / User ID (e.g. Cxxxx...)')}
                className="w-full h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3 text-xs font-mono"
              />
              {canEditConfig && (
                <button
                  type="button"
                  onClick={() => void handleTestChannel('LINE')}
                  className="w-full h-8 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-400 text-xs inline-flex items-center justify-center gap-1.5"
                >
                  <Send className="w-3.5 h-3.5" /> {tx('ทดสอบส่ง LINE', 'Test LINE')}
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
                  placeholder={tx('SMTP Host (เช่น smtp.company.local)', 'SMTP Host (e.g. smtp.gmail.com)')}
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
                <span>{tx('ใช้ SSL/TLS ตรง (Port 465) — ถ้า Port 587 ระบบจะใช้ STARTTLS ให้อัตโนมัติ', 'Use implicit SSL/TLS (Port 465) — Port 587 uses STARTTLS automatically')}</span>
              </label>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  disabled={!canEditConfig}
                  value={config.smtpUser || ''}
                  onChange={(e) => setConfig({ ...config, smtpUser: e.target.value })}
                  placeholder={tx('SMTP User (ถ้ามี)', 'SMTP User (optional)')}
                  className="h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3 text-xs"
                />
                <input
                  type="password"
                  disabled={!canEditConfig}
                  value={smtpPassInput}
                  onChange={(e) => setSmtpPassInput(e.target.value)}
                  placeholder={config.hasSmtpPass ? tx('ตั้งค่ารหัสแล้ว (กรอกใหม่ถ้าเปลี่ยน)', 'Password saved (enter new to replace)') : 'SMTP Password'}
                  className="h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3 text-xs"
                />
              </div>
              <input
                type="email"
                disabled={!canEditConfig}
                value={config.smtpFrom || ''}
                onChange={(e) => setConfig({ ...config, smtpFrom: e.target.value })}
                placeholder={tx('อีเมลผู้ส่ง (เช่น nims-alert@company.co.th)', 'Sender email (e.g. nims-alert@company.com)')}
                className="w-full h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3 text-xs font-mono"
              />
              <input
                type="text"
                disabled={!canEditConfig}
                value={smtpRecipientsInput}
                onChange={(e) => setSmtpRecipientsInput(e.target.value)}
                placeholder={tx('อีเมลผู้รับ คั่นด้วย , (เช่น it@company.co.th, noc@company.co.th)', 'Recipients comma-separated (e.g. it@company.com, noc@company.com)')}
                className="w-full h-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] px-3 text-xs font-mono"
              />
              {canEditConfig && (
                <button
                  type="button"
                  onClick={() => void handleTestChannel('EMAIL')}
                  className="w-full h-8 rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-400 text-xs inline-flex items-center justify-center gap-1.5"
                >
                  <Send className="w-3.5 h-3.5" /> {tx('ทดสอบส่ง Email', 'Test Email')}
                </button>
              )}
            </div>
          </div>

          {canEditConfig && (
            <button type="submit" className="h-10 px-6 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-sm font-medium">
              {tx('บันทึกการตั้งค่าทั้งหมด', 'Save All Settings', '保存所有设置', 'すべての設定を保存')}
            </button>
          )}
        </form>
      )}

      {/* TAB 4: GUIDE */}
      {activeTab === 'guide' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-w-5xl text-xs sm:text-sm">
          <div className="rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] p-5 space-y-2.5">
            <h3 className="font-bold text-sky-400">
              {tx('1. วิธีสร้างแจ้งเตือนฟรีตลอดด้วย Telegram (แนะนำ)', '1. Free Forever Alerts with Telegram (Recommended)')}
            </h3>
            {isTh ? (
              <ol className="list-decimal list-inside space-y-1.5 text-[var(--nims-muted)]">
                <li>เปิด Telegram ค้นหา <b>@BotFather</b> แล้วพิมพ์ <code>/newbot</code> เพื่อรับ <b>Bot Token</b></li>
                <li>ดึง Bot เข้ากลุ่มทีม IT แล้วพิมพ์ข้อความอะไรก็ได้ 1 ครั้ง</li>
                <li>เปิด URL <code>https://api.telegram.org/bot&lt;TOKEN&gt;/getUpdates</code> เพื่อดูค่า <b>chat.id</b> (เช่น <code>-100...</code>)</li>
                <li>นำ Bot Token + Chat ID มาใส่ในแท็บตั้งค่า แล้วกด <b>ทดสอบส่ง Telegram</b> (ฟรีกี่ข้อความก็ได้ตลอดชีพ)</li>
              </ol>
            ) : (
              <ol className="list-decimal list-inside space-y-1.5 text-[var(--nims-muted)]">
                <li>Open Telegram, search <b>@BotFather</b>, and send <code>/newbot</code> to get a <b>Bot Token</b>.</li>
                <li>Add the bot to your IT team group and send any message once.</li>
                <li>Open <code>https://api.telegram.org/bot&lt;TOKEN&gt;/getUpdates</code> to find the <b>chat.id</b> (e.g. <code>-100...</code>).</li>
                <li>Enter the Bot Token + Chat ID in Thresholds &amp; Alert Channels and click <b>Test Telegram</b>.</li>
              </ol>
            )}
          </div>
          <div className="rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] p-5 space-y-2.5">
            <h3 className="font-bold text-indigo-400">
              {tx('2. วิธีติดตั้ง Agent บน Windows Server / VM / ESXi', '2. Installing Agents on Windows Server / Linux / ESXi')}
            </h3>
            {isTh ? (
              <ol className="list-decimal list-inside space-y-1.5 text-[var(--nims-muted)]">
                <li>เพิ่มเครื่องในแท็บ <b>คลังอุปกรณ์ Network</b> (หมวด <code>SERVER</code>, <code>ESXI</code>, หรือ <code>VM</code>)</li>
                <li>ลงทะเบียนเครื่องในหน้านี้ แล้วกดปุ่ม <b>โหลด Script</b> เพื่อรับไฟล์ <code>.ps1</code> / <code>.sh</code> พร้อม Token</li>
                <li>รันไฟล์ Agent บนเครื่องปลายทาง (ส่งค่า CPU, RAM, Disk, Network Adapter เข้า NIMS ตามรอบที่ตั้ง)</li>
                <li>หากเป็นตัวเครื่อง NIMS Server เอง เลือกโหมด <b>เครื่อง NIMS เอง (Local)</b> ระบบจะดึงค่าอัตโนมัติทันที</li>
              </ol>
            ) : (
              <ol className="list-decimal list-inside space-y-1.5 text-[var(--nims-muted)]">
                <li>Add the host in <b>Device Inventory</b> under category <code>SERVER</code>, <code>ESXI</code>, or <code>VM</code>.</li>
                <li>Register the host here and click <b>Download Script</b> to get the <code>.ps1</code> / <code>.sh</code> script with its token.</li>
                <li>Run the agent on the target host (or PowerCLI script on a LAN Windows host for ESXi).</li>
                <li>For the NIMS server itself, choose <b>NIMS Host (Local)</b> to collect metrics automatically.</li>
              </ol>
            )}
          </div>
        </div>
      )}

      {overrideTargetHost && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => {
            if (!savingOverrides) setOverrideTargetHost(null);
          }}
        >
          <div
            className="w-full max-w-xl rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] shadow-2xl p-5 space-y-4 max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-sky-500/10 border border-sky-500/30 flex items-center justify-center text-sky-500 shrink-0">
                  <Settings className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-[var(--nims-text)]">
                    {tx('ตั้งเกณฑ์แจ้งเตือนเฉพาะเครื่อง', 'Custom Host Alert Thresholds')}
                  </h3>
                  <p className="text-xs text-[var(--nims-muted)]">
                    {overrideTargetHost.device.name} ({overrideTargetHost.device.managementIp || '-'}) —{' '}
                    {tx('เว้นว่าง = ใช้ค่ากลาง', 'Leave blank = use global default')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={savingOverrides}
                onClick={() => setOverrideTargetHost(null)}
                className="p-1 rounded-lg text-[var(--nims-muted)] hover:text-[var(--nims-text)] hover:bg-slate-500/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              {(
                [
                  ['cpuWarningPct', tx('CPU Warning (%)', 'CPU Warning (%)'), config?.cpuWarningPct ?? 80],
                  ['cpuWarningDurationMin', tx('CPU Warning นานเกิน (นาที)', 'CPU Warning Duration (min)'), config?.cpuWarningDurationMin ?? 15],
                  ['cpuCriticalPct', tx('CPU Critical (%)', 'CPU Critical (%)'), config?.cpuCriticalPct ?? 95],
                  ['cpuCriticalDurationMin', tx('CPU Critical นานเกิน (นาที)', 'CPU Critical Duration (min)'), config?.cpuCriticalDurationMin ?? 5],
                  ['ramWarningPct', tx('RAM Warning (%)', 'RAM Warning (%)'), config?.ramWarningPct ?? 85],
                  ['ramCriticalPct', tx('RAM Critical (%)', 'RAM Critical (%)'), config?.ramCriticalPct ?? 95],
                  ['diskFreeWarningPct', tx('Disk Free Warning (<%)', 'Disk Free Warning (<%)'), config?.diskFreeWarningPct ?? 15],
                  ['diskFreeWarningGb', tx('Disk Free Warning (<GB)', 'Disk Free Warning (<GB)'), config?.diskFreeWarningGb ?? 50],
                  ['diskFreeCriticalPct', tx('Disk Free Critical (<%)', 'Disk Free Critical (<%)'), config?.diskFreeCriticalPct ?? 5],
                  ['diskFreeCriticalGb', tx('Disk Free Critical (<GB)', 'Disk Free Critical (<GB)'), config?.diskFreeCriticalGb ?? 10],
                ] as const
              ).map(([fieldKey, label, globalDefault]) => (
                <label key={fieldKey} className="space-y-1">
                  <span className="text-[11px] font-medium text-[var(--nims-muted)] block">{label}</span>
                  <input
                    type="number"
                    value={overrideForm[fieldKey] ?? ''}
                    placeholder={`${tx('ค่ากลาง', 'Global')}: ${globalDefault}`}
                    onChange={(e) => setOverrideForm((prev) => ({ ...prev, [fieldKey]: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] text-[var(--nims-text)] font-mono text-xs focus:outline-none focus:ring-2 focus:ring-sky-500/40"
                  />
                </label>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--nims-border)]">
              <button
                type="button"
                disabled={savingOverrides}
                onClick={() => void handleSaveHostOverrides(true)}
                className="px-3 py-2 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400 text-xs font-semibold hover:bg-amber-500/20 cursor-pointer transition"
              >
                {tx('รีเซ็ตใช้ค่ากลางทั้งหมด', 'Reset to Global')}
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={savingOverrides}
                  onClick={() => setOverrideTargetHost(null)}
                  className="px-4 py-2 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-surface)] text-xs font-semibold text-[var(--nims-text)] hover:bg-slate-500/10 cursor-pointer transition"
                >
                  {tx('ยกเลิก', 'Cancel', '取消', 'キャンセル')}
                </button>
                <button
                  type="button"
                  disabled={savingOverrides}
                  onClick={() => void handleSaveHostOverrides(false)}
                  className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer transition"
                >
                  {savingOverrides ? tx('กำลังบันทึก...', 'Saving...') : tx('บันทึกเกณฑ์เครื่องนี้', 'Save Custom')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {deleteTargetHost && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => {
            if (!deletingHost) setDeleteTargetHost(null);
          }}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] shadow-2xl p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-xl bg-rose-500/12 border border-rose-500/25 text-rose-500 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-[var(--nims-text)]">
                    {tx('ลบเครื่องออกจาก Monitor', 'Remove Monitored Host', '移除监控主机', '監視ホストを削除')}
                  </h3>
                  <p className="text-xs text-[var(--nims-muted)]">
                    {tx('ยืนยันการลบเครื่องนี้จากระบบ Resource Monitor', 'Permanent host monitor removal', '永久移除此主机监控', 'この監視ホストを削除します')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={deletingHost}
                onClick={() => setDeleteTargetHost(null)}
                className="p-1 rounded-lg text-[var(--nims-muted)] hover:text-[var(--nims-text)] hover:bg-slate-500/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl border border-[var(--nims-border)] bg-slate-500/5 px-3.5 py-2.5 space-y-1">
              <div className="text-sm font-semibold text-[var(--nims-text)]">
                {deleteTargetHost.device.name}
              </div>
              <div className="text-xs font-mono text-[var(--nims-muted)]">
                {deleteTargetHost.device.site?.siteCode || '-'} • {deleteTargetHost.device.managementIp || '-'} • {deleteTargetHost.platform}
              </div>
            </div>

            <p className="text-xs text-[var(--nims-muted)] leading-relaxed">
              {tx(
                'ประวัติ Log สถานะ (CPU/RAM/Disk/NIC) และ Alert ของเครื่องนี้ใน Server Monitor จะถูกลบออกทั้งหมด (ข้อมูลเครื่องในคลังอุปกรณ์หลักยังคงอยู่)',
                'All Server Monitor telemetry history and alerts for this host will be deleted (the device record in Inventory remains).',
              )}
            </p>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={deletingHost}
                onClick={() => setDeleteTargetHost(null)}
                className="px-4 py-2 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-surface)] text-xs font-semibold text-[var(--nims-text)] hover:bg-slate-500/10 cursor-pointer transition"
              >
                {tx('ยกเลิก', 'Cancel', '取消', 'キャンセル')}
              </button>
              <button
                type="button"
                disabled={deletingHost}
                onClick={() => void handleConfirmDeleteHost()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer transition"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{deletingHost ? tx('กำลังลบ...', 'Deleting...', '删除中...', '削除中...') : tx('ลบ', 'Delete', '删除', '削除')}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
