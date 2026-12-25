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
const KEY = 'teum:notices';

const closedIds = (): string[] => {
  try {
    return (localStorage.getItem(KEY) ?? '').split(',').filter(Boolean);
  } catch {
    return [];
  }
};

/**
 * A small window over the map with the notices kept in Supabase (table `notices`). Once closed they
 * stay closed on this device, by id. Shows nothing when they cannot be loaded.
 */
export function Notice({ apiBase, hidden }: { apiBase: string; hidden: boolean }) {
  const [rows, setRows] = useState<NoticeRow[]>([]);
  useEffect(() => {
    let live = true;
    fetch(`${apiBase}/notices`)
      .then(async (res) => {
        const body = (await res.json()) as { notices?: NoticeRow[] };
        const closed = closedIds();
        if (live && res.ok && Array.isArray(body.notices)) setRows(body.notices.filter((n) => !closed.includes(String(n.id))));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [apiBase]);
  if (hidden || !rows.length) return null;
  const close = () => {
    try {
      localStorage.setItem(KEY, [...closedIds(), ...rows.map((n) => String(n.id))].slice(-50).join(','));
    } catch {
      /* shown again next time */
    }
    setRows([]);
  };
  return (
    <aside className="notice" aria-labelledby="notice-title">
      <header>
        <h2 id="notice-title">공지사항</h2>
        <button type="button" className="icon-button" aria-label="공지 닫기" onClick={close}>
          <Icon name="close" />
        </button>
      </header>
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
    </aside>
  );
}
