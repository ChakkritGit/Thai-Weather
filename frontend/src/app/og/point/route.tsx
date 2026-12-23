import type { PointForecast } from '@/lib/api';
import { hourPicture } from '@/lib/condition';
import { fmtDateTime, nearestStep, thaiHour } from '@/lib/format';
import { DEFAULT_CARD, ogImage } from '@/lib/og';
import { provinceSlug } from '@/lib/paths';
import { parsePoint } from '@/lib/push';
import { fromApi } from '@/lib/server';

/** Link preview for a shared map point (/map?lat=…&lon=…): the forecast at that spot, over its province. */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const pt = parsePoint(q.get('lat') ?? undefined, q.get('lon') ?? undefined);
  const d = pt ? await fromApi<PointForecast>(`/api/v1/point?lat=${pt.lat.toFixed(4)}&lon=${pt.lon.toFixed(4)}`, 900) : null;
  if (!pt || !d) return ogImage(DEFAULT_CARD, 300);
  const i = nearestStep(d.times);
  const pop = Math.max(...d.fine.pop.slice(i, i + 3));
  const { province, elevation } = d.location;
  return ogImage(
    {
      picture: province ? provinceSlug(province) : undefined,
      title: province ? province.name_th : 'จุดที่เลือก',
      subtitle: `${d.location.lat.toFixed(2)}°N ${d.location.lon.toFixed(2)}°E · ${fmtDateTime(d.times[i], 'th')} น.`,
      now: { temp: d.fine.temp[i], sky: hourPicture(d.fine, d.times, i) },
      stats: [
        { label: 'ฝนใน 3 ชม.', value: `${Math.round(pop)}%` },
        { label: 'ดัชนีความร้อน', value: `${Math.round(d.fine.heat[i])}°` },
        { label: 'ม. จากระดับน้ำทะเล', value: String(Math.round(elevation)) },
      ],
      hours: { temp: d.fine.temp.slice(i, i + 24), from: thaiHour(d.times[i]) },
    },
    900,
  );
}
