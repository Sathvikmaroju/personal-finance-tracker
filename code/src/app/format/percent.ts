/**
 * The only place a percent sign is added (doc 25 §7, PL4-8, OQ4-1). Takes the whole percent the domain
 * rounded; a negative one shows U+2212, as money does.
 */

/** `nonZero`: the amount behind the percent is not zero, so a 0 reads "under 1%" (NC4-6). */
export function formatPercent(p: number, { nonZero = false }: { nonZero?: boolean } = {}): string {
  if (!Number.isSafeInteger(p)) throw new Error(`Not a whole percent: ${p}`);
  if (p === 0 && nonZero) return 'under 1%';
  return `${p < 0 ? '−' : ''}${Math.abs(p)}%`;
}
