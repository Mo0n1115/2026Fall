import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { Place } from '../domain/types';

interface Props {
  label: string;
  dot: 'from' | 'to' | 'via';
  value: Place | null;
  onChange(place: Place | null): void;
  search(query: string): Promise<Place[]>;
  trailing?: ReactNode;
}

/** Combobox with debounced async suggestions (Kakao place search or demo places). */
export function PlaceInput({ label, dot, value, onChange, search, trailing }: Props) {
  const id = useId();
  const [text, setText] = useState(value?.name ?? '');
  const [items, setItems] = useState<Place[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);

  // Reflect selections made from outside (initial load, swap, 현재 위치, re-route),
  // but not the null this input itself reports while the user is typing.
  const typing = useRef(false);
  useEffect(() => {
    if (typing.current) typing.current = false;
    else setText(value?.name ?? '');
  }, [value]);

  useEffect(() => {
    if (!open) return;
    const q = text.trim();
    const n = ++seq.current;
    const t = setTimeout(() => {
      setBusy(true);
      search(q)
        .then((r) => n === seq.current && (setItems(r.slice(0, 10)), setActive(-1)))
        .catch(() => n === seq.current && setItems([]))
        .finally(() => n === seq.current && setBusy(false));
    }, 250);
    return () => clearTimeout(t);
  }, [text, open, search]);

  const choose = (p: Place) => {
    onChange(text.trim() && text !== value?.name ? { ...p, query: text.trim().slice(0, 40) } : p);
    setText(p.name);
    setOpen(false);
  };

  return (
    <div className="field">
      <span className={`dot ${dot}`} aria-hidden="true" />
      <input
        role="combobox"
        aria-label={label}
        aria-expanded={open && items.length > 0}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={active >= 0 ? `${id}-${active}` : undefined}
        value={text}
        placeholder={label}
        autoComplete="off"
        enterKeyHint="search"
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => {
          setText(e.target.value);
          setOpen(true);
          if (value && e.target.value !== value.name) {
            typing.current = true;
            onChange(null);
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setOpen(true);
            setActive((a) => Math.min(items.length - 1, a + 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((a) => Math.max(-1, a - 1));
          } else if (e.key === 'Enter' && open && active >= 0 && items[active]) {
            e.preventDefault();
            choose(items[active]);
          } else if (e.key === 'Escape') setOpen(false);
        }}
      />
      {trailing}
      {open && (items.length > 0 || busy) && (
        <ul id={`${id}-list`} role="listbox" className="suggestions" aria-label={`${label} 검색 결과`}>
          {busy && !items.length && <li className="muted">검색 중…</li>}
          {items.map((p, i) => (
            <li
              key={p.id}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === active}
              className={i === active ? 'active' : ''}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(p)}
            >
              <span className="s-name">{p.name}</span>
              {p.address && <span className="s-addr">{p.address}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
