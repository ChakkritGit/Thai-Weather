import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';
import { IconGlyph } from '@/lib/iconGlyph';

/** PWA / notification icons, built once: /icons/192, /icons/512, /icons/maskable-512, /icons/badge-96, /icons/apple-180. */
export const dynamic = 'force-static';

// the colour icons are the static renders in public/ (scripts/app-icon); only the badge is drawn here
const FILES: Record<string, string> = {
  '192': 'app-icons/icon-192.png',
  '512': 'app-icons/icon-512.png',
  'maskable-512': 'app-icons/maskable-512.png',
  'apple-180': 'apple-touch-icon.png',
};

export function generateStaticParams() {
  return [...Object.keys(FILES), 'badge-96'].map((size) => ({ size }));
}

export async function GET(_req: Request, { params }: { params: Promise<{ size: string }> }) {
  const size = (await params).size;
  if (size === 'badge-96') return new ImageResponse(<IconGlyph size={96} mode="badge" />, { width: 96, height: 96 });
  const file = FILES[size];
  if (!file) return new Response('Not found', { status: 404 });
  const body = await readFile(join(process.cwd(), 'public', file));
  return new Response(new Uint8Array(body), { headers: { 'Content-Type': 'image/png' } });
}
