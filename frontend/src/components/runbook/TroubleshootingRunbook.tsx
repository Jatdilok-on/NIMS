'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { formatThaiTimeDate } from '@/lib/dateFormat';
import { SearchableSelect } from '@/components/common/SearchableSelect';
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  Camera,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Cpu,
  HardDrive,
  Network,
  Pencil,
  Plus,
  Printer,
  Radio,
  RotateCcw,
  Server,
  TrainFront,
  Trash2,
  Upload,
  Wifi,
  Wrench,
  X,
  ZoomIn,
} from 'lucide-react';
import { ConfirmActionModal } from '@/components/common/ConfirmActionModal';
import { apiFetch, ApiError, apiUploadWithProgress, copyTextSafe } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { getDeviceLedClass, isDeviceAgentLive } from '@/lib/deviceTelemetry';
import { useI18n } from '@/lib/i18n';
import { Device, Site } from '@/lib/types';
import { RunbookVisualDiagram, parsePathToNodes } from './RunbookVisualDiagram';
import { RunbookCaseAnimation } from './RunbookCaseAnimation';

type RunbookIconType =
  | 'CRANE'
  | 'AMR'
  | 'SHUTTLE'
  | 'PLC'
  | 'AP'
  | 'CLIENT'
  | 'SWITCH'
  | 'SERVER'
  | 'CAMERA'
  | 'OTHER';

type PingStageResult = 'UNCHECKED' | 'OK' | 'FAIL';

interface PingRule {
  condition: string;
  meaning: string;
}

interface RunbookGuide {
  id: string;
  codeBadge: string;
  iconType: RunbookIconType;
  thTitle: string;
  enTitle: string;
  thPath: string;
  enPath: string;
  thPhysical: string[];
  enPhysical: string[];
  thNetworkMatrix: PingRule[];
  enNetworkMatrix: PingRule[];
  thSelfFix: string[];
  enSelfFix: string[];
  thEscalate: string[];
  enEscalate: string[];
  imageFile?: string | null;
  updatedBy?: string | null;
  updatedAt?: string | null;
}

const ICON_OPTIONS: Array<{ type: RunbookIconType; label: string }> = [
  { type: 'CRANE', label: 'Crane' },
  { type: 'AMR', label: 'AMR / AGV' },
  { type: 'SHUTTLE', label: 'Shuttle' },
  { type: 'PLC', label: 'PLC' },
  { type: 'AP', label: 'AP / Wi-Fi' },
  { type: 'CLIENT', label: 'Client / Bridge' },
  { type: 'SWITCH', label: 'Switch' },
  { type: 'SERVER', label: 'Server' },
  { type: 'CAMERA', label: 'Camera' },
  { type: 'OTHER', label: 'Tool / Other' },
];

const PHYSICAL_ITEMS = [
  { key: 'power', th: 'ไฟเลี้ยง Power / RUN ติดปกติ (ไม่ดับ)', en: 'Power / RUN LED is ON normally' },
  { key: 'estop', th: 'ไม่ติด E-Stop / Safety Bumper / Error หน้าตู้', en: 'No E-Stop / Safety Lock / Cabinet Error' },
  { key: 'lan', th: 'ไฟพอร์ตสาย LAN (Link/ACT) ติดหรือกระพริบ', en: 'LAN Port Link/ACT LED is ON/Blinking' },
  { key: 'rf', th: 'เสา Wi-Fi แน่น / หน้าจาน Bridge ไม่ถูกบังแนวคลื่น', en: 'Wi-Fi antenna tight / Bridge LoS unobstructed' },
];

function renderGuideIcon(iconType: RunbookIconType, className = 'h-4 w-4') {
  switch (iconType) {
    case 'CRANE':
      return <HardDrive className={className} />;
    case 'AMR':
      return <Bot className={className} />;
    case 'SHUTTLE':
      return <TrainFront className={className} />;
    case 'PLC':
      return <Cpu className={className} />;
    case 'AP':
      return <Wifi className={className} />;
    case 'CLIENT':
      return <Radio className={className} />;
    case 'SWITCH':
      return <Network className={className} />;
    case 'SERVER':
      return <Server className={className} />;
    case 'CAMERA':
      return <Camera className={className} />;
    default:
      return <Wrench className={className} />;
  }
}

function linesToArray(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

export function TroubleshootingRunbook() {
  const { user } = useAuth();
  const { lang, t } = useI18n();
  const isTh = lang === 'th';

  const canEdit =
    user?.roleCode === 'SUPER_ADMIN' ||
    user?.roleCode === 'SITE_ADMIN' ||
    user?.roleCode === 'NETWORK_ENGINEER';
  const canResetDefaults =
    user?.roleCode === 'SUPER_ADMIN' || user?.roleCode === 'SITE_ADMIN';

  const [viewMode, setViewMode] = useState<'GUIDE' | 'TICKET'>('GUIDE');
  const [guides, setGuides] = useState<RunbookGuide[]>([]);
  const [selectedGuideId, setSelectedGuideId] = useState<string>('SRM');
  const [loadingGuides, setLoadingGuides] = useState(true);
  const [diagramDirection, setDiagramDirection] = useState<'PING' | 'FIELD'>('PING');
  const [diagramFailedIdx, setDiagramFailedIdx] = useState<number | null>(null);

  useEffect(() => {
    setDiagramFailedIdx(null);
  }, [selectedGuideId]);

  // Modal state for Easy Add / Edit
  const [editingGuide, setEditingGuide] = useState<RunbookGuide | 'NEW' | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<RunbookGuide | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [zoomPhotoUrl, setZoomPhotoUrl] = useState<string | null>(null);

  // Escalation Ticket Builder & Live IP Helper state
  const [sites, setSites] = useState<Site[]>([]);
  const [siteDevices, setSiteDevices] = useState<Device[]>([]);
  const [siteId, setSiteId] = useState('');
  const [lookupSearch, setLookupSearch] = useState('');
  const [copiedPingIp, setCopiedPingIp] = useState<string | null>(null);
  const [deviceType, setDeviceType] = useState<string>('SRM');
  const [selectedDeviceId, setSelectedDeviceId] = useState('');
  const [customUnit, setCustomUnit] = useState('');
  const [scope, setScope] = useState<'SINGLE' | 'ZONE' | 'FACTORY'>('SINGLE');
  const [symptomPattern, setSymptomPattern] = useState<'DOWN' | 'FLAPPING' | 'LATENCY'>('DOWN');
  const [physChecks, setPhysChecks] = useState<Record<string, boolean>>({
    power: false,
    estop: false,
    lan: false,
    rf: false,
  });
  const [pingStages, setPingStages] = useState<{
    s1: { status: PingStageResult; ms: string };
    s2: { status: PingStageResult; ms: string };
    s3: { status: PingStageResult; ms: string };
    s4: { status: PingStageResult; ms: string };
  }>({
    s1: { status: 'UNCHECKED', ms: '' },
    s2: { status: 'UNCHECKED', ms: '' },
    s3: { status: 'UNCHECKED', ms: '' },
    s4: { status: 'UNCHECKED', ms: '' },
  });
  const [notes, setNotes] = useState('');
  const [copied, setCopied] = useState(false);

  const loadGuides = useCallback(async () => {
    try {
      const res = await apiFetch<{ guides: RunbookGuide[] }>('/runbook');
      const list = res.guides || [];
      setGuides(list);
      if (list.length > 0) {
        setSelectedGuideId((prev) =>
          list.some((g) => g.id === prev) ? prev : list[0].id,
        );
        setDeviceType((prev) =>
          list.some((g) => g.id === prev) ? prev : list[0].id,
        );
      }
    } catch {
      // ignore
    } finally {
      setLoadingGuides(false);
    }
  }, []);

  useEffect(() => {
    loadGuides();
    apiFetch<{ sites: Site[] }>('/sites')
      .then((res) => setSites(res.sites || []))
      .catch(() => {});
  }, [loadGuides]);

  useEffect(() => {
    if (!siteId) {
      setSiteDevices([]);
      setSelectedDeviceId('');
      return;
    }
    let cancelled = false;
    setSelectedDeviceId('');
    const fetchDevices = () => {
      apiFetch<{ devices: Device[] }>(`/devices?siteId=${encodeURIComponent(siteId)}`)
        .then((res) => {
          if (!cancelled) setSiteDevices(res.devices || []);
        })
        .catch(() => {
          if (!cancelled) setSiteDevices([]);
        });
    };
    fetchDevices();
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      fetchDevices();
    }, 15_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [siteId]);

  const activeGuide = useMemo(
    () => guides.find((g) => g.id === selectedGuideId) || guides[0] || null,
    [guides, selectedGuideId],
  );

  const selectedSite = useMemo(() => sites.find((s) => s.id === siteId) || null, [sites, siteId]);
  const selectedDevice = useMemo(
    () => siteDevices.find((d) => d.id === selectedDeviceId) || null,
    [siteDevices, selectedDeviceId],
  );

  const ticketStageLabels = useMemo(() => {
    const guideObj = guides.find((g) => g.id === deviceType);
    const parsed = guideObj
      ? parsePathToNodes(isTh ? guideObj.thPath : guideObj.enPath)
      : [];
    const defaults = [
      'Gateway / PLC Main',
      'Access Point / Bridge AP',
      'AP Client (RUTX10) / Bridge CL',
      'End Device (PLC / AMR / Barcode)',
    ];
    return [
      `1. ${parsed[0]?.label || defaults[0]}`,
      `2. ${parsed[1]?.label || defaults[1]}`,
      `3. ${parsed[2]?.label || defaults[2]}`,
      `4. ${parsed[3]?.label || defaults[3]}`,
    ] as const;
  }, [guides, deviceType, isTh]);

  const autoDiagnosis = useMemo(() => {
    const { s1, s2, s3, s4 } = pingStages;
    const [l1, l2, l3, l4] = ticketStageLabels;

    if (s1.status === 'FAIL') {
      return isTh
        ? `🔴 ตัดวงระดับต้นทาง (${l1}): เช็กไฟ Rack, Core/Access Switch และสายหลักก่อน`
        : `🔴 Upstream unreachable (${l1}): check main rack power, switches, and uplink first.`;
    }
    if (s2.status === 'FAIL') {
      return isTh
        ? `🟠 ด่านที่ 2 (${l2}) ไม่ตอบ: ส่งต่อทีม Network เช็กพอร์ต Switch PoE / สาย UTP หรือตัว AP`
        : `🟠 Stage 2 (${l2}) unreachable: escalate to Network Team to check Switch PoE port / UTP cable.`;
    }
    if (s3.status === 'FAIL') {
      return isTh
        ? `🟡 ด่านที่ 3 (${l3}) ขาด: เช็กไฟบนรถ/เครน, เสา Wi-Fi, มุมจาน Bridge หรือจุดอับสัญญาณโซนนั้น`
        : `🟡 Stage 3 (${l3}) broken: verify onboard power, antenna, LoS, or zone RF coverage.`;
    }
    if (s4.status === 'FAIL') {
      return isTh
        ? `🔵 ด่านที่ 4 (${l4}) ไม่ตอบ: สัญญาณก่อนหน้าถึงแล้ว — เช็กสาย LAN เส้นสั้นบนตัวเครื่องและไฟเลี้ยงปลายทาง`
        : `🔵 Stage 4 (${l4}) down: upstream links OK — check short onboard LAN patch cable and device power.`;
    }
    if (s1.status === 'OK' && s2.status === 'OK' && s3.status === 'OK' && s4.status === 'OK') {
      if (symptomPattern === 'FLAPPING') {
        return isTh
          ? '🟡 Ping ผ่าน แต่มีอาการหลุดเป็นช่วงๆ (Flapping): ส่งต่อทีม Network ตรวจ Roaming Handoff, สัญญาณรบกวน หรือขั้วสายหลวม'
          : '🟡 Ping passes now but flapping: escalate to Network Team to inspect roaming handoff, RF noise, or loose cable.';
      }
      if (symptomPattern === 'LATENCY') {
        return isTh
          ? '🟡 Ping ผ่าน แต่ดีเลย์สูง (High Latency): ส่งต่อทีม Network ตรวจ Bandwidth / Channel Interference หรือพอร์ต Error'
          : '🟡 Ping passes with high latency: escalate to Network Team to check RF interference or switch port errors.';
      }
      return isTh
        ? '🟢 Ping ครบ 4 ด่านปกติ: Network ไม่ขาด — ให้ตรวจ E-Stop, Safety, PLC Program หรือระบบ WCS/WMS แทน'
        : '🟢 All 4 Ping stages pass: Network path is healthy — check E-Stop, safety interlocks, PLC or WCS/WMS.';
    }
    if ([s1, s2, s3, s4].some((s) => s.status === 'OK')) {
      return isTh
        ? 'ℹ️ ด่านที่เลือกตอบสนองปกติ — กรุณาทดสอบด่านที่เหลือแล้วกด Reply OK หรือ Timeout เพื่อระบุจุดขาด'
        : 'ℹ️ Marked stages reply OK — test remaining stages and mark Reply OK or Timeout to isolate the fault.';
    }
    return isTh
      ? 'ℹ️ กรุณาเลือกผล Ping อย่างน้อยด่านที่ตรวจสอบ เพื่อช่วยระบุจุดที่น่าจะเสียให้อัตโนมัติ'
      : 'ℹ️ Mark the Ping stages you tested to receive an automatic layer-by-layer isolation hint.';
  }, [pingStages, ticketStageLabels, symptomPattern, isTh]);

  const formattedSummary = useMemo(() => {
    const siteLabel = selectedSite ? `${selectedSite.siteCode} (${selectedSite.siteName})` : '-';
    const guideObj = guides.find((g) => g.id === deviceType);
    const typeLabel = guideObj ? (isTh ? guideObj.thTitle : guideObj.enTitle) : deviceType;
    const unitLabel = selectedDevice
      ? `${selectedDevice.name} [${selectedDevice.managementIp || 'No IP'}]${
          selectedDevice.vlan ? ` | VLAN ${selectedDevice.vlan}` : ''
        }${selectedDevice.location ? ` | ${selectedDevice.location}` : ''}`
      : customUnit.trim() || '-';
    const scopeLabel =
      scope === 'SINGLE'
        ? t('runbook.scopeSingle')
        : scope === 'ZONE'
          ? t('runbook.scopeZone')
          : t('runbook.scopeFactory');
    const patternLabel =
      symptomPattern === 'DOWN'
        ? isTh
          ? 'ดับสนิท (Hard Down)'
          : 'Hard Down'
        : symptomPattern === 'FLAPPING'
          ? isTh
            ? 'หลุดเป็นช่วงๆ (Flapping)'
            : 'Intermittent / Flapping'
          : isTh
            ? 'ช้า / ดีเลย์ (High Latency)'
            : 'Slow / High Latency';

    const fmtPing = (label: string, p: { status: PingStageResult; ms: string }) => {
      const icon = p.status === 'OK' ? '✅ OK' : p.status === 'FAIL' ? '❌ Timeout' : '⬜ N/A';
      const msPart = p.status === 'OK' && p.ms.trim() ? ` (${p.ms.trim()}ms)` : '';
      return `- ${label}: ${icon}${msPart}`;
    };

    const checkedPhys = PHYSICAL_ITEMS.map(
      (item) => `${physChecks[item.key] ? '✅' : '⬜'} ${isTh ? item.th : item.en}`,
    ).join('\n');

    return [
      `[NIMS IT Service → Network Escalation]`,
      `Site: ${siteLabel}`,
      `System/Type: ${typeLabel}`,
      `Unit / IP: ${unitLabel}`,
      `Scope: ${scopeLabel}`,
      `Pattern: ${patternLabel}`,
      ``,
      `Physical Inspection:`,
      checkedPhys,
      ``,
      `4-Stage Ping Triage:`,
      fmtPing(ticketStageLabels[0], pingStages.s1),
      fmtPing(ticketStageLabels[1], pingStages.s2),
      fmtPing(ticketStageLabels[2], pingStages.s3),
      fmtPing(ticketStageLabels[3], pingStages.s4),
      ``,
      `Assessment: ${autoDiagnosis}`,
      ...(notes.trim() ? [`Notes: ${notes.trim()}`] : []),
    ].join('\n');
  }, [
    selectedSite,
    guides,
    deviceType,
    selectedDevice,
    customUnit,
    scope,
    symptomPattern,
    t,
    physChecks,
    isTh,
    ticketStageLabels,
    pingStages,
    autoDiagnosis,
    notes,
  ]);

  const handleCopySummary = async () => {
    try {
      await copyTextSafe(formattedSummary);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleCopyPingCommand = async (ip: string) => {
    try {
      await copyTextSafe(`ping -n 5 ${ip}`);
      setCopiedPingIp(ip);
      setTimeout(() => setCopiedPingIp(null), 1800);
    } catch {
      // ignore
    }
  };

  const resetBuilder = () => {
    setSelectedDeviceId('');
    setCustomUnit('');
    setScope('SINGLE');
    setSymptomPattern('DOWN');
    setPhysChecks({ power: false, estop: false, lan: false, rf: false });
    setPingStages({
      s1: { status: 'UNCHECKED', ms: '' },
      s2: { status: 'UNCHECKED', ms: '' },
      s3: { status: 'UNCHECKED', ms: '' },
      s4: { status: 'UNCHECKED', ms: '' },
    });
    setNotes('');
  };

  const confirmDeleteGuide = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setActionError(null);
    try {
      const res = await apiFetch<{ guides: RunbookGuide[] }>(
        `/runbook/${encodeURIComponent(deleteTarget.id)}`,
        { method: 'DELETE' },
      );
      const nextList = res.guides || [];
      setGuides(nextList);
      if (nextList.length > 0) {
        if (!nextList.some((g) => g.id === selectedGuideId)) {
          setSelectedGuideId(nextList[0].id);
        }
        if (!nextList.some((g) => g.id === deviceType)) {
          setDeviceType(nextList[0].id);
        }
      }
      setDeleteTarget(null);
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Failed to delete guide');
    } finally {
      setDeleting(false);
    }
  };

  const confirmResetDefaults = async () => {
    setResetting(true);
    setActionError(null);
    try {
      const res = await apiFetch<{ guides: RunbookGuide[] }>('/runbook/reset-defaults', {
        method: 'POST',
      });
      const nextList = res.guides || [];
      setGuides(nextList);
      if (nextList.length > 0) {
        setSelectedGuideId(nextList[0].id);
        setDeviceType(nextList[0].id);
      }
      setShowResetConfirm(false);
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Failed to reset defaults');
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2.5">
            <ClipboardCheck className="h-6 w-6 text-blue-600" />
            {t('runbook.title')}
          </h1>
          <p className="text-sm text-slate-500 mt-1 max-w-3xl">{t('runbook.subtitle')}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          {canEdit && viewMode === 'GUIDE' && (
            <button
              type="button"
              onClick={() => setEditingGuide('NEW')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              {t('runbook.addGuide')}
            </button>
          )}
          {canResetDefaults && viewMode === 'GUIDE' && (
            <button
              type="button"
              onClick={() => {
                setActionError(null);
                setShowResetConfirm(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              {t('runbook.resetDefaults')}
            </button>
          )}
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setViewMode('GUIDE')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md cursor-pointer transition ${
                viewMode === 'GUIDE'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Wrench className="h-3.5 w-3.5" />
              {t('runbook.tabGuide')}
            </button>
            <button
              type="button"
              onClick={() => setViewMode('TICKET')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md cursor-pointer transition ${
                viewMode === 'TICKET'
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Network className="h-3.5 w-3.5" />
              {t('runbook.tabTicket')}
            </button>
          </div>
        </div>
      </div>

      {viewMode === 'GUIDE' ? (
        <>
          {/* Step 1: Scope Triage */}
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 print:p-3 space-y-3 print:space-y-2 break-inside-avoid">
            <h2 className="text-sm font-bold flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-500" />
              {t('runbook.step0Title')}
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 print:grid-cols-3 gap-3 print:gap-2 text-xs">
              <div className="p-3 rounded-lg border border-blue-200 dark:border-blue-900/60 bg-blue-50/50 dark:bg-blue-950/30">
                <div className="font-bold text-blue-700 dark:text-blue-300 mb-1">
                  1. {t('runbook.scopeSingle')}
                </div>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                  {isTh
                    ? 'เช่น AMR 1 คัน หรือ SRM 01 ตัวเดียว → มักเกิดจากไฟเครื่อง/แบต/E-Stop, สาย LAN เส้นสั้นบนตัวเครื่อง, หรือ AP Client ตัวนั้นหลุด'
                    : 'e.g. 1 AMR or 1 SRM crane → usually isolated to unit power/E-Stop, onboard patch cable, or that specific AP Client.'}
                </p>
              </div>
              <div className="p-3 rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/50 dark:bg-amber-950/30">
                <div className="font-bold text-amber-700 dark:text-amber-300 mb-1">
                  2. {t('runbook.scopeZone')}
                </div>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                  {isTh
                    ? 'เช่น AMR หยุดพร้อมกันหลายคัน หรือ Shuttle หยุดทั้งโซน → มักเกิดจาก Access Point โซนนั้นดับ, Access Switch, หรือ PLC Main'
                    : 'e.g. multiple AMRs or entire Shuttle aisle offline → check zone Access Point (PoE), zone Access Switch, or PLC Main.'}
                </p>
              </div>
              <div className="p-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50/50 dark:bg-red-950/30">
                <div className="font-bold text-red-700 dark:text-red-300 mb-1">
                  3. {t('runbook.scopeFactory')}
                </div>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                  {isTh
                    ? 'ทุกโซนหยุดพร้อมกัน → รีบตรวจ Core Switch, Gateway (เช่น .80.1 / .81.1 / .88.1) และ Server WMS / WCS ก่อน'
                    : 'All zones down together → inspect Core Switch, VLAN Gateways, and WMS / WCS host server first.'}
                </p>
              </div>
            </div>
          </div>

          {/* Step 2: 4-Stage Sequential Ping */}
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 print:p-3 space-y-3 print:space-y-2 break-inside-avoid">
            <div>
              <h2 className="text-sm font-bold flex items-center gap-2">
                <Server className="h-4 w-4 text-cyan-600" />
                {t('runbook.step1Title')}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">{t('runbook.step1Hint')}</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 print:grid-cols-4 gap-2.5 print:gap-2 text-xs">
              {[
                {
                  step: '1',
                  title: 'Gateway / PLC Main',
                  sub: isTh ? 'เช็ก Core / Switch หลักและเส้นสายตู้ควบคุม' : 'Verify core switch & wired main PLC',
                  color: 'border-slate-300 dark:border-slate-700',
                },
                {
                  step: '2',
                  title: 'Access Point / Bridge AP',
                  sub: isTh ? 'เช็กไฟ PoE และตัวกระจายสัญญาณฝั่งผนัง' : 'Verify PoE & fixed AP/Bridge side',
                  color: 'border-cyan-300 dark:border-cyan-800',
                },
                {
                  step: '3',
                  title: 'AP Client / Bridge CL',
                  sub: isTh ? 'เช็กลิงก์ Wi-Fi ถึงตัวรับบนเครน / รถ Shuttle' : 'Verify wireless reach to moving vehicle',
                  color: 'border-amber-300 dark:border-amber-800',
                },
                {
                  step: '4',
                  title: 'End Device (PLC / AMR / Barcode)',
                  sub: isTh ? 'เช็กสายบนตัวรถ/เครน และไฟเลี้ยงปลายทาง' : 'Verify onboard LAN & device health',
                  color: 'border-emerald-300 dark:border-emerald-800',
                },
              ].map((s, idx) => (
                <div
                  key={s.step}
                  className={`relative rounded-lg border ${s.color} p-3 bg-slate-50/60 dark:bg-slate-800/40`}
                >
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center justify-center h-5 w-5 rounded-full bg-blue-600 text-white text-[11px] font-bold">
                      {s.step}
                    </span>
                    {idx < 3 && <ArrowRight className="hidden lg:block h-4 w-4 text-slate-400" />}
                  </div>
                  <div className="font-bold mt-2">{s.title}</div>
                  <div className="text-slate-500 dark:text-slate-400 mt-0.5">{s.sub}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Step 3: Per-Device Check Selector, Live Site IP Helper & Guide Card */}
          <div className="space-y-3 print:break-before-page">
            <h2 className="text-sm font-bold flex items-center gap-2 print:break-after-avoid">
              <Wrench className="h-4 w-4 text-blue-600" />
              {t('runbook.step2Title')}
            </h2>

            {/* Plain-Language Quick Symptom Buttons */}
            <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3 space-y-2 print:hidden">
              <div className="text-[11px] font-bold text-slate-500">{t('runbook.symptomTitle')}</div>
              <div className="flex flex-wrap gap-1.5 text-xs">
                {[
                  { targetId: 'SRM', text: isTh ? '🏗️ เครน SRM หยุด / Bridge หลุด' : '🏗️ Crane SRM Stopped' },
                  { targetId: 'AMR', text: isTh ? '🤖 รถ AMR หยุดวิ่ง / สะดุด' : '🤖 AMR Stopped / Flapping' },
                  { targetId: 'SHU', text: isTh ? '🚋 รถ Shuttle / บาร์โค้ดไม่ยิง' : '🚋 Shuttle / Barcode Issue' },
                  { targetId: 'RGV', text: isTh ? '🚃 รถ RGV หยุด / Wi-Fi hAP ax2 / Phoenix / RUTX10 หลุด' : '🚃 RGV Stopped / Client Drop' },
                  { targetId: 'PLC_MAIN', text: isTh ? '🏭 ตู้ PLC Main ไม่ตอบสนอง' : '🏭 PLC Main Unreachable' },
                  { targetId: 'ACCESS_POINT', text: isTh ? '📶 ตัวปล่อย Wi-Fi / AP ดับ' : '📶 Access Point Down' },
                  { targetId: 'AP_CLIENT', text: isTh ? '📡 AP Client / Bridge เชื่อมไม่ได้' : '📡 AP Client / Bridge Drop' },
                ]
                  .filter((btn) => guides.some((g) => g.id === btn.targetId))
                  .map((btn) => (
                    <button
                      key={btn.targetId}
                      type="button"
                      onClick={() => setSelectedGuideId(btn.targetId)}
                      className={`px-2.5 py-1 rounded-lg border text-xs font-medium cursor-pointer transition ${
                        activeGuide?.id === btn.targetId
                          ? 'bg-blue-50 border-blue-300 text-blue-700 dark:bg-blue-950/60 dark:border-blue-700 dark:text-blue-300 font-semibold'
                          : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {btn.text}
                    </button>
                  ))}
              </div>
            </div>

            {/* Live Site Device IP & Copy Ping Helper */}
            <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3 space-y-2.5 print:hidden">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold flex items-center gap-1.5 text-slate-700 dark:text-slate-200">
                  <Network className="h-3.5 w-3.5 text-emerald-600" />
                  {t('runbook.liveLookupTitle')}
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs w-full sm:w-auto">
                  <SearchableSelect
                    value={siteId}
                    onChange={setSiteId}
                    clearValue=""
                    headerTitle={t('runbook.siteSelect')}
                    placeholder={`-- ${t('runbook.siteSelect')} --`}
                    className="w-full sm:w-64"
                    inputClassName="!h-8 !rounded-lg !text-xs"
                    options={[
                      { value: '', label: `-- ${t('runbook.siteSelect')} --` },
                      ...sites.map((s) => ({
                        value: s.id,
                        badge: s.siteCode,
                        label: s.siteName,
                        searchText: `${s.siteCode} ${s.siteName}`,
                      })),
                    ]}
                  />
                  {siteId && (
                    <input
                      value={lookupSearch}
                      onChange={(e) => setLookupSearch(e.target.value)}
                      placeholder="Filter device / IP..."
                      className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent w-full sm:w-44"
                    />
                  )}
                </div>
              </div>

              {siteId && (
                <div className="max-h-44 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 border border-slate-100 dark:border-slate-800 rounded-lg">
                  {siteDevices
                    .filter((d) => {
                      if (!d.managementIp) return false;
                      if (!lookupSearch.trim()) return true;
                      const q = lookupSearch.toLowerCase();
                      return `${d.name} ${d.managementIp} ${d.category} ${d.location || ''}`
                        .toLowerCase()
                        .includes(q);
                    })
                    .slice(0, 20)
                    .map((d) => {
                      const live = isDeviceAgentLive(d);
                      return (
                      <div
                        key={d.id}
                        className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 text-xs hover:bg-slate-50 dark:hover:bg-slate-800/50"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            title={live ? 'Live Agent Ping Active' : 'Manual / No recent Agent ping'}
                            className={getDeviceLedClass(d.status, live)}
                          />
                          <span className="font-semibold truncate">{d.name}</span>
                          <span className="font-mono text-[11px] text-slate-500">{d.managementIp}</span>
                          <span
                            className={`text-[10px] px-1.5 py-0.5 rounded font-semibold ${
                              d.status === 'ONLINE'
                                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : d.status === 'OFFLINE'
                                  ? 'bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                                  : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                            }`}
                          >
                            {d.status}
                          </span>
                          {live && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-cyan-50 dark:bg-cyan-950/60 border border-cyan-200 dark:border-cyan-800 text-cyan-700 dark:text-cyan-300 text-[9px] font-mono font-bold">
                              AGENT{d.lastLatencyMs != null ? ` ${d.lastLatencyMs}ms` : ' LIVE'}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleCopyPingCommand(d.managementIp!)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-mono text-[11px] cursor-pointer"
                          >
                            {copiedPingIp === d.managementIp ? (
                              <>
                                <Check className="h-3 w-3 text-emerald-600" />
                                {t('runbook.copiedPingCmd')}
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3 text-blue-600" />
                                {t('runbook.copyPingCmd')}
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedDeviceId(d.id);
                              setCustomUnit(`${d.name} (${d.managementIp})`);
                              if (activeGuide) setDeviceType(activeGuide.id);
                              setViewMode('TICKET');
                            }}
                            className="px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-semibold text-[11px] hover:bg-emerald-100 cursor-pointer"
                          >
                            + Ticket
                          </button>
                        </div>
                      </div>
                      );
                    })}
                  {siteDevices.filter((d) => d.managementIp).length === 0 && (
                    <div className="p-3 text-center text-xs text-slate-400">
                      {isTh ? 'ไม่พบอุปกรณ์ที่มี IP ใน Site นี้' : 'No devices with management IP in this site.'}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-2 print:hidden">
              {guides.map((item) => {
                const active = activeGuide?.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedGuideId(item.id)}
                    className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                      active
                        ? 'bg-blue-600 border-blue-600 text-white shadow-sm'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {renderGuideIcon(item.iconType)}
                    <span>{isTh ? item.thTitle : item.enTitle}</span>
                  </button>
                );
              })}
            </div>

            {loadingGuides ? (
              <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 text-center text-xs text-slate-400">
                Loading runbook guides...
              </div>
            ) : activeGuide ? (
              <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 print:hidden">
                      <span className="px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-mono text-[11px] font-bold">
                        {activeGuide.codeBadge}
                      </span>
                      {activeGuide.updatedBy && (
                        <span className="text-[11px] text-slate-400">
                          {t('runbook.updatedBy')}: {activeGuide.updatedBy}
                          {activeGuide.updatedAt
                            ? ` • ${formatThaiTimeDate(activeGuide.updatedAt)}`
                            : ''}
                        </span>
                      )}
                    </div>
                    <h3 className="text-lg font-bold mt-1">
                      {isTh ? activeGuide.thTitle : activeGuide.enTitle}
                    </h3>
                    <div className="text-xs text-slate-500 font-mono mt-0.5">
                      Path: {isTh ? activeGuide.thPath : activeGuide.enPath}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 print:hidden">
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold cursor-pointer"
                    >
                      <Printer className="h-3.5 w-3.5 text-slate-600 dark:text-slate-300" />
                      {t('runbook.printBtn')}
                    </button>
                    {canEdit && (
                      <>
                        <button
                          type="button"
                          onClick={() => setEditingGuide(activeGuide)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold cursor-pointer"
                        >
                          <Pencil className="h-3.5 w-3.5 text-blue-600" />
                          {t('runbook.editGuide')}
                        </button>
                        {guides.length > 1 && (
                          <button
                            type="button"
                            onClick={() => {
                              setActionError(null);
                              setDeleteTarget(activeGuide);
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-red-200 dark:border-red-900 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 text-xs font-semibold cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            {t('runbook.deleteGuide')}
                          </button>
                        )}
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setDeviceType(activeGuide.id);
                        setViewMode('TICKET');
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                    >
                      <Network className="h-3.5 w-3.5" />
                      {t('runbook.tabTicket')}
                    </button>
                  </div>
                </div>

                {/* Visual Interactive Flow Diagram + LED Guide */}
                {(() => {
                  const rawDiagramNodes = parsePathToNodes(
                    isTh ? activeGuide.thPath : activeGuide.enPath,
                  );
                  const activeDiagramNodes =
                    diagramDirection === 'PING' || rawDiagramNodes.length <= 1
                      ? rawDiagramNodes
                      : [...rawDiagramNodes].reverse();
                  const failedNodeObj =
                    diagramFailedIdx !== null
                      ? activeDiagramNodes[diagramFailedIdx] ?? null
                      : null;

                  return (
                    <>
                      <RunbookVisualDiagram
                        guideId={activeGuide.id}
                        pathText={isTh ? activeGuide.thPath : activeGuide.enPath}
                        isTh={isTh}
                        direction={diagramDirection}
                        onDirectionChange={(dir) => {
                          setDiagramDirection(dir);
                          setDiagramFailedIdx(null);
                        }}
                        failedIdx={diagramFailedIdx}
                        onFailedIdxChange={(idx) => setDiagramFailedIdx(idx)}
                      />

                      {/* Animated Case Troubleshooting Illustration synced 1-to-1 with Check-Flow Diagram */}
                      <RunbookCaseAnimation
                        guideId={activeGuide.id}
                        iconType={activeGuide.iconType}
                        isTh={isTh}
                        diagramNodes={activeDiagramNodes}
                        failedIdx={diagramFailedIdx}
                        failedNode={failedNodeObj}
                        onSyncFailedIdx={(idx) => setDiagramFailedIdx(idx)}
                      />
                    </>
                  );
                })()}

                {/* Optional Field Photo uploaded by Network Engineer / Admin */}
                {activeGuide.imageFile && (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 p-3.5 space-y-2">
                    <div className="flex items-center justify-between text-xs font-bold text-slate-600 dark:text-slate-300">
                      <span className="flex items-center gap-1.5">
                        <Camera className="h-4 w-4 text-blue-600" />
                        {t('runbook.fieldPhotoTitle')}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setZoomPhotoUrl(
                            `/api/runbook/images/${encodeURIComponent(activeGuide.imageFile!)}`,
                          )
                        }
                        className="inline-flex items-center gap-1 text-[11px] text-blue-600 hover:underline cursor-pointer print:hidden"
                      >
                        <ZoomIn className="h-3.5 w-3.5" />
                        Zoom
                      </button>
                    </div>
                    <img
                      src={`/api/runbook/images/${encodeURIComponent(activeGuide.imageFile)}`}
                      alt={isTh ? activeGuide.thTitle : activeGuide.enTitle}
                      onClick={() =>
                        setZoomPhotoUrl(
                          `/api/runbook/images/${encodeURIComponent(activeGuide.imageFile!)}`,
                        )
                      }
                      className="max-h-72 w-auto rounded-lg border border-slate-200 dark:border-slate-700 cursor-zoom-in object-contain bg-white dark:bg-slate-950"
                    />
                  </div>
                )}

                <div className="grid grid-cols-1 lg:grid-cols-2 print:grid-cols-2 gap-5 print:gap-3 break-inside-avoid">
                  <div className="space-y-2">
                    <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                      {t('runbook.physicalLabel')}
                    </h4>
                    <ul className="space-y-2 text-xs">
                      {(isTh ? activeGuide.thPhysical : activeGuide.enPhysical).map((line, i) => (
                        <li
                          key={i}
                          className="flex items-start gap-2 p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800"
                        >
                          <CheckCircle2 className="h-4 w-4 text-blue-600 shrink-0 mt-0.5" />
                          <span className="leading-relaxed">{line}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="space-y-2">
                    <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                      {t('runbook.networkLabel')}
                    </h4>
                    <div className="space-y-2 text-xs">
                      {(isTh ? activeGuide.thNetworkMatrix : activeGuide.enNetworkMatrix).map(
                        (row, i) => (
                          <div
                            key={i}
                            className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/40 dark:bg-slate-800/30"
                          >
                            <div className="font-bold text-slate-800 dark:text-slate-100">
                              {row.condition}
                            </div>
                            <div className="text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
                              → {row.meaning}
                            </div>
                          </div>
                        ),
                      )}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2">
                  <div className="rounded-lg p-3.5 bg-emerald-50/60 dark:bg-emerald-950/25 border border-emerald-200 dark:border-emerald-900/60 text-xs space-y-1.5">
                    <div className="font-bold text-emerald-700 dark:text-emerald-300">
                      🛠️ {t('runbook.actionSelf')}
                    </div>
                    {(isTh ? activeGuide.thSelfFix : activeGuide.enSelfFix).map((item, idx) => (
                      <div key={idx} className="text-slate-700 dark:text-slate-200">
                        • {item}
                      </div>
                    ))}
                  </div>

                  <div className="rounded-lg p-3.5 bg-amber-50/60 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-900/60 text-xs space-y-1.5">
                    <div className="font-bold text-amber-700 dark:text-amber-300">
                      📩 {t('runbook.actionEscalate')}
                    </div>
                    {(isTh ? activeGuide.thEscalate : activeGuide.enEscalate).map((item, idx) => (
                      <div key={idx} className="text-slate-700 dark:text-slate-200">
                        • {item}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        </>
      ) : (
        /* Interactive 4-Stage Escalation Ticket Builder */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold">{t('runbook.step3Title')}</h2>
              <button
                type="button"
                onClick={resetBuilder}
                className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-700 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                {t('runbook.resetForm')}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-semibold mb-1 text-slate-600 dark:text-slate-300">
                  {t('runbook.siteSelect')}
                </label>
                <SearchableSelect
                  value={siteId}
                  onChange={(next) => {
                    setSiteId(next);
                    setSelectedDeviceId('');
                  }}
                  clearValue=""
                  headerTitle={t('runbook.siteSelect')}
                  placeholder={`-- ${t('runbook.siteSelect')} --`}
                  inputClassName="!h-9 !rounded-lg !text-xs"
                  options={[
                    { value: '', label: `-- ${t('runbook.siteSelect')} --` },
                    ...sites.map((s) => ({
                      value: s.id,
                      badge: s.siteCode,
                      label: s.siteName,
                      searchText: `${s.siteCode} ${s.siteName}`,
                    })),
                  ]}
                />
              </div>
              {selectedDevice && (
                <div className="sm:col-span-2 flex flex-wrap items-center gap-2 text-[11px] px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                  <span className="font-mono font-bold text-blue-600 dark:text-blue-400">
                    IP: {selectedDevice.managementIp || '-'}
                  </span>
                  <span className="text-slate-400">•</span>
                  <span className="font-mono">VLAN: {selectedDevice.vlan || '-'}</span>
                  <span className="text-slate-400">•</span>
                  <span>Location: {selectedDevice.location || '-'}</span>
                  <span className="text-slate-400">•</span>
                  <span className="font-semibold">{selectedDevice.status}</span>
                </div>
              )}

              <div>
                <label className="block font-semibold mb-1 text-slate-600 dark:text-slate-300">
                  {t('runbook.deviceTypeLabel')}
                </label>
                <SearchableSelect
                  value={deviceType}
                  onChange={setDeviceType}
                  clearable={false}
                  headerTitle={t('runbook.deviceTypeLabel')}
                  inputClassName="!h-9 !rounded-lg !text-xs"
                  options={guides.map((g) => ({
                    value: g.id,
                    label: isTh ? g.thTitle : g.enTitle,
                  }))}
                />
              </div>

              {siteDevices.length > 0 && (
                <div>
                  <label className="block font-semibold mb-1 text-slate-600 dark:text-slate-300">
                    {t('runbook.deviceSelect')}
                  </label>
                  <SearchableSelect
                    value={selectedDeviceId}
                    onChange={(next) => {
                      setSelectedDeviceId(next);
                      if (next) setCustomUnit('');
                    }}
                    clearValue=""
                    headerTitle={t('runbook.deviceSelect')}
                    placeholder={`-- ${t('runbook.deviceSelect')} --`}
                    inputClassName="!h-9 !rounded-lg !text-xs"
                    options={[
                      { value: '', label: `-- ${t('runbook.deviceSelect')} --` },
                      ...siteDevices.map((d) => ({
                        value: d.id,
                        label: d.name,
                        meta: `${d.managementIp || 'No IP'} • ${d.status}`,
                        searchText: `${d.name} ${d.managementIp || ''} ${d.status}`,
                      })),
                    ]}
                  />
                </div>
              )}

              <div className={siteDevices.length > 0 ? '' : 'sm:col-span-2'}>
                <label className="block font-semibold mb-1 text-slate-600 dark:text-slate-300">
                  {t('runbook.customUnit')}
                </label>
                <input
                  value={customUnit}
                  onChange={(e) => {
                    setCustomUnit(e.target.value);
                    if (selectedDeviceId) setSelectedDeviceId('');
                  }}
                  placeholder="e.g. SRM-02 / AMR #24 / 192.168.88.42"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <div className="font-semibold mb-1.5 text-slate-600 dark:text-slate-300">
                  {t('runbook.scopeLabel')}
                </div>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      ['SINGLE', t('runbook.scopeSingle')],
                      ['ZONE', t('runbook.scopeZone')],
                      ['FACTORY', t('runbook.scopeFactory')],
                    ] as const
                  ).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setScope(val)}
                      className={`px-3 py-1.5 rounded-lg border font-semibold cursor-pointer ${
                        scope === val
                          ? 'bg-blue-600 border-blue-600 text-white'
                          : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="font-semibold mb-1.5 text-slate-600 dark:text-slate-300">
                  {isTh ? 'ลักษณะอาการ (Pattern)' : 'Symptom Pattern'}
                </div>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      ['DOWN', isTh ? 'ดับสนิท (Down)' : 'Hard Down'],
                      ['FLAPPING', isTh ? 'หลุดเป็นช่วงๆ' : 'Flapping'],
                      ['LATENCY', isTh ? 'ช้า / ดีเลย์' : 'High Latency'],
                    ] as const
                  ).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setSymptomPattern(val)}
                      className={`px-3 py-1.5 rounded-lg border font-semibold cursor-pointer ${
                        symptomPattern === val
                          ? 'bg-indigo-600 border-indigo-600 text-white'
                          : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="text-xs space-y-2">
              <div className="font-semibold text-slate-600 dark:text-slate-300">
                {t('runbook.physChecks')}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {PHYSICAL_ITEMS.map((item) => (
                  <label
                    key={item.key}
                    className="flex items-start gap-2 p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50"
                  >
                    <input
                      type="checkbox"
                      className="mt-0.5"
                      checked={Boolean(physChecks[item.key])}
                      onChange={(e) =>
                        setPhysChecks((prev) => ({ ...prev, [item.key]: e.target.checked }))
                      }
                    />
                    <span>{isTh ? item.th : item.en}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="text-xs space-y-2">
              <div className="font-semibold text-slate-600 dark:text-slate-300">
                {t('runbook.ping4Title')}
              </div>
              {(
                [
                  ['s1', ticketStageLabels[0]],
                  ['s2', ticketStageLabels[1]],
                  ['s3', ticketStageLabels[2]],
                  ['s4', ticketStageLabels[3]],
                ] as const
              ).map(([stageKey, stageLabel]) => {
                const st = pingStages[stageKey];
                return (
                  <div
                    key={stageKey}
                    className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg border border-slate-200 dark:border-slate-700"
                  >
                    <span className="font-medium">{stageLabel}</span>
                    <div className="flex items-center gap-1.5">
                      {(['OK', 'FAIL', 'UNCHECKED'] as const).map((statusVal) => (
                        <button
                          key={statusVal}
                          type="button"
                          onClick={() =>
                            setPingStages((prev) => ({
                              ...prev,
                              [stageKey]: { ...prev[stageKey], status: statusVal },
                            }))
                          }
                          className={`px-2 py-1 rounded text-[11px] font-bold border cursor-pointer ${
                            st.status === statusVal
                              ? statusVal === 'OK'
                                ? 'bg-emerald-600 border-emerald-600 text-white'
                                : statusVal === 'FAIL'
                                  ? 'bg-red-600 border-red-600 text-white'
                                  : 'bg-slate-600 border-slate-600 text-white'
                              : 'border-slate-200 dark:border-slate-700 text-slate-500'
                          }`}
                        >
                          {statusVal === 'OK'
                            ? 'Reply OK'
                            : statusVal === 'FAIL'
                              ? 'Timeout'
                              : 'N/A'}
                        </button>
                      ))}
                      {st.status === 'OK' && (
                        <input
                          value={st.ms}
                          onChange={(e) =>
                            setPingStages((prev) => ({
                              ...prev,
                              [stageKey]: { ...prev[stageKey], ms: e.target.value },
                            }))
                          }
                          placeholder="ms"
                          className="w-14 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-transparent text-[11px] font-mono text-center"
                        />
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="text-xs">
              <label className="block font-semibold mb-1 text-slate-600 dark:text-slate-300">
                {t('runbook.notesLabel')}
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={
                  isTh
                    ? 'เช่น รถหยุดที่ซอย B3 เสา 14 เวลา 14:10 น. ไฟตัว AP กระพริบสีส้ม'
                    : 'e.g. Stopped at Aisle B3 Pillar 14 at 14:10, AP LED blinking amber'
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
              />
            </div>
          </div>

          <div className="lg:col-span-5 space-y-4">
            <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2">
              <div className="text-xs font-bold uppercase tracking-wide text-slate-500">
                {t('runbook.diagnosisLabel')}
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs font-medium leading-relaxed">
                {autoDiagnosis}
              </div>
            </div>

            <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
                  Escalation Ticket Preview
                </span>
                <button
                  type="button"
                  onClick={handleCopySummary}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                >
                  {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? t('runbook.copiedSummary') : t('runbook.copySummary')}
                </button>
              </div>
              <pre className="p-3 rounded-lg bg-slate-950 text-slate-100 text-[11px] font-mono whitespace-pre-wrap overflow-x-auto leading-relaxed">
                {formattedSummary}
              </pre>
            </div>
          </div>
        </div>
      )}

      {/* Easy Add / Edit Guide Modal */}
      {editingGuide && (
        <RunbookEditorModal
          initialGuide={editingGuide === 'NEW' ? null : editingGuide}
          onClose={() => setEditingGuide(null)}
          onSaved={(nextGuides, focusId) => {
            setGuides(nextGuides);
            if (focusId) setSelectedGuideId(focusId);
            setEditingGuide(null);
          }}
        />
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <ConfirmActionModal
          title={t('runbook.deleteConfirmTitle')}
          itemName={isTh ? deleteTarget.thTitle : deleteTarget.enTitle}
          badgeText={deleteTarget.codeBadge}
          message={t('runbook.deleteConfirmDesc')}
          confirmLabel={t('runbook.deleteGuide')}
          variant="danger"
          loading={deleting}
          error={actionError}
          onCancel={() => {
            if (!deleting) {
              setDeleteTarget(null);
              setActionError(null);
            }
          }}
          onConfirm={confirmDeleteGuide}
        />
      )}

      {/* Reset Defaults Confirmation Modal */}
      {showResetConfirm && (
        <ConfirmActionModal
          title={t('runbook.resetConfirmTitle')}
          message={t('runbook.resetConfirmDesc')}
          confirmLabel={t('runbook.resetDefaults')}
          variant="danger"
          loading={resetting}
          error={actionError}
          onCancel={() => {
            if (!resetting) {
              setShowResetConfirm(false);
              setActionError(null);
            }
          }}
          onConfirm={confirmResetDefaults}
        />
      )}

      {/* Photo Zoom Lightbox */}
      {zoomPhotoUrl && (
        <div
          onClick={() => setZoomPhotoUrl(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 cursor-zoom-out print:hidden"
        >
          <img
            src={zoomPhotoUrl}
            alt="Field reference"
            className="max-w-full max-h-[90vh] rounded-xl shadow-2xl object-contain bg-white"
          />
        </div>
      )}
    </div>
  );
}

function RunbookEditorModal({
  initialGuide,
  onClose,
  onSaved,
}: {
  initialGuide: RunbookGuide | null;
  onClose: () => void;
  onSaved: (guides: RunbookGuide[], focusId?: string) => void;
}) {
  const { t } = useI18n();
  const isNew = !initialGuide;

  const [thTitle, setThTitle] = useState(initialGuide?.thTitle || '');
  const [codeBadge, setCodeBadge] = useState(initialGuide?.codeBadge || '');
  const [iconType, setIconType] = useState<RunbookIconType>(initialGuide?.iconType || 'OTHER');
  const [thPath, setThPath] = useState(initialGuide?.thPath || '');
  const [thPhysicalText, setThPhysicalText] = useState(
    (initialGuide?.thPhysical || []).join('\n'),
  );
  const [pingRules, setPingRules] = useState<PingRule[]>(
    initialGuide?.thNetworkMatrix?.length
      ? initialGuide.thNetworkMatrix.map((r) => ({ ...r }))
      : [{ condition: '', meaning: '' }],
  );
  const [thSelfFixText, setThSelfFixText] = useState(
    (initialGuide?.thSelfFix || []).join('\n'),
  );
  const [thEscalateText, setThEscalateText] = useState(
    (initialGuide?.thEscalate || []).join('\n'),
  );

  // Optional English override
  const [showEnglishOverride, setShowEnglishOverride] = useState(false);
  const [enTitle, setEnTitle] = useState(
    initialGuide && initialGuide.enTitle !== initialGuide.thTitle ? initialGuide.enTitle : '',
  );
  const [enPath, setEnPath] = useState(
    initialGuide && initialGuide.enPath !== initialGuide.thPath ? initialGuide.enPath : '',
  );

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [clearImage, setClearImage] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!thTitle.trim() || !codeBadge.trim()) {
      setError('กรุณากรอกชื่อหัวข้อและป้ายย่อ (Title & Badge)');
      return;
    }

    setSaving(true);
    setError('');

    const cleanMatrix = pingRules
      .map((r) => ({ condition: r.condition.trim(), meaning: r.meaning.trim() }))
      .filter((r) => r.condition && r.meaning);

    const payload = {
      codeBadge: codeBadge.trim(),
      iconType,
      thTitle: thTitle.trim(),
      enTitle: enTitle.trim(),
      thPath: thPath.trim(),
      enPath: enPath.trim(),
      thPhysical: linesToArray(thPhysicalText),
      // Preserve existing distinct English content when editing unless cleared/overridden
      enPhysical:
        initialGuide && initialGuide.enPhysical?.length ? initialGuide.enPhysical : [],
      thNetworkMatrix: cleanMatrix,
      enNetworkMatrix:
        initialGuide && initialGuide.enNetworkMatrix?.length ? initialGuide.enNetworkMatrix : [],
      thSelfFix: linesToArray(thSelfFixText),
      enSelfFix:
        initialGuide && initialGuide.enSelfFix?.length ? initialGuide.enSelfFix : [],
      thEscalate: linesToArray(thEscalateText),
      enEscalate:
        initialGuide && initialGuide.enEscalate?.length ? initialGuide.enEscalate : [],
      clearImage,
    };

    try {
      let savedGuides: RunbookGuide[];
      let savedId: string;
      if (isNew) {
        const res = await apiFetch<{ guide: RunbookGuide; guides: RunbookGuide[] }>('/runbook', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        savedGuides = res.guides;
        savedId = res.guide.id;
      } else {
        const res = await apiFetch<{ guide: RunbookGuide; guides: RunbookGuide[] }>(
          `/runbook/${encodeURIComponent(initialGuide.id)}`,
          {
            method: 'PUT',
            body: JSON.stringify(payload),
          },
        );
        savedGuides = res.guides;
        savedId = res.guide.id;
      }

      if (photoFile) {
        const formData = new FormData();
        formData.append('image', photoFile);
        const imgRes = await apiUploadWithProgress<{ guide: RunbookGuide; guides: RunbookGuide[] }>(
          `/runbook/${encodeURIComponent(savedId)}/image`,
          formData,
        );
        savedGuides = imgRes.guides;
      }

      onSaved(savedGuides, savedId);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to save runbook guide');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-y-auto print:hidden">
      <div className="w-full max-w-3xl max-h-[92vh] overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
          <h3 className="text-lg font-bold flex items-center gap-2">
            <Wrench className="h-5 w-5 text-blue-600" />
            {isNew ? t('runbook.modalAddTitle') : t('runbook.modalEditTitle')}
          </h3>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold mb-1">{t('runbook.fieldTitle')}</label>
              <input
                required
                value={thTitle}
                onChange={(e) => setThTitle(e.target.value)}
                placeholder="เช่น กล้องวงจรปิดคลังสินค้า (IP Cam)"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">{t('runbook.fieldBadge')}</label>
              <input
                required
                value={codeBadge}
                onChange={(e) => setCodeBadge(e.target.value)}
                placeholder="เช่น CCTV • Camera"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold mb-1.5">{t('runbook.fieldIcon')}</label>
            <div className="flex flex-wrap gap-1.5">
              {ICON_OPTIONS.map((opt) => (
                <button
                  key={opt.type}
                  type="button"
                  onClick={() => setIconType(opt.type)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border font-medium cursor-pointer ${
                    iconType === opt.type
                      ? 'bg-blue-600 border-blue-600 text-white'
                      : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {renderGuideIcon(opt.type, 'h-3.5 w-3.5')}
                  <span>{opt.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block font-semibold mb-1">{t('runbook.fieldPath')}</label>
            <input
              value={thPath}
              onChange={(e) => setThPath(e.target.value)}
              placeholder="เช่น Core Switch → Access Switch (PoE) → กล้อง CCTV"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent font-mono"
            />
          </div>

          <div>
            <label className="block font-semibold mb-1">{t('runbook.fieldPhysical')}</label>
            <textarea
              rows={3}
              value={thPhysicalText}
              onChange={(e) => setThPhysicalText(e.target.value)}
              placeholder={'ตรวจสอบไฟสถานะ IR / Power ที่ตัวกล้อง\nตรวจสอบหัวสาย LAN PoE และสายไม่ขาด/หลวม'}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent leading-relaxed"
            />
          </div>

          {/* Easy Ping Matrix Row Builder */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="font-semibold">{t('runbook.fieldPingMatrix')}</label>
              <button
                type="button"
                onClick={() =>
                  setPingRules((prev) => [...prev, { condition: '', meaning: '' }])
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-semibold cursor-pointer hover:bg-blue-100"
              >
                <Plus className="h-3.5 w-3.5" />
                {t('runbook.addPingRule')}
              </button>
            </div>
            <div className="space-y-2">
              {pingRules.map((rule, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-start p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/30"
                >
                  <input
                    value={rule.condition}
                    onChange={(e) =>
                      setPingRules((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, condition: e.target.value } : r)),
                      )
                    }
                    placeholder={t('runbook.pingCondPlaceholder')}
                    className="sm:col-span-5 px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                  <input
                    value={rule.meaning}
                    onChange={(e) =>
                      setPingRules((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, meaning: e.target.value } : r)),
                      )
                    }
                    placeholder={t('runbook.pingMeanPlaceholder')}
                    className="sm:col-span-6 px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setPingRules((prev) =>
                        prev.length > 1 ? prev.filter((_, i) => i !== idx) : [{ condition: '', meaning: '' }],
                      )
                    }
                    className="sm:col-span-1 p-1.5 rounded text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 flex items-center justify-center cursor-pointer"
                    title="Remove rule"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold mb-1">{t('runbook.fieldSelfFix')}</label>
              <textarea
                rows={3}
                value={thSelfFixText}
                onChange={(e) => setThSelfFixText(e.target.value)}
                placeholder={'ขยับ/เปลี่ยนสาย LAN ฝั่งหน้างาน\nตรวจปลั๊กไฟและรีบูตอุปกรณ์ 1 ครั้ง'}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent leading-relaxed"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">{t('runbook.fieldEscalate')}</label>
              <textarea
                rows={3}
                value={thEscalateText}
                onChange={(e) => setThEscalateText(e.target.value)}
                placeholder={'ไฟพอร์ต Switch PoE ดับหรือ Ping ไม่เจอหลังเปลี่ยนสาย\nIP ชนหรืออุปกรณ์หลุดเป็นช่วงทุกวัน'}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent leading-relaxed"
              />
            </div>
          </div>

          {/* Optional Field Photo Upload */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-700 p-3 space-y-2 bg-slate-50/50 dark:bg-slate-800/30">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <label className="font-semibold flex items-center gap-1.5">
                <Camera className="h-4 w-4 text-blue-600" />
                {t('runbook.uploadPhoto')}
              </label>
              {initialGuide?.imageFile && !clearImage && !photoFile && (
                <button
                  type="button"
                  onClick={() => setClearImage(true)}
                  className="text-red-600 hover:underline font-semibold cursor-pointer"
                >
                  {t('runbook.removePhoto')}
                </button>
              )}
            </div>
            <p className="text-[11px] text-slate-500">{t('runbook.photoHint')}</p>
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 font-semibold cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800">
              <Upload className="h-3.5 w-3.5 text-blue-600" />
              <span>{photoFile ? photoFile.name : t('runbook.uploadPhoto')}</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0] || null;
                  setPhotoFile(f);
                  if (f) setClearImage(false);
                }}
              />
            </label>
          </div>

          {/* Optional English override collapse */}
          <div className="border-t border-slate-100 dark:border-slate-800 pt-2">
            <button
              type="button"
              onClick={() => setShowEnglishOverride((v) => !v)}
              className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
            >
              {showEnglishOverride ? '▾ ' : '▸ '}
              {t('runbook.optionalEn')}
            </button>
            {showEnglishOverride && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-2">
                <input
                  value={enTitle}
                  onChange={(e) => setEnTitle(e.target.value)}
                  placeholder="English Title (optional)"
                  className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
                />
                <input
                  value={enPath}
                  onChange={(e) => setEnPath(e.target.value)}
                  placeholder="English Connection Path (optional)"
                  className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent font-mono"
                />
              </div>
            )}
          </div>

          {error && (
            <div className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 font-semibold cursor-pointer disabled:opacity-40"
            >
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold disabled:opacity-50 cursor-pointer"
            >
              {saving ? t('common.saving') : t('common.save')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
