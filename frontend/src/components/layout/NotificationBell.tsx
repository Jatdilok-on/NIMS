'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowDownCircle,
  Bell,
  CheckCheck,
  HardDrive,
  RefreshCw,
  Server,
  ShieldAlert,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { formatThaiTimeDate } from '@/lib/dateFormat';
import { useI18n } from '@/lib/i18n';

interface NotificationItem {
  key: string;
  source: 'SERVER' | 'NAS' | 'DEVICE';
  severity: string;
  title: string;
  message: string;
  detectedAt: string;
  href: string;
  siteCode?: string;
}

interface NotificationsResponse {
  items: NotificationItem[];
  counts: {
    total: number;
    server: number;
    nas: number;
    device: number;
  };
}

const READ_STORAGE_KEY = 'nims_read_notifications_v1';
const POLL_INTERVAL_MS = 15000;

function loadReadKeys(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(READ_STORAGE_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.filter((v): v is string => typeof v === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

function saveReadKeys(keys: Set<string>) {
  if (typeof window === 'undefined') return;
  try {
    const trimmed = Array.from(keys).slice(-300);
    window.localStorage.setItem(READ_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors
  }
}

export function NotificationBell({
  canAccessServerMonitor,
  canAccessNasMonitor,
}: {
  canAccessServerMonitor: boolean;
  canAccessNasMonitor: boolean;
}) {
  const router = useRouter();
  const { lang } = useI18n();
  const tx = (th: string, en: string, zh?: string, ja?: string) => {
    if (lang === 'th') return th;
    if (lang === 'zh') return zh || en;
    if (lang === 'ja') return ja || en;
    return en;
  };

  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [filter, setFilter] = useState<'ALL' | 'SERVER' | 'NAS' | 'DEVICE'>('ALL');
  const [readKeys, setReadKeys] = useState<Set<string>>(() => loadReadKeys());
  const containerRef = useRef<HTMLDivElement>(null);

  const fetchNotifications = useCallback(async (showSpinner = false) => {
    if (showSpinner) setLoading(true);
    try {
      const res = await apiFetch<NotificationsResponse>('/dashboard/notifications');
      setItems(Array.isArray(res.items) ? res.items : []);
    } catch {
      // Silently ignore transient fetch errors
    } finally {
      if (showSpinner) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchNotifications(false);
    const id = window.setInterval(() => {
      void fetchNotifications(false);
    }, POLL_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [fetchNotifications]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('keydown', handleKey);
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('keydown', handleKey);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [open]);

  const unreadCount = useMemo(
    () => items.filter((item) => !readKeys.has(item.key)).length,
    [items, readKeys],
  );

  const filteredItems = useMemo(
    () => (filter === 'ALL' ? items : items.filter((item) => item.source === filter)),
    [items, filter],
  );

  const markRead = (key: string) => {
    setReadKeys((prev) => {
      if (prev.has(key)) return prev;
      const next = new Set(prev);
      next.add(key);
      saveReadKeys(next);
      return next;
    });
  };

  const markAllRead = () => {
    setReadKeys((prev) => {
      const next = new Set(prev);
      for (const item of items) next.add(item.key);
      saveReadKeys(next);
      return next;
    });
  };

  const countBySource = useMemo(() => {
    let server = 0;
    let nas = 0;
    let device = 0;
    for (const item of items) {
      if (item.source === 'SERVER') server++;
      else if (item.source === 'NAS') nas++;
      else device++;
    }
    return { total: items.length, server, nas, device };
  }, [items]);

  const filterTabs: Array<{ id: 'ALL' | 'SERVER' | 'NAS' | 'DEVICE'; label: string; count: number; show: boolean }> = [
    { id: 'ALL', label: tx('ทั้งหมด', 'All', '全部', 'すべて'), count: countBySource.total, show: true },
    { id: 'SERVER', label: 'Server', count: countBySource.server, show: canAccessServerMonitor },
    { id: 'NAS', label: 'NAS', count: countBySource.nas, show: canAccessNasMonitor },
    { id: 'DEVICE', label: tx('อุปกรณ์ Down', 'Device Down', '设备离线', '機器ダウン'), count: countBySource.device, show: true },
  ];

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) void fetchNotifications(true);
        }}
        title={tx('การแจ้งเตือน', 'Notifications', '通知', '通知')}
        aria-label={tx('การแจ้งเตือน', 'Notifications', '通知', '通知')}
        aria-expanded={open}
        className="relative h-9 w-9 rounded-xl border border-[var(--nims-border)] bg-[var(--nims-surface)]/80 hover:bg-[var(--nims-surface)] flex items-center justify-center text-[var(--nims-text)] transition cursor-pointer"
      >
        <Bell className="h-4 w-4" />
        {unreadCount > 0 && (
          <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold leading-none flex items-center justify-center shadow-sm">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="fixed inset-x-3 top-16 sm:inset-x-auto sm:top-auto sm:absolute sm:right-0 sm:mt-2 sm:w-[360px] max-w-[calc(100vw-1.5rem)] rounded-2xl border border-[var(--nims-border)] bg-[var(--nims-surface)] shadow-2xl z-50 overflow-hidden">
          <div className="px-3.5 py-2.5 border-b border-[var(--nims-border)] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-sm font-semibold text-[var(--nims-text)]">
                {tx('การแจ้งเตือน', 'Notifications', '通知', '通知')}
              </span>
              {unreadCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-rose-500/15 text-rose-500 text-[10px] font-bold">
                  {unreadCount} {tx('ใหม่', 'new', '新', '新着')}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1">
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={markAllRead}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium text-sky-600 dark:text-sky-400 hover:bg-sky-500/10 cursor-pointer transition"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  {tx('อ่านทั้งหมด', 'Mark all read', '全部已读', 'すべて既読')}
                </button>
              )}
              <button
                type="button"
                onClick={() => void fetchNotifications(true)}
                title={tx('รีเฟรช', 'Refresh', '刷新', '更新')}
                className="p-1 rounded-lg text-[var(--nims-muted)] hover:text-[var(--nims-text)] hover:bg-slate-500/10 cursor-pointer transition"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          <div className="px-3 py-2 border-b border-[var(--nims-border)] flex items-center gap-1 overflow-x-auto">
            {filterTabs
              .filter((tab) => tab.show)
              .map((tab) => {
                const active = filter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilter(tab.id)}
                    className={`px-2 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap transition cursor-pointer ${
                      active
                        ? 'bg-sky-600 text-white'
                        : 'text-[var(--nims-muted)] hover:bg-slate-500/10 hover:text-[var(--nims-text)]'
                    }`}
                  >
                    {tab.label} ({tab.count})
                  </button>
                );
              })}
          </div>

          <div className="max-h-[380px] overflow-y-auto divide-y divide-[var(--nims-border)]">
            {filteredItems.length === 0 ? (
              <div className="py-10 px-4 text-center text-xs text-[var(--nims-muted)]">
                {tx('ไม่มีการแจ้งเตือนในขณะนี้', 'No notifications right now', '暂无通知', '現在通知はありません')}
              </div>
            ) : (
              filteredItems.map((item) => {
                const isUnread = !readKeys.has(item.key);
                const isCritical = ['CRITICAL', 'HIGH', 'FAILED'].includes(item.severity.toUpperCase());
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      markRead(item.key);
                      setOpen(false);
                      router.push(item.href);
                    }}
                    className={`w-full text-left px-3.5 py-2.5 flex items-start gap-2.5 hover:bg-slate-500/8 transition cursor-pointer ${
                      isUnread ? 'bg-sky-500/[0.04]' : ''
                    }`}
                  >
                    <div
                      className={`mt-0.5 h-7 w-7 rounded-lg flex items-center justify-center shrink-0 border ${
                        isCritical
                          ? 'bg-rose-500/12 border-rose-500/25 text-rose-500'
                          : 'bg-amber-500/12 border-amber-500/25 text-amber-500'
                      }`}
                    >
                      {item.source === 'SERVER' ? (
                        <Server className="w-3.5 h-3.5" />
                      ) : item.source === 'NAS' ? (
                        isCritical ? (
                          <ShieldAlert className="w-3.5 h-3.5" />
                        ) : (
                          <HardDrive className="w-3.5 h-3.5" />
                        )
                      ) : (
                        <ArrowDownCircle className="w-3.5 h-3.5" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[9px] font-bold shrink-0 ${
                              isCritical
                                ? 'bg-rose-500/15 text-rose-500'
                                : 'bg-amber-500/15 text-amber-500'
                            }`}
                          >
                            {item.severity}
                          </span>
                          <span className="text-[10px] font-mono text-[var(--nims-muted)] truncate">
                            {item.source === 'SERVER'
                              ? 'Server Monitor'
                              : item.source === 'NAS'
                                ? 'NAS Monitor'
                                : item.siteCode || 'Site Log'}
                          </span>
                        </div>
                        {isUnread && <span className="h-2 w-2 rounded-full bg-sky-500 shrink-0" />}
                      </div>

                      <div className="text-xs font-semibold text-[var(--nims-text)] line-clamp-1">
                        {item.title}
                      </div>
                      <div className="text-[11px] text-[var(--nims-muted)] line-clamp-2">
                        {item.message}
                      </div>
                      <div className="text-[10px] font-mono text-[var(--nims-muted)] pt-0.5">
                        {formatThaiTimeDate(item.detectedAt)}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
