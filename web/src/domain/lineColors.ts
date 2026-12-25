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

const light = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** Black on the pale lines (4, 9, 경의중앙 …), white on the others: white wherever it reaches 4.5:1. */
export const inkOn = (hex: string | undefined): string | undefined => (hex ? (1.05 / (light(hex) + 0.05) >= 4.5 ? '#fff' : '#111') : undefined);
