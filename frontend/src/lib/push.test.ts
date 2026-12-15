import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ALERTS,
  DEFAULT_SETTINGS,
  EMPTY_STATE,
  NO_ALERTS,
  anyAlert,
  clockLabel,
  parsePlaces,
  samePlace,
  subscribeBody,
  detectSupport,
  isIos,
  quietLabel,
  roundCoord,
  serializeSubscription,
  urlBase64ToUint8Array,
  type PushEnv,
} from './push';

const env = (over: Partial<PushEnv> = {}): PushEnv => ({
  ua: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/130',
  platform: 'Linux x86_64',
  maxTouchPoints: 0,
  standalone: false,
  hasServiceWorker: true,
  hasPushManager: true,
  hasNotification: true,
  permission: 'default',
  ...over,
});

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Version/17.4 Mobile/15E148 Safari/604.1';

describe('urlBase64ToUint8Array', () => {
  it('decodes base64url without padding', () => {
    expect(Array.from(urlBase64ToUint8Array('AQID'))).toEqual([1, 2, 3]);
    expect(Array.from(urlBase64ToUint8Array('-_8'))).toEqual([251, 255]); // url alphabet + missing padding
  });

  it('decodes a 65-byte VAPID public key', () => {
    const bytes = Uint8Array.from({ length: 65 }, (_, i) => (i * 7) % 256);
    const b64 = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    expect(urlBase64ToUint8Array(b64)).toEqual(bytes);
  });
});

describe('platform detection', () => {
  it('recognises iPhone, iPad and iPadOS-as-Mac', () => {
    expect(isIos({ ua: IPHONE, platform: 'iPhone', maxTouchPoints: 5 })).toBe(true);
    expect(isIos({ ua: 'Mozilla/5.0 (iPad; CPU OS 16_4)', platform: 'iPad', maxTouchPoints: 5 })).toBe(true);
    expect(isIos({ ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', platform: 'MacIntel', maxTouchPoints: 5 })).toBe(true);
    expect(isIos({ ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', platform: 'MacIntel', maxTouchPoints: 0 })).toBe(false);
    expect(isIos({ ua: env().ua, platform: 'Linux x86_64', maxTouchPoints: 0 })).toBe(false);
  });

  it('asks iOS users to install the app first', () => {
    const ios = { ua: IPHONE, platform: 'iPhone', maxTouchPoints: 5, hasPushManager: false };
    expect(detectSupport(env(ios))).toBe('ios-install');
    expect(detectSupport(env({ ...ios, standalone: true, hasPushManager: true }))).toBe('ready');
  });

  it('reports unsupported browsers and blocked permission', () => {
    expect(detectSupport(env())).toBe('ready');
    expect(detectSupport(env({ hasPushManager: false }))).toBe('unsupported');
    expect(detectSupport(env({ hasServiceWorker: false }))).toBe('unsupported');
    expect(detectSupport(env({ permission: 'denied' }))).toBe('denied');
    expect(detectSupport(env({ permission: 'granted' }))).toBe('ready');
  });
});

describe('subscription helpers', () => {
  it('keeps only what the API needs and rejects incomplete subscriptions', () => {
    expect(serializeSubscription({ endpoint: 'https://fcm.googleapis.com/x', keys: { p256dh: 'a', auth: 'b', extra: 'c' } })).toEqual({
      endpoint: 'https://fcm.googleapis.com/x',
      keys: { p256dh: 'a', auth: 'b' },
    });
    expect(serializeSubscription({ endpoint: 'https://x', keys: { p256dh: 'a' } })).toBeNull();
    expect(serializeSubscription({})).toBeNull();
  });

  it('formats quiet hours and coordinates', () => {
    expect(quietLabel({ quiet_start: 22, quiet_end: 6 })).toBe('22:00–06:00');
    expect(quietLabel({ quiet_start: 0, quiet_end: 0 })).toBeNull();
    expect(roundCoord(13.7512)).toBe(13.75);
    expect(roundCoord(100.4987)).toBe(100.5);
  });

  it('formats the summary time and compares places by the server cell', () => {
    expect(clockLabel(390)).toBe('06:30');
    expect(clockLabel(7 * 60)).toBe('07:00');
    expect(samePlace({ lat: 13.751, lon: 100.5 }, 13.749, 100.502)).toBe(true);
    expect(samePlace({ lat: 13.75, lon: 100.5 }, 13.76, 100.5)).toBe(false);
  });
});

describe('saved places', () => {
  const ids = () => {
    let n = 0;
    return () => `id${++n}`;
  };

  it('any single alert is enough, and only the usual three are on by default', () => {
    expect(anyAlert(NO_ALERTS)).toBe(false);
    expect(anyAlert({ ...NO_ALERTS, pm25: true })).toBe(true);
    expect(DEFAULT_ALERTS).toEqual({ ...NO_ALERTS, storm: true, heavy_rain: true, cyclone: true });
  });

  it('reads the stored places defensively', () => {
    const raw = JSON.stringify({
      places: [
        { id: 'a', lat: 13.75, lon: 100.5, label: 'บ้าน', alerts: { storm: true, pm25: true } },
        { lat: 'x', lon: 1 },
        { lat: 18.79, lon: 98.98 },
      ],
      settings: { quiet_start: 23, quiet_end: 99, morning_at: 420 },
      subscribed: true,
    });
    expect(parsePlaces(raw, null, ids())).toEqual({
      places: [
        { id: 'a', lat: 13.75, lon: 100.5, label: 'บ้าน', alerts: { ...NO_ALERTS, storm: true, pm25: true } },
        { id: 'id1', lat: 18.79, lon: 98.98, label: '', alerts: NO_ALERTS },
      ],
      settings: { quiet_start: 23, quiet_end: DEFAULT_SETTINGS.quiet_end, morning_at: 420 },
      subscribed: true,
    });
    expect(parsePlaces(null)).toEqual(EMPTY_STATE);
    expect(parsePlaces('{not json')).toEqual(EMPTY_STATE);
  });

  it('turns the one-place subscription from before into the first place', () => {
    const legacy = JSON.stringify({ id: 'srv', lat: 13.75, lon: 100.5, label: 'บ้าน', prefs: { storm: false, quiet_start: 21, quiet_end: 5 } });
    expect(parsePlaces(null, legacy, ids())).toEqual({
      places: [{ id: 'id1', lat: 13.75, lon: 100.5, label: 'บ้าน', alerts: { ...DEFAULT_ALERTS, storm: false } }],
      settings: { ...DEFAULT_SETTINGS, quiet_start: 21, quiet_end: 5 },
      subscribed: true,
    });
    expect(parsePlaces(null, '{"id":1}')).toEqual(EMPTY_STATE);
  });

  it('sends only the places that alert, rounded', () => {
    const state = {
      places: [
        { id: 'a', lat: 13.7512, lon: 100.4987, label: ' บ้าน ', alerts: { ...NO_ALERTS, morning: true } },
        { id: 'b', lat: 18.79, lon: 98.98, label: 'เชียงใหม่', alerts: NO_ALERTS },
      ],
      settings: DEFAULT_SETTINGS,
    };
    expect(subscribeBody(state)).toEqual({
      prefs: DEFAULT_SETTINGS,
      places: [{ lat: 13.75, lon: 100.5, label: 'บ้าน', prefs: { ...NO_ALERTS, morning: true } }],
    });
    expect(subscribeBody({ ...state, places: [state.places[1]] })).toBeNull();
  });
});

describe('links', () => {
  it('parses a point from the query string', async () => {
    const { parsePoint } = await import('./push');
    expect(parsePoint('13.756', '100.502')).toEqual({ lat: 13.756, lon: 100.502 });
    for (const [a, b] of [[undefined, '100'], ['', '100'], ['abc', '100'], ['95', '100'], ['13', '200'], ['13', 'Infinity']] as const) {
      expect(parsePoint(a, b)).toBeNull();
    }
  });

  it('links the map to the alert settings for a point', async () => {
    const { paths } = await import('./paths');
    expect(paths.alertSettings(13.7563, 100.50178)).toBe('/alerts?lat=13.756&lon=100.502#notifications');
    expect(paths.alertSettings()).toBe('/alerts#notifications');
  });
});
