import { describe, expect, it } from 'vitest';
import { trainChoices } from './trainChoice';
import type { TransitLeg, Vehicle } from './types';

const leg = { mode: 'SUBWAY', line: '2호선', to: { name: '삼성역' }, stopNames: ['강남', '역삼', '선릉', '삼성'] } as unknown as TransitLeg;
const arriving: Vehicle[] = [{ id: '0', arrivalAt: NaN, trainNo: '1', updown: '내선', terminal: '선릉', message: '2분 후' }];
const pos = (trainNo: string, station: string, updown: string) => ({ trainNo, station, updown, status: '1', receivedAt: 0, terminal: '성수' });

describe('trainChoices', () => {
  it('adds trains already on the ride going the same way and flags one ending short', () => {
    const list = trainChoices(leg, arriving, [pos('2', '역삼', '0'), pos('3', '역삼', '1'), pos('4', '삼성', '0'), pos('1', '강남', '0')]);
    expect(list.map((c) => [c.trainNo, c.short])).toEqual([['1', true], ['2', false]]);
  });
  it('lists only arriving trains when the direction is unknown', () => {
    expect(trainChoices(leg, [], [pos('2', '역삼', '0')])).toEqual([]);
  });
});
