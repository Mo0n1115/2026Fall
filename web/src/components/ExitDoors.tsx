import { useEffect, useState } from 'react';
import { exitDoors, metroLine, type ExitRow, type FacilityDoors } from '../domain/exitDoors';
import type { TransitLeg } from '../domain/types';
import { Icon } from './Icon';

const seen = new Map<string, Promise<ExitRow[]>>(); // this visit only

function rows(url: string): Promise<ExitRow[]> {
  let hit = seen.get(url);
  if (!hit) {
    hit = fetch(url).then(async (res) => {
      const body = (await res.json()) as { rows?: ExitRow[]; upstreamError?: string };
      if (!res.ok || body.upstreamError || !Array.isArray(body.rows)) throw new Error('exits');
      return body.rows;
    });
    seen.set(url, hit);
    hit.catch(() => seen.delete(url));
  }
  return hit;
}

/** Which doors open at the stairs, escalators and lifts of the station where this ride ends. Shows nothing when unknown. */
export function ExitDoors({ apiBase, leg }: { apiBase: string; leg: TransitLeg }) {
  const [found, setFound] = useState<{ id: string; list: FacilityDoors[] } | null>(null);
  const line = metroLine(leg);
  const id = `${line}|${leg.to.name}|${leg.wayCode}`;
  useEffect(() => {
    if (!line) return;
    let live = true;
    rows(`${apiBase}/exits?line=${line}&station=${encodeURIComponent(leg.to.name)}`)
      .then((all) => live && setFound({ id, list: exitDoors(all, leg) }))
      .catch(() => {});
    return () => {
      live = false;
    };
    // The id stands for the parts of the ride that matter here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiBase, id]);
  const list = found?.id === id ? found.list : []; // never another station's doors
  if (!list.length) return null;
  return (
    <div className="exit-doors">
      <p className="fine">
        <Icon name="door" size={16} /> {leg.to.name}에서 내릴 때 가까운 문
      </p>
      <dl>
        {list.map((f) => (
          <div key={f.facility}>
            <dt>{f.facility}</dt>
            <dd>{f.doors.join(', ')}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
