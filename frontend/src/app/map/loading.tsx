import { PanelSkeleton } from '@/components/States';

/** The map's placeholder: its layout, with the side panel's skeleton. */
export default function Loading() {
  return (
    <div className="map-page" aria-busy="true">
      <div className="map-stage" />
      <aside className="map-sidebar">
        <PanelSkeleton />
      </aside>
    </div>
  );
}
