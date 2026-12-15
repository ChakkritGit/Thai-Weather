/**
 * Pure helpers for Web Push (no DOM access, so they can be unit-tested in node).
 * The browser glue lives in `usePush.ts`.
 */

/** base64url (as the server's VAPID public key) → bytes for `applicationServerKey`. */
export function urlBase64ToUint8Array(b64: string): Uint8Array<ArrayBuffer> {
  const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob(padded.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export interface PushEnv {
  ua: string;
  platform: string;
  maxTouchPoints: number;
  /** running as an installed app (display-mode: standalone or navigator.standalone) */
  standalone: boolean;
  hasServiceWorker: boolean;
  hasPushManager: boolean;
  hasNotification: boolean;
  permission: NotificationPermission | 'unsupported';
}

/** iPhone / iPad (including iPadOS, which reports itself as a Mac with a touch screen). */
export function isIos(e: Pick<PushEnv, 'ua' | 'platform' | 'maxTouchPoints'>): boolean {
  return /iPad|iPhone|iPod/.test(e.ua) || (e.platform === 'MacIntel' && e.maxTouchPoints > 1);
}

export type PushSupport =
  /** the browser cannot do Web Push */
  | 'unsupported'
  /** iOS Safari: push only works for a site added to the Home Screen (iOS 16.4+) */
  | 'ios-install'
  /** the user blocked notifications in the browser */
  | 'denied'
  | 'ready';

export function detectSupport(e: PushEnv): PushSupport {
  if (isIos(e) && !e.standalone) return 'ios-install';
  if (!e.hasServiceWorker || !e.hasPushManager || !e.hasNotification) return 'unsupported';
  if (e.permission === 'denied') return 'denied';
  return 'ready';
}

export interface SerializedSubscription {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

/** `PushSubscription.toJSON()` → the shape the API expects, or null when something is missing. */
export function serializeSubscription(j: {
  endpoint?: string;
  keys?: Record<string, string>;
}): SerializedSubscription | null {
  const p256dh = j.keys?.p256dh;
  const auth = j.keys?.auth;
  if (!j.endpoint || !p256dh || !auth) return null;
  return { endpoint: j.endpoint, keys: { p256dh, auth } };
}

/** What one saved place alerts for (the server stores only places with at least one switch on). */
export interface PlaceAlerts {
  storm: boolean;
  heavy_rain: boolean;
  cyclone: boolean;
  /** forecast heat index (2.2 km grid) */
  heat: boolean;
  /** the evening before a day with unhealthy PM2.5 */
  pm25: boolean;
  /** a summary of the day at `DeviceSettings.morning_at` */
  morning: boolean;
}

/** Shared by every place on this device. */
export interface DeviceSettings {
  quiet_start: number;
  quiet_end: number;
  /** minutes after local midnight */
  morning_at: number;
}

export interface SavedPlace {
  /** local id (the server keeps its own) */
  id: string;
  lat: number;
  lon: number;
  label: string;
  alerts: PlaceAlerts;
}

/** What this browser remembers (localStorage): its places, device settings and whether it is subscribed. */
export interface PlacesState {
  places: SavedPlace[];
  settings: DeviceSettings;
  subscribed: boolean;
}

export const MAX_PLACES = 5;
export const NO_ALERTS: PlaceAlerts = { storm: false, heavy_rain: false, cyclone: false, heat: false, pm25: false, morning: false };
export const DEFAULT_ALERTS: PlaceAlerts = { ...NO_ALERTS, storm: true, heavy_rain: true, cyclone: true };
export const DEFAULT_SETTINGS: DeviceSettings = { quiet_start: 22, quiet_end: 6, morning_at: 6 * 60 + 30 };
export const EMPTY_STATE: PlacesState = { places: [], settings: DEFAULT_SETTINGS, subscribed: false };

/** At least one alert is switched on (any single one is enough). */
export const anyAlert = (a: PlaceAlerts) => Object.values(a).some(Boolean);

/** `?lat=…&lon=…` from a link → a point, or null when missing / not a valid coordinate. */
export function parsePoint(lat: unknown, lon: unknown): { lat: number; lon: number } | null {
  if (typeof lat !== 'string' || typeof lon !== 'string' || !lat.trim() || !lon.trim()) return null;
  const y = Number(lat);
  const x = Number(lon);
  if (!Number.isFinite(y) || !Number.isFinite(x) || Math.abs(y) > 90 || Math.abs(x) > 180) return null;
  return { lat: y, lon: x };
}

/** "06:30" from minutes after midnight. */
export const clockLabel = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** "22:00–06:00", or null when quiet hours are off (start === end). */
export function quietLabel(p: Pick<DeviceSettings, 'quiet_start' | 'quiet_end'>): string | null {
  if (p.quiet_start === p.quiet_end) return null;
  const h = (n: number) => `${String(n).padStart(2, '0')}:00`;
  return `${h(p.quiet_start)}–${h(p.quiet_end)}`;
}

/** Locations are stored at ~1 km precision on the server; show the same rounding. */
export const roundCoord = (v: number) => Math.round(v * 100) / 100;

/** The same ~1 km cell as the server rounds to (two places there would be one place). */
export const samePlace = (p: Pick<SavedPlace, 'lat' | 'lon'>, lat: number, lon: number) =>
  roundCoord(p.lat) === roundCoord(lat) && roundCoord(p.lon) === roundCoord(lon);

const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);
const hour = (v: unknown, fallback: number) => (Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 23 ? (v as number) : fallback);

function readAlerts(v: unknown, fallback: PlaceAlerts): PlaceAlerts {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  return {
    storm: bool(o.storm, fallback.storm),
    heavy_rain: bool(o.heavy_rain, fallback.heavy_rain),
    cyclone: bool(o.cyclone, fallback.cyclone),
    heat: bool(o.heat, fallback.heat),
    pm25: bool(o.pm25, fallback.pm25),
    morning: bool(o.morning, fallback.morning),
  };
}

function readSettings(v: unknown): DeviceSettings {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const m = o.morning_at;
  return {
    quiet_start: hour(o.quiet_start, DEFAULT_SETTINGS.quiet_start),
    quiet_end: hour(o.quiet_end, DEFAULT_SETTINGS.quiet_end),
    morning_at: Number.isInteger(m) && (m as number) >= 0 && (m as number) < 1440 ? (m as number) : DEFAULT_SETTINGS.morning_at,
  };
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * The saved state, from `thwx.places`; before it existed, a subscribed device kept its one place in
 * `thwx.push` ({ id, lat, lon, label, prefs }), which becomes the first place.
 */
export function parsePlaces(raw: string | null, legacy: string | null = null, newId: () => string = randomId): PlacesState {
  try {
    const v = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
    if (v && Array.isArray(v.places)) {
      const places = v.places
        .filter((p): p is Record<string, unknown> => !!p && typeof p === 'object' && finite(p.lat) && finite(p.lon))
        .slice(0, MAX_PLACES)
        .map((p) => ({
          id: typeof p.id === 'string' && p.id ? p.id : newId(),
          lat: p.lat as number,
          lon: p.lon as number,
          label: typeof p.label === 'string' ? p.label.slice(0, 60) : '',
          alerts: readAlerts(p.alerts, NO_ALERTS),
        }));
      return { places, settings: readSettings(v.settings), subscribed: v.subscribed === true };
    }
  } catch {
    /* unreadable: fall through */
  }
  try {
    const old = legacy ? (JSON.parse(legacy) as Record<string, unknown>) : null;
    if (old && typeof old.id === 'string' && finite(old.lat) && finite(old.lon)) {
      const place: SavedPlace = {
        id: newId(),
        lat: old.lat,
        lon: old.lon,
        label: typeof old.label === 'string' ? old.label : '',
        // subscriptions from before heat alerts read as heat off, as the server does
        alerts: readAlerts(old.prefs, DEFAULT_ALERTS),
      };
      return { places: [place], settings: readSettings(old.prefs), subscribed: true };
    }
  } catch {
    /* nothing usable */
  }
  return EMPTY_STATE;
}

export function randomId(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

/** The subscribe request body for the places that alert (null when none does: unsubscribe instead). */
export function subscribeBody(state: Pick<PlacesState, 'places' | 'settings'>) {
  const places = state.places
    .filter((p) => anyAlert(p.alerts))
    .map((p) => ({ lat: roundCoord(p.lat), lon: roundCoord(p.lon), label: p.label.trim().slice(0, 60), prefs: p.alerts }));
  return places.length ? { prefs: state.settings, places } : null;
}
