'use client';

import Link from 'next/link';
import type { ProvinceDetail } from '../lib/api';
import { coverageNote, maxSeverity, tierInfo } from '../lib/alertText';
import { forecastSentence } from '../lib/forecastText';
import { hourPicture } from '../lib/condition';
import { fmtDateTime, fmtDay, fmtKm, fmtNum, nearestStep, thaiDate, thaiHour } from '../lib/format';
import { paths, provinceSlug } from '../lib/paths';
import { shareStamp } from '../lib/shareTime';
import { useT } from '../i18n';
import { ConditionIcon } from '../components/ConditionIcon';
import { Icon } from '../components/Icon';
import { ShareSheet, type Shared } from '../components/ShareSheet';
import { AlertBadge } from '../components/SeverityBadge';
import { TimeSeriesChart } from '../components/TimeSeriesChart';

/** Server-rendered (SSR) province forecast page – the text is indexable by search engines. */
export function ProvinceView({ data, regionName, fineKm, coarseKm }: { data: ProvinceDetail; regionName: string; fineKm?: number; coarseKm?: number }) {
  const { t, lang, pick } = useT();
  const now = nearestStep(data.times);
  const fineLabel = fineKm === undefined
    ? (lang === 'th' ? 'กริดละเอียด' : 'Downscaled grid')
    : t('fineModel', { km: fmtKm(fineKm, lang) });
  const globalCells = fineKm && coarseKm
    ? Math.max(1, Math.round(data.cells / (coarseKm / fineKm) ** 2))
    : null;
  const th = lang === 'th';
  const slug = provinceSlug(data);
  const stamp = shareStamp(data.times[now]);
  const sky = hourPicture(data.hourly, data.times, now);
  const today = data.days.find((d) => d.date === thaiDate(data.times[now])) ?? data.days[0];
  const sev = maxSeverity(today.alerts) as 0 | 1 | 2 | 3;
  const when = `${fmtDateTime(data.times[now], lang)}${th ? ' น.' : ''}`;
  const relief = `/clay/provinces/${slug}.jpg`;
  const figures = [
    { label: th ? 'ต่ำสุด–สูงสุด' : 'Low–high', value: `${fmtNum(today.tmin, 0)}–${fmtNum(today.tmax, 0)}°` },
    { label: t('chanceOfRain'), value: `${fmtNum(data.hourly.pop[now], 0)}%` },
    { label: t('heatIndex'), value: `${fmtNum(data.hourly.heat[now], 0)}°` },
  ];
  const shared: Shared = {
    name: `${slug}-${stamp}`,
    title: pick(data),
    path: `${paths.province(data)}?t=${stamp}`,
    card: `/og/province/${slug}?t=${stamp}`,
    story: async () =>
      (await import('../lib/story')).drawStory(relief, {
        place: pick(data),
        when,
        temp: data.hourly.temp[now],
        sky: { picture: `${sky.code}${sky.night ? '-night' : ''}`, label: th ? sky.th : sky.en },
        stats: figures,
        hours: { temp: data.hourly.temp.slice(now, now + 24), from: thaiHour(data.times[now]) },
        alert: sev ? { severity: sev, text: th ? `เตือนภัย${tierInfo(sev, lang).name}` : tierInfo(sev, lang).name } : undefined,
        brand: t('brand'),
      }),
  };
  return (
    <div className="page">
      <div className="page-inner" style={{ maxWidth: 820 }}>
        <nav className="muted" style={{ fontSize: 'var(--font-size-sm)' }} aria-label="breadcrumb">
          <Link href={paths.provinces}>{t('navProvinces')}</Link> › {regionName}
        </nav>
        <section className="province-hero" data-tone="smoke" aria-label={th ? 'ตอนนี้' : 'Now'}>
          <img className="province-relief" src={relief} width={1080} height={1080} alt="" />
          <div className="province-now">
            <p className="province-when">{when}</p>
            <p className="province-name">{pick(data)}</p>
            <div className="province-temp">
              <span className="province-figure">{fmtNum(data.hourly.temp[now], 0)}°</span>
              <span className="province-sky">
                <ConditionIcon code={sky.code} night={sky.night} size={64} />
                {th ? sky.th : sky.en}
              </span>
            </div>
            <dl className="province-stats">
              {figures.map((s) => (
                <div key={s.label}>
                  <dt>{s.label}</dt>
                  <dd>{s.value}</dd>
                </div>
              ))}
            </dl>
            <ShareSheet shared={shared} label={th ? 'แชร์' : 'Share'} className="btn btn--primary" />
          </div>
        </section>

        <header className="page-head">
          <h1>
            {lang === 'th' ? 'พยากรณ์อากาศ' : 'Weather forecast · '}
            {pick(data)}
          </h1>
          <p>
            {lang === 'th'
              ? `${fineLabel} จาก ${data.cells.toLocaleString()} จุดกริดในจังหวัด`
              : `${fineLabel} from ${data.cells.toLocaleString()} grid cells in the province`}
          </p>
          {globalCells !== null && coarseKm !== undefined && (
            <p className="subtle">
              {lang === 'th'
                ? `สำหรับเปรียบเทียบ: โมเดลโลก ${fmtKm(coarseKm, lang)} กม. มีราว ${globalCells.toLocaleString()} จุดกริดในจังหวัด`
                : `For comparison: the ${fmtKm(coarseKm, lang)} km global model has about ${globalCells.toLocaleString()} grid cells in the province`}
            </p>
          )}
        </header>

        {data.days.map((d) => (
          <section key={d.date} className="card card-pad" style={{ display: 'grid', gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <h2 style={{ fontSize: 'var(--font-size-lg)' }}>{fmtDay(d.date, lang, true)}</h2>
              {coverageNote(d, lang) ? (
                <span className="partial-note">{coverageNote(d, lang)}</span>
              ) : (
                d.hours < 24 && (
                  <span className="subtle">
                    {d.hours} {lang === 'th' ? 'ชั่วโมงที่มีข้อมูล' : 'h covered'}
                  </span>
                )
              )}
            </div>
            <p>{forecastSentence(d, lang)}</p>
            {d.alerts.length > 0 && (
              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
                {d.alerts.map((a) => (
                  <AlertBadge key={a.hazard} alert={a} showValue />
                ))}
                {coverageNote(d, lang) && (
                  <span className="level-tag">{lang === 'th' ? 'อิงเฉพาะช่วงที่มีข้อมูล' : 'based on the available hours'}</span>
                )}
              </div>
            )}
          </section>
        ))}

        <section className="card card-pad" style={{ display: 'grid', gap: 8 }}>
          <h2 style={{ fontSize: 'var(--font-size-lg)' }}>{t('hourly')}</h2>
          <p className="subtle" style={{ fontSize: 'var(--font-size-xs)' }}>
            {lang === 'th'
              ? `อุณหภูมิเฉลี่ยทั้งจังหวัด (°C) และโอกาสฝนเฉลี่ย (%) จาก${fineLabel}`
              : `Province-mean temperature (°C) and chance of rain (%) from ${fineLabel}`}
          </p>
          <TimeSeriesChart
            title={t('temperature')}
            times={data.times}
            unit="°C"
            nowIndex={now}
            series={[{ key: 't', label: t('temperature'), values: data.hourly.temp, kind: 'line', tone: 'fine' }]}
          />
          <TimeSeriesChart
            title={t('chanceOfRain')}
            times={data.times}
            unit="%"
            digits={0}
            zeroBased
            yMax={100}
            nowIndex={now}
            series={[{ key: 'p', label: t('chanceOfRain'), values: data.hourly.pop, kind: 'bar', tone: 'fine' }]}
          />
        </section>

        <div>
          <Link className="btn btn--primary btn--lg" href={paths.mapAt(data.lat, data.lon)}>
            <Icon name="map" /> {lang === 'th' ? `ดูบนแผนที่${fineLabel}` : `Open on the ${fineLabel} map`}
          </Link>
        </div>
      </div>
    </div>
  );
}
