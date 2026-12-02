import type { Place } from '../../domain/types';

/** Approximate public station locations used as demo search results. */
export const DEMO_PLACES: Place[] = (
  [
    ['seoul', '서울역', 37.5547, 126.9707],
    ['cityhall', '시청', 37.5657, 126.9769],
    ['gwanghwamun', '광화문', 37.571, 126.9768],
    ['jongno3', '종로3가', 37.5704, 126.9921],
    ['ddp', '동대문역사문화공원', 37.5652, 127.009],
    ['wangsimni', '왕십리', 37.5612, 127.0371],
    ['seongsu', '성수', 37.5446, 127.0559],
    ['konkuk', '건대입구', 37.5404, 127.0692],
    ['jamsil', '잠실', 37.5133, 127.1001],
    ['samseong', '삼성', 37.5088, 127.0631],
    ['gangnam', '강남', 37.4979, 127.0276],
    ['express', '고속터미널', 37.5049, 127.0049],
    ['sadang', '사당', 37.4766, 126.9816],
    ['sillim', '신림', 37.4842, 126.9297],
    ['yeouido', '여의도', 37.5216, 126.9243],
    ['yongsan', '용산', 37.5299, 126.9648],
    ['sinchon', '신촌', 37.5551, 126.9368],
    ['hongik', '홍대입구', 37.5572, 126.9245],
    ['hapjeong', '합정', 37.5496, 126.9139],
  ] as const
).map(([id, name, lat, lng]) => ({ id, name, position: [lat, lng] as const }));

const normalize = (s: string) => s.replace(/\s+/g, '').replace(/역$/, '').toLowerCase();

export function searchDemoPlaces(query: string): Place[] {
  const q = normalize(query);
  if (!q) return DEMO_PLACES;
  return DEMO_PLACES.filter((p) => normalize(p.name).includes(q));
}
