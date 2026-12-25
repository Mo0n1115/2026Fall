/** Live arrivals say nothing about a trip that starts later than this. */
const LIVE_WITHIN_MS = 10 * 60_000;
const MINUTE = 60_000;

export const isLater = (departAt: number, now: number) => departAt - now > LIVE_WITHIN_MS;

const two = (n: number) => String(n).padStart(2, '0');
/** Epoch ms ↔ the value of <input type="datetime-local">, both in the device's time zone. */
export function toInput(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`;
}
export const fromInput = (value: string): number | null => {
  const t = new Date(value).getTime();
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value) && Number.isFinite(t) ? t : null;
};

/** First suggestion: half an hour from now, on a ten-minute mark. */
export const suggested = (now: number) => Math.ceil((now + 30 * MINUTE) / (10 * MINUTE)) * 10 * MINUTE;

/** "오늘 오후 6:00", "내일 …", or the date. */
export function departureLabel(ms: number, now: number): string {
  const day = (t: number) => new Date(t).setHours(0, 0, 0, 0);
  const days = Math.round((day(ms) - day(now)) / 86_400_000);
  const d = new Date(ms);
  const when = days === 0 ? '오늘' : days === 1 ? '내일' : `${d.getMonth() + 1}월 ${d.getDate()}일(${'일월화수목금토'[d.getDay()]})`;
  return `${when} ${d.toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' })}`;
}
