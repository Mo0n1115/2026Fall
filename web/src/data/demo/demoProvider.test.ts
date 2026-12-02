import { describe, expect, it } from 'vitest';
import { distanceM } from '../../domain/geo';
import { isTransit } from '../../domain/types';
import { createDemoProvider, generateRoutes } from './demoProvider';
import { DEMO_PLACES, searchDemoPlaces } from './places';

const departAt = new Date('2026-12-02T08:30:00+09:00').getTime();

describe('demo provider', () => {
  it('produces connected, internally consistent routes for every pair', () => {
    for (const a of DEMO_PLACES)
      for (const b of DEMO_PLACES) {
        if (a === b) continue;
        const routes = generateRoutes(a, b, departAt);
        expect(routes.length).toBeGreaterThan(0);
        for (const r of routes) {
          expect(r.source).toBe('demo');
          expect(r.legs[0]!.from).toBe(a);
          expect(r.legs.at(-1)!.to).toBe(b);
          r.legs.forEach((leg, i) => {
            expect(leg.duration).toBeGreaterThan(0);
            expect(leg.path.length).toBeGreaterThanOrEqual(2);
            if (i) expect(distanceM(r.legs[i - 1]!.to.position, leg.from.position)).toBeLessThan(1);
          });
          expect(r.transfers).toBe(Math.max(0, r.legs.filter(isTransit).length - 1));
          expect(r.duration).toBeGreaterThanOrEqual(r.legs.reduce((s, l) => s + l.duration, 0));
        }
      }
  });

  it('is deterministic within a 10-minute window', () => {
    const [a, b] = [DEMO_PLACES[0]!, DEMO_PLACES[8]!];
    const summary = (t: number) => generateRoutes(a, b, t).map((r) => [r.id, r.duration, r.legs.map((l) => l.path)]);
    expect(summary(departAt)).toEqual(summary(departAt + 60_000));
  });

  it('handles arbitrary places and refuses far-apart pairs', () => {
    const cafe = { id: 'kakao:1', name: '어느 카페', position: [37.5, 127.03] as const };
    const routes = generateRoutes(cafe, DEMO_PLACES[0]!, departAt);
    expect(routes.length).toBeGreaterThan(0);
    expect(JSON.stringify(routes)).not.toContain('어느 카페역');
    const busan = { id: 'kakao:2', name: '부산역', position: [35.115, 129.041] as const };
    expect(generateRoutes(DEMO_PLACES[0]!, busan, departAt)).toEqual([]);
  });

  it('searches by partial name, ignoring a trailing 역', () => {
    expect(searchDemoPlaces('잠실역').map((p) => p.name)).toEqual(['잠실']);
    expect(searchDemoPlaces('강').length).toBeGreaterThan(0);
  });

  it('returns arrivals only for transit legs and seating only for subway legs', async () => {
    const p = createDemoProvider(0);
    const [route] = await p.findRoutes(DEMO_PLACES[0]!, DEMO_PLACES[8]!, departAt);
    expect(await p.getArrivals(route!, 0, departAt)).toBeNull();
    const transitIndex = route!.legs.findIndex(isTransit);
    const arrivals = await p.getArrivals(route!, transitIndex, departAt);
    expect(arrivals!.vehicles[0]!.arrivalAt).toBeGreaterThan(departAt);
    expect(arrivals!.vehicles[1]!.arrivalAt).toBeGreaterThan(arrivals!.vehicles[0]!.arrivalAt);
    const subwayIndex = route!.legs.findIndex((l) => l.mode === 'SUBWAY');
    const seating = await p.getSeating(route!, subwayIndex, departAt);
    expect(seating!.cars).toHaveLength(8);
  });
});
