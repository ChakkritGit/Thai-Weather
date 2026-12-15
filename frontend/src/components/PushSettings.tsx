'use client';

import { useState } from 'react';
import Link from 'next/link';
import '@/design/push.css';
import { paths } from '../lib/paths';
import { MAX_PLACES, anyAlert, roundCoord, samePlace, type SavedPlace } from '../lib/push';
import { usePlaces } from '../lib/usePush';
import { useT } from '../i18n';
import type { DictKey } from '../i18n/dict';
import { Icon } from './Icon';
import { ALERTS, Bell, DeviceForm, PlaceForm, PushMessage, PushNote } from './PushControl';

type Point = { lat: number; lon: number };

const coords = (p: Point) => `${roundCoord(p.lat).toFixed(2)}°N ${roundCoord(p.lon).toFixed(2)}°E`;

/** "พายุ · ฝนหนัก · ฝุ่น", or that the place does not alert. */
export function AlertChips({ place }: { place: SavedPlace }) {
  const { t } = useT();
  if (!anyAlert(place.alerts)) return <span className="subtle">{t('placeNoAlerts')}</span>;
  return (
    <span className="place-chips">
      {ALERTS.filter(({ key }) => place.alerts[key]).map(({ key, chip }) => (
        <span className="place-chip" key={key}>
          {t(chip)}
        </span>
      ))}
    </span>
  );
}

/**
 * Saved places and their alerts on the alerts page (`/alerts#notifications`). A point handed over from the
 * map (`?lat&lon`) is offered for adding; nothing asks for location or permission on its own.
 */
export function PushSettings({ initial }: { initial: Point | null }) {
  const { t } = useT();
  const push = usePlaces();
  const { places } = push.state;
  // which form is open: a saved place's id, or a new point
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState<Point | null>(null);
  const [locating, setLocating] = useState(false);
  const [locateError, setLocateError] = useState<DictKey | null>(null);
  const full = places.length >= MAX_PLACES;
  const linked = initial && push.loaded && !places.some((p) => samePlace(p, initial.lat, initial.lon)) ? initial : null;
  const alerting = places.some((p) => anyAlert(p.alerts));

  /** A new point, or the saved place already in that ~1 km cell. */
  const open = (pt: Point) => {
    const same = places.find((p) => samePlace(p, pt.lat, pt.lon));
    setEditing(same ? same.id : null);
    setAdding(same ? null : pt);
  };

  const useHere = () => {
    if (!navigator.geolocation) {
      setLocateError('locateFailed');
      return;
    }
    setLocating(true);
    setLocateError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        open({ lat: pos.coords.latitude, lon: pos.coords.longitude });
      },
      (err) => {
        setLocating(false);
        setLocateError(err.code === err.PERMISSION_DENIED ? 'locateDenied' : 'locateFailed');
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 5 * 60 * 1000 },
    );
  };

  const close = () => {
    setEditing(null);
    setAdding(null);
  };

  return (
    <section id="notifications" className="card card-pad push-settings" aria-labelledby="notifications-h">
      <h2 id="notifications-h" className="push-settings-title">
        <Bell /> {t('pushSection')}
      </h2>
      <p className="muted push-settings-lead">{t('pushSectionLead')}</p>
      <PushNote push={push} />

      {push.loaded && places.length === 0 && !adding && <p className="muted push-note">{t('placesEmpty')}</p>}
      {places.length > 0 && (
        <ul className="place-list">
          {places.map((p) => (
            <li className="place-row" key={p.id}>
              <div className="place-row-head">
                <div className="place-row-text">
                  <b>{p.label || coords(p)}</b>
                  <span className="subtle num">{p.label ? coords(p) : ''}</span>
                  <AlertChips place={p} />
                </div>
                <div className="push-actions">
                  <Link className="btn btn--ghost" href={paths.mapAt(p.lat, p.lon)}>
                    <Icon name="map" />
                    {t('placeOnMap')}
                  </Link>
                  <button type="button" className="btn" onClick={() => (editing === p.id ? close() : open(p))} disabled={push.busy}>
                    {t('placeEdit')}
                  </button>
                  <button type="button" className="btn btn--ghost" onClick={() => void push.removePlace(p.id)} disabled={push.busy}>
                    {t('placeRemove')}
                  </button>
                </div>
              </div>
              {editing === p.id && <PlaceForm lat={p.lat} lon={p.lon} place={p} push={push} onDone={close} />}
            </li>
          ))}
        </ul>
      )}

      {adding && (
        <div className="place-row">
          <b className="num">{coords(adding)}</b>
          <PlaceForm key={`${adding.lat},${adding.lon}`} lat={adding.lat} lon={adding.lon} push={push} onDone={close} />
        </div>
      )}

      {full ? (
        <p className="push-note">{t('placesFull')}</p>
      ) : (
        !adding && (
          <div className="push-place">
            <div className="push-actions">
              {linked && (
                <button type="button" className="btn btn--primary" onClick={() => open(linked)}>
                  <Icon name="map" />
                  {t('placeAddLinked', { coords: coords(linked) })}
                </button>
              )}
              <button type="button" className="btn" onClick={useHere} disabled={locating}>
                {locating ? <span className="spinner" /> : <Icon name="locate" />}
                {locating ? t('locating') : t('pushUseHere')}
              </button>
              <Link className="btn btn--ghost" href={paths.map}>
                <Icon name="map" />
                {t('pushPickMap')}
              </Link>
            </div>
            {locateError && (
              <p className="push-msg" data-kind="error" role="alert">
                {t(locateError)}
              </p>
            )}
          </div>
        )
      )}

      {!editing && !adding && <PushMessage error={push.error} />}
      {alerting && push.support === 'ready' && <DeviceForm key={JSON.stringify(push.state.settings)} push={push} />}
      <p className="push-note">{t('pushPrivacy')}</p>
    </section>
  );
}

/** On the map's point panel: save this spot, or manage it when it is saved (the forms live on /alerts). */
export function PushSettingsLink({ lat, lon }: { lat: number; lon: number }) {
  const { t } = useT();
  const push = usePlaces();
  if (!push.loaded) return null;
  const saved = push.state.places.find((p) => samePlace(p, lat, lon));
  return (
    <Link className="push-box push-link" href={paths.alertSettings(lat, lon)}>
      <span className="push-title">
        <Bell /> {saved ? `${t('placeSaved')}${saved.label ? ` · ${saved.label}` : ''}` : t('placeSaveHere')}
      </span>
      <span className="push-link-cta">
        {saved ? t('pushManage') : t('placeAdd')}
        <Icon name="chevron" width={16} />
      </span>
    </Link>
  );
}
