const PATHS = {
  locate: 'M12 3v3M12 18v3M3 12h3M18 12h3M12 18a6 6 0 1 0 0-12 6 6 0 0 0 0 12zM12 13.200a1.200 1.200 0 1 0 0-2.400 1.200 1.200 0 0 0 0 2.400z',
  swap: 'M8 4v15M4.500 15.500 8 19l3.500-3.500M16 20V5M12.500 8.500 16 5l3.500 3.500',
  close: 'M6.500 6.500l11 11M17.500 6.500l-11 11',
  plus: 'M12 5v14M5 12h14',
  bookmark: 'M7 4h10a1 1 0 0 1 1 1v15l-6-4-6 4V5a1 1 0 0 1 1-1z',
  clock: 'M12 20.500a8.500 8.500 0 1 0 0-17 8.500 8.500 0 0 0 0 17zM12 7.500V12l3 2',
  history: 'M4 12a8 8 0 1 0 2.500-5.800M4 4.500v4h4M12 8v4.200l2.800 1.800',
  pin: 'M12 21s-6-5.700-6-10.500a6 6 0 0 1 12 0C18 15.300 12 21 12 21zM12 12.500a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  walk: 'M13 5.200a1.200 1.200 0 1 0 0-2.400 1.200 1.200 0 0 0 0 2.400zM12.500 8.500 11 14l3 2.500 1 4.500M11 14l-1 3.500L7.500 21M8 12.500l1.500-3 3-1 2 3 2.500 1',
  train: 'M7 4h10a1.500 1.500 0 0 1 1.500 1.500V15a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2V5.500A1.500 1.500 0 0 1 7 4zM5.500 11.500h13M9 14.300h.01M15 14.300h.01M8.500 17 6.500 20.500M15.500 17l2 3.500',
  bus: 'M6 4h12a1.500 1.500 0 0 1 1.500 1.500V17h-15V5.500A1.500 1.500 0 0 1 6 4zM4.500 12h15M7.500 14.600h.01M16.500 14.600h.01M7 17v2.500M17 17v2.500',
  transfer: 'M4.500 9h14M15 5.500 18.500 9 15 12.500M19.500 15.500h-14M9 12l-3.500 3.500L9 19',
  off: 'M12 4v12M7 11.500 12 16.500l5-5M6 20h12',
  flag: 'M6.500 21V4M6.500 5h11l-2.500 3.700 2.500 3.800h-11',
  alert: 'M12 4 3 19.500h18zM12 10v4.500M12 17.200v.01',
  light: 'M9 3h6a1.500 1.500 0 0 1 1.500 1.500v15A1.500 1.500 0 0 1 15 21H9a1.500 1.500 0 0 1-1.500-1.500v-15A1.500 1.500 0 0 1 9 3zM12 10a1.700 1.700 0 1 0 0-3.400 1.700 1.700 0 0 0 0 3.400zM12 17.400a1.700 1.700 0 1 0 0-3.400 1.700 1.700 0 0 0 0 3.400z',
  external: 'M9 5.500h9.500V15M18 6 6 18',
  chevron: 'M9.500 6l6 6-6 6',
  seat: 'M7 4v9.500h8.500a1.500 1.500 0 0 1 1.500 1.500v5M7 13.500V20M7 17h10',
  door: 'M5 4h14v16H5zM12 4v16M9.500 12h.01M14.500 12h.01',
  bell: 'M6.500 16.500V11a5.500 5.500 0 0 1 11 0v5.500l1.500 1.500H5zM10 20.500h4M12 5.500V4',
  notice: 'M4 10h4l8-4.500v13L8 14H4zM8 14l1.200 5h2.500l-1.200-3.800M19 9.500a4 4 0 0 1 0 5',
  refresh: 'M19.500 12a7.500 7.500 0 1 1-2.300-5.400M19.500 4v4h-4',
} as const;
export type IconName = keyof typeof PATHS;

/** One set of line icons, sized with the text beside it. Decoration only: the words carry the meaning. */
export function Icon({ name, size = 20, filled }: { name: IconName; size?: number; filled?: boolean }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      <path d={PATHS[name]} fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={size < 16 ? 2.4 : 1.8} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
