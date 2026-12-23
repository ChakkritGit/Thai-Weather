import { nearestStep, thaiDate, thaiHour } from './format';

/**
 * The hour a province was shared at, as `?t=2026122310` (Thai time). It makes every share its own address, so that a
 * chat app that keeps previews by address fetches a new card, and it is the hour the card shows.
 */
const pad = (n: number) => String(n).padStart(2, '0');

export const shareStamp = (iso: string) => `${thaiDate(iso).replaceAll('-', '')}${pad(thaiHour(iso))}`;

export const parseStamp = (t: string | string[] | null | undefined) => (typeof t === 'string' && /^20\d{8}$/.test(t) ? t : null);

/** The step of `stamp`, or the current one when the run no longer covers that hour. */
export function stampStep(times: string[], stamp: string | null, now = Date.now()): number {
  const i = stamp ? times.findIndex((iso) => shareStamp(iso) === stamp) : -1;
  return i < 0 ? nearestStep(times, now) : i;
}
