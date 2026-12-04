'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, HardDrive, Server, ShieldAlert, X } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { formatThaiTimeDate } from '@/lib/dateFormat';
import { useI18n } from '@/lib/i18n';

interface ToastAlertItem {
  key: string;
  source: 'SERVER' | 'NAS';
  severity: string;
  title: string;
  message: string;
  detectedAt: string;
  href: string;
  leaving: boolean;
}

interface ServerAlertPayload {
  id: string;
  severity: string;
  title: string;
  message: string;
  detectedAt: string;
}

interface NasAlertPayload {
  id: string;
  severity: string;
  title: string;
  description: string;
  detectedAt: string;
}

const SEEN_STORAGE_KEY = 'nims_seen_alert_toasts_v1';
const AUTO_DISMISS_MS = 8000;
const FADE_DURATION_MS = 400;
const POLL_INTERVAL_MS = 15000;
const MAX_VISIBLE_TOASTS = 4;

function loadSeenKeys(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.sessionStorage.getItem(SEEN_STORAGE_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.filter((v): v is string => typeof v === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

function saveSeenKeys(keys: Set<string>) {
  if (typeof window === 'undefined') return;
  try {
    const trimmed = Array.from(keys).slice(-200);
    window.sessionStorage.setItem(SEEN_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors
  }
}

export function AlertToastContainer({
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

  const [toasts, setToasts] = useState<ToastAlertItem[]>([]);
  const seenKeysRef = useRef<Set<string> | null>(null);
  const timersRef = useRef<Map<string, number>>(new Map());
  const hoveredRef = useRef<Set<string>>(new Set());

  const dismissToast = useCallback((key: string) => {
    const existingTimer = timersRef.current.get(key);
    if (existingTimer) {
      window.clearTimeout(existingTimer);
      timersRef.current.delete(key);
    }
    setToasts((prev) => prev.map((item) => (item.key === key ? { ...item, leaving: true } : item)));
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.key !== key));
    }, FADE_DURATION_MS);
  }, []);

  const scheduleDismiss = useCallback(
    (key: string) => {
      const existing = timersRef.current.get(key);
      if (existing) window.clearTimeout(existing);
      const timerId = window.setTimeout(() => {
        if (!hoveredRef.current.has(key)) {
          dismissToast(key);
        }
      }, AUTO_DISMISS_MS);
      timersRef.current.set(key, timerId);
    },
    [dismissToast],
  );

  const dismissAll = useCallback(() => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current.clear();
    setToasts((prev) => prev.map((item) => ({ ...item, leaving: true })));
    window.setTimeout(() => {
      setToasts([]);
    }, FADE_DURATION_MS);
  }, []);

  const pollAlerts = useCallback(async () => {
    if (!canAccessServerMonitor && !canAccessNasMonitor) return;

    if (!seenKeysRef.current) {
      seenKeysRef.current = loadSeenKeys();
    }
    const seen = seenKeysRef.current;
    const isInitialBatch = seen.size === 0;

    const incoming: ToastAlertItem[] = [];

    const tasks: Array<Promise<void>> = [];

    if (canAccessServerMonitor) {
      tasks.push(
        apiFetch<{ openAlerts?: ServerAlertPayload[] }>('/server-monitor/dashboard')
          .then((res) => {
            for (const a of res.openAlerts || []) {
              const key = `srv:${a.id}`;
              if (!seen.has(key)) {
                incoming.push({
                  key,
                  source: 'SERVER',
                  severity: a.severity,
                  title: a.title,
                  message: a.message,
                  detectedAt: a.detectedAt,
                  href: '/server-monitor',
                  leaving: false,
                });
              }
            }
          })
          .catch(() => {
            // Silently ignore if forbidden or transient network issue
          }),
      );
    }

    if (canAccessNasMonitor) {
      tasks.push(
        apiFetch<{ openAlerts?: NasAlertPayload[] }>('/nas-monitor/dashboard')
          .then((res) => {
            for (const a of res.openAlerts || []) {
              const key = `nas:${a.id}`;
              if (!seen.has(key)) {
                incoming.push({
                  key,
                  source: 'NAS',
                  severity: a.severity,
                  title: a.title,
                  message: a.description,
                  detectedAt: a.detectedAt,
                  href: '/nas-monitor',
                  leaving: false,
                });
              }
            }
          })
          .catch(() => {
            // Silently ignore if forbidden or transient network issue
          }),
      );
    }

    await Promise.all(tasks);

    if (incoming.length === 0) return;

    incoming.sort(
      (a, b) => new Date(b.detectedAt).getTime() - new Date(a.detectedAt).getTime(),
    );

    // Mark all currently open alerts as seen so they don't re-pop every poll
    for (const item of incoming) {
      seen.add(item.key);
    }
    saveSeenKeys(seen);

    const toShow = isInitialBatch ? incoming.slice(0, 3) : incoming.slice(0, MAX_VISIBLE_TOASTS);
    if (toShow.length === 0) return;

    setToasts((prev) => {
      const existingKeys = new Set(prev.map((p) => p.key));
      const fresh = toShow.filter((item) => !existingKeys.has(item.key));
      return [...fresh, ...prev].slice(0, MAX_VISIBLE_TOASTS);
    });

    for (const item of toShow) {
      scheduleDismiss(item.key);
    }
  }, [canAccessNasMonitor, canAccessServerMonitor, scheduleDismiss]);

  useEffect(() => {
    if (!canAccessServerMonitor && !canAccessNasMonitor) return;
    void pollAlerts();
    const intervalId = window.setInterval(() => {
      void pollAlerts();
    }, POLL_INTERVAL_MS);
    return () => {
      window.clearInterval(intervalId);
    };
  }, [canAccessNasMonitor, canAccessServerMonitor, pollAlerts]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((id) => window.clearTimeout(id));
      timers.clear();
    };
  }, []);

  if ((!canAccessServerMonitor && !canAccessNasMonitor) || toasts.length === 0) {
    return null;
  }

  return (
    <div
      aria-live="polite"
      className="fixed bottom-16 md:bottom-4 right-4 z-[9998] flex flex-col gap-2.5 w-[calc(100vw-2rem)] max-w-[380px] pointer-events-none"
    >
      {toasts.length > 1 && (
        <div className="flex justify-end pointer-events-auto">
          <button
            type="button"
            onClick={dismissAll}
            className="px-2.5 py-1 rounded-full border border-[var(--nims-border)] bg-[var(--nims-surface)]/95 text-[11px] font-medium text-[var(--nims-muted)] hover:text-[var(--nims-text)] shadow-lg backdrop-blur-md cursor-pointer transition"
          >
            {tx(`ปิดแจ้งเตือนทั้งหมด (${toasts.length})`, `Dismiss all (${toasts.length})`, `关闭全部 (${toasts.length})`, `すべて閉じる (${toasts.length})`)}
          </button>
        </div>
      )}

      {toasts.map((item) => {
        const isCritical = ['CRITICAL', 'HIGH', 'FAILED'].includes(item.severity.toUpperCase());
        return (
          <div
            key={item.key}
            role="alert"
            onMouseEnter={() => {
              hoveredRef.current.add(item.key);
              const timerId = timersRef.current.get(item.key);
              if (timerId) {
                window.clearTimeout(timerId);
                timersRef.current.delete(item.key);
              }
            }}
            onMouseLeave={() => {
              hoveredRef.current.delete(item.key);
              if (!item.leaving) {
                scheduleDismiss(item.key);
              }
            }}
            onClick={() => {
              dismissToast(item.key);
              router.push(item.href);
            }}
            className={`pointer-events-auto group relative overflow-hidden rounded-2xl border bg-[var(--nims-surface)]/95 backdrop-blur-md shadow-2xl p-3.5 cursor-pointer transition-all duration-300 ${
              isCritical
                ? 'border-rose-500/45 shadow-rose-950/20'
                : 'border-amber-500/45 shadow-amber-950/20'
            } ${item.leaving ? 'opacity-0 translate-y-2 scale-95' : 'opacity-100 translate-y-0 scale-100'}`}
          >
            <div
              className={`absolute left-0 top-0 bottom-0 w-1 ${
                isCritical ? 'bg-rose-500' : 'bg-amber-500'
              }`}
            />

            <div className="flex items-start gap-2.5 pl-1.5">
              <div
                className={`mt-0.5 h-8 w-8 rounded-xl flex items-center justify-center shrink-0 border ${
                  isCritical
                    ? 'bg-rose-500/15 border-rose-500/30 text-rose-400'
                    : 'bg-amber-500/15 border-amber-500/30 text-amber-400'
                }`}
              >
                {item.source === 'SERVER' ? (
                  <Server className="w-4 h-4" />
                ) : isCritical ? (
                  <ShieldAlert className="w-4 h-4" />
                ) : (
                  <HardDrive className="w-4 h-4" />
                )}
              </div>

              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold border shrink-0 ${
                        isCritical
                          ? 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                          : 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                      }`}
                    >
                      {item.severity}
                    </span>
                    <span className="text-[10px] font-mono text-[var(--nims-muted)] truncate">
                      {item.source === 'SERVER' ? 'Server Monitor' : 'NAS Monitor'}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      dismissToast(item.key);
                    }}
                    title={tx('ปิดแจ้งเตือน', 'Dismiss', '关闭', '閉じる')}
                    aria-label="Close notification"
                    className="p-1 -mr-1 -mt-1 rounded-lg text-[var(--nims-muted)] hover:text-[var(--nims-text)] hover:bg-white/10 transition cursor-pointer shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="text-xs font-semibold text-[var(--nims-text)] leading-snug line-clamp-1">
                  {item.title}
                </div>
                <div className="text-[11px] text-[var(--nims-muted)] leading-snug line-clamp-2">
                  {item.message}
                </div>
                <div className="flex items-center justify-between text-[10px] font-mono text-[var(--nims-muted)] pt-0.5">
                  <span className="inline-flex items-center gap-1">
                    <AlertTriangle className="w-3 h-3 opacity-70" />
                    {formatThaiTimeDate(item.detectedAt)}
                  </span>
                  <span className="text-sky-400 group-hover:underline">
                    {tx('คลิกเพื่อดู →', 'View →', '点击查看 →', '詳細を見る →')}
                  </span>
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
