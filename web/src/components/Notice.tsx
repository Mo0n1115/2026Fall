import { useState } from 'react';
import { Icon, type IconName } from './Icon';

/** Shown together, newest first, to everyone who has not closed them. A changed id is a new notice; an empty list shows nothing. */
const NOTICES: { id: string; icon: IconName; title: string; text: string }[] = [
  {
    id: 'car-sharing-2026-12',
    icon: 'train',
    title: '칸 추천 오토밸런싱 (베타)',
    text: '4호선에서 많은 사람이 보는 경로는 칸별 혼잡도에 따라 덜 붐비는 칸들로 나눠 안내해요.',
  },
  {
    id: 'car-crowding-2026-12',
    icon: 'alert',
    title: '실시간 혼잡도 점검 중',
    text: '지하철 혼잡도는 점검이 끝날 때까지 통계 자료로 보여드려요.',
  },
];
const KEY = 'teum:notice';

const closedIds = () => {
  try {
    return (localStorage.getItem(KEY) ?? '').split(',');
  } catch {
    return [];
  }
};

/** A small window over the map; once closed, its notices stay closed on this device. */
export function Notice() {
  const [open, setOpen] = useState(() => {
    const closed = closedIds();
    return NOTICES.filter((n) => !closed.includes(n.id));
  });
  if (!open.length) return null;
  const close = () => {
    setOpen([]);
    try {
      localStorage.setItem(KEY, NOTICES.map((n) => n.id).join(','));
    } catch {
      /* shown again next time */
    }
  };
  return (
    <aside className="notice" aria-label="공지">
      <ul>
        {open.map((n) => (
          <li key={n.id}>
            <Icon name={n.icon} />
            <p>
              <strong>{n.title}</strong>
              <small>{n.text}</small>
            </p>
          </li>
        ))}
      </ul>
      <button type="button" className="icon-button" aria-label="공지 닫기" onClick={close}>
        <Icon name="close" />
      </button>
    </aside>
  );
}
