'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { useI18n } from '@/lib/i18n';

export interface SearchableSelectOption {
  value: string;
  label: string;
  badge?: string;
  meta?: string;
  searchText?: string;
  disabled?: boolean;
}

export interface SearchableSelectProps {
  value: string;
  onChange: (nextValue: string) => void;
  options: SearchableSelectOption[];
  placeholder?: string;
  headerTitle?: string;
  emptyText?: string;
  clearable?: boolean;
  clearValue?: string;
  disabled?: boolean;
  className?: string;
  inputClassName?: string;
  dropdownMinWidth?: number;
  ariaLabel?: string;
  title?: string;
  required?: boolean;
  showSearchIcon?: boolean;
}

export function SearchableSelect({
  value,
  onChange,
  options,
  placeholder,
  headerTitle,
  emptyText,
  clearable = true,
  clearValue = '',
  disabled = false,
  className = '',
  inputClassName = '',
  dropdownMinWidth = 220,
  ariaLabel,
  title,
  required = false,
  showSearchIcon = true,
}: SearchableSelectProps) {
  const { lang } = useI18n();
  const l4 = (th: string, en: string, zh: string, ja: string) =>
    lang === 'th' ? th : lang === 'zh' ? zh : lang === 'ja' ? ja : en;
  const resolvedPlaceholder =
    placeholder ?? l4('-- พิมพ์ค้นหาหรือคลิกเลือก --', '-- Search or select --', '-- 搜索或选择 --', '-- 検索または選択 --');
  const resolvedHeaderTitle =
    headerTitle ?? l4('เลือกรายการ', 'Select Option', '选择项目', '項目を選択');
  const resolvedEmptyText =
    emptyText ?? l4('ไม่พบรายการที่ตรงกับคำค้นหา', 'No matching items found', '未找到匹配项', '一致する項目がありません');
  const foundLabel = l4('พบ', 'Found', '找到', '一致');
  const clearLabel = l4('ล้างการเลือก', 'Clear selection', '清除选择', '選択をクリア');
  const toggleLabel = l4('เปิด/ปิดรายการ', 'Toggle dropdown', '展开/收起列表', 'リストを開閉');
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightIndex, setHighlightIndex] = useState(0);
  const [mounted, setMounted] = useState(false);
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    width: number;
    openUp: boolean;
    maxHeight: number;
  }>({ top: 0, left: 0, width: 260, openUp: false, maxHeight: 256 });

  const containerRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) ?? null,
    [options, value],
  );

  const displayValue = useMemo(() => {
    if (!selectedOption) return '';
    return selectedOption.badge
      ? `${selectedOption.badge} ${selectedOption.label}${selectedOption.meta ? ` (${selectedOption.meta})` : ''}`
      : selectedOption.meta
        ? `${selectedOption.label} (${selectedOption.meta})`
        : selectedOption.label;
  }, [selectedOption]);

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((opt) =>
      `${opt.badge || ''} ${opt.label} ${opt.meta || ''} ${opt.searchText || ''} ${opt.value}`
        .toLowerCase()
        .includes(q),
    );
  }, [options, query]);

  useEffect(() => {
    setHighlightIndex(0);
  }, [query, open]);

  const updatePosition = () => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const spaceBelow = vh - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const openUp = spaceBelow < 220 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(140, Math.min(272, (openUp ? spaceAbove : spaceBelow) - 42));
    const width = Math.min(Math.max(rect.width, dropdownMinWidth), vw - 16);
    const left = Math.max(8, Math.min(rect.left, vw - width - 8));
    const top = openUp ? rect.top - 4 : rect.bottom + 4;
    setCoords({ top, left, width, openUp, maxHeight });
  };

  useEffect(() => {
    if (!open) return;
    updatePosition();
    const onScrollOrResize = () => updatePosition();
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [open, dropdownMinWidth]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        containerRef.current?.contains(target) ||
        dropdownRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [open]);

  const handleSelect = (opt: SearchableSelectOption) => {
    if (opt.disabled) return;
    onChange(opt.value);
    setQuery('');
    setOpen(false);
  };

  const canClear =
    clearable && !disabled && (Boolean(query) || (value !== clearValue && value !== ''));

  return (
    <div ref={containerRef} className={`relative ${className}`} title={title}>
      {required && (
        <input
          tabIndex={-1}
          aria-hidden="true"
          required
          value={value}
          onChange={() => {}}
          className="sr-only pointer-events-none"
        />
      )}
      <div className="relative flex items-center">
        {showSearchIcon && (
          <Search className="w-3.5 h-3.5 text-[var(--nims-muted)] absolute left-3 pointer-events-none" />
        )}
        <input
          ref={inputRef}
          type="text"
          disabled={disabled}
          value={open ? query : displayValue}
          onFocus={() => {
            if (disabled) return;
            setOpen(true);
            setQuery('');
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            if (!open) setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setOpen(false);
              inputRef.current?.blur();
            } else if (e.key === 'ArrowDown') {
              e.preventDefault();
              if (!open) {
                setOpen(true);
                return;
              }
              setHighlightIndex((prev) =>
                filteredOptions.length === 0 ? 0 : (prev + 1) % filteredOptions.length,
              );
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              if (!open) {
                setOpen(true);
                return;
              }
              setHighlightIndex((prev) =>
                filteredOptions.length === 0
                  ? 0
                  : (prev - 1 + filteredOptions.length) % filteredOptions.length,
              );
            } else if (e.key === 'Enter' && open) {
              const target = filteredOptions[highlightIndex] ?? filteredOptions[0];
              if (target && !target.disabled) {
                e.preventDefault();
                handleSelect(target);
              }
            }
          }}
          placeholder={resolvedPlaceholder}
          aria-label={ariaLabel || resolvedPlaceholder}
          className={`h-9 w-full rounded-xl border border-[var(--nims-border)] bg-[var(--nims-bg)] ${
            showSearchIcon ? 'pl-8' : 'pl-3'
          } ${canClear ? 'pr-14' : 'pr-8'} text-sm text-[var(--nims-text)] placeholder:text-[var(--nims-muted)] focus:outline-none focus:ring-1 focus:ring-sky-500 disabled:opacity-50 disabled:cursor-not-allowed transition ${inputClassName}`}
        />
        <div className="absolute right-1.5 flex items-center gap-0.5">
          {canClear && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onChange(clearValue);
                setQuery('');
                setOpen(true);
                inputRef.current?.focus();
              }}
              title={clearLabel}
              aria-label="Clear selection"
              className="p-1 rounded hover:bg-sky-500/10 text-[var(--nims-muted)] hover:text-[var(--nims-text)] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              if (disabled) return;
              if (!open) {
                setQuery('');
                setOpen(true);
                inputRef.current?.focus();
              } else {
                setOpen(false);
              }
            }}
            title={toggleLabel}
            aria-label="Toggle dropdown"
            className="p-1 rounded hover:bg-sky-500/10 text-[var(--nims-muted)] hover:text-[var(--nims-text)] cursor-pointer disabled:cursor-not-allowed"
          >
            <ChevronDown className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`} />
          </button>
        </div>
      </div>

      {mounted &&
        open &&
        createPortal(
          <div
            ref={dropdownRef}
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              width: coords.width,
              transform: coords.openUp ? 'translateY(-100%)' : undefined,
              zIndex: 9999,
            }}
            className="rounded-xl border border-[var(--nims-border)] bg-[var(--nims-surface)] text-[var(--nims-text)] shadow-2xl overflow-hidden"
          >
            <div className="px-3 py-1.5 text-[11px] text-[var(--nims-muted)] border-b border-[var(--nims-border)] bg-[var(--nims-bg)]/60 flex items-center justify-between gap-2">
              <span className="truncate">{resolvedHeaderTitle}</span>
              <span className="shrink-0 font-mono">
                {foundLabel} {filteredOptions.length} / {options.length}
              </span>
            </div>
            <div
              style={{ maxHeight: coords.maxHeight }}
              className="overflow-y-auto divide-y divide-[var(--nims-border)]/40"
            >
              {filteredOptions.length === 0 ? (
                <div className="px-3 py-4 text-xs text-center text-[var(--nims-muted)]">
                  {resolvedEmptyText}
                </div>
              ) : (
                filteredOptions.map((opt, idx) => {
                  const active = opt.value === value;
                  const highlighted = idx === highlightIndex;
                  return (
                    <button
                      key={`${opt.value}-${idx}`}
                      type="button"
                      disabled={opt.disabled}
                      onMouseEnter={() => setHighlightIndex(idx)}
                      onClick={() => handleSelect(opt)}
                      className={`w-full text-left px-3 py-2 text-xs sm:text-sm flex items-center justify-between gap-2 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                        active
                          ? 'bg-sky-500/15 text-sky-400 font-medium'
                          : highlighted
                            ? 'bg-sky-500/10'
                            : 'hover:bg-sky-500/10'
                      }`}
                    >
                      <span className="truncate flex items-center gap-1.5 min-w-0">
                        {opt.badge && (
                          <span className="font-mono text-xs text-sky-400 shrink-0">
                            {opt.badge}
                          </span>
                        )}
                        <span className="truncate">{opt.label}</span>
                      </span>
                      <span className="flex items-center gap-1.5 shrink-0">
                        {opt.meta && (
                          <span className="text-[11px] font-mono text-[var(--nims-muted)]">
                            {opt.meta}
                          </span>
                        )}
                        {active && <Check className="w-3.5 h-3.5 text-sky-400 shrink-0" />}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
