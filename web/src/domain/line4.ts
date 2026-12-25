/** Stations between which the cars of line 4 are measured (진접~사당), as `stationKey` writes them (서울역 is 서울). */
export const LINE4_MEASURED = '진접 오남 별내별가람 당고개 상계 노원 창동 쌍문 수유 미아 미아사거리 길음 성신여대입구 한성대입구 혜화 동대문 동대문역사문화공원 충무로 명동 회현 서울 숙대입구 삼각지 신용산 이촌 동작 총신대입구 사당'.split(' ');
/** Boarding times are pooled in steps of this length. */
export const SLOT_MS = 10 * 60_000;
