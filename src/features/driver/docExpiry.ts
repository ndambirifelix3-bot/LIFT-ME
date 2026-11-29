import type { Tables } from '@/types/database';

type Doc = Pick<Tables<'driver_documents'>, 'expires_on'> | null | undefined;
type DocType = Pick<Tables<'document_types'>, 'has_expiry'>;

export type DocState = 'missing' | 'ok' | 'no_date' | 'soon' | 'expired';

/** Today as YYYY-MM-DD on this phone. */
export function todayIso(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

/** Whole days from today until an ISO date (negative = in the past). */
export function daysUntil(iso: string, today = todayIso()): number {
  return Math.round((Date.parse(`${iso}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

/** Where a document stands: fine, missing its expiry date, expiring within 14 days, or expired. */
export function docState(doc: Doc, type: DocType, today = todayIso()): { state: DocState; days: number | null } {
  if (!doc) return { state: 'missing', days: null };
  if (!type.has_expiry) return { state: 'ok', days: null };
  if (!doc.expires_on) return { state: 'no_date', days: null };
  const days = daysUntil(doc.expires_on, today);
  return { state: days < 0 ? 'expired' : days <= 14 ? 'soon' : 'ok', days };
}

/** "2027-03-31" → that date, if it's a real calendar date. Accepts 2027-3-31 too. */
export function parseIsoDate(input: string): string | null {
  const m = input.trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "31 Mar 2027" (no time-zone shifts). */
export function formatIsoDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

export function docStateLabel(s: { state: DocState; days: number | null }, expiresOn?: string | null): string {
  switch (s.state) {
    case 'missing': return 'Missing';
    case 'no_date': return 'Add the expiry date';
    case 'expired': return `Expired ${expiresOn ? formatIsoDate(expiresOn) : ''}`.trim();
    case 'soon': return s.days === 0 ? 'Expires today' : `Expires in ${s.days} day${s.days === 1 ? '' : 's'}`;
    default: return expiresOn ? `Valid until ${formatIsoDate(expiresOn)}` : 'Uploaded';
  }
}
