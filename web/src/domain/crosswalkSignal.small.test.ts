import { describe, expect, it } from 'vitest';
import { confirmByLights, matchCrossings } from './crosswalkSignal';
import type { LatLng } from './types';

/** 고려대역 junction (T-Data 388, 2026-12-24): its north arm is only about 13 m from the centre. */
describe('a small junction', () => {
  const junctions = [{ id: '388', lat: 37.5911611, lng: 127.036389, signals: [{ dir: 'et' }, { dir: 'st' }] }];
  const lights: LatLng[] = [[37.59128, 127.03637], [37.59117, 127.03662]];
  it('matches the east-west crosswalk on its north arm', () => {
    const line: LatLng[] = [[37.59128, 127.03625], [37.59128, 127.03649]];
    expect(confirmByLights(matchCrossings([line], junctions, lights), junctions, lights)).toMatchObject([{ junctionId: '388', dir: 'et' }]);
  });
  it('does not match a walk that crosses the other way there', () => {
    const line: LatLng[] = [[37.59123, 127.03637], [37.59133, 127.03637]];
    expect(matchCrossings([line], junctions, lights)).toEqual([]);
  });
});
