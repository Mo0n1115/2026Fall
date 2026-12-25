import { Icon } from './Icon';
import { useEffect, useState } from 'react';
import { lineName } from '../domain/line';
import { trainChoices } from '../domain/trainChoice';
import type { TrainFix } from '../domain/trainTracking';
import type { ArrivalSnapshot, TransitLeg } from '../domain/types';

/** Ask which train the rider is on. */
export function TrainPicker({ apiBase, leg, arrivals, onPick }: { apiBase: string; leg: TransitLeg; arrivals: ArrivalSnapshot | null | undefined; onPick(trainNo: string): void }) {
  const [positions, setPositions] = useState<TrainFix[]>([]);
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    if (!apiBase) return;
    let live = true;
    fetch(`${apiBase}/position/subway?line=${encodeURIComponent(lineName(leg.line))}`)
      .then((r) => r.json() as Promise<{ trains?: TrainFix[] }>)
      .then((b) => live && setPositions(b.trains ?? []))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [apiBase, leg.line, asked]);
  const choices = trainChoices(leg, arrivals?.source === 'realtime' ? arrivals.vehicles : [], positions, leg.wayCode);
  return (
    <div className="picker">
      <div className="picker-head">
        <p>
          <b>탄 열차를 골라 주세요</b>
          <small className="muted">고르면 현재 역을 표시합니다</small>
        </p>
        <button className="icon-button" aria-label="열차 목록 새로고침" onClick={() => setAsked((n) => n + 1)}>
          <Icon name="refresh" />
        </button>
      </div>
      {choices.map((c) => (
        <button key={c.trainNo} className="ghost" onClick={() => onPick(c.trainNo)}>
          <span>
            {c.terminal ? `${c.terminal.replace(/행$/, '')}행` : '열차'}{c.express && ' 급행'} <small className="muted">{c.trainNo}</small>
            {c.short ? <em> · {leg.to.name} 전에 운행이 끝납니다</em> : c.turnsOff && <em> · {leg.to.name}에 가지 않습니다</em>}
          </span>
          <span className="muted">{c.where}</span>
        </button>
      ))}
      {choices.length === 0 && <p className="muted">지금 고를 수 있는 열차 정보가 없습니다</p>}
    </div>
  );
}
