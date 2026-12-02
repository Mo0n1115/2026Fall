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
    script.src = sdkUrl(key);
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

const sdkUrl = (key: string) =>
  `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${encodeURIComponent(key)}&libraries=services&autoload=false`;

/**
 * Explain why the SDK did not load, for the on-screen data notice. The script tag's onerror
 * carries no detail, so re-request the SDK URL and read Kakao's error response if CORS allows.
 * The key itself is never included in the result.
 */
export async function diagnoseKakao(error: unknown, key = KAKAO_KEY): Promise<string> {
  const code = error instanceof Error ? error.message : String(error);
  if (code === 'no-key') return '키가 설정되지 않음';
  if (code === 'timeout') return '응답 시간 초과 (네트워크 확인)';
  try {
    const res = await fetch(sdkUrl(key), { cache: 'no-store' });
    if (res.ok) return 'SDK는 받았지만 초기화 실패';
    const body = (await res.text()).replaceAll(key, '***').replace(/\s+/g, ' ').slice(0, 160);
    if (/OPEN_MAP_AND_LOCAL/i.test(body)) return `카카오맵 사용 설정 꺼짐 (HTTP ${res.status})`;
    if (/domain/i.test(body)) return `등록되지 않은 도메인 (HTTP ${res.status}) ${body}`;
    return `HTTP ${res.status} ${body}`;
  } catch {
    return '요청 차단됨 (도메인 미등록·키 오류·네트워크 중 하나)';
  }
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
