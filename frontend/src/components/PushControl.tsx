'use client';

import { useEffect, useId, useState, type FormEvent } from 'react';
import { Switch } from 'glisse';
import '@/design/push.css';
import { api } from '../lib/api';
import {
  DEFAULT_ALERTS,
  NO_ALERTS,
  clockLabel,
  quietLabel,
  randomId,
  roundCoord,
  type DeviceSettings,
  type PlaceAlerts,
  type SavedPlace,
} from '../lib/push';
import type { PlacesController, PushError } from '../lib/usePush';
import { useT } from '../i18n';
import type { DictKey } from '../i18n/dict';

const ERRORS: Record<PushError, DictKey> = {
  denied: 'pushErrDenied',
  outside: 'pushErrOutside',
  full: 'pushErrFull',
  rate: 'pushErrRate',
  gone: 'pushErrGone',
  failed: 'pushErrFailed',
};

const HOURS = Array.from({ length: 24 }, (_, h) => h);
const hh = (h: number) => `${String(h).padStart(2, '0')}:00`;
/** 05:00 to 09:00 every half hour */
const MORNING = Array.from({ length: 9 }, (_, i) => 5 * 60 + i * 30);

/** The alert switches, in the order they are shown, with their full and short names. */
export const ALERTS: { key: keyof PlaceAlerts; label: DictKey; chip: DictKey }[] = [
  { key: 'storm', label: 'pushStorm', chip: 'chipStorm' },
  { key: 'heavy_rain', label: 'pushHeavy', chip: 'chipHeavy' },
  { key: 'cyclone', label: 'pushCyclone', chip: 'chipCyclone' },
  { key: 'heat', label: 'pushHeat', chip: 'chipHeat' },
  { key: 'pm25', label: 'pushPm', chip: 'chipPm' },
  { key: 'morning', label: 'pushMorning', chip: 'chipMorning' },
];

export function Bell() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 9a6 6 0 1 1 12 0c0 5 2 6.5 2 6.5H4S6 14 6 9Zm4 9.5a2 2 0 0 0 4 0" />
    </svg>
  );
}

export function PushMessage({ error }: { error: PushError | null }) {
  const { t } = useT();
  if (!error) return null;
  return (
    <p className="push-msg" data-kind="error" role="alert">
      {t(ERRORS[error])}
    </p>
  );
}

/** Why the alert switches are unavailable on this device (null when they work). */
export function PushNote({ push }: { push: PlacesController }) {
  const { t } = useT();
  if (push.support === 'ios-install') {
    return (
      <div className="push-box">
        <p className="push-title">
          <Bell /> {t('pushIos')}
        </p>
        <p className="push-note">{t('pushIosHow')}</p>
      </div>
    );
  }
  if (push.support === 'denied') return <p className="push-note">{t('pushDenied')}</p>;
  if (push.support === 'unsupported') return <p className="push-note">{t('pushUnsupported')}</p>;
  return null;
}

/**
 * Add or edit one saved place: its name and what it alerts for. Nothing is saved (and no permission asked)
 * until the form is submitted; the switches are off where this device cannot receive push.
 */
export function PlaceForm({
  lat,
  lon,
  place,
  push,
  onDone,
}: {
  lat: number;
  lon: number;
  place?: SavedPlace;
  push: PlacesController;
  onDone: () => void;
}) {
  const { t, lang, pick } = useT();
  const uid = useId();
  const canPush = push.support === 'ready';
  const [label, setLabel] = useState(place?.label ?? '');
  const [alerts, setAlerts] = useState<PlaceAlerts>(place?.alerts ?? (canPush ? DEFAULT_ALERTS : NO_ALERTS));

  // pre-fill a new place's name with the province (best effort)
  useEffect(() => {
    if (place) return;
    let cancelled = false;
    api
      .point(lat, lon)
      .then((d) => {
        const name = d.location.province ? pick(d.location.province) : '';
        if (!cancelled && name) setLabel((cur) => cur || name);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lat, lon]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const next: SavedPlace = {
      id: place?.id ?? randomId(),
      lat: roundCoord(lat),
      lon: roundCoord(lon),
      label: label.trim(),
      alerts: canPush ? alerts : (place?.alerts ?? NO_ALERTS),
    };
    if (await push.savePlace(next)) onDone();
  };

  return (
    <form className="push-box push-form" onSubmit={submit}>
      <label className="push-field" htmlFor={`${uid}-label`}>
        <span>{t('pushLabel')}</span>
        <input
          id={`${uid}-label`}
          className="push-input"
          value={label}
          maxLength={60}
          onChange={(e) => setLabel(e.target.value)}
          placeholder={lang === 'th' ? 'เช่น บ้าน, ที่ทำงาน' : 'e.g. Home, Work'}
        />
      </label>
      <fieldset className="push-toggles" disabled={!canPush}>
        <legend className="push-legend">{t('pushAlertsHere')}</legend>
        {ALERTS.map(({ key, label: name }) => (
          <label className="push-check" key={key}>
            <Switch
              checked={alerts[key]}
              disabled={!canPush}
              aria-label={t(name)}
              onCheckedChange={(on) => setAlerts((cur) => ({ ...cur, [key]: on }))}
            />{' '}
            {t(name)}
          </label>
        ))}
      </fieldset>
      <div className="push-actions">
        <button type="submit" className="btn btn--primary" disabled={push.busy}>
          {t('placeSave')}
        </button>
        <button type="button" className="btn btn--ghost" onClick={onDone} disabled={push.busy}>
          {t('close')}
        </button>
      </div>
      <PushMessage error={push.error} />
    </form>
  );
}

/** Quiet hours and the summary time, shared by every place on this device. */
export function DeviceForm({ push }: { push: PlacesController }) {
  const { t } = useT();
  const saved = push.state.settings;
  // the parent keys this form by the saved settings, so a save elsewhere starts it afresh
  const [s, setS] = useState<DeviceSettings>(saved);
  const set = (p: Partial<DeviceSettings>) => setS((cur) => ({ ...cur, ...p }));
  const quietOn = s.quiet_start !== s.quiet_end;
  const morning = push.state.places.some((p) => p.alerts.morning);
  const changed = s.quiet_start !== saved.quiet_start || s.quiet_end !== saved.quiet_end || s.morning_at !== saved.morning_at;

  return (
    <form
      className="push-box push-form"
      onSubmit={(e) => {
        e.preventDefault();
        void push.saveSettings(s);
      }}
    >
      <p className="push-title">{t('pushDevice')}</p>
      <div className="push-field">
        <label className="push-check">
          <Switch
            checked={quietOn}
            aria-label={t('pushQuiet')}
            onCheckedChange={(on) => set(on ? { quiet_start: 22, quiet_end: 6 } : { quiet_start: 0, quiet_end: 0 })}
          />{' '}
          {t('pushQuiet')}
          {quietOn && <span className="subtle"> ({quietLabel(s)})</span>}
        </label>
        {quietOn && (
          <div className="push-quiet">
            <span className="push-legend">{t('pushQuietFrom')}</span>
            <select
              className="push-select"
              aria-label={t('pushQuietFrom')}
              value={s.quiet_start}
              onChange={(e) => set({ quiet_start: Number(e.target.value) })}
            >
              {HOURS.map((h) => (
                <option key={h} value={h}>
                  {hh(h)}
                </option>
              ))}
            </select>
            <span className="push-legend">{t('pushQuietTo')}</span>
            <select
              className="push-select"
              aria-label={t('pushQuietTo')}
              value={s.quiet_end}
              onChange={(e) => set({ quiet_end: Number(e.target.value) })}
            >
              {HOURS.map((h) => (
                <option key={h} value={h}>
                  {hh(h)}
                </option>
              ))}
            </select>
          </div>
        )}
        {quietOn && <p className="push-note">{t('pushQuietNote')}</p>}
      </div>
      {morning && (
        <div className="push-quiet">
          <span className="push-legend">{t('pushMorningAt')}</span>
          <select
            className="push-select"
            aria-label={t('pushMorningAt')}
            value={s.morning_at}
            onChange={(e) => set({ morning_at: Number(e.target.value) })}
          >
            {MORNING.map((m) => (
              <option key={m} value={m}>
                {clockLabel(m)}
              </option>
            ))}
          </select>
        </div>
      )}
      {changed && (
        <div className="push-actions">
          <button type="submit" className="btn btn--primary" disabled={push.busy}>
            {t('pushUpdate')}
          </button>
        </div>
      )}
    </form>
  );
}
