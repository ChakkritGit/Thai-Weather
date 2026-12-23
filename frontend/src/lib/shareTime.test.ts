import { describe, expect, it } from 'vitest';
import { parseStamp, shareStamp, stampStep } from './shareTime';

const times = ['2026-12-23T16:00:00+00:00', '2026-12-23T17:00:00+00:00', '2026-12-23T18:00:00+00:00'];

describe('share time', () => {
  it('names an hour in Thai time, past midnight too', () => {
    expect(times.map(shareStamp)).toEqual(['2026122323', '2026122400', '2026122401']);
  });

  it('finds the shared hour in the run', () => {
    expect(stampStep(times, '2026122400')).toBe(1);
  });

  it('shows the current hour once the run has moved on', () => {
    expect(stampStep(times, '2026122010', Date.parse(times[2]))).toBe(2);
    expect(stampStep(times, null, Date.parse(times[0]))).toBe(0);
  });

  it('takes nothing but a stamp from the address', () => {
    expect(parseStamp('2026122310')).toBe('2026122310');
    for (const bad of [undefined, '', '20261223', '2026122310&x', ['2026122310'], 'abcdefghij']) expect(parseStamp(bad)).toBeNull();
  });
});
