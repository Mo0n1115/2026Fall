import type { RideAlert } from '../hooks/useRideAlert';
import { useState } from 'react';
import { Icon } from './Icon';

const FOLDED = 'teum:alert-folded';
const wasFolded = () => {
  try {
    return localStorage.getItem(FOLDED) === '1';
  } catch {
    return false;
  }
};

const HINTS = {
  /** Before guidance. */
  start: '안내를 시작하면 타고, 내리고, 걷고, 도착할 때 알려 드립니다. 화면을 켜 두면 더 정확합니다.',
  /** Near the stop, with no vehicle to follow yet. */
  wait: '실시간 도착 정보가 있으면 탈 차량이 가까울 때 알려 드립니다',
  /** On the way to a stop. */
  walk: '정류장이나 역 근처에 가면 승차 알림을 예약합니다',
  /** On the way to the destination. */
  arrive: '도착할 때쯤 알려 드립니다',
  board: '한 정거장 전에 알림',
  /** On a vehicle that is not known. */
  pick: '예상 시간으로 하차를 알려 드립니다. 더 정확히 받으려면 탄 열차를 골라 주세요.',
  /** On a bus that is not known: with the screen on by the phone's own position, otherwise by the time. The rider is asked only once looking for it has not helped. */
  pickBus: '탄 버스를 골라 주세요. 고르면 화면을 꺼도 한두 정거장 전에 알려 드립니다. 고르지 않으면 화면을 끈 동안에는 예상 시간으로 알려 드립니다.',
  findBus: '탄 버스를 찾고 있습니다. 1~2분 정도 화면을 켜 두세요.',
  gps: '화면을 켜 두면 정류장에 맞춰 알려 드립니다. 화면을 끄면 위치를 받을 수 없어 예상 시간으로 알려 드립니다.',
  noGps: '예상 시간으로 하차를 알려 드립니다. 위치를 켜면 더 정확합니다.',
  /** The bus was found by position: the phone can be put away now. */
  found: '탄 버스를 확인했습니다. 화면을 꺼도 한두 정거장 전에 알려 드립니다.',
  alight: '내리기 한 정거장 전과 내려서 걸을 때 알림',
  /** The server tells a bus's stops less finely than a train's stations. */
  alightBus: '내리기 한두 정거장 전과 내려서 걸을 때 알림',
  none: '예상 시간으로 하차를 알려 드립니다. 안내 방송도 확인해 주세요.',
};

interface Props {
  alert: RideAlert | null;
  hint?: keyof typeof HINTS;
  /** The vehicle awaited, in words. */
  what?: string | null;
}

const openOutside = () => {
  const here = location.origin;
  if (/KAKAOTALK/i.test(navigator.userAgent)) location.href = `kakaotalk://web/openExternal?url=${encodeURIComponent(here)}`;
  else if (/Android/.test(navigator.userAgent)) location.href = `intent://${location.host}/#Intent;scheme=https;end`;
};
const canOpen = () => /KAKAOTALK|Android/i.test(navigator.userAgent);

export function RideAlertRow({ alert, hint = 'start', what }: Props) {
  const [folded, setFolded] = useState(wasFolded);
  if (!alert) return null;
  const { support, on } = alert;
  if (support === 'none') return null;

  if (support === 'add-to-home')
    return (
      <details className="ride-alert">
        <summary>
          <Icon name="bell" /> <span>아이폰과 아이패드에서 길 안내 알림 받는 방법</span>
          <Icon name="chevron" size={16} />
        </summary>
        <ol>
          <li>Safari에서 공유 버튼을 누르고 ‘홈 화면에 추가’를 선택하세요.</li>
          <li>홈 화면의 틈을 열고 경로를 다시 찾으세요.</li>
          <li>길 안내 알림의 ‘알림 받기’를 누르고 알림을 허용해 주세요.</li>
        </ol>
        <p className="fine">iOS 16.4 이상에서 쓸 수 있습니다. 로그인은 홈 화면의 틈에서 한 번 더 해 주세요.</p>
      </details>
    );

  const words =
    support === 'in-app'
      ? '이 앱 안에서는 알림을 받을 수 없습니다. Safari나 Chrome에서 열어 주세요.'
      : support === 'old-ios'
        ? '길 안내 알림은 iOS 16.4 이상에서 받을 수 있습니다'
        : support === 'denied'
          ? '알림이 차단되어 있습니다. 기기나 브라우저 설정에서 틈의 알림을 허용해 주세요.'
          : (alert.problem ??
            (!on
              ? '승차, 하차, 걷기, 도착을 알려 드립니다. 화면을 켜 두면 더 정확합니다.'
              : hint === 'board' && alert.following
                ? `${what} · ${HINTS.board}`
                : (hint === 'board' || hint === 'alight' || hint === 'alightBus' || hint === 'found' || hint === 'arrive') && !alert.following
                  ? '알림을 예약하는 중…'
                  : HINTS[hint]));

  // What went wrong is never folded away.
  const canFold = on && support === 'ready' && !alert.problem;
  const fold = () => {
    setFolded(!folded);
    try {
      localStorage.setItem(FOLDED, folded ? '0' : '1');
    } catch {
      /* kept for this page only */
    }
  };

  return (
    <div className={`ride-alert ${on && alert.following ? 'following' : ''}`}>
      <Icon name="bell" filled={on} />
      <p role="status">
        {canFold ? (
          <button type="button" className="fold" aria-expanded={!folded} aria-label={folded ? '알림 설명 펼치기' : '알림 설명 접기'} onClick={fold}>
            <b>길 안내 알림 켜짐</b> <Icon name="chevron" size={14} />
          </button>
        ) : (
          <b>{on ? '길 안내 알림 켜짐' : '길 안내 알림'}</b>
        )}
        {!(canFold && folded) && <small>{words}</small>}
      </p>
      {support === 'ready' && (
        <button type="button" className={`${on ? 'ghost' : 'primary'} small`} disabled={alert.busy} onClick={on ? alert.turnOff : alert.turnOn}>
          {on ? '끄기' : alert.busy ? '켜는 중…' : '알림 받기'}
        </button>
      )}
      {support === 'in-app' && canOpen() && (
        <button type="button" className="ghost small" onClick={openOutside}>
          밖에서 열기
        </button>
      )}
    </div>
  );
}
