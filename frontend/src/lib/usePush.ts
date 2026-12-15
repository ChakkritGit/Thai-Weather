'use client';

import { useCallback, useEffect, useState } from 'react';
import { ApiError } from './api';
import {
  EMPTY_STATE,
  MAX_PLACES,
  detectSupport,
  parsePlaces,
  serializeSubscription,
  subscribeBody,
  urlBase64ToUint8Array,
  type DeviceSettings,
  type PlacesState,
  type PushSupport,
  type SavedPlace,
  type SerializedSubscription,
} from './push';
import { pushApi } from './pushApi';

const STORAGE_KEY = 'thwx.places';
/** before 2026-12-15: the one subscribed place ({ id, lat, lon, label, prefs }), read once and removed */
const LEGACY_KEY = 'thwx.push';
/** other hooks on the page re-read the state when it changes */
const CHANGED = 'thwx-places';

/** Why an action failed, so the UI can show the right sentence. */
export type PushError = 'denied' | 'outside' | 'full' | 'rate' | 'gone' | 'failed';

function readState(): PlacesState {
  try {
    return parsePlaces(window.localStorage.getItem(STORAGE_KEY), window.localStorage.getItem(LEGACY_KEY));
  } catch {
    return EMPTY_STATE;
  }
}

function writeState(v: PlacesState) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(v));
    window.localStorage.removeItem(LEGACY_KEY);
  } catch {
    /* private mode / blocked storage: the change lasts until the page closes */
  }
  window.dispatchEvent(new Event(CHANGED));
}

function readSupport(): PushSupport {
  const nav = navigator as Navigator & { standalone?: boolean };
  return detectSupport({
    ua: nav.userAgent,
    platform: nav.platform ?? '',
    maxTouchPoints: nav.maxTouchPoints ?? 0,
    standalone: window.matchMedia?.('(display-mode: standalone)').matches === true || nav.standalone === true,
    hasServiceWorker: 'serviceWorker' in navigator,
    hasPushManager: 'PushManager' in window,
    hasNotification: 'Notification' in window,
    permission: 'Notification' in window ? Notification.permission : 'unsupported',
  });
}

async function registration(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration('/');
  if (!existing) await navigator.serviceWorker.register('/sw.js');
  return navigator.serviceWorker.ready;
}

function toError(e: unknown): PushError {
  if (e instanceof ApiError) {
    if (e.status === 422) return 'outside';
    if (e.status === 503) return 'full';
    if (e.status === 429) return 'rate';
    if (e.status === 410 || e.status === 404) return 'gone';
  }
  if (e instanceof Error && e.message === 'denied') return 'denied';
  return 'failed';
}

/** This browser's push subscription, made (with the permission prompt) when there is none. */
async function ensureSubscription(): Promise<SerializedSubscription> {
  // must run inside the click handler: browsers only show the permission prompt for a user gesture
  if ((await Notification.requestPermission()) !== 'granted') throw new Error('denied');
  const reg = await registration();
  const { public_key } = await pushApi.publicKey();
  const key = urlBase64ToUint8Array(public_key);
  let sub = await reg.pushManager.getSubscription();
  try {
    sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  } catch {
    // an old subscription made with another server key blocks subscribing: drop it and retry once
    await sub?.unsubscribe();
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  }
  const json = serializeSubscription(sub.toJSON());
  if (!json) throw new Error('incomplete subscription');
  return json;
}

async function dropSubscription() {
  const reg = await registration();
  const sub = await reg.pushManager.getSubscription();
  const json = sub ? serializeSubscription(sub.toJSON()) : null;
  if (json) await pushApi.unsubscribe(json).catch(() => {}); // the server also drops dead endpoints itself
  await sub?.unsubscribe();
}

export interface PlacesController {
  /** `checking` until the browser has been inspected (first client render) */
  support: PushSupport | 'checking';
  /** false until localStorage has been read (the server render has no places) */
  loaded: boolean;
  state: PlacesState;
  busy: boolean;
  error: PushError | null;
  /** Add a place or replace the one with the same id; the server learns the places that alert. */
  savePlace: (place: SavedPlace) => Promise<boolean>;
  removePlace: (id: string) => Promise<boolean>;
  saveSettings: (settings: DeviceSettings) => Promise<boolean>;
}

/** Saved places (up to `MAX_PLACES`) and the Web Push subscription that carries their alerts. */
export function usePlaces(): PlacesController {
  const [support, setSupport] = useState<PlacesController['support']>('checking');
  const [state, setState] = useState<PlacesState>(EMPTY_STATE);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<PushError | null>(null);

  useEffect(() => {
    const s = readSupport();
    setSupport(s);
    const local = readState();
    setState(local);
    setLoaded(true);
    const reread = () => setState(readState());
    window.addEventListener(CHANGED, reread);
    window.addEventListener('storage', reread);
    if (s === 'ready' && local.subscribed) {
      // the browser no longer holds the subscription (e.g. it expired): the alerts are off
      navigator.serviceWorker.ready
        .then((reg) => reg.pushManager.getSubscription())
        .then((sub) => {
          if (!sub) writeState({ ...readState(), subscribed: false });
        })
        .catch(() => {});
    }
    return () => {
      window.removeEventListener(CHANGED, reread);
      window.removeEventListener('storage', reread);
    };
  }, []);

  /** Store `next`, telling the server first when it has alerts to send or had some. */
  const commit = useCallback(async (next: PlacesState): Promise<boolean> => {
    const body = subscribeBody(next);
    if (!body && !next.subscribed) {
      writeState(next);
      return true;
    }
    setBusy(true);
    setError(null);
    try {
      if (body) {
        await pushApi.subscribe(await ensureSubscription(), body);
        writeState({ ...next, subscribed: true });
      } else {
        await dropSubscription().catch(() => {});
        writeState({ ...next, subscribed: false });
      }
      return true;
    } catch (e) {
      setError(toError(e));
      return false;
    } finally {
      setSupport(readSupport());
      setBusy(false);
    }
  }, []);

  const savePlace = useCallback<PlacesController['savePlace']>(
    (place) => {
      const cur = readState();
      const i = cur.places.findIndex((p) => p.id === place.id);
      if (i < 0 && cur.places.length >= MAX_PLACES) return Promise.resolve(false);
      const places = i < 0 ? [...cur.places, place] : cur.places.map((p) => (p.id === place.id ? place : p));
      return commit({ ...cur, places });
    },
    [commit],
  );

  const removePlace = useCallback<PlacesController['removePlace']>(
    (id) => {
      const cur = readState();
      return commit({ ...cur, places: cur.places.filter((p) => p.id !== id) });
    },
    [commit],
  );

  const saveSettings = useCallback<PlacesController['saveSettings']>(
    (settings) => commit({ ...readState(), settings }),
    [commit],
  );

  return { support, loaded, state, busy, error, savePlace, removePlace, saveSettings };
}
