import { PageSkeleton } from '@/components/States';

/** Placeholder for the home page and any route without its own. */
export default function Loading() {
  return <PageSkeleton variant="cards" />;
}
