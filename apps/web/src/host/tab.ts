// What a screen keeps in its tab. The frame ends with every way to another
// part of Chat; this stays until the tab is closed.

/** What the tab keeps under this key; null where it keeps nothing. */
export function kept(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Keeps it for the next visit, null nothing. */
export function keep(key: string, value: string | null) {
  try {
    if (value === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, value);
  } catch {
    // The browser keeps nothing for this page.
  }
}
