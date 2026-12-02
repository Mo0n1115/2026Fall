// Convert 서울교통공사_지하철혼잡도정보 (CSV, CP949) into a compact JSON used by the app.
//   node scripts/build-congestion.mjs data-src/seoulmetro-congestion-20260930.csv public/data/subway-congestion.json
import { readFileSync, writeFileSync } from 'node:fs';

const [input, output] = process.argv.slice(2);
const text = new TextDecoder('euc-kr').decode(readFileSync(input));
const [header, ...rows] = text.trim().split(/\r?\n/).map((l) => l.split(','));
const slots = header.slice(5); // "5시30분" … "00시30분"
const DAYS = ['평일', '토요일', '일요일'];

const stations = {}; // "2호선|강남" → station number (lowest regular number wins)
const values = {}; // "2호선|강남|내선" → [weekday…, saturday…, sunday…] (integers, %)
for (const r of rows) {
  const [day, line, no, name, dir, ...v] = r;
  const d = DAYS.indexOf(day);
  if (d < 0 || v.length !== slots.length) throw new Error(`unexpected row: ${r.slice(0, 5)}`);
  const n = Number(no);
  const sk = `${line}|${name}`;
  // Branch/duplicate entries use 9xxx numbers; keep the regular number for ordering.
  if (!(sk in stations) || (stations[sk] >= 9000 && n < 9000)) stations[sk] = n;
  const vk = `${line}|${name}|${dir}`;
  const regular = n < 9000;
  if (values[vk] && !regular) continue; // prefer the regular station's numbers
  const arr = values[vk] ?? new Array(DAYS.length * slots.length).fill(null);
  v.forEach((x, i) => (arr[d * slots.length + i] = Math.round(Number(x))));
  values[vk] = arr;
}
writeFileSync(
  output,
  JSON.stringify({
    source: '서울교통공사_지하철혼잡도정보',
    basis: '2026-09-30 공개 파일, 30분 단위, 정원 대비 %',
    days: DAYS,
    slots,
    stations,
    values,
  }),
);
console.log(`${Object.keys(stations).length} stations, ${Object.keys(values).length} station-directions → ${output}`);
