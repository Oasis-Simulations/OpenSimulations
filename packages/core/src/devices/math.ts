/** Millisecond precision keeps decimal tick boundaries stable for countdowns. */
export const r3 = (value: number): number => Math.round(value * 1000) / 1000;
