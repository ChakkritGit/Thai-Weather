import type { ImgHTMLAttributes } from 'react';
import { ICON_VERSION } from '@/lib/iconVersion';

/** Brand mark: the frosted-glass app icon itself, so the in-app splash matches the home-screen icon. */
export function LogoMark({ className, ...props }: ImgHTMLAttributes<HTMLImageElement>) {
  return (
    <img src={`/app-icons/icon-192.png?v=${ICON_VERSION}`} alt="" width={192} height={192} decoding="async" className={className ?? 'brand-mark'} {...props} />
  );
}
