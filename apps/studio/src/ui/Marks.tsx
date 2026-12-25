import type { SwitchPos } from '@openline3d/core';
import { TONES, type Tone } from '@openline3d/session';

/**
 * State as a shape and a colour: full square live, empty square de-energized, half square one
 * side live, barred square backfed, dashed square unknown.
 */
export function ToneMark({ tone, size = 11 }: { tone: Tone; size?: number }) {
  const c = TONES[tone].hex;
  return (
    <svg className="mark" viewBox="0 0 12 12" width={size} height={size} role="img" aria-label={TONES[tone].word}>
      <rect
        x="1"
        y="1"
        width="10"
        height="10"
        fill={tone === 'live' || tone === 'backfeed' ? c : '#fff'}
        stroke={c}
        strokeWidth="2"
        strokeDasharray={tone === 'unknown' ? '3 2' : undefined}
      />
      {tone === 'split' && <path d="M1 1H11L1 11Z" fill={c} />}
      {tone === 'backfeed' && <path d="M6 9.5V3.5M3.3 6 6 3.2 8.7 6" stroke="#14181b" strokeWidth="1.6" fill="none" />}
    </svg>
  );
}

/** Problems: a filled triangle is critical, an empty one a warning. */
export function AlertMark({ level }: { level: 'critical' | 'warning' | 'info' }) {
  if (level === 'info')
    return (
      <svg className="mark" viewBox="0 0 12 12" width="12" height="12" role="img" aria-label="Note">
        <path d="M6 5.4V9.6M6 2.4V3.8" stroke="#5b636a" strokeWidth="1.6" />
      </svg>
    );
  const c = level === 'critical' ? TONES.live.hex : TONES.backfeed.hex;
  return (
    <svg className="mark" viewBox="0 0 12 12" width="12" height="12" role="img" aria-label={level === 'critical' ? 'Critical' : 'Warning'}>
      <path d="M6 1.4 11.2 10.8H.8Z" fill={level === 'critical' ? c : '#fff'} stroke={c} strokeWidth="1.5" />
      <path d="M6 4.6V7.6M6 8.6V9.7" stroke={level === 'critical' ? '#fff' : '#14181b'} strokeWidth="1.3" />
    </svg>
  );
}

/** The position of a device as its own flag shows it: I closed, O open. In ink, because red and green mean power here. */
export function PositionMark({ position }: { position: SwitchPos }) {
  const closed = position === 'closed';
  return (
    <svg className="mark" viewBox="0 0 14 14" width="14" height="14" aria-hidden="true">
      <rect
        x="1"
        y="1"
        width="12"
        height="12"
        rx="1.5"
        fill={closed ? '#14181b' : '#fff'}
        stroke="#14181b"
        strokeWidth="1.5"
        strokeDasharray={position === 'racked-out' ? '2.5 1.8' : undefined}
      />
      {closed ? (
        <path d="M7 4V10" stroke="#fff" strokeWidth="2" />
      ) : position === 'tripped' ? (
        <path d="M4.5 4.5 9.5 9.5M9.5 4.5 4.5 9.5" stroke="#14181b" strokeWidth="1.5" />
      ) : (
        <circle cx="7" cy="7" r="2.8" fill="none" stroke="#14181b" strokeWidth="1.5" />
      )}
    </svg>
  );
}
