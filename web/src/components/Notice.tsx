import { useState } from 'react';
import { Icon } from './Icon';

/** Change the id to show a new notice to everyone who closed the last one; null when there is none. */
const NOTICE: { id: string; title: string; text: string } | null = {
  id: 'car-crowding-2026-12',
  title: '실시간 지하철 혼잡도 점검 중',
  text: '서울교통공사의 실시간 혼잡도 제공이 점검으로 멈춰 있어, 지금은 통계 자료로 혼잡도를 보여드려요.',
};
const KEY = 'teum:notice';

const closedId = () => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
};

/** A small window over the map; once closed it stays closed on this device. */
export function Notice() {
  const [open, setOpen] = useState(() => !!NOTICE && closedId() !== NOTICE.id);
  if (!NOTICE || !open) return null;
  const close = () => {
    setOpen(false);
    try {
      localStorage.setItem(KEY, NOTICE!.id);
    } catch {
      /* shown again next time */
    }
  };
  return (
    <aside className="notice" aria-label="공지">
      <Icon name="alert" />
      <p>
        <strong>{NOTICE.title}</strong>
        <small>{NOTICE.text}</small>
      </p>
      <button type="button" className="icon-button" aria-label="공지 닫기" onClick={close}>
        <Icon name="close" />
      </button>
    </aside>
  );
}
