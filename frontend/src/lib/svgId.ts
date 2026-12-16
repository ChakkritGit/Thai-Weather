import { useId } from 'react';

/** Per-instance SVG ids: useId's «» and colons are not safe inside url(#…). */
export function useSvgId(): string {
  return 's' + useId().replace(/[^\w-]/g, '');
}
