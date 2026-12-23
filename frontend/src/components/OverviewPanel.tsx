'use client';

import type { ProvinceWithDays, RunMeta } from '../lib/api';
import { coverageNote, maxSeverity, sourceLabel } from '../lib/alertText';
import { fmtDateTime, fmtDay, fmtNum } from '../lib/format';
import Link from 'next/link';
import { paths } from '../lib/paths';
import { useT } from '../i18n';
import { Icon } from './Icon';
import { AlertBadge } from './SeverityBadge';

export function OverviewPanel({ run, provinces, dayIndex }: { run: RunMeta; provinces: ProvinceWithDays[] | null; dayIndex: number }) {
  const { t, lang, pick } = useT();
  const day = run.days[dayIndex];

  if (!provinces) {
    return (
      <div className="panel" aria-busy="true">
        <div className="skeleton" style={{ height: 28, width: '50%' }} />
        <div className="skeleton" style={{ height: 120 }} />
        <div className="skeleton" style={{ height: 220 }} />
      </div>
    );
  }
  const th = lang === 'th';
  const rows = provinces.map((p) => ({ p, d: p.days[dayIndex] })).filter((r) => r.d);
  const withAlerts = rows.filter((r) => r.d.alerts.length > 0);
  const top = [...withAlerts].sort((a, b) => maxSeverity(b.d.alerts) - maxSeverity(a.d.alerts)).slice(0, 8);
  const note = coverageNote(day, lang);

  return (
    <div className="panel">
      <div className="panel-head">
        <div>
          <h2>{t('overview')}</h2>
          <p className="muted" style={{ fontSize: 'var(--font-size-sm)', display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            {fmtDay(day.date, lang, true)}
            {note && <span className="partial-note">{note}</span>}
          </p>
        </div>
      </div>

      <section className="panel-section">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <h3>{t('topAlerts')}</h3>
          <Link className="link-target" href={paths.alerts} style={{ fontSize: 'var(--font-size-sm)' }}>
            {t('seeAll')}
          </Link>
        </div>
        {top.length === 0 ? (
          <p className="muted" style={{ fontSize: 'var(--font-size-sm)' }}>
            {t('noAlerts')}
          </p>
        ) : (
          <div>
            {top.map(({ p, d }) => (
              <Link key={p.id} className="alert-row" href={paths.province(p)}>
                <span className="sev-bar" data-sev={maxSeverity(d.alerts)} />
                <span>
                  <span className="name">{pick(p)}</span>
                  <span className="badges">
                    {d.alerts.map((a) => (
                      <AlertBadge key={a.hazard} alert={a} showValue />
                    ))}
                  </span>
                </span>
                <Icon name="chevron" width={16} className="subtle" />
              </Link>
            ))}
          </div>
        )}
      </section>

      <section className="panel-section">
        <p style={{ fontSize: 'var(--font-size-sm)' }}>
          {t('updatedAt')} <b className="num">{fmtDateTime(run.created ?? run.issued, lang)}</b> · {t('source')}{' '}
          {sourceLabel(run, lang)}
        </p>
        <details className="tech-details">
          <summary>{t('techDetails')}</summary>
          <dl className="kv">
            <dt>{t('source')}</dt>
            <dd>
              {run.source} · {run.model}
            </dd>
            <dt>{t('issued')}</dt>
            <dd>{fmtDateTime(run.issued, lang)}</dd>
            <dt>{th ? 'ความละเอียด' : 'Resolution'}</dt>
            <dd>
              {fmtNum(run.coarse_grid.resolution_km, 1)} → <b>{fmtNum(run.fine_grid.resolution_km, 1)}</b> {th ? 'กม.' : 'km'}
            </dd>
            <dt>{t('gridPoints')}</dt>
            <dd>{(run.fine_grid.nx * run.fine_grid.ny).toLocaleString()}</dd>
            <dt>{t('members')}</dt>
            <dd>{run.ensemble_members}</dd>
            {run.observations_used > 0 && (
              <>
                <dt>{th ? 'สถานีตรวจวัด' : 'Stations used'}</dt>
                <dd>{run.observations_used}</dd>
              </>
            )}
          </dl>
        </details>
        <p className="subtle" style={{ fontSize: 'var(--font-size-xs)' }}>
          <Icon name="info" width={14} style={{ verticalAlign: '-2px' }} /> {t('clickHint')}
        </p>
      </section>
    </div>
  );
}
