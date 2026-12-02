import type { Place } from '../domain/types';

const enc = (p: Place) => `${encodeURIComponent(p.name.replace(/,/g, ' '))},${p.position[0]},${p.position[1]}`;

/** Opens Kakao Map's own public-transit directions (real data) between two places. */
export const kakaoTransitLink = (from: Place, to: Place) => `https://map.kakao.com/link/by/traffic/${enc(from)}/${enc(to)}`;
