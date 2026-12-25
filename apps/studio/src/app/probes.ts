/** What checks and scripts may reach from outside. The published page shows it only when it is asked for before the page loads. */
const open = import.meta.env.DEV || (typeof window !== 'undefined' && (window as { __openline3dDebug?: boolean }).__openline3dDebug === true);

export const expose = (parts: Record<string, unknown>): void => void (open && Object.assign(window, parts));
