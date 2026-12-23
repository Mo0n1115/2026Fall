// Crosswalks with a pedestrian light (and unlit ones next to them) from 서울시 자치구 횡단보도 정보 (CSV, CP949), as [lat, lng].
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
const all = rows
  .filter((r) => r.length === header.length)
  .map((r) => ({ lit: r[light] === 'Y', p: [Math.round(r[lat] * 1e5) / 1e5, Math.round(r[lng] * 1e5) / 1e5] }))
  .filter(({ p: [a, b] }) => a > 37 && a < 38 && b > 126 && b < 128);
const points = all.filter((c) => c.lit).map((c) => c.p);
// Crosswalks without a light, only where a lit one is close enough (~40 m) to be mistaken for it.
const unlit = all.filter((c) => !c.lit && points.some(([a, b]) => Math.abs(a - c.p[0]) < 0.00036 && Math.abs(b - c.p[1]) < 0.00045)).map((c) => c.p);
writeFileSync(output, JSON.stringify({ source: '서울특별시 자치구 횡단보도 정보', date: rows[0][date], points, unlit }));
console.log(`${points.length} crosswalks with a light, ${unlit.length} without one nearby`);
