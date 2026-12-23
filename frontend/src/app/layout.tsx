import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import 'glisse/styles.css';
import '@/design/fonts.css';
import '@/design/generated/tokens.css';
import '@/design/base.css';
import '@/design/data.css';
import '@/design/deck.css';
import { BottomNav, Footer, Header, Providers, SkipLink } from '@/components/Shell';
import { Icon } from '@/components/Icon';
import { ServiceWorkerRegister } from '@/components/ServiceWorkerRegister';
import { translate } from '@/i18n/dict';
import type { AlertEntry, Meta } from '@/lib/api';
import { fromApi, getPrefs, siteUrl } from '@/lib/server';
import { ICON_VERSION } from '@/lib/iconGlyph';
import { FEED_ALTERNATE, SITE_NAME } from '@/lib/seo';
import { JsonLd, websiteLd } from '@/components/JsonLd';
import { SPLASH_SPECS } from '@/lib/splash';
import { DockAnalytics } from '@/components/DockAnalytics';
import { PwaChrome } from '@/components/PwaChrome';

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: { default: 'ฟ้าละเอียด · พยากรณ์อากาศความละเอียด 2 กม. ทั่วประเทศไทย', template: '%s · ฟ้าละเอียด' },
  description:
    'พยากรณ์อากาศความละเอียด 2 กม. สำหรับประเทศไทย ละเอียดกว่าโมเดลโลก (~25–28 กม.) กว่า 100 เท่า — ฝน โอกาสฝน ดัชนีความร้อน พายุฝนฟ้าคะนอง รายจังหวัด',
  applicationName: 'ฟ้าละเอียด – Thai Weather HD',
  openGraph: { type: 'website', siteName: SITE_NAME, locale: 'th_TH', url: '/', images: [{ url: '/og', width: 1200, height: 630 }] },
  twitter: { card: 'summary_large_image', images: ['/og'] },
  // an explicit `icons` replaces Next's file-based apple-icon, so the touch icon is listed here too
  icons: {
    // PNG only: an SVG icon can win iOS's icon choice and then fall back to a letter tile
    icon: [
      { url: `/app-icons/icon-32.png?v=${ICON_VERSION}`, sizes: '32x32', type: 'image/png' },
      { url: `/app-icons/icon-192.png?v=${ICON_VERSION}`, sizes: '192x192', type: 'image/png' },
    ],
    // static .png files (public/), versioned: iOS keeps a "no icon" result per site, a new URL refetches
    // a larger one too: iOS 27 asked for /apple-touch-icon-240x240.png and drew a letter tile from the 180 alone
    apple: [
      { url: `/apple-touch-icon.png?v=${ICON_VERSION}`, sizes: '180x180', type: 'image/png' },
      { url: `/app-icons/icon-512.png?v=${ICON_VERSION}`, sizes: '512x512', type: 'image/png' },
    ],
  },
  appleWebApp: {
    capable: true,
    title: 'ฟ้าละเอียด',
    statusBarStyle: 'default',
    startupImage: SPLASH_SPECS.map((s) => ({ url: `/splash/${s.id}`, media: s.media })),
  },
  // iOS still reads the legacy tag for standalone launch + startup images
  other: { 'apple-mobile-web-app-capable': 'yes' },
  alternates: { canonical: '/', types: FEED_ALTERNATE },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#eae3da' },
    { media: '(prefers-color-scheme: dark)', color: '#131110' },
  ],
};

/** Lockdown Mode knows only -webkit-backdrop-filter, and resolves any var() in it to none (see base.css). */
const LITERAL_BLUR =
  "if(!CSS.supports('backdrop-filter','blur(1px)')&&CSS.supports('-webkit-backdrop-filter','blur(1px)'))" +
  "document.documentElement.setAttribute('data-literal-blur','')";

export default async function RootLayout({ children }: { children: ReactNode }) {
  const { lang, theme } = await getPrefs();
  const { t } = translate(lang);
  const meta = await fromApi<Meta>('/api/v1/meta', 60);
  const run = meta?.run ?? null;
  const alerts = run ? await fromApi<{ alerts: AlertEntry[] }>('/api/v1/alerts?min_severity=1', 120) : null;
  const today = run?.days[0]?.date;
  const alertCount = alerts?.alerts.filter((a) => a.date === today).length ?? 0;
  const upstreamNote = run?.notes.find((n) => n.startsWith('Upstream'));

  return (
    <html lang={lang} data-theme={theme ?? undefined} suppressHydrationWarning>
      <head>
        {/* before the first paint: base.css swaps in literal blurs where only -webkit-backdrop-filter works (Lockdown Mode) */}
        <script dangerouslySetInnerHTML={{ __html: LITERAL_BLUR }} />
        {/* the body text's two files (Thai + Latin): fetched with the HTML instead of after the CSS */}
        <link rel="preload" href="/fonts/plex/ibm-plex-sans-thai-400-thai.woff2" as="font" type="font/woff2" crossOrigin="" />
        <link rel="preload" href="/fonts/plex/ibm-plex-sans-thai-400-latin.woff2" as="font" type="font/woff2" crossOrigin="" />
      </head>
      <body>
        <JsonLd data={websiteLd(siteUrl())} />
        <ServiceWorkerRegister />
        <PwaChrome />
        <DockAnalytics />
        <Providers lang={lang} theme={theme}>
          <div className="app">
            <SkipLink />
            <Header alertCount={alertCount} />
            <div>
              {run?.demo && (
                <div className="banner banner--demo" role="note">
                  <Icon name="info" /> {t('demoBanner')}
                  {upstreamNote && <span className="subtle"> · {upstreamNote}</span>}
                </div>
              )}
            </div>
            <main className="app-main" id="main">
              {children}
              <Footer updated={run?.created ?? null} />
            </main>
            <BottomNav alertCount={alertCount} />
          </div>
        </Providers>
      </body>
    </html>
  );
}
