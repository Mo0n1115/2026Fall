import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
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
 * The notices kept in Supabase (table `notices`), in a small window over the map. It opens by itself
 * on the first tab; closed, a button in the same corner opens it again. By itself it is back on the
 * next visit, or tomorrow with 오늘 더 보지 않기. Shows nothing when there are none or they cannot be loaded.
 */
export function Notice({ apiBase, auto }: { apiBase: string; /** May open by itself here. */ auto: boolean }) {
  const [rows, setRows] = useState<NoticeRow[]>([]);
  /** `asked`: opened with the button, so it shows every notice, on any tab. */
  const [open, setOpen] = useState<'auto' | 'asked' | null>(null);
  const [notToday, setNotToday] = useState(false);
  /** The ids put away for today. */
  const [put, setPut] = useState<number[]>([]);
  /** The box was ticked when the window opened, so clearing it brings the notices back. */
  const wasTicked = useRef(false);
  const still = useReducedMotion();
  const box = useRef<HTMLElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    let live = true;
    fetch(`${apiBase}/notices`)
      .then(async (res) => {
        const body = (await res.json()) as { notices?: NoticeRow[] };
        if (!live || !res.ok || !Array.isArray(body.notices)) return;
        const away = hiddenToday();
        setRows(body.notices);
        setPut(away);
        if (body.notices.some((n) => !away.includes(n.id))) setOpen('auto');
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [apiBase]);
  useEffect(() => {
    if (open === 'asked') box.current?.focus();
  }, [open]);
  if (!rows.length) return null;
  const shown = open === 'asked' ? rows : rows.filter((n) => !put.includes(n.id));
  const visible = open === 'asked' || (open === 'auto' && auto);
  const ask = () => {
    wasTicked.current = rows.every((n) => put.includes(n.id));
    setNotToday(wasTicked.current);
    setOpen('asked');
  };
  const close = () => {
    const ids = shown.map((n) => n.id);
    const away = notToday ? [...new Set([...put, ...ids])] : wasTicked.current ? put.filter((id) => !ids.includes(id)) : put;
    wasTicked.current = false;
    try {
      localStorage.setItem(KEY, JSON.stringify({ day: today(), ids: away }));
    } catch {
      /* shown again on the next visit */
    }
    setPut(away);
    setOpen(null);
    // Back to where it opens from, for the keyboard and screen readers.
    window.setTimeout(() => button.current?.focus({ preventScroll: true }), 0);
  };
  return (
    <>
      <button ref={button} type="button" className="notice-button" aria-expanded={visible} hidden={visible} onClick={ask}>
        <Icon name="notice" /> 공지사항
      </button>
      <AnimatePresence initial={false}>
        {visible && (
          <motion.aside
            ref={box}
            key="notice"
            tabIndex={-1}
            className={`notice ${open === 'asked' ? 'asked' : ''}`}
            aria-labelledby="notice-title"
            onKeyDown={(e) => e.key === 'Escape' && close()}
            // Out of its button and back into it.
            style={{ transformOrigin: '0 0' }}
            initial={still ? { opacity: 0 } : { opacity: 0, scale: 0.85 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={still ? { opacity: 0 } : { opacity: 0, scale: 0.85 }}
            transition={{ type: 'spring', bounce: 0, duration: 0.25 }}
          >
            <h2 id="notice-title">공지사항</h2>
            <ul>
              {shown.map((n) => (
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
          </motion.aside>
        )}
      </AnimatePresence>
    </>
  );
}
