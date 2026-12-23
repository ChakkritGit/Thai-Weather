'use client';

import type { DaySummary, ProvinceWithDays, RunMeta } from '../lib/api';
import { tierCounts, coverageNote } from '../lib/alertText';
import { scaleColor, scales } from '../lib/color';
import { fmtNum } from '../lib/format';
import { useT } from '../i18n';
import { Icon, type IconName } from './Icon';
import { Num } from './Num';
import { TierChip } from './SeverityBadge';

interface Row {
  p: ProvinceWithDays;
  d: DaySummary;
}

interface Metric {
  icon: IconName;
  th: string;
  en: string;
  /** Thai and English; none for degrees */
  unit?: [string, string];
  scale: string;
  /** the scale's part the bars stand on: a bar's height is the value's place between the two */
  range: [number, number];
  value: (d: DaySummary) => number;
  /** the extreme the card names: the largest value, or the smallest */
  pick: 'max' | 'min';
}

const METRICS: Metric[] = [
  { icon: 'heat', th: 'ร้อนที่สุด', en: 'Hottest', scale: 'heatIndex', range: [20, 54], value: (d) => d.heat_max, pick: 'max' },
  { icon: 'drop', th: 'ฝนมากที่สุด', en: 'Wettest', unit: ['มม.', 'mm'], scale: 'rainDaily', range: [0, 90], value: (d) => d.rain_p95, pick: 'max' },
  { icon: 'cold', th: 'เย็นที่สุด', en: 'Coldest', scale: 'temperature', range: [0, 30], value: (d) => d.tmin_low, pick: 'min' },
];

const css = (scale: string, v: number) => {
  const [r, g, b] = scaleColor(scales[scale], v);
  return `rgb(${r},${g},${b})`;
};

/** The day's extremes over the map, each with a bar per province from north to south. */
export function MetricsTray({ run, provinces, dayIndex, onPick }: { run: RunMeta; provinces: ProvinceWithDays[] | null; dayIndex: number; onPick: (p: ProvinceWithDays) => void }) {
  const { lang, pick } = useT();
  const th = lang === 'th';
  if (!provinces) return <div className="metrics" aria-busy="true">{[0, 1, 2, 3].map((i) => <div key={i} className="metric metric--empty" />)}</div>;

  const rowsOf = (i: number): Row[] =>
    provinces.map((p) => ({ p, d: p.days[i] })).filter((r) => r.d).sort((a, b) => b.p.lat - a.p.lat);
  const rows = rowsOf(dayIndex);
  const next = run.days[dayIndex + 1] && !coverageNote(run.days[dayIndex + 1], lang) ? rowsOf(dayIndex + 1) : [];
  const best = (list: Row[], m: Metric) =>
    list.reduce((a, b) => ((m.pick === 'max' ? m.value(b.d) > m.value(a.d) : m.value(b.d) < m.value(a.d)) ? b : a));
  const alerts = rows.map((r) => r.d.alerts);
  const alerted = alerts.filter((a) => a.length).length;
  const [yellow, orange, red] = tierCounts(alerts);

  return (
    <div className="metrics" role="group" aria-label={th ? 'สรุปทั้งประเทศ' : 'Across the country'}>
      {METRICS.map((m) => {
        const top = best(rows, m);
        const v = m.value(top.d);
        const after = next.length ? m.value(best(next, m).d) : null;
        return (
          <button key={m.en} type="button" className="metric" onClick={() => onPick(top.p)}>
            <span className="metric-head">
              <Icon name={m.icon} />
              {th ? m.th : m.en}
              {after !== null && (
                <span className="metric-next">
                  {th ? 'พรุ่งนี้' : 'Tomorrow'} <b>{fmtNum(after, 0)}{m.unit ? '' : '°'}</b>
                </span>
              )}
            </span>
            <span className="metric-body">
              <span className="metric-value">
                <Num value={`${fmtNum(v, 0)}${m.unit ? '' : '°'}`} />
                {m.unit && <small>{th ? m.unit[0] : m.unit[1]}</small>}
              </span>
 <span className="metric-where">{pick(top.p)}</span>
            <span className="metric-bars" aria-hidden="true">
              {rows.map(({ p, d }) => {
                const x = m.value(d);
                const h = Math.min(1, Math.max(0.08, (x - m.range[0]) / (m.range[1] - m.range[0])));
                return <i key={p.id} data-top={p.id === top.p.id || undefined} style={{ height: `${h * 100}%`, background: css(m.scale, x) }} />;
              })}
            </span>
            </span>
          </button>
        );
      })}
      <div className="metric metric--alerts">
        <span className="metric-head">
          <Icon name="alert" />
          {th ? 'จังหวัดที่แจ้งเตือน' : 'Under alert'}
        </span>
        <span className="metric-body">
          <Dial tiers={[red, orange, yellow]} of={rows.length} />
          <span className="metric-value">
            <Num value={String(alerted)} />
            <small>/{rows.length}</small>
          </span>
          <span className="metric-tiers">
            {red > 0 && <TierChip severity={3} count={red} />}
            {orange > 0 && <TierChip severity={2} count={orange} />}
            {yellow > 0 && <TierChip severity={1} count={yellow} />}
          </span>
        </span>
      </div>
    </div>
  );
}

/** A ring of ticks, one per province, lit in the colour of its alert. */
function Dial({ tiers, of }: { tiers: [number, number, number]; of: number }) {
  const n = Math.max(1, of);
  const [red, orange] = tiers;
  const lit = tiers[0] + tiers[1] + tiers[2];
  return (
    <svg className="dial" viewBox="0 0 48 48" aria-hidden="true">
      {Array.from({ length: n }, (_, i) => {
        const a = (i / n) * 2 * Math.PI - Math.PI / 2;
        const sev = i < red ? 3 : i < red + orange ? 2 : i < lit ? 1 : 0;
        // fixed decimals: the server and the browser must print the same path
        const at = (r: number) => `${(24 + r * Math.cos(a)).toFixed(2)} ${(24 + r * Math.sin(a)).toFixed(2)}`;
        return <path key={i} d={`M${at(sev ? 15 : 17.5)}L${at(22)}`} data-sev={sev} />;
      })}
    </svg>
  );
}
