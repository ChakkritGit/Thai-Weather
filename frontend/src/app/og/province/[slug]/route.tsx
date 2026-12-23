import type { ProvinceDetail, ProvinceWithDays } from '@/lib/api';
import { maxSeverity, tierInfo } from '@/lib/alertText';
import { hourPicture } from '@/lib/condition';
import { fmtDateTime, thaiDate, thaiHour } from '@/lib/format';
import { DEFAULT_CARD, ogImage } from '@/lib/og';
import { findProvince, provinceSlug } from '@/lib/paths';
import { fromApi } from '@/lib/server';
import { parseStamp, stampStep } from '@/lib/shareTime';

/** Link preview for a province: the forecast at the shared hour (?t=, lib/shareTime.ts), or at the current one. */
export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const stamp = parseStamp(new URL(req.url).searchParams.get('t'));
  const list = await fromApi<{ provinces: ProvinceWithDays[] }>('/api/v1/provinces', 300);
  const p = list ? findProvince(list.provinces, slug) : undefined;
  const d = p ? await fromApi<ProvinceDetail>(`/api/v1/provinces/${p.id}`, 300) : null;
  if (!d) return ogImage(DEFAULT_CARD, 300);
  const i = stampStep(d.times, stamp);
  const day = d.days.find((x) => x.date === thaiDate(d.times[i])) ?? d.days[0];
  const sev = maxSeverity(day.alerts);
  return ogImage(
    {
      picture: provinceSlug(d),
      title: d.name_th,
      subtitle: `${d.name_en} · ${fmtDateTime(d.times[i], 'th')} น.`,
      now: { temp: d.hourly.temp[i], sky: hourPicture(d.hourly, d.times, i) },
      stats: [
        { label: 'ต่ำสุด–สูงสุด', value: `${Math.round(day.tmin)}–${Math.round(day.tmax)}°` },
        { label: 'โอกาสฝน', value: `${Math.round(d.hourly.pop[i])}%` },
        { label: 'ดัชนีความร้อน', value: `${Math.round(d.hourly.heat[i])}°` },
      ],
      hours: { temp: d.hourly.temp.slice(i, i + 24), from: thaiHour(d.times[i]) },
      badge: sev >= 1 ? { sev: sev as 1 | 2 | 3, text: `เตือนภัย${tierInfo(sev, 'th').name}` } : undefined,
    },
    // a shared hour stays as it was shared for a day; the plain address follows the clock
    stamp ? 86400 : 900,
  );
}
