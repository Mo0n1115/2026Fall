/** Line colours as on Korean signage (Seoul capital area). Unlisted lines keep the general colour. */
const COLORS: [RegExp, string][] = [
  [/^인천.*1호선/, '#7ca8d5'],
  [/^인천.*2호선/, '#ed8b00'],
  [/^1호선/, '#0052a4'],
  [/^2호선/, '#00a84d'],
  [/^3호선/, '#ef7c1c'],
  [/^4호선/, '#00a5de'],
  [/^5호선/, '#996cac'],
  [/^6호선/, '#cd7c2f'],
  [/^7호선/, '#747f00'],
  [/^8호선/, '#e6186c'],
  [/^9호선/, '#bdb092'],
  [/경의|중앙/, '#77c4a3'],
  [/수인|분당선$/, '#f5a200'],
  [/신분당/, '#d4003b'],
  [/공항/, '#0090d2'],
  [/경춘/, '#0c8e72'],
  [/경강/, '#003da5'],
  [/서해/, '#81a914'],
  [/우이/, '#b0ce18'],
  [/신림/, '#6789ca'],
  [/김포/, '#a17800'],
  [/에버|용인/, '#509f22'],
  [/의정부/, '#fda600'],
  [/GTX/i, '#9a6292'],
];

// 신분당선 also ends in 분당선, so it is checked first.
export const subwayColor = (line: string): string | undefined =>
  (/신분당/.test(line) ? COLORS.find(([p]) => p.source === '신분당') : COLORS.find(([p]) => p.test(line)))?.[1];
