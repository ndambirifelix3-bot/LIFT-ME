/**
 * Rows -> a CSV file that Excel and Google Sheets open directly.
 *  - Starts with a UTF-8 marker so Excel shows names like "Wanjirũ" and "−" correctly.
 *  - Text that starts with = + - @ is prefixed with ' so a spreadsheet never runs it as a formula
 *    (addresses and names are typed by users). Numbers are left as numbers.
 */
export type CsvRow = Record<string, string | number | boolean | null | undefined>;

const FORMULA_START = /^[=+\-@\t\r]/;

function cell(v: CsvRow[string]): string {
  if (v == null) return '';
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  const safe = FORMULA_START.test(v) ? `'${v}` : v;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function toCsv(rows: CsvRow[]): string {
  if (!rows.length) return '﻿';
  const headers = Object.keys(rows[0]);
  const lines = [headers.map(cell).join(','), ...rows.map((r) => headers.map((h) => cell(r[h])).join(','))];
  return `﻿${lines.join('\r\n')}\r\n`;
}

/** "lift-me-rides-nairobi-2026-11-01-to-2026-11-30.csv" */
export function csvFileName(kind: string, market: string | null, from: string, to: string): string {
  return `lift-me-${kind.replace(/_/g, '-')}-${market ?? 'all'}-${from}-to-${to}.csv`;
}
