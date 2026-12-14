'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import {
  Activity,
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Eye,
  RefreshCw,
  ScrollText,
  Server,
  X,
} from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api';
import { formatThaiTimeDate } from '@/lib/dateFormat';
import { useI18n } from '@/lib/i18n';
import { SearchInputWithClear } from '@/components/common/SiteFilterBar';
import { SearchableSelect } from '@/components/common/SearchableSelect';

interface SiteDeviceLogRow {
  id: string;
  createdAt: string;
  username: string;
  action: string;
  module: string;
  deviceId?: string | null;
  deviceName?: string | null;
  deviceIp?: string | null;
  deviceCategory?: string | null;
  deviceLocation?: string | null;
  deviceVlan?: string | null;
  deviceStatus?: string | null;
  deviceModel?: string | null;
  deviceVendor?: string | null;
  details?: Record<string, unknown> | null;
  result: string;
}

interface SiteDeviceLogsResponse {
  logs: SiteDeviceLogRow[];
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
  summary: { totalEvents: number; changeCount: number; downCount: number; upCount: number };
}

function formatThaiBeInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const hh = pad(date.getHours());
  const mm = pad(date.getMinutes());
  const dd = pad(date.getDate());
  const mo = pad(date.getMonth() + 1);
  const yyyyBe = date.getFullYear() + 543;
  return `${hh}:${mm} ${dd}-${mo}-${yyyyBe}`;
}

function formatLocalIsoMinute(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function parseThaiBeDateTime(raw: string): Date | null {
  const m = raw
    .trim()
    .match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s+(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (!m) return null;
  const hh = Number(m[1]);
  const mi = Number(m[2]);
  const ss = m[3] ? Number(m[3]) : 0;
  const dd = Number(m[4]);
  const mo = Number(m[5]);
  let yyyy = Number(m[6]);
  if (yyyy >= 2400) yyyy -= 543;
  if (hh > 23 || mi > 59 || ss > 59 || mo < 1 || mo > 12 || dd < 1 || dd > 31) return null;
  const d = new Date(yyyy, mo - 1, dd, hh, mi, ss, 0);
  if (Number.isNaN(d.getTime()) || d.getMonth() !== mo - 1 || d.getDate() !== dd) return null;
  return d;
}

const THAI_MONTHS = [
  'มกราคม',
  'กุมภาพันธ์',
  'มีนาคม',
  'เมษายน',
  'พฤษภาคม',
  'มิถุนายน',
  'กรกฎาคม',
  'สิงหาคม',
  'กันยายน',
  'ตุลาคม',
  'พฤศจิกายน',
  'ธันวาคม',
];

const THAI_WEEKDAYS = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'];

function ThaiBeDateTimeField({
  value,
  onChange,
  placeholder,
  ariaLabel,
}: {
  value: string;
  onChange: (next: string) => void;
  placeholder: string;
  ariaLabel: string;
}) {
  const anchorRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const parsed = parseThaiBeDateTime(value);
  const isInvalid = Boolean(value.trim()) && !parsed;

  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const now = new Date();
  const [viewYear, setViewYear] = useState(() => (parsed ?? now).getFullYear());
  const [viewMonth, setViewMonth] = useState(() => (parsed ?? now).getMonth());

  const updatePosition = useCallback(() => {
    const rect = anchorRef.current?.getBoundingClientRect();
    if (!rect) return;
    const popW = 356;
    const popH = 328;
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - popW - 8));
    const top =
      rect.bottom + 6 + popH > window.innerHeight
        ? Math.max(8, rect.top - popH - 6)
        : rect.bottom + 6;
    setPos({ top, left });
  }, []);

  const toggleOpen = () => {
    if (!open) {
      const base = parsed ?? new Date();
      setViewYear(base.getFullYear());
      setViewMonth(base.getMonth());
      updatePosition();
    }
    setOpen((prev) => !prev);
  };

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        anchorRef.current?.contains(target) ||
        popoverRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };
    const handleResize = () => updatePosition();
    document.addEventListener('keydown', handleKey);
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('resize', handleResize);
    return () => {
      document.removeEventListener('keydown', handleKey);
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('resize', handleResize);
    };
  }, [open, updatePosition]);

  const activeDate = parsed ?? new Date(viewYear, viewMonth, now.getDate(), 0, 0, 0, 0);
  const selectedHour = parsed ? parsed.getHours() : 0;
  const selectedMinute = parsed ? parsed.getMinutes() : 0;

  const applyDateParts = (y: number, m: number, d: number, hh: number, mm: number) => {
    const next = new Date(y, m, d, hh, mm, 0, 0);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
    onChange(formatThaiBeInput(next));
  };

  const shiftMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  const firstWeekday = new Date(viewYear, viewMonth, 1).getDay();
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const daysInPrevMonth = new Date(viewYear, viewMonth, 0).getDate();
  const cells: Array<{ day: number; monthOffset: -1 | 0 | 1 }> = [];
  for (let i = firstWeekday - 1; i >= 0; i--) {
    cells.push({ day: daysInPrevMonth - i, monthOffset: -1 });
  }
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({ day: d, monthOffset: 0 });
  }
  while (cells.length < 42) {
    cells.push({ day: cells.length - (firstWeekday + daysInMonth) + 1, monthOffset: 1 });
  }

  const currentCeYear = now.getFullYear();
  const yearOptions = Array.from({ length: 13 }, (_, idx) => currentCeYear - 10 + idx);

  return (
    <div ref={anchorRef} className="relative inline-flex items-center">
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel}
        title="รูปแบบ: HH:mm วัน-เดือน-ปี(พ.ศ.) เช่น 08:30 04-12-2569"
        className={`h-9 w-44 pl-2.5 pr-8 rounded-lg border bg-white dark:bg-slate-900 text-xs font-mono focus:outline-none focus:ring-1 ${
          isInvalid
            ? 'border-rose-400 focus:ring-rose-500'
            : 'border-slate-200 dark:border-slate-700 focus:ring-sky-500'
        }`}
      />
      <button
        type="button"
        onClick={toggleOpen}
        title="เลือกจากปฏิทิน (พ.ศ. / 24 ชม.)"
        aria-expanded={open}
        className="absolute right-1.5 p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
      >
        <Calendar className="w-3.5 h-3.5" />
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            style={{ top: pos.top, left: pos.left }}
            className="fixed z-[9999] w-[356px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl p-3 text-slate-800 dark:text-slate-100 select-none"
          >
            <div className="flex gap-2.5">
              {/* Calendar column */}
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-1 mb-2">
                  <div className="flex items-center gap-1 min-w-0">
                    <select
                      value={viewMonth}
                      onChange={(e) => setViewMonth(Number(e.target.value))}
                      aria-label="เลือกเดือน"
                      className="h-7 px-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold focus:outline-none cursor-pointer"
                    >
                      {THAI_MONTHS.map((label, idx) => (
                        <option key={label} value={idx}>
                          {label}
                        </option>
                      ))}
                    </select>
                    <select
                      value={viewYear}
                      onChange={(e) => setViewYear(Number(e.target.value))}
                      aria-label="เลือกปี พ.ศ."
                      className="h-7 px-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold focus:outline-none cursor-pointer"
                    >
                      {yearOptions.map((ce) => (
                        <option key={ce} value={ce}>
                          {ce + 543}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => shiftMonth(-1)}
                      aria-label="เดือนก่อนหน้า"
                      className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => shiftMonth(1)}
                      aria-label="เดือนถัดไป"
                      className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-7 text-center text-[11px] font-medium text-slate-400 mb-1">
                  {THAI_WEEKDAYS.map((wd) => (
                    <div key={wd} className="py-0.5">
                      {wd}
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-7 gap-0.5 text-center text-xs">
                  {cells.map((cell, idx) => {
                    const cellDate = new Date(viewYear, viewMonth + cell.monthOffset, cell.day);
                    const isSelected =
                      parsed &&
                      cellDate.getFullYear() === parsed.getFullYear() &&
                      cellDate.getMonth() === parsed.getMonth() &&
                      cellDate.getDate() === parsed.getDate();
                    const isToday =
                      cellDate.getFullYear() === now.getFullYear() &&
                      cellDate.getMonth() === now.getMonth() &&
                      cellDate.getDate() === now.getDate();

                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() =>
                          applyDateParts(
                            cellDate.getFullYear(),
                            cellDate.getMonth(),
                            cellDate.getDate(),
                            selectedHour,
                            selectedMinute,
                          )
                        }
                        className={`h-7 rounded-md text-xs transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-sky-600 text-white font-semibold'
                            : cell.monthOffset !== 0
                              ? 'text-slate-300 dark:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800'
                              : isToday
                                ? 'border border-sky-400 text-sky-600 dark:text-sky-400 font-semibold hover:bg-sky-50 dark:hover:bg-sky-900/30'
                                : 'hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        {cell.day}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 24-hour time column */}
              <div className="w-[104px] border-l border-slate-200 dark:border-slate-700 pl-2 flex flex-col">
                <div className="text-[11px] font-medium text-slate-400 text-center mb-1">
                  เวลา (24 ชม.)
                </div>
                <div className="grid grid-cols-2 gap-1 h-[212px]">
                  <div className="overflow-y-auto pr-0.5 space-y-0.5 border-r border-slate-100 dark:border-slate-800">
                    {Array.from({ length: 24 }, (_, h) => (
                      <button
                        key={h}
                        type="button"
                        onClick={() =>
                          applyDateParts(
                            activeDate.getFullYear(),
                            activeDate.getMonth(),
                            activeDate.getDate(),
                            h,
                            selectedMinute,
                          )
                        }
                        className={`w-full py-1 rounded text-xs font-mono cursor-pointer ${
                          selectedHour === h
                            ? 'bg-sky-600 text-white font-semibold'
                            : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {String(h).padStart(2, '0')}
                      </button>
                    ))}
                  </div>
                  <div className="overflow-y-auto pr-0.5 space-y-0.5">
                    {Array.from({ length: 60 }, (_, m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() =>
                          applyDateParts(
                            activeDate.getFullYear(),
                            activeDate.getMonth(),
                            activeDate.getDate(),
                            selectedHour,
                            m,
                          )
                        }
                        className={`w-full py-1 rounded text-xs font-mono cursor-pointer ${
                          selectedMinute === m
                            ? 'bg-sky-600 text-white font-semibold'
                            : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {String(m).padStart(2, '0')}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-2.5 pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs">
              <button
                type="button"
                onClick={() => {
                  onChange('');
                  setOpen(false);
                }}
                className="text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
              >
                ล้างค่า
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const t = new Date();
                    applyDateParts(
                      t.getFullYear(),
                      t.getMonth(),
                      t.getDate(),
                      t.getHours(),
                      t.getMinutes(),
                    );
                  }}
                  className="text-sky-600 dark:text-sky-400 hover:underline font-medium cursor-pointer"
                >
                  ตอนนี้
                </button>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 font-medium cursor-pointer"
                >
                  ตกลง
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}

export function SiteDeviceLogsPanel({
  siteId,
  siteCode,
}: {
  siteId: string;
  siteCode: string;
}) {
  const router = useRouter();
  const { lang } = useI18n();
  const tx = (th: string, en: string, zh?: string, ja?: string) => {
    if (lang === 'th') return th;
    if (lang === 'zh') return zh || en;
    if (lang === 'ja') return ja || en;
    return en;
  };

  const [filter, setFilter] = useState<'all' | 'down' | 'up' | 'transitions' | 'inventory'>('all');
  const [windowPreset, setWindowPreset] = useState<'all' | '15m' | '1h' | '24h' | '7d' | '30d' | 'custom'>('all');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedLog, setSelectedLog] = useState<SiteDeviceLogRow | null>(null);
  const [data, setData] = useState<SiteDeviceLogsResponse>({
    logs: [],
    pagination: { page: 1, pageSize: 50, total: 0, totalPages: 1 },
    summary: { totalEvents: 0, changeCount: 0, downCount: 0, upCount: 0 },
  });

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        filter,
        page: String(page),
        pageSize: '50',
        ...(search.trim() ? { search: search.trim() } : {}),
      });
      if (windowPreset === 'custom') {
        const fromDt = customFrom ? parseThaiBeDateTime(customFrom) : null;
        const toDt = customTo ? parseThaiBeDateTime(customTo) : null;
        if (fromDt) qs.set('from', fromDt.toISOString());
        if (toDt) qs.set('to', toDt.toISOString());
      } else if (windowPreset !== 'all') {
        const msMap: Record<'15m' | '1h' | '24h' | '7d' | '30d', number> = {
          '15m': 15 * 60 * 1000,
          '1h': 60 * 60 * 1000,
          '24h': 24 * 60 * 60 * 1000,
          '7d': 7 * 24 * 60 * 60 * 1000,
          '30d': 30 * 24 * 60 * 60 * 1000,
        };
        qs.set('from', new Date(Date.now() - msMap[windowPreset]).toISOString());
      }
      const res = await apiFetch<SiteDeviceLogsResponse>(`/sites/${siteId}/device-logs?${qs.toString()}`);
      setData(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : tx('โหลดประวัติ Log ไม่สำเร็จ', 'Failed to load site device logs'));
    } finally {
      setLoading(false);
    }
  }, [customFrom, customTo, filter, page, search, siteId, windowPreset]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  function handleExportCsv() {
    const header = ['Timestamp', 'Site', 'Device', 'IP', 'Event', 'From', 'To', 'Latency(ms)', 'Method', 'Source'];
    const rows = data.logs.map((r) => {
      const det = (r.details || {}) as Record<string, unknown>;
      return [
        formatThaiTimeDate(r.createdAt),
        siteCode,
        r.deviceName || '-',
        r.deviceIp || '-',
        r.action,
        String(det.fromStatus || '-'),
        String(det.toStatus || '-'),
        det.latencyMs != null ? String(det.latencyMs) : '-',
        String(det.method || '-'),
        r.username,
      ].map((cell) => {
        const s = String(cell ?? '').replace(/"/g, '""');
        return /^[=+\-@\t\r]/.test(s) ? `"'${s}"` : `"${s}"`;
      });
    });
    const csv = '\uFEFF' + [header.join(','), ...rows.map((r) => r.join(','))].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nims-${siteCode}-device-logs-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4">
      {/* Summary KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5">
          <div className="text-xs text-slate-500 flex items-center gap-1.5">
            <ScrollText className="w-3.5 h-3.5 text-sky-500" />
            {tx('เหตุการณ์ทั้งหมด', 'Total Events', '事件总数', '総イベント数')}
          </div>
          <div className="text-xl font-bold mt-1">{data.summary.totalEvents}</div>
        </div>
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5">
          <div className="text-xs text-slate-500 flex items-center gap-1.5">
            <ArrowDownCircle className="w-3.5 h-3.5 text-rose-500" />
            {tx('อุปกรณ์ Down (OFFLINE)', 'Device Down (OFFLINE)', '设备离线 (OFFLINE)', 'ダウン回数 (OFFLINE)')}
          </div>
          <div className="text-xl font-bold text-rose-500 mt-1">{data.summary.downCount}</div>
        </div>
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5">
          <div className="text-xs text-slate-500 flex items-center gap-1.5">
            <ArrowUpCircle className="w-3.5 h-3.5 text-emerald-500" />
            {tx('กลับมา Up (ONLINE)', 'Recovered (ONLINE)', '恢复在线 (ONLINE)', '復旧回数 (ONLINE)')}
          </div>
          <div className="text-xl font-bold text-emerald-500 mt-1">{data.summary.upCount}</div>
        </div>
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5">
          <div className="text-xs text-slate-500 flex items-center gap-1.5">
            <Activity className="w-3.5 h-3.5 text-indigo-500" />
            {tx('สลับสถานะทั้งหมด', 'Status Transitions', '状态切换次数', 'ステータス遷移')}
          </div>
          <div className="text-xl font-bold text-indigo-500 mt-1">{data.summary.changeCount}</div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
          <SearchInputWithClear
            value={search}
            onChange={(val) => {
              setSearch(val);
              setPage(1);
            }}
            placeholder={tx('ค้นหาชื่ออุปกรณ์ / IP / Agent...', 'Search device / IP / agent...', '搜索设备 / IP / 代理...', '機器名 / IP / Agent で検索...')}
            className="flex-1 min-w-[200px] max-w-sm"
          />
          <SearchableSelect
            value={filter}
            onChange={(next) => {
              setFilter(next as typeof filter);
              setPage(1);
            }}
            clearValue="all"
            headerTitle={tx('ประเภท Log', 'Log Filter', '日志类型', 'ログ種別')}
            className="min-w-[200px]"
            inputClassName="!h-9 !rounded-lg !text-xs font-medium"
            options={[
              { value: 'all', label: tx('ทั้งหมด (All Events)', 'All Events', '全部事件', 'すべてのイベント') },
              { value: 'down', label: tx('เฉพาะตอน Down (OFFLINE)', 'Down Only (OFFLINE)', '仅离线 (OFFLINE)', 'ダウンのみ (OFFLINE)') },
              { value: 'up', label: tx('เฉพาะตอน Up (ONLINE)', 'Recovered Only (ONLINE)', '仅恢复 (ONLINE)', '復旧のみ (ONLINE)') },
              { value: 'transitions', label: tx('สลับสถานะ (UP ↔ DOWN)', 'All Status Transitions', '所有状态变化', '全ステータス遷移') },
              { value: 'inventory', label: tx('แก้ไขคลังอุปกรณ์', 'Inventory Changes', '设备变更记录', '機器変更履歴') },
            ]}
          />
          <SearchableSelect
            value={windowPreset}
            onChange={(next) => {
              setWindowPreset(next as typeof windowPreset);
              setPage(1);
            }}
            clearValue="all"
            showSearchIcon={false}
            headerTitle={tx('ช่วงเวลา', 'Time Range', '时间范围', '期間')}
            className="min-w-[185px]"
            inputClassName="!h-9 !rounded-lg !text-xs font-medium"
            options={[
              { value: 'all', label: tx('ทุกช่วงเวลา', 'All Time', '全部时间', '全期間') },
              { value: '15m', label: tx('15 นาทีล่าสุด', 'Last 15 minutes', '最近 15 分钟', '直近15分') },
              { value: '1h', label: tx('1 ชั่วโมงล่าสุด', 'Last 1 hour', '最近 1 小时', '直近1時間') },
              { value: '24h', label: tx('24 ชั่วโมงล่าสุด', 'Last 24 hours', '最近 24 小时', '直近24時間') },
              { value: '7d', label: tx('7 วันล่าสุด', 'Last 7 days', '最近 7 天', '直近7日間') },
              { value: '30d', label: tx('30 วันล่าสุด', 'Last 30 days', '最近 30 天', '直近30日間') },
              { value: 'custom', label: tx('กำหนดช่วงเวลาเอง...', 'Custom Range...', '自定义时间...', '期間を指定...') },
            ]}
          />
          {windowPreset === 'custom' && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <ThaiBeDateTimeField
                value={customFrom}
                onChange={(val) => {
                  setCustomFrom(val);
                  setPage(1);
                }}
                placeholder="00:00 04-12-2569"
                ariaLabel="From date time"
              />
              <span className="text-slate-400">→</span>
              <ThaiBeDateTimeField
                value={customTo}
                onChange={(val) => {
                  setCustomTo(val);
                  setPage(1);
                }}
                placeholder="23:59 04-12-2569"
                ariaLabel="To date time"
              />
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadLogs()}
            className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            {tx('รีเฟรช', 'Refresh', '刷新', '更新')}
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={data.logs.length === 0}
            className="h-9 px-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/20 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-500 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Table (Desktop) & Card List (Mobile) */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
          {data.logs.map((row) => {
            const det = (row.details || {}) as Record<string, unknown>;
            const isTransition = row.action === 'DEVICE_STATUS_TRANSITION';
            const toStatus = String(det.toStatus || '');
            const fromStatus = String(det.fromStatus || '');
            const isDown = isTransition && toStatus === 'OFFLINE';
            const isUp = isTransition && toStatus === 'ONLINE';
            return (
              <div
                key={`m-${row.id}`}
                onClick={() => setSelectedLog(row)}
                className="p-3.5 space-y-2 active:bg-slate-50 dark:active:bg-slate-800/50 cursor-pointer"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold text-sm text-slate-900 dark:text-slate-100 truncate">
                      {row.deviceName || '-'}
                    </div>
                    <div className="text-[11px] font-mono text-sky-600 dark:text-sky-400 truncate">
                      {row.deviceIp || '-'}
                      {row.deviceCategory ? ` • ${row.deviceCategory}` : ''}
                    </div>
                  </div>
                  {isDown ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-500/15 text-rose-500 border border-rose-500/30 shrink-0">
                      <ArrowDownCircle className="w-3 h-3" /> DOWN
                    </span>
                  ) : isUp ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/15 text-emerald-500 border border-emerald-500/30 shrink-0">
                      <ArrowUpCircle className="w-3 h-3" /> UP
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0">
                      {row.action}
                    </span>
                  )}
                </div>
                {isTransition && (
                  <div className="text-xs font-mono text-slate-500 flex flex-wrap items-center gap-1.5">
                    <span>{fromStatus || '?'}</span>
                    <span>→</span>
                    <span className={isDown ? 'text-rose-500 font-bold' : 'text-emerald-500 font-bold'}>
                      {toStatus}
                    </span>
                    {det.latencyMs != null && <span>({String(det.latencyMs)} ms)</span>}
                  </div>
                )}
                <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
                  <span>{formatThaiTimeDate(row.createdAt)}</span>
                  <span className="text-sky-600 dark:text-sky-400 font-sans font-medium">
                    {tx('ดูข้อมูล →', 'View →', '查看 →', '詳細 →')}
                  </span>
                </div>
              </div>
            );
          })}
          {data.logs.length === 0 && (
            <div className="px-4 py-8 text-center text-xs text-slate-400">
              {loading
                ? tx('กำลังโหลด Log...', 'Loading logs...', '加载日志中...', 'ログ読み込み中...')
                : tx('ยังไม่มีประวัติ Device Down / Up ใน Site นี้', 'No device status logs found for this site yet.', '该站点暂无设备状态日志', 'このサイトの機器ステータスログはまだありません')}
            </div>
          )}
        </div>

        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 text-xs">
              <tr>
                <th className="px-4 py-3 whitespace-nowrap">{tx('เวลา', 'Timestamp', '时间', '日時')}</th>
                <th className="px-4 py-3 whitespace-nowrap">{tx('อุปกรณ์ / IP', 'Device / IP', '设备 / IP', '機器 / IP')}</th>
                <th className="px-4 py-3 whitespace-nowrap">{tx('เหตุการณ์', 'Event', '事件', 'イベント')}</th>
                <th className="px-4 py-3">{tx('รายละเอียดสถานะ', 'Status Details', '状态详情', '詳細')}</th>
                <th className="px-4 py-3 whitespace-nowrap">{tx('ผู้บันทึก / Agent', 'Source / Agent', '来源 / Agent', '送信元 / Agent')}</th>
                <th className="px-4 py-3 text-right whitespace-nowrap">{tx('ดูรายละเอียด', 'Details', '详情', '詳細')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.logs.map((row) => {
                const det = (row.details || {}) as Record<string, unknown>;
                const isTransition = row.action === 'DEVICE_STATUS_TRANSITION';
                const toStatus = String(det.toStatus || '');
                const fromStatus = String(det.fromStatus || '');
                const isDown = isTransition && toStatus === 'OFFLINE';
                const isUp = isTransition && toStatus === 'ONLINE';
                return (
                  <tr
                    key={row.id}
                    onClick={() => setSelectedLog(row)}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 cursor-pointer transition-colors"
                  >
                    <td className="px-4 py-3 font-mono text-xs whitespace-nowrap text-slate-500">
                      {formatThaiTimeDate(row.createdAt)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-xs sm:text-sm text-slate-900 dark:text-slate-100">
                        {row.deviceName || '-'}
                      </div>
                      <div className="text-[11px] font-mono text-sky-600 dark:text-sky-400">
                        {row.deviceIp || '-'}
                        {row.deviceCategory ? ` • ${row.deviceCategory}` : ''}
                      </div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {isDown ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-500/15 text-rose-500 border border-rose-500/30">
                          <ArrowDownCircle className="w-3 h-3" /> DOWN (OFFLINE)
                        </span>
                      ) : isUp ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-500 border border-emerald-500/30">
                          <ArrowUpCircle className="w-3 h-3" /> UP (ONLINE)
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-mono bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                          {row.action}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs font-mono">
                      {isTransition ? (
                        <span className="inline-flex flex-wrap items-center gap-1.5">
                          <span className="text-slate-400">{fromStatus || '?'}</span>
                          <span>→</span>
                          <span className={isDown ? 'text-rose-500 font-bold' : 'text-emerald-500 font-bold'}>
                            {toStatus}
                          </span>
                          {det.latencyMs != null && (
                            <span className="text-slate-400">({String(det.latencyMs)} ms)</span>
                          )}
                          {det.method ? (
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px]">
                              {String(det.method)}
                            </span>
                          ) : null}
                        </span>
                      ) : (
                        <span className="text-slate-500 truncate max-w-md block">
                          {Object.keys(det).length > 0 ? JSON.stringify(det) : '-'}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs font-mono text-slate-500 whitespace-nowrap">
                      {row.username}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedLog(row);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-sky-500/30 bg-sky-500/10 text-sky-600 dark:text-sky-400 hover:bg-sky-500/20 text-xs font-medium cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        {tx('ดูข้อมูล', 'View', '查看', '詳細')}
                      </button>
                    </td>
                  </tr>
                );
              })}
              {data.logs.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-400">
                    {loading
                      ? tx('กำลังโหลด Log...', 'Loading logs...', '加载日志中...', 'ログ読み込み中...')
                      : tx('ยังไม่มีประวัติ Device Down / Up ใน Site นี้', 'No device status logs found for this site yet.', '该站点暂无设备状态日志', 'このサイトの機器ステータスログはまだありません')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {data.pagination.totalPages > 1 && (
          <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
            <span className="text-slate-500">
              {tx('หน้า', 'Page', '第', 'ページ')} {data.pagination.page} / {data.pagination.totalPages} ({data.pagination.total})
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
              >
                {tx('ก่อนหน้า', 'Previous', '上一页', '前へ')}
              </button>
              <button
                type="button"
                disabled={page >= data.pagination.totalPages}
                onClick={() => setPage((p) => Math.min(data.pagination.totalPages, p + 1))}
                className="px-3 py-1 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
              >
                {tx('ถัดไป', 'Next', '下一页', '次へ')}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Log & Device Detail Modal */}
      {selectedLog && (() => {
        const det = (selectedLog.details || {}) as Record<string, unknown>;
        return (
          <div
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => setSelectedLog(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
            >
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Server className="w-4 h-4 text-sky-500" />
                  <h3 className="font-bold text-sm sm:text-base">
                    {selectedLog.deviceName || tx('รายละเอียดเหตุการณ์', 'Event Details', '事件详情', 'イベント詳細')}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedLog(null)}
                  className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-4 text-xs sm:text-sm">
                <div className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 p-3.5">
                  <div>
                    <div className="text-[11px] text-slate-500">IP Address</div>
                    <div className="font-mono font-semibold text-sky-600 dark:text-sky-400">
                      {selectedLog.deviceIp || '-'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">{tx('หมวดหมู่ / สถานะปัจจุบัน', 'Category / Current Status', '类别 / 当前状态', '種別 / 現在状態')}</div>
                    <div className="font-semibold">
                      {selectedLog.deviceCategory || '-'} {selectedLog.deviceStatus ? `(${selectedLog.deviceStatus})` : ''}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">{tx('รุ่น / ยี่ห้อ', 'Model / Vendor', '型号 / 厂商', 'モデル / メーカー')}</div>
                    <div>
                      {[selectedLog.deviceVendor, selectedLog.deviceModel].filter(Boolean).join(' ') || '-'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">VLAN / Location</div>
                    <div className="font-mono">
                      {[selectedLog.deviceVlan ? `VLAN ${selectedLog.deviceVlan}` : null, selectedLog.deviceLocation]
                        .filter(Boolean)
                        .join(' • ') || '-'}
                    </div>
                  </div>
                </div>

                <div className="space-y-2 text-xs">
                  <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                    <span className="text-slate-500">{tx('เวลาที่เกิดเหตุการณ์', 'Timestamp', '时间', '日時')}</span>
                    <span className="font-mono font-semibold">{formatThaiTimeDate(selectedLog.createdAt)}</span>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                    <span className="text-slate-500">{tx('เหตุการณ์', 'Event', '事件', 'イベント')}</span>
                    <span className="font-mono font-semibold">{selectedLog.action}</span>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                    <span className="text-slate-500">{tx('ผู้บันทึก / Agent', 'Source / Agent', '来源 / Agent', '送信元 / Agent')}</span>
                    <span className="font-mono">{selectedLog.username}</span>
                  </div>
                  {Object.keys(det).length > 0 && (
                    <div className="pt-1">
                      <div className="text-slate-500 mb-1">{tx('ข้อมูลเพิ่มเติม (Details)', 'Event Details', '详细信息', '詳細データ')}</div>
                      <pre className="rounded-xl bg-slate-950 text-slate-200 p-3 text-[11px] font-mono overflow-x-auto">
                        {JSON.stringify(det, null, 2)}
                      </pre>
                    </div>
                  )}
                </div>
              </div>

              <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2 bg-slate-50/70 dark:bg-slate-800/30">
                {selectedLog.deviceId && (
                  <button
                    type="button"
                    onClick={() => {
                      const targetId = selectedLog.deviceId;
                      setSelectedLog(null);
                      router.push(`/sites/${siteId}?tab=inventory&deviceId=${targetId}`);
                    }}
                    className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    {tx('เปิดดูในคลังอุปกรณ์', 'Open in Inventory', '在设备库中查看', '資産台帳で開く')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedLog(null)}
                  className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                >
                  {tx('ปิด', 'Close', '关闭', '閉じる')}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
