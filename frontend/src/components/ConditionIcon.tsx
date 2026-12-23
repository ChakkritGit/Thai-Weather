import type { ConditionCode } from '../lib/api';

/** Bump when scripts/clay renders the pictures anew: they are cached for a year. */
const VERSION = 1;

/** A weather condition as a small clay model (scripts/clay renders them to public/clay). */
export function ConditionIcon({ code, night = false, size = 24, title }: { code: ConditionCode; night?: boolean; size?: number; title?: string }) {
  return <img className="cond-icon" src={`/clay/${code}${night ? '-night' : ''}.webp?v=${VERSION}`} width={size} height={size} alt={title ?? ''} decoding="async" />;
}
