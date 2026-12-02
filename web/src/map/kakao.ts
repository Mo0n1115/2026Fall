import type { LatLng, Place } from '../domain/types';

/*
 * Kakao Maps JavaScript SDK loader and place search.
 * The JavaScript key is a public, domain-restricted key (it is visible in the page anyway);
 * it is injected at build time as VITE_KAKAO_MAP_KEY and never committed.
 */

// The SDK ships without TypeScript types; keep the untyped surface inside this folder.
export type Kakao = any;

declare global {
  interface Window {
    kakao?: Kakao;
  }
}

export const KAKAO_KEY: string = (import.meta.env.VITE_KAKAO_MAP_KEY ?? '').trim();

let loading: Promise<Kakao> | null = null;

/** Load the SDK once. Rejects on network/key/domain failure or after `timeoutMs`. */
export function loadKakao(key = KAKAO_KEY, timeoutMs = 10_000): Promise<Kakao> {
  if (!key) return Promise.reject(new Error('no-key'));
  if (loading) return loading;
  loading = new Promise<Kakao>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), timeoutMs);
    const done = () => {
      const kakao = window.kakao;
      if (!kakao?.maps?.load) return reject(new Error('sdk-missing'));
      kakao.maps.load(() => {
        clearTimeout(timer);
        resolve(kakao);
      });
    };
    if (window.kakao?.maps?.load) return done();
    const script = document.createElement('script');
    script.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${encodeURIComponent(key)}&libraries=services&autoload=false`;
    script.async = true;
    script.onload = done;
    script.onerror = () => {
      clearTimeout(timer);
      reject(new Error('load-failed'));
    };
    document.head.append(script);
  }).catch((e) => {
    loading = null;
    throw e;
  });
  return loading;
}

export const toKakao = (kakao: Kakao, p: LatLng) => new kakao.maps.LatLng(p[0], p[1]);

/** Seoul City Hall; biases keyword search toward the metro area. */
const SEOUL_CENTER: LatLng = [37.5665, 126.978];

interface KakaoPlace {
  id: string;
  place_name: string;
  x: string;
  y: string;
  address_name?: string;
  road_address_name?: string;
  category_group_name?: string;
}

/** Keyword search via Kakao Local (services.Places). Resolves to [] on no result. */
export function searchKakaoPlaces(kakao: Kakao, query: string, near: LatLng = SEOUL_CENTER): Promise<Place[]> {
  const q = query.trim();
  if (!q) return Promise.resolve([]);
  return new Promise((resolve, reject) => {
    const places = new kakao.maps.services.Places();
    places.keywordSearch(
      q,
      (data: KakaoPlace[], status: string) => {
        const { Status } = kakao.maps.services;
        if (status === Status.ZERO_RESULT) return resolve([]);
        if (status !== Status.OK) return reject(new Error('search-failed'));
        resolve(
          data
            .map((d) => ({
              id: `kakao:${d.id}`,
              name: d.place_name,
              position: [Number(d.y), Number(d.x)] as const,
              address: [d.category_group_name, d.road_address_name || d.address_name].filter(Boolean).join(' · '),
            }))
            .filter((p) => p.position.every(Number.isFinite)),
        );
      },
      { location: toKakao(kakao, near), size: 10 },
    );
  });
}
