/**
 * Formats a date/time value as `HH:mm:ss DD-MM-BBBB` (24-hour time + Thai Buddhist Era year).
 */
export function formatThaiTimeDate(value: string | Date | null | undefined): string {
  if (!value) return '-';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '-';
  const pad = (n: number) => String(n).padStart(2, '0');
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  const date = `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear() + 543}`;
  return `${time} ${date}`;
}

/**
 * Formats a date-only value as `DD-MM-BBBB` (Thai Buddhist Era year).
 */
export function formatThaiDate(value: string | Date | null | undefined): string {
  if (!value) return '-';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '-';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear() + 543}`;
}
