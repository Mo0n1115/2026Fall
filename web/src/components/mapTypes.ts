import { isTransit, type LatLng, type Place, type Route } from '../domain/types';
import type { GeoFix } from '../hooks/useGeolocation';
import type { JunctionPosition, SignalIntersection } from '../data/realtime/signals';

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** Shared by the Kakao and Leaflet map implementations. */
export interface MapProps {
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
  /** Crosswalk segments on the guided route: no line is drawn over them. */
  walkPending?: boolean;
  crossings?: LatLng[][];
  /** Nearby pedestrian signals (reference only), with when they were received and the current time. */
  signals?: { intersections: SignalIntersection[]; junctions: JunctionPosition[]; lights: LatLng[] | null; receivedAt: number; now: number };
}

export const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

export function routeColor(p: MapProps, r: Route): string {
  if (r.id !== p.selectedId) return css('--map-other') || '#8a949c';
  return p.roles.get(r.id) === 'fast' ? css('--fast') || '#2563eb' : css('--comfort') || '#1f8a5b';
}

/** Points the map should frame: the focused leg while guiding, else the route, else the endpoints. */
export function framePoints(p: MapProps): LatLng[] {
  const selected = p.routes.find((r) => r.id === p.selectedId);
  if (selected) return (p.focusLeg !== null ? [selected.legs[p.focusLeg]!] : selected.legs).flatMap((l) => l.path);
  return [p.origin?.position, p.destination?.position].filter((x): x is LatLng => !!x);
}

/** Where to put the time badge of a route: middle of its longest transit leg. */
export function badgePoint(r: Route): LatLng {
  const longest = r.legs.filter(isTransit).sort((a, b) => b.duration - a.duration)[0] ?? r.legs[0]!;
  return longest.path[Math.floor(longest.path.length / 2)]!;
}

export const frameKey = (p: MapProps) => {
  const points = p.focusLeg === null ? 0 : p.routes.find((r) => r.id === p.selectedId)?.legs[p.focusLeg]?.path.length;
  return `${p.selectedId}|${p.focusLeg}|${p.origin?.id}|${p.destination?.id}|${points}`;
};
