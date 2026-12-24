/**
 * Keeps openly licensed timetable rows in Supabase (table `tago_cache`), so each station is asked for
 * only once a month. Without the two settings, or when the database fails, the source is asked directly.
 */
export interface StoreEnv {
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
}

export type Row = Record<string, unknown>;
export type Fetched = { rows: Row[]; error?: string };

const WAIT_MS = 2000;

export async function stored(env: StoreEnv, key: string, maxAgeMs: number, load: () => Promise<Fetched>, f: typeof fetch, now = Date.now()): Promise<Fetched> {
  const url = env.SUPABASE_URL?.trim().replace(/\/+$/, '');
  const secret = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !secret || !/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url)) return load();
  const table = `${url}/rest/v1/tago_cache`;
  const headers = { apikey: secret, Authorization: `Bearer ${secret}` };

  let old: { rows: Row[]; fetched_at: string } | undefined;
  try {
    const res = await f(`${table}?cache_key=eq.${encodeURIComponent(key)}&select=rows,fetched_at`, { headers, signal: AbortSignal.timeout(WAIT_MS) });
    if (res.ok) old = ((await res.json()) as (typeof old)[])[0];
  } catch {
    /* the source still answers */
  }
  if (old && now - Date.parse(old.fetched_at) < maxAgeMs) return { rows: old.rows };

  const fresh = await load();
  // An old table is better than none when the source fails; errors and empty answers are not kept.
  if (fresh.error || !fresh.rows.length) return old ? { rows: old.rows } : fresh;
  try {
    await f(table, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({ cache_key: key, rows: fresh.rows, fetched_at: new Date(now).toISOString() }),
      signal: AbortSignal.timeout(WAIT_MS),
    });
  } catch {
    /* not saved: asked again next time */
  }
  return fresh;
}
