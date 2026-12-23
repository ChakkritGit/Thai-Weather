/**
 * The weather HTTP API (Rust) is reached through rewrites, so the browser
 * only ever talks to this origin – no CORS setup needed.
 * THWX_API_URL must be set at build time AND run time (e.g. on Vercel).
 */
const API = (process.env.THWX_API_URL ?? 'http://127.0.0.1:8000').replace(/\/+$/, '');

/**
 * Security headers for every page. Next's own hydration scripts are inline, hence 'unsafe-inline'
 * for scripts; the rest is locked to this origin (fonts included), and the site cannot be framed.
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  "img-src 'self' data: blob:",
  "connect-src 'self' data: blob:", // MapLibre fetches its image layers from data: URLs
  "worker-src 'self' blob:", // MapLibre's workers
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');
const BASE_HEADERS = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
];
/**
 * Document-only headers. Kept off images, the manifest and static files: iOS's home-screen icon
 * fetcher fetched the touch icon fine yet fell back to a letter tile while these were on it.
 */
const PAGE_HEADERS = [
  { key: 'Content-Security-Policy', value: CSP },
  { key: 'X-Frame-Options', value: 'DENY' },
  // the map asks for location; nothing else needs device features
  { key: 'Permissions-Policy', value: 'geolocation=(self), camera=(), microphone=(), payment=(), usb=(), interest-cohort=()' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  reactStrictMode: true,
  poweredByHeader: false,
  // loads its WebAssembly with top-level await: keep it out of the server bundle (lib/ogText.ts)
  serverExternalPackages: ['harfbuzzjs'],
  async headers() {
    return [
      { source: '/:path*', headers: BASE_HEADERS },
      // the font files never change under a name; a new cut gets a new file name
      { source: '/fonts/plex/:file*', headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] },
      // the same for the relief's tiles and the neighbours' outlines: a new cut gets a new folder or file name (v1)
      ...['/terrain/:path*', '/geo/:file*', '/fonts/sofia/:file*'].map((source) => ({ source, headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] })),
      // the clay pictures keep their names when they are rendered again
      ...['/clay/:path*', '/hero-:theme.webp'].map((source) => ({ source, headers: [{ key: 'Cache-Control', value: 'public, max-age=604800, stale-while-revalidate=2592000' }] })),
      // every link to these carries ?v=ICON_VERSION
      { source: '/app-icons/:file*', headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] },
      // the forecast's condition icons, for other apps using the public API (/developers): any site may load them, and
      // they are cached a day (a redraw keeps the names)
      {
        source: '/weather-icons/:path*',
        headers: [
          { key: 'Access-Control-Allow-Origin', value: '*' },
          { key: 'Cross-Origin-Resource-Policy', value: 'cross-origin' },
          { key: 'Cache-Control', value: 'public, max-age=86400, stale-while-revalidate=604800' },
        ],
      },
      {
        source:
          '/((?!_next/static|_next/image|app-icons|apple-touch-icon|favicon|splash|icons|weather-icons|og|maplibre|fonts|terrain|geo|clay|hero-|manifest\\.webmanifest).*)',
        headers: PAGE_HEADERS,
      },
    ];
  },
  async redirects() {
    // The map was at / until 2026-12-07: shared points and push alerts (/?lat=…&lon=…) open it at /map; the query
    // goes along
    return [{ source: '/', has: [{ type: 'query', key: 'lat' }, { type: 'query', key: 'lon' }], destination: '/map', permanent: true }];
  },
  async rewrites() {
    return [
      { source: '/api/v1/:path*', destination: `${API}/api/v1/:path*` },
      { source: '/favicon.ico', destination: '/app-icons/icon-192.png' },
    ];
  },
};

export default nextConfig;
