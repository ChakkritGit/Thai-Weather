import type { ImgHTMLAttributes } from 'react';
import { ICON_VERSION } from '@/lib/iconVersion';

/** Brand mark: the frosted-glass app icon itself, so the in-app splash matches the home-screen icon (76 px at 3x). */
export function LogoMark({ className, ...props }: ImgHTMLAttributes<HTMLImageElement>) {
  return (
    <img src={`/app-icons/mark-228.webp?v=${ICON_VERSION}`} alt="" width={228} height={228} decoding="async" className={className ?? 'brand-mark'} {...props} />
  );
}
