import { isTransit } from '../domain/types';
import { lineColor } from './LegBar';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useMemo, useRef } from 'react';
import { Circle, CircleMarker, MapContainer, Marker, Polyline, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import type { LatLng, Route } from '../domain/types';
import type { GeoFix } from '../hooks/useGeolocation';
import { mins } from './format';
import { badgePoint, clampPad, css, frameKey, framePoints, reducedMotion, routeColor, shouldFit, type Insets, type MapProps as Props } from './mapTypes';
import { signalMarkers } from '../data/realtime/signals';
import { pathPieces } from '../domain/walk';

const SEOUL: L.LatLngTuple = [37.5665, 126.978];
const ll = (p: LatLng): L.LatLngTuple => [p[0], p[1]];
const lls = (ps: readonly LatLng[]) => ps.map(ll);

function Controller({ bounds, fitKey, fix, follow, insets, onFollowChange }: {
  bounds: L.LatLngBounds | null;
  fitKey: string;
  fix: GeoFix | null;
  follow: boolean;
  insets: Insets;
  onFollowChange(f: boolean): void;
}) {
  const map = useMap();
  useMapEvents({ dragstart: () => onFollowChange(false) });

  const framed = useRef({ key: '', touched: false });
  const zoomedToMe = useRef(false);

  useEffect(() => {
    const touched = () => (framed.current.touched = true);
    const box = map.getContainer();
    box.addEventListener('pointerdown', touched, true);
    box.addEventListener('wheel', touched, { capture: true, passive: true });
    return () => {
      box.removeEventListener('pointerdown', touched, true);
      box.removeEventListener('wheel', touched, true);
    };
  }, [map]);

  useEffect(() => {
    map.invalidateSize();
    if (!bounds?.isValid() || !shouldFit(framed.current, fitKey, follow)) return;
    const { x, y } = map.getSize();
    map.fitBounds(bounds, {
      paddingTopLeft: [insets.left + 24, clampPad(insets.top + 24, y)],
      paddingBottomRight: [clampPad(insets.right + 24, x), clampPad(insets.bottom + 24, y)],
      maxZoom: 17,
      animate: !reducedMotion(),
    });
    // Refit only when what is shown or the visible area changes, not on every render.
  }, [fitKey, follow, insets.top, insets.right, insets.bottom, insets.left]);

  useEffect(() => {
    if (!follow) zoomedToMe.current = false;
    if (!follow || !fix) return;
    // Zoom in once when following starts; afterwards only move, so a pinch is not undone.
    const zoom = zoomedToMe.current ? map.getZoom() : Math.max(map.getZoom(), 16);
    zoomedToMe.current = true;
    map.setView(ll(fix.position), zoom, { animate: !reducedMotion() });
  }, [follow, fix, map]);
  return null;
}

export default function LeafletMapView(p: Props) {
  const selected = p.routes.find((r) => r.id === p.selectedId) ?? null;
  const ordered = [...p.routes].sort((a, b) => Number(a.id === p.selectedId) - Number(b.id === p.selectedId));

  const bounds = useMemo(() => {
    const pts = framePoints(p);
    return pts.length ? L.latLngBounds(lls(pts)) : null;
  }, [selected, p.focusLeg, p.origin, p.destination]);

  const colorFor = (r: Route) => routeColor(p, r);

  return (
    <MapContainer center={SEOUL} zoom={12} zoomControl={false} className="map" attributionControl>
      <TileLayer
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        maxZoom={19}
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
      />
      {ordered.map((r) => {
        const isSel = r.id === p.selectedId;
        const color = colorFor(r);
        return r.legs.map((leg, i) => {
          // Walks are drawn for the chosen route only, and not as a straight line while its path loads.
          if (leg.mode === 'WALK' && (!isSel || p.walkPending)) return null;
          const dim = isSel && p.focusLeg !== null && p.focusLeg !== i;
          return (leg.mode === 'WALK' ? pathPieces(leg.path, p.crossings) : (leg.shape ?? [leg.path])).map((piece, n) => [
            isSel && !dim && leg.mode !== 'WALK' && (
              <Polyline key={`edge-${r.id}-${i}-${n}-${piece.length}`} positions={lls(piece)} pathOptions={{ color: '#fff', weight: 13, lineCap: 'round' }} interactive={false} />
            ),
            <Polyline
              key={`${r.id}-${i}-${n}-${isSel}-${dim}-${piece.length}-${p.crossings?.length ?? 0}`}
              positions={lls(piece)}
              pathOptions={{
                color: (isSel && p.focusLeg !== null && lineColor(leg)) || color,
                weight: isSel ? (leg.mode === 'WALK' ? 5 : 8) : 5,
                opacity: isSel ? (dim ? 0.35 : 1) : 0.5,
                dashArray: leg.mode === 'WALK' ? '2 10' : undefined,
                lineCap: 'round',
              }}
              eventHandlers={{ click: () => p.onSelect(r.id) }}
            />,
          ]);
        });
      })}
      {p.focusLeg === null &&
        p.routes
          .filter((r) => p.roles.has(r.id))
          .map((r) => {
            const at = badgePoint(r);
            const role = p.roles.get(r.id)!;
            const isSel = r.id === p.selectedId;
            return (
              <Marker
                key={`badge-${r.id}-${isSel}`}
                position={ll(at)}
                zIndexOffset={isSel ? 1000 : 0}
                title={`${role === 'fast' ? '가장 빠르게' : '편하게'} ${mins(r.duration)}분`}
                eventHandlers={{ click: () => p.onSelect(r.id) }}
                icon={L.divIcon({
                  className: 'time-badge-wrap',
                  html: `<span class="time-badge ${role} ${isSel ? 'on' : ''}"><b>${mins(r.duration)}분</b>${role === 'fast' ? '빠르게' : '편하게'}</span>`,
                  iconSize: [0, 0],
                })}
              />
            );
          })}
      {selected &&
        selected.legs.slice(1).map((leg, i) => (
          <CircleMarker
            key={`node-${i}`}
            center={ll(leg.from.position)}
            radius={5}
            pathOptions={{ color: colorFor(selected), fillColor: '#fff', fillOpacity: 1, weight: 3 }}
          />
        ))}
      {selected?.legs.flatMap((leg, i) =>
        (isTransit(leg) ? leg.stopList ?? [] : []).map((stop, j) => (
          <CircleMarker key={`stop-${selected.id}-${i}-${j}`} center={ll(stop.position)} radius={4} pathOptions={{ color: '#111', fillColor: '#fff', fillOpacity: 1, weight: 2 }} />
        )),
      )}
      {(p.vias ?? []).map((via) => (
        <CircleMarker key={via.id} center={ll(via.position)} radius={7} pathOptions={{ color: css('--fast'), fillColor: '#fff', fillOpacity: 1, weight: 3 }} />
      ))}
      {p.origin && (
        <CircleMarker center={ll(p.origin.position)} radius={8} pathOptions={{ color: css('--comfort'), fillColor: '#fff', fillOpacity: 1, weight: 3 }} />
      )}
      {p.destination && (
        <CircleMarker center={ll(p.destination.position)} radius={9} pathOptions={{ color: '#fff', fillColor: css('--busy'), fillOpacity: 1, weight: 3 }} />
      )}
      {signalMarkers(p.signals, p.walkPending ? [] : (p.signalCrossings ?? [])).map((s) => (
          <Marker
            key={s.key}
            position={ll(s.position)}
            zIndexOffset={s.onCrosswalk ? 1600 : 1500}
            interactive={false}
            icon={L.divIcon({ className: 'sig-wrap', html: s.html, iconSize: [0, 0] })}
          />
        ))}
      {p.fix && (
        <>
          <Circle center={ll(p.fix.position)} radius={p.fix.accuracy} pathOptions={{ color: css('--fast'), fillColor: css('--fast'), fillOpacity: 0.12, weight: 1 }} />
          <CircleMarker center={ll(p.fix.position)} radius={8} pathOptions={{ color: '#fff', fillColor: css('--fast'), fillOpacity: 1, weight: 3 }} />
        </>
      )}
      <Controller
        bounds={bounds}
        fitKey={frameKey(p)}
        fix={p.fix}
        follow={p.follow}
        insets={p.insets}
        onFollowChange={p.onFollowChange}
      />
    </MapContainer>
  );
}
