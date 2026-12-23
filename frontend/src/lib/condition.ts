import type { ConditionCode, DaySummary, ProvinceDetail } from './api';
import { categorise } from './color';
import { HEAVY_RAIN } from './forecastText';
import { thaiHour } from './format';

/** The day's picture from its summary, which has no cloud cover: thunder, rain by amount, else partly cloudy. */
export function dayCode(d: DaySummary): ConditionCode {
  if (!categorise('rainCoverage', d.rain_coverage)) return 'partly_cloudy';
  if (d.storm_max >= 40) return 'thunderstorm';
  const amount = categorise('rainDaily', d.rain_p95);
  return amount && HEAVY_RAIN.has(amount.id) ? 'heavy_rain' : 'rain';
}

export type HourPicture = { code: Extract<ConditionCode, 'partly_cloudy' | 'drizzle' | 'rain' | 'heavy_rain' | 'thunderstorm'>; night: boolean; th: string; en: string };

/** One hour's picture from rain and storm alone: the province's means have no cloud cover either. */
export function hourPicture(h: Pick<ProvinceDetail['hourly'], 'storm' | 'pop' | 'rain'>, times: string[], i: number): HourPicture {
  const hour = thaiHour(times[i]);
  const night = hour < 6 || hour >= 18;
  if (h.storm[i] >= 40) return { code: 'thunderstorm', night, th: 'ฝนฟ้าคะนอง', en: 'Thunderstorms' };
  if (h.pop[i] >= 60) return h.rain[i] >= 4 ? { code: 'heavy_rain', night, th: 'ฝนหนัก', en: 'Heavy rain' } : { code: 'rain', night, th: 'มีฝน', en: 'Rain' };
  if (h.pop[i] >= 30) return { code: 'drizzle', night, th: 'ฝนบางแห่ง', en: 'Rain in places' };
  return { code: 'partly_cloudy', night, th: 'ฝนน้อย', en: 'Little rain' };
}
