import Link from 'next/link';
import { MyPlaces } from '../components/MyPlaces';
import type { AlertEntry, ConditionCode, DaySummary, ProvinceWithDays, RunMeta } from '../lib/api';
import type { Lang } from '../i18n/dict';
import { categorise } from '../lib/color';
import { coverageNote } from '../lib/alertText';
import { HEAVY_RAIN } from '../lib/forecastText';
import { fmtDateTime, fmtDay, fmtKm } from '../lib/format';
import { paths } from '../lib/paths';
import { ConditionIcon } from '../components/ConditionIcon';
import { Icon, type IconName } from '../components/Icon';

/** One city per region (central, north, northeast, east, south-west, south-east) for the day's cards. */
const CITIES = ['TH-10', 'TH-50', 'TH-40', 'TH-20', 'TH-83', 'TH-90'];

/** The day's picture from its summary, which has no cloud cover: thunder, rain by amount, else partly cloudy. */
function dayCode(d: DaySummary): ConditionCode {
  if (!categorise('rainCoverage', d.rain_coverage)) return 'partly_cloudy';
  if (d.storm_max >= 40) return 'thunderstorm';
  const amount = categorise('rainDaily', d.rain_p95);
  return amount && HEAVY_RAIN.has(amount.id) ? 'heavy_rain' : 'rain';
}

function rainText(d: DaySummary, lang: Lang): string {
  const cover = categorise('rainCoverage', d.rain_coverage);
  if (!cover) return lang === 'th' ? 'ฝนน้อย' : 'Little rain';
  const label = d.storm_max >= 40 ? (lang === 'th' ? 'ฝนฟ้าคะนอง' : 'Thunderstorms') : lang === 'th' ? cover.label_th : cover.label_en;
  return `${label} ${Math.round(d.rain_coverage)}%`;
}

const FEATURES: { icon: IconName; href: string; th: [string, string]; en: [string, string] }[] = [
  {
    icon: 'map',
    href: paths.map,
    th: ['แผนที่ละเอียด', 'อุณหภูมิ ฝน โอกาสฝน ลม และพายุ ทีละชั่วโมงไปอีก 48 ชั่วโมง แตะตรงไหนก็ได้พยากรณ์ของจุดนั้น'],
    en: ['A detailed map', 'Temperature, rain, chance of rain, wind and storms hour by hour for 48 hours. Tap anywhere for its forecast.'],
  },
  {
    icon: 'radar',
    href: paths.map,
    th: ['เรดาร์ฝนล่าสุด', 'ภาพเรดาร์ใหม่ทุก 10 นาที พร้อมคาดการณ์ว่ากลุ่มฝนจะไปทางไหนในชั่วโมงถัดไป'],
    en: ['Live rain radar', 'A new radar image every 10 minutes, and where the rain is heading in the next hour.'],
  },
  {
    icon: 'alert',
    href: paths.alertSettings(),
    th: ['แจ้งเตือนถึงเครื่อง', 'เลือกจุดที่สนใจ แล้วรับการแจ้งเตือนเมื่อฝนหนัก พายุฝนฟ้าคะนอง พายุหมุน หรือความร้อนสูงกำลังมา'],
    en: ['Alerts on your phone', 'Pick a place and get a notification when heavy rain, thunderstorms, a cyclone or extreme heat is on the way.'],
  },
  {
    icon: 'list',
    href: paths.provinces,
    th: ['ครบ 77 จังหวัด', 'สรุปพยากรณ์รายวันทุกจังหวัด ทั้งพื้นที่ฝนตก ปริมาณฝน อุณหภูมิ และดัชนีความร้อน'],
    en: ['All 77 provinces', 'A daily summary for every province: area with rain, rainfall, temperature and heat index.'],
  },
  {
    icon: 'air',
    href: paths.map,
    th: ['ฝุ่น PM2.5', 'ค่าฝุ่นจากสถานีตรวจวัด และพยากรณ์ฝุ่นล่วงหน้า บนแผนที่เดียวกัน'],
    en: ['PM2.5', 'Readings from the monitoring stations and a PM2.5 forecast, on the same map.'],
  },
  {
    icon: 'compass',
    href: paths.verification,
    th: ['ตรวจความแม่นยำได้', 'เทียบพยากรณ์กับค่าจริงจากสถานีทุกชั่วโมง และเปิดผลให้ทุกคนดู'],
    en: ['Accuracy you can check', 'The forecast is compared with station reports every hour, and the results are public.'],
  },
];

export function HomePage({ lang, run, provinces, alerts }: { lang: Lang; run: RunMeta | null; provinces: ProvinceWithDays[]; alerts: AlertEntry[] }) {
  const th = lang === 'th';
  const fine = run?.fine_grid.resolution_km;
  const coarse = run?.coarse_grid.resolution_km;
  const ratio = fine && coarse ? Math.round((coarse / fine) ** 2 / 10) * 10 : null;
  // late in the day the cards show tomorrow, as the province list does
  const dayIndex = run && run.days.length > 1 && run.days[0].hours < 12 ? 1 : 0;
  const day = run?.days[dayIndex] ?? null;
  const cities = day
    ? CITIES.flatMap((id) => {
        const p = provinces.find((x) => x.id === id);
        const d = p?.days.find((x) => x.date === day.date);
        return p && d ? [{ p, d }] : [];
      })
    : [];
  const today = run?.days[0]?.date;
  const alertProvinces = alerts.filter((a) => a.date === today).length;
  const partial = day ? coverageNote(day, lang) : null;

  return (
    <div className="page home">
      <div className="page-inner home-inner">
        <section className="home-hero" aria-labelledby="home-title">
          <p className="home-badge">{th ? 'ฟรี · ไม่มีโฆษณา · ไม่ต้องสมัคร' : 'Free · no ads · no sign-up'}</p>
          <h1 id="home-title" className="home-title">
            {th ? 'พยากรณ์อากาศ' : 'Weather forecasts'}
            <strong>{th ? 'ละเอียดถึง 2 กม.' : 'down to 2 km'}</strong>
          </h1>
          <p className="home-lead">
            {th
              ? `ฝน โอกาสฝน ความร้อน พายุฝนฟ้าคะนอง ลม และฝุ่น PM2.5 ทั่วประเทศไทยรายชั่วโมง${fine ? ` จากกริด ${fmtKm(fine, lang)} กม.` : ''}${ratio && coarse ? ` ละเอียดกว่าโมเดลโลก (~${Math.round(coarse)} กม.) ราว ${ratio} เท่าต่อพื้นที่` : ''}`
              : `Hourly rain, chance of rain, heat, thunderstorms, wind and PM2.5 for all of Thailand${fine ? ` on a ${fmtKm(fine, lang)} km grid` : ''}${ratio && coarse ? `, about ${ratio} times more detail per area than the ~${Math.round(coarse)} km global models` : ''}.`}
          </p>
          <div className="home-actions">
            <Link className="btn btn--primary home-cta" href={paths.map}>
              <Icon name="map" />
              {th ? 'เปิดแผนที่' : 'Open the map'}
            </Link>
            <Link className="btn home-cta" href={paths.provinces}>
              {th ? 'พยากรณ์รายจังหวัด' : 'Forecast by province'}
            </Link>
          </div>
          {run && (
            <p className="home-note">
              {th ? 'รอบพยากรณ์ล่าสุด' : 'Latest forecast run'}{' '}
              <time className="num" dateTime={run.created}>
                {fmtDateTime(run.created, lang)}
              </time>
              {th ? ' · อัปเดตทุก 6 ชั่วโมง' : ' · updated every 6 hours'}
            </p>
          )}
        </section>

        <MyPlaces />

        {day && cities.length > 0 && (
          <section className="home-section" aria-labelledby="home-today">
            <div className="home-section-head">
              <div>
                <h2 id="home-today">
                  {dayIndex === 0 ? (th ? 'วันนี้ทั่วไทย' : 'Today across Thailand') : th ? 'พรุ่งนี้ทั่วไทย' : 'Tomorrow across Thailand'}
                </h2>
                <p className="subtle">
                  {fmtDay(day.date, lang, true)}
                  {partial && <span className="partial-note">{partial}</span>}
                </p>
              </div>
              <Link className="home-more" href={paths.provinces}>
                {th ? 'ดูครบ 77 จังหวัด' : 'All 77 provinces'}
                <Icon name="chevron" width={16} height={16} />
              </Link>
            </div>
            <ul className="home-cities">
              {cities.map(({ p, d }) => {
                const name = th ? p.name_th : p.name_en;
                const rain = rainText(d, lang);
                return (
                  <li key={p.id}>
                    <Link className="home-city" href={paths.province(p)}>
                      <span className="home-city-name">{name}</span>
                      <ConditionIcon code={dayCode(d)} size={36} title={rain} />
                      <span className="home-city-temps num">
                        <span className="home-city-max">{Math.round(d.tmax)}°</span>
                        <span className="home-city-min">{Math.round(d.tmin)}°</span>
                      </span>
                      <span className="home-city-rain">{rain}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
            {alertProvinces > 0 && (
              <Link className="home-alerts" href={paths.alerts}>
                <Icon name="alert" />
                {th ? `${alertProvinces} จังหวัดมีประกาศเตือนวันนี้` : `${alertProvinces} ${alertProvinces === 1 ? 'province has' : 'provinces have'} alerts today`}
                <Icon name="chevron" width={16} height={16} />
              </Link>
            )}
          </section>
        )}

        <section className="home-section" aria-labelledby="home-features">
          <h2 id="home-features">{th ? 'ทำอะไรได้บ้าง' : 'What you can do'}</h2>
          <ul className="home-features">
            {FEATURES.map((f) => {
              const [title, body] = th ? f.th : f.en;
              return (
                <li key={f.icon}>
                  <Link className="home-feature" href={f.href}>
                    <span className="home-feature-icon" aria-hidden="true">
                      <Icon name={f.icon} />
                    </span>
                    <span className="home-feature-title">{title}</span>
                    <span className="home-feature-body">{body}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>

        <section className="home-why" aria-labelledby="home-why">
          <h2 id="home-why">{th ? 'ทำไมต้องละเอียด' : 'Why the detail matters'}</h2>
          <p>
            {th
              ? `โมเดลโลกแบ่งประเทศเป็นช่องละ${coarse ? `ราว ${Math.round(coarse)} กม.` : 'หลายสิบกิโลเมตร'} ช่องเดียวใหญ่กว่าทั้งเมือง ฝนที่ตกเป็นหย่อมจึงถูกเกลี่ยไปทั้งช่อง ฟ้าละเอียดย่อส่วนพยากรณ์จาก GFS, ECMWF และ ICON ลงกริด${fine ? ` ${fmtKm(fine, lang)} กม.` : 'ละเอียด'} ด้วยภูมิประเทศ แนวชายฝั่ง และความร้อนของเมือง ฝนบนดอยหรือริมทะเลจึงอยู่ตรงที่มันตกจริง`
              : `Global models split the country into cells ${coarse ? `about ${Math.round(coarse)} km` : 'tens of kilometres'} wide, larger than a whole city, so a local shower is spread over the whole cell. Thai Weather HD downscales the GFS, ECMWF and ICON forecasts to a ${fine ? `${fmtKm(fine, lang)} km` : 'fine'} grid with terrain, coastlines and urban heat, so rain on a mountain or by the sea stays where it falls.`}
          </p>
          <div className="home-links">
            <Link href={paths.method}>
              {th ? 'อ่านวิธีการ' : 'How it works'}
              <Icon name="chevron" width={16} height={16} />
            </Link>
            <Link href={paths.developers}>
              {th ? 'API ฟรีสำหรับนักพัฒนา' : 'Free API for developers'}
              <Icon name="chevron" width={16} height={16} />
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}
