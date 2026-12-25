/** One set, one grid (16 px), one stroke. An icon never stands alone: its button has a name. */
const PATHS = {
  down: 'M4 6.5 8 10.5 12 6.5',
  up: 'M4 9.5 8 5.5 12 9.5',
  left: 'M9.5 4 5.5 8 9.5 12',
  right: 'M6.5 4 10.5 8 6.5 12',
  close: 'M4 4 12 12M12 4 4 12',
  menu: 'M2.5 4.5H13.5M2.5 8H13.5M2.5 11.5H13.5',
  search: 'M10.2 10.2 13.5 13.5M11.5 7A4.5 4.5 0 1 1 2.5 7 4.5 4.5 0 0 1 11.5 7Z',
  open: 'M2.5 12.5V3.5H6.5L8 5.5H13.5V12.5Z',
  building: 'M2.5 13.5V6.5L8 2.5 13.5 6.5V13.5ZM6 13.5V9.5H10V13.5',
  export: 'M8 2.5V10M4.5 6 8 2.5 11.5 6M2.5 10.5V13.5H13.5V10.5',
  embed: 'M5.5 4.5 2 8 5.5 11.5M10.5 4.5 14 8 10.5 11.5',
  pause: 'M5.5 3.5V12.5M10.5 3.5V12.5',
  play: 'M5 3.5V12.5L12.5 8Z',
  reset: 'M3.5 3V6.5H7M3.8 6.5A5 5 0 1 1 3 9',
  full: 'M2.5 6V2.5H6M10 2.5H13.5V6M13.5 10V13.5H10M6 13.5H2.5V10',
  split: 'M2.5 3.5H13.5V12.5H2.5ZM7 3.5V12.5',
  view: 'M2.5 4.5H9.5M12 4.5H13.5M2.5 11.5H4M6.5 11.5H13.5M9.5 3V6H12V3ZM4 10V13H6.5V10Z',
  plus: 'M8 3V13M3 8H13',
  check: 'M3 8.5 6.5 12 13 4.5',
  ring: 'M12.5 8A4.5 4.5 0 1 1 3.5 8 4.5 4.5 0 0 1 12.5 8Z',
  trash: 'M3 4.5H13M6 4.5V2.5H10V4.5M4.5 4.5V13.5H11.5V4.5',
  target: 'M8 1.5V4.5M8 11.5V14.5M1.5 8H4.5M11.5 8H14.5M11 8A3 3 0 1 1 5 8 3 3 0 0 1 11 8Z',
} as const;
export type IconName = keyof typeof PATHS;

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <path d={PATHS[name]} fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="miter" />
    </svg>
  );
}
