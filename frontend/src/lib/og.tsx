import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';
import type { HourPicture } from './condition';
import { IconGlyph } from './iconGlyph';
import { ogText, type OgText } from './ogText';
import { siteUrl } from './server';
import { temperatureColumns } from './temperatureColumns';

/**
 * Link-preview cards (Open Graph / Twitter, 1200×630) drawn with `next/og` over a clay relief (scripts/clay/relief.mjs).
 * All text is shaped by HarfBuzz in the site's own faces (OFL, public/fonts) – see ogText.ts.
 */
export const OG_SIZE = { width: 1200, height: 630 };

const INK = '#fbf8f4';
const MUTED = '#b5aa9d';
const LIVE = '#ff8a4c';
const SEV: Record<1 | 2 | 3, { bg: string; fg: string }> = {
  1: { bg: '#fde68a', fg: '#5c4300' },
  2: { bg: '#ffb27a', fg: '#5a2400' },
  3: { bg: '#dc2626', fg: '#ffffff' },
};
/** The text's column; the relief stands to the right of it. */
const LEFT = 64;
const TEXT_W = 560;

export interface OgStat {
  label: string;
  /** in the figures' face when it has nothing but digits and signs */
  value: string;
}

export interface OgCard {
  /** public/clay/provinces/<picture>.jpg */
  picture?: string;
  title: string;
  subtitle?: string;
  now?: { temp: number; sky?: HourPicture };
  stats?: OgStat[];
  /** hourly temperature from the card's hour on, and the clock hour of the first */
  hours?: { temp: number[]; from: number };
  /** alert tier chip, e.g. { sev: 2, text: 'เตือนภัยระดับสีส้ม' } */
  badge?: { sev: 1 | 2 | 3; text: string };
}

const Img = ({ t }: { t: OgText }) => (
  // eslint-disable-next-line @next/next/no-img-element
  <img src={t.src} width={t.width} height={t.height} alt="" />
);

const clay = async (file: string, type: string) => `data:image/${type};base64,${(await readFile(join(process.cwd(), 'public', 'clay', file))).toString('base64')}`;
const isFigures = (s: string) => /^[\d\s.:%°+<>–-]+$/.test(s);
const PITCH = 21;

export async function ogImage(card: OgCard, cacheSeconds = 0): Promise<ImageResponse> {
  const host = new URL(siteUrl()).host;
  const { now, hours } = card;
  const long = card.title.length > 18;
  const [back, sky, brand, hostText, title, subtitle, temp, skyText, badge, stats, clock] = await Promise.all([
    // a name from the API: only what a slug can hold reaches the file system
    clay(`provinces/${/^[a-z0-9-]+$/.test(card.picture ?? '') ? card.picture : 'thailand'}.jpg`, 'jpeg').catch(() => clay('provinces/thailand.jpg', 'jpeg')),
    now?.sky ? clay(`card/${now.sky.code}${now.sky.night ? '-night' : ''}.png`, 'png') : null,
    ogText('ฟ้าละเอียด', { size: 28, weight: 700, color: INK }),
    ogText(host, { size: 20, color: MUTED }),
    ogText(card.title, { size: long ? 56 : 80, weight: 700, color: INK, maxWidth: TEXT_W, maxLines: 2, lineHeight: 1.28 }),
    card.subtitle ? ogText(card.subtitle, { size: 25, color: MUTED, maxWidth: TEXT_W, maxLines: 2, lineHeight: 1.45 }) : null,
    now ? ogText(`${Math.round(now.temp)}°`, { size: 190, weight: 'figures', color: INK, lineHeight: 0.8 }) : null,
    now?.sky ? ogText(now.sky.th, { size: 25, weight: 700, color: INK }) : null,
    card.badge ? ogText(card.badge.text, { size: 24, weight: 700, color: SEV[card.badge.sev].fg }) : null,
    Promise.all(
      (card.stats ?? []).map(async (st) => ({
        label: await ogText(st.label, { size: 20, color: MUTED }),
        value: await ogText(st.value, isFigures(st.value) ? { size: 46, weight: 'figures', color: INK, lineHeight: 0.95 } : { size: 34, weight: 700, color: INK, lineHeight: 1.3 }),
      })),
    ),
    hours ? Promise.all(hours.temp.flatMap((_, i) => (i % 6 ? [] : [ogText(`${String((hours.from + i) % 24).padStart(2, '0')}:00`, { size: 24, weight: 'figures', color: i ? MUTED : LIVE })]))) : [],
  ]);
  const columns = hours && temperatureColumns(hours.temp, 92, PITCH);
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', position: 'relative', background: '#13110f' }}>
        <img src={back} width={730} height={730} alt="" style={{ position: 'absolute', top: -46, left: 522 }} />
        <div style={{ display: 'flex', flexDirection: 'column', width: LEFT + TEXT_W + 40, height: '100%', padding: `44px 0 40px ${LEFT}px` }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <IconGlyph size={48} mode="any" />
            <Img t={brand} />
            <Img t={hostText} />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', marginTop: now ? 18 : 84 }}>
            <Img t={title} />
            {subtitle && <Img t={subtitle} />}
          </div>
          {temp && (
            <div style={{ display: 'flex', alignItems: 'center', marginTop: 18, gap: 26 }}>
              <Img t={temp} />
              {sky && skyText && (
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                  <img src={sky} width={116} height={116} alt="" />
                  <Img t={skyText} />
                </div>
              )}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginLeft: 8 }}>
                {stats.map((st, i) => (
                  <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <Img t={st.value} />
                    <Img t={st.label} />
                  </div>
                ))}
              </div>
            </div>
          )}
          {!temp && stats.length > 0 && (
            <div style={{ display: 'flex', gap: 44, marginTop: 'auto' }}>
              {stats.map((st, i) => (
                <div key={i} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <Img t={st.value} />
                  <Img t={st.label} />
                </div>
              ))}
            </div>
          )}
          {columns && (
            <div style={{ display: 'flex', flexDirection: 'column', marginTop: 'auto' }}>
              <img src={columns.src} width={columns.width} height={columns.height} alt="" />
              <div style={{ display: 'flex', position: 'relative', height: 30, marginTop: 4 }}>
                {clock.map((c, i) => (
                  <div key={i} style={{ display: 'flex', position: 'absolute', left: i * 6 * PITCH, top: 0 }}>
                    <Img t={c} />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
        {badge && card.badge && (
          <div style={{ display: 'flex', position: 'absolute', top: 44, right: 56, padding: '6px 22px', borderRadius: 999, background: SEV[card.badge.sev].bg }}>
            <Img t={badge} />
          </div>
        )}
      </div>
    ),
    {
      ...OG_SIZE,
      headers: cacheSeconds ? { 'Cache-Control': `public, max-age=${cacheSeconds}, s-maxage=${cacheSeconds}` } : undefined,
    },
  );
}

export const DEFAULT_CARD: OgCard = {
  title: 'พยากรณ์อากาศ ละเอียดถึง 2 กม.',
  subtitle: 'ฝน โอกาสฝน ความร้อน พายุฝนฟ้าคะนอง ฝุ่น และเรดาร์ ทั่วประเทศไทย',
  stats: [
    { label: 'จังหวัด', value: '77' },
    { label: 'ชั่วโมงข้างหน้า', value: '48' },
    { label: 'เรดาร์', value: 'ทุก 10 นาที' },
  ],
};
