import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useMemo } from 'react';
import { Circle, CircleMarker, MapContainer, Marker, Polyline, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import { isTransit, type LatLng, type Place, type Route } from '../domain/types';
import type { GeoFix } from '../hooks/useGeolocation';
import { mins } from './format';

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

interface Props {
  routes: Route[];
  selectedId: string | null;
  roles: Map<string, 'comfort' | 'fast'>;
  focusLeg: number | null;
  origin: Place | null;
  destination: Place | null;
  fix: GeoFix | null;
  follow: boolean;
  insets: Insets;
  onSelect(id: string): void;
  onFollowChange(follow: boolean): void;
}

const SEOUL: L.LatLngTuple = [37.5665, 126.978];
const ll = (p: LatLng): L.LatLngTuple => [p[0], p[1]];
const lls = (ps: readonly LatLng[]) => ps.map(ll);
const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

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

  useEffect(() => {
    map.invalidateSize();
    if (follow || !bounds?.isValid()) return;
    map.fitBounds(bounds, {
      paddingTopLeft: [insets.left + 24, insets.top + 24],
      paddingBottomRight: [insets.right + 24, insets.bottom + 24],
      maxZoom: 17,
    });
    // Refit only when what is shown or the visible area changes, not on every render.
  }, [fitKey, follow, insets.top, insets.right, insets.bottom, insets.left]);

  useEffect(() => {
    if (follow && fix) map.setView(ll(fix.position), Math.max(map.getZoom(), 16));
  }, [follow, fix, map]);
  return null;
}

export function MapView(p: Props) {
  const selected = p.routes.find((r) => r.id === p.selectedId) ?? null;
  const ordered = [...p.routes].sort((a, b) => Number(a.id === p.selectedId) - Number(b.id === p.selectedId));

  const bounds = useMemo(() => {
    const pts = selected
      ? (p.focusLeg !== null ? [selected.legs[p.focusLeg]!] : selected.legs).flatMap((l) => l.path)
      : [p.origin?.position, p.destination?.position].filter((x): x is LatLng => !!x);
    return pts.length ? L.latLngBounds(lls(pts)) : null;
  }, [selected, p.focusLeg, p.origin, p.destination]);

  const colorFor = (r: Route) => {
    if (r.id !== p.selectedId) return css('--map-other') || '#8a949c';
    return p.roles.get(r.id) === 'fast' ? css('--fast') || '#2563eb' : css('--comfort') || '#1f8a5b';
  };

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
          const dim = isSel && p.focusLeg !== null && p.focusLeg !== i;
          return (
            <Polyline
              key={`${r.id}-${i}-${isSel}-${dim}`}
              positions={lls(leg.path)}
              pathOptions={{
                color,
                weight: isSel ? (leg.mode === 'WALK' ? 5 : 8) : 5,
                opacity: isSel ? (dim ? 0.35 : 1) : 0.5,
                dashArray: leg.mode === 'WALK' ? '2 10' : undefined,
                lineCap: 'round',
              }}
              eventHandlers={{ click: () => p.onSelect(r.id) }}
            />
          );
        });
      })}
      {p.focusLeg === null &&
        p.routes
          .filter((r) => p.roles.has(r.id))
          .map((r) => {
            const longest = r.legs.filter(isTransit).sort((a, b) => b.duration - a.duration)[0] ?? r.legs[0]!;
            const at = longest.path[Math.floor(longest.path.length / 2)]!;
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
      {p.origin && (
        <CircleMarker center={ll(p.origin.position)} radius={8} pathOptions={{ color: css('--comfort'), fillColor: '#fff', fillOpacity: 1, weight: 3 }} />
      )}
      {p.destination && (
        <CircleMarker center={ll(p.destination.position)} radius={9} pathOptions={{ color: '#fff', fillColor: css('--busy'), fillOpacity: 1, weight: 3 }} />
      )}
      {p.fix && (
        <>
          <Circle center={ll(p.fix.position)} radius={p.fix.accuracy} pathOptions={{ color: css('--fast'), fillColor: css('--fast'), fillOpacity: 0.12, weight: 1 }} />
          <CircleMarker center={ll(p.fix.position)} radius={8} pathOptions={{ color: '#fff', fillColor: css('--fast'), fillOpacity: 1, weight: 3 }} />
        </>
      )}
      <Controller
        bounds={bounds}
        fitKey={`${p.selectedId}|${p.focusLeg}|${p.origin?.id}|${p.destination?.id}`}
        fix={p.fix}
        follow={p.follow}
        insets={p.insets}
        onFollowChange={p.onFollowChange}
      />
    </MapContainer>
  );
}
