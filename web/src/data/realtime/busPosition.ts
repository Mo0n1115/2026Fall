import type { LatLng } from '../../domain/types';

export interface BusFix { position: LatLng; accuracy: number; timestamp: number }

/** A bus reports every few seconds and is asked once a minute, so a phone's 30 s limit would make it flicker. */
export const BUS_MAX_AGE_MS = 90_000;

const KOREA = ([lat, lng]: LatLng) => lat > 33 && lat < 39 && lng > 124 && lng < 132;

/** The bus's WGS84 position and report time (`dataTm`, Korea time) from the server's answer. */
export function busFix(payload: { rows?: Record<string, unknown>[] }): BusFix | null {
  const r = payload.rows?.[0];
  if (!r) return null;
  const at = String(r.dataTm ?? '').match(/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)/);
  const position = (
    [
      [r.gpsY, r.gpsX],
      [r.tmY, r.tmX],
    ] as const
  )
    .map(([y, x]) => [Number(y), Number(x)] as LatLng)
    .find(KOREA);
  if (!at || !position) return null;
  return { position, accuracy: 30, timestamp: Date.parse(`${at[1]}-${at[2]}-${at[3]}T${at[4]}:${at[5]}:${at[6]}+09:00`) };
}
