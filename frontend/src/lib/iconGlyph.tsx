import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The app icon. The colour icon is the frosted-glass art rendered by scripts/app-icon (static PNGs in public/,
 * art-768.jpg for satori); the notification badge is the 3x3 "grid cells" mark drawn with flex boxes.
 */

export type IconMode =
  /** rounded square, for launch screens and OG cards */
  | 'any'
  /** white mark on transparent: the monochrome status-bar badge of a notification */
  | 'badge';

/**
 * Bump when the icon changes, so installed apps and iOS's icon cache pick up the new image.
 * Regenerate the PNGs with scripts/app-icon/render.cjs.
 */
export const ICON_VERSION = 7;

let art: string | undefined;

/** The art as a data URI (satori needs absolute or inline images); public/ ships in the runtime image. */
function artUri(): string {
  art ??= `data:image/jpeg;base64,${readFileSync(join(process.cwd(), 'public', 'app-icons', 'art-768.jpg')).toString('base64')}`;
  return art;
}

export function IconGlyph({ size, mode }: { size: number; mode: IconMode }) {
  if (mode === 'any') {
    return <img src={artUri()} width={size} height={size} alt="" style={{ borderRadius: size * 0.225 }} />;
  }
  const span = size * 0.8;
  const cell = (span * 5) / 18;
  const gap = (span * 1.5) / 18;
  const rows = [0, 1, 2];
  return (
    <div
      style={{
        width: size,
        height: size,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap,
        background: 'transparent',
      }}
    >
      {rows.map((r) => (
        <div key={r} style={{ display: 'flex', gap }}>
          {rows.map((c) => (
            <div
              key={c}
              style={{
                width: cell,
                height: cell,
                borderRadius: cell * 0.2,
                background: '#ffffff',
                opacity: 1 - 0.25 * Math.abs(r - c),
              }}
            />
          ))}
        </div>
      ))}
    </div>
  );
}
