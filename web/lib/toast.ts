/**
 * Short pop-ups after an action. A redirect says what finished with `?done=<key>`;
 * only the keys below show anything, so a link can't make the app say arbitrary text.
 */
export const DONE = {
  tailored: 'Tailored résumé ready. Check the flagged lines before you use it.',
  letter: 'Cover letter ready.',
  saved: 'Job saved and fit checked.',
} as const;

export type DoneKey = keyof typeof DONE;

export const doneMessage = (key: string | null): string | null =>
  key && Object.hasOwn(DONE, key) ? DONE[key as DoneKey] : null;

/** Adds `done=<key>` to an in-app path, keeping its query. */
export const withDone = (path: string, key: DoneKey): string => `${path}${path.includes('?') ? '&' : '?'}done=${key}`;

export type Toast = { text: string; href?: string };
export const TOAST_EVENT = 'jsk:toast';

/** Shows a toast from client code. */
export function toast(t: Toast) {
  window.dispatchEvent(new CustomEvent<Toast>(TOAST_EVENT, { detail: t }));
}
