import { useState } from 'react';
import { Icon, type IconName } from './Icon';

/** Shown together, in this order, to everyone who has not closed them. A changed id is a new notice; an empty list shows nothing. */
const NOTICES: { id: string; icon: IconName; title: string; text: string[] }[] = [
  {
    id: 'car-crowding-2026-12-b',
    icon: 'alert',
    title: '실시간 지하철 혼잡도 점검 중',
    // 공공데이터포털 15179296의 안내: 2026.12.22.~별도 안내 시까지, 데이터 정확도 향상을 위한 점검 및 개선
    text: [
      '서울교통공사가 데이터 정확도를 높이려고 12월 22일부터 실시간 혼잡도 제공을 멈췄어요. 재개일은 아직 정해지지 않았어요.',
      '그동안 1~8호선 혼잡도와 4호선 칸 추천은 과거 통계로 보여드려서 실제와 다를 수 있어요. 열차 도착 정보는 그대로 실시간이에요.',
    ],
  },
  {
    id: 'car-sharing-2026-12',
    icon: 'train',
    title: '칸 추천 오토밸런싱 (베타)',
    text: ['4호선에서 많은 사람이 보는 경로는 칸별 혼잡도에 따라 덜 붐비는 칸들로 나눠 안내해요.'],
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
    <aside className="notice" aria-labelledby="notice-title">
      <header>
        <h2 id="notice-title">공지사항</h2>
        <button type="button" className="icon-button" aria-label="공지 닫기" onClick={close}>
          <Icon name="close" />
        </button>
      </header>
      <ul>
        {open.map((n) => (
          <li key={n.id}>
            <Icon name={n.icon} />
            <p>
              <strong>{n.title}</strong>
              {n.text.map((t) => (
                <small key={t}>{t}</small>
              ))}
            </p>
          </li>
        ))}
      </ul>
    </aside>
  );
}
