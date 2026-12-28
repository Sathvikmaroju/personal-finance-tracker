/**
 * Date and time text (doc 13 §9; prototype fmtDate and fmtTime). Pure string and integer work:
 * no Intl, because the device is offline and Hermes Intl support is not assumed.
 */
import { isValidHhMm, isValidIsoDate, type HhMm, type IsoDate } from '../../domain/time';

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
export const FULL_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'] as const;

function assertDate(iso: string): void {
  if (!isValidIsoDate(iso)) throw new Error(`Invalid date: ${iso}`);
}

function previousDay(iso: IsoDate): IsoDate {
  const [y, m, d] = iso.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d - 1));
  const mm = String(t.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(t.getUTCDate()).padStart(2, '0');
  return `${String(t.getUTCFullYear()).padStart(4, '0')}-${mm}-${dd}`;
}

/** `16 Aug` in the current year, `16 Aug 2025` otherwise; Today and Yesterday when `relative`. */
export function formatDate(iso: IsoDate, today: IsoDate, opts: { relative: boolean }): string {
  assertDate(iso);
  assertDate(today);
  if (opts.relative) {
    if (iso === today) return 'Today';
    if (iso === previousDay(today)) return 'Yesterday';
  }
  const [y, m, d] = iso.split('-').map(Number);
  const sameYear = iso.slice(0, 4) === today.slice(0, 4);
  return `${d} ${MONTHS[m - 1]}${sameYear ? '' : ` ${y}`}`;
}

/** `21:07` becomes `9:07 pm`. */
export function formatTime(hm: HhMm): string {
  if (!isValidHhMm(hm)) throw new Error(`Invalid time: ${hm}`);
  const [h, m] = hm.split(':').map(Number);
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
}
