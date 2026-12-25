import { describe, expect, it, vi } from 'vitest';
import { departures } from '../src/domain/timetable';
import { handleTimetable } from './transitExtra';

const env = { DATA_GO_KR_API_KEY: 'k', SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 's' };
const ask = (query: string, f: unknown) => handleTimetable(new Request(`https://teum.test/api/timetable?${query}`, { headers: { 'sec-fetch-site': 'same-origin' } }), env, f as never);

describe('stored Seoul timetable', () => {
  it('reads destinations and after-midnight times', async () => {
    const f = vi.fn(async () => new Response(JSON.stringify([{ times: '0535,성수;2405,인천,1' }])));
    const { rows } = (await (await ask(`line=2&name=${encodeURIComponent('왕십리')}&day=03&dir=D`, f)).json()) as { rows: Record<string, unknown>[] };
    expect(departures(rows).map((d) => [d.time, d.end])).toEqual([['05:35', '성수'], ['24:05', '급행 인천']]);
  });
  it('refuses other input', async () => {
    const f = vi.fn();
    expect((await ask('line=2&name=a%26select%3D*&day=03&dir=D', f)).status).toBe(400);
    expect(f).not.toHaveBeenCalled();
  });
});
