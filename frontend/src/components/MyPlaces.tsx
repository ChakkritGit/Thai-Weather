'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { api, type ForecastResponse } from '../lib/api';
import { paths } from '../lib/paths';
import { pmLabel } from '../lib/pmField';
import { roundCoord, type SavedPlace } from '../lib/push';
import { usePlaces } from '../lib/usePush';
import { useT } from '../i18n';
import { ConditionIcon } from './ConditionIcon';
import { Icon } from './Icon';

/** One saved place: today's condition, high and low, chance of rain, now and PM2.5 (nearest station). */
function PlaceCard({ place }: { place: SavedPlace }) {
  const { t, lang } = useT();
  const th = lang === 'th';
  const [data, setData] = useState<ForecastResponse | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .forecast(place.lat, place.lon)
      .then((d) => !cancelled && setData(d))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [place.lat, place.lon]);

  const name = place.label || `${roundCoord(place.lat).toFixed(2)}, ${roundCoord(place.lon).toFixed(2)}`;
  const day = data?.daily[0];
  const now = data?.current;
  const air = data?.air;
  return (
    <li>
      <Link className="home-city my-place" href={paths.mapAt(place.lat, place.lon)} aria-busy={!data && !failed}>
        <span className="home-city-name">{name}</span>
        {day ? (
          <>
            <ConditionIcon code={day.condition.code} size={36} title={th ? day.condition.label_th : day.condition.label_en} />
            <span className="home-city-temps num">
              {day.tmax !== null && <span className="home-city-max">{Math.round(day.tmax)}°</span>}
              {day.tmin !== null && <span className="home-city-min">{Math.round(day.tmin)}°</span>}
            </span>
            <span className="home-city-rain">
              {now && `${th ? 'ตอนนี้' : 'Now'} ${Math.round(now.temp)}°`}
              {day.pop_max !== null && ` · ${th ? 'ฝน' : 'Rain'} ${Math.round(day.pop_max)}%`}
            </span>
            {air && (
              <span className="home-city-rain">
                PM2.5 <span className="num">{Math.round(air.pm25)}</span> · {pmLabel(air.pm25, th)}
              </span>
            )}
          </>
        ) : (
          <span className="home-city-rain">{failed ? t('pushErrFailed') : <span className="spinner" />}</span>
        )}
      </Link>
    </li>
  );
}

/** The places saved on this device (localStorage), shown once the page has hydrated; nothing when none. */
export function MyPlaces() {
  const { t } = useT();
  const { loaded, state } = usePlaces();
  if (!loaded || state.places.length === 0) return null;
  return (
    <section className="home-section" aria-labelledby="home-places">
      <div className="home-section-head">
        <div>
          <h2 id="home-places">{t('myPlaces')}</h2>
          <p className="subtle">{t('myPlacesToday')}</p>
        </div>
        <Link className="home-more" href={paths.alertSettings()}>
          {t('myPlacesManage')}
          <Icon name="chevron" width={16} height={16} />
        </Link>
      </div>
      <ul className="home-cities">
        {state.places.map((p) => (
          <PlaceCard key={p.id} place={p} />
        ))}
      </ul>
    </section>
  );
}
