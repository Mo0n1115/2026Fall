import { useEffect, useState } from 'react';
import { Icon, type IconName } from './Icon';

interface NoticeRow {
  id: number;
  title: string;
  /** Lines are paragraphs. */
  body: string;
  icon: string;
}
const ICONS: Record<string, IconName> = { alert: 'alert', train: 'train', bus: 'bus', clock: 'clock' };
const KEY = 'teum:notices-today';
/** The device's own date. */
const today = () => new Date().toLocaleDateString('sv-SE');

/** Notices put away for today; from tomorrow on they are shown again. */
const hiddenToday = (): number[] => {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { day?: string; ids?: number[] } | null;
    return kept?.day === today() && Array.isArray(kept.ids) ? kept.ids : [];
  } catch {
    return [];
  }
};

/**
 * A small window over the map with the notices kept in Supabase (table `notices`). Closed, they
 * are back on the next visit, or tomorrow with 오늘 더 보지 않기. Shows nothing when they cannot be loaded.
 */
export function Notice({ apiBase, hidden }: { apiBase: string; hidden: boolean }) {
  const [rows, setRows] = useState<NoticeRow[]>([]);
  const [notToday, setNotToday] = useState(false);
  useEffect(() => {
    let live = true;
    fetch(`${apiBase}/notices`)
      .then(async (res) => {
        const body = (await res.json()) as { notices?: NoticeRow[] };
        const closed = hiddenToday();
        if (live && res.ok && Array.isArray(body.notices)) setRows(body.notices.filter((n) => !closed.includes(n.id)));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [apiBase]);
  if (hidden || !rows.length) return null;
  const close = () => {
    if (notToday) {
      try {
        localStorage.setItem(KEY, JSON.stringify({ day: today(), ids: [...hiddenToday(), ...rows.map((n) => n.id)] }));
      } catch {
        /* shown again on the next visit */
      }
    }
    setRows([]);
  };
  return (
    <aside className="notice" aria-labelledby="notice-title">
      <h2 id="notice-title">공지사항</h2>
      <ul>
        {rows.map((n) => (
          <li key={n.id}>
            <Icon name={ICONS[n.icon] ?? 'alert'} />
            <p>
              <strong>{n.title}</strong>
              {n.body.split(/\r?\n/).map((line, i) => line.trim() && <small key={i}>{line}</small>)}
            </p>
          </li>
        ))}
      </ul>
      <footer>
        <label>
          <input type="checkbox" checked={notToday} onChange={(e) => setNotToday(e.target.checked)} />
          오늘 더 보지 않기
        </label>
        <button type="button" onClick={close}>
          닫기
        </button>
      </footer>
    </aside>
  );
}
