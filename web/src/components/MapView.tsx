import { lazy, Suspense } from 'react';
import type { Kakao } from '../map/kakao';
import { KakaoMapView } from './KakaoMapView';
import type { MapProps } from './mapTypes';

// Leaflet + OpenStreetMap is only downloaded when Kakao Maps is unavailable.
const LeafletMapView = lazy(() => import('./LeafletMapView'));

export type MapEngine = { kind: 'loading' } | { kind: 'kakao'; kakao: Kakao } | { kind: 'fallback'; reason: string };

export function MapView({ engine, ...props }: MapProps & { engine: MapEngine }) {
  if (engine.kind === 'loading') return <div className="map" aria-busy="true" />;
  if (engine.kind === 'kakao') return <KakaoMapView kakao={engine.kakao} {...props} />;
  return (
    <Suspense fallback={<div className="map" aria-busy="true" />}>
      <LeafletMapView {...props} />
    </Suspense>
  );
}
