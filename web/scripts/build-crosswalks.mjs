// Keep only the crosswalks with a pedestrian light from 서울시 자치구 횡단보도 정보 (CSV, CP949), as [lat, lng].
//   node scripts/build-crosswalks.mjs <서울시_자치구_횡단보도_정보.csv> public/data/seoul-crosswalks.json
import { readFileSync, writeFileSync } from 'node:fs';

const [input, output] = process.argv.slice(2);
const [header, ...rows] = new TextDecoder('euc-kr').decode(readFileSync(input)).trim().split(/\r?\n/).map((l) => l.split(','));
const col = (name) => {
  const i = header.indexOf(name);
  if (i < 0) throw new Error(`missing column ${name}`);
  return i;
};
const [lat, lng, light, date] = ['위도', '경도', '보행등유무', '데이터기준일자'].map(col);
const points = rows
  .filter((r) => r.length === header.length && r[light] === 'Y')
  .map((r) => [Math.round(r[lat] * 1e5) / 1e5, Math.round(r[lng] * 1e5) / 1e5])
  .filter(([a, b]) => a > 37 && a < 38 && b > 126 && b < 128);
writeFileSync(output, JSON.stringify({ source: '서울특별시 자치구 횡단보도 정보', date: rows[0][date], points }));
console.log(`${points.length} crosswalks with a light`);
