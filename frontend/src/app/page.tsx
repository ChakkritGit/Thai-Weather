import type { Metadata } from 'next';
import type { AlertEntry, Meta, ProvinceWithDays } from '@/lib/api';
import { pageMeta } from '@/lib/seo';
import { fromApi, getPrefs } from '@/lib/server';
import { HomePage } from '@/views/HomePage';

export const metadata: Metadata = pageMeta({
  title: 'ฟ้าละเอียด · พยากรณ์อากาศความละเอียด 2 กม. ทั่วประเทศไทย',
  description:
    'พยากรณ์อากาศความละเอียด 2 กม. สำหรับประเทศไทย ละเอียดกว่าโมเดลโลก (~25–28 กม.) กว่า 100 เท่า — ฝน โอกาสฝน ดัชนีความร้อน พายุฝนฟ้าคะนอง รายจังหวัด',
  path: '/',
  absoluteTitle: true,
});

/** An app installed while the map was the home page still starts here: it goes on to the map, as it did then. */
const INSTALLED_TO_MAP = `if(matchMedia('(display-mode: standalone)').matches||navigator.standalone)location.replace('/map')`;

/**
 * The home page: what the site is, today's weather in six cities, and the way into the map. A server component
 * throughout (no script of its own), so it loads without the map's code; only the six cities reach the page.
 */
export default async function HomeRoute() {
  const [{ lang }, meta, data, alerts] = await Promise.all([
    getPrefs(),
    fromApi<Meta>('/api/v1/meta', 60),
    fromApi<{ provinces: ProvinceWithDays[] }>('/api/v1/provinces', 300),
    fromApi<{ alerts: AlertEntry[] }>('/api/v1/alerts?min_severity=1', 120),
  ]);
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: INSTALLED_TO_MAP }} />
      <HomePage lang={lang} run={meta?.run ?? null} provinces={data?.provinces ?? []} alerts={alerts?.alerts ?? []} />
    </>
  );
}
