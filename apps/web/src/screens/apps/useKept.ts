import { useState } from "react";

const keyOf = (name: string) => `lazurio.apps.${name}`;

function read(name: string): string {
  try {
    return sessionStorage.getItem(keyOf(name)) ?? "";
  } catch {
    return "";
  }
}

/** What the person is writing, kept for as long as this tab: over the way
 * back, leaving and a reload. Without storage it lasts as the page does.
 * `name` stays the same while the component does. */
export function useKept(name: string) {
  const [text, setText] = useState(() => read(name));
  return [
    text,
    (next: string) => {
      setText(next);
      try {
        if (next === "") sessionStorage.removeItem(keyOf(name));
        else sessionStorage.setItem(keyOf(name), next);
      } catch {
        // Storage is blocked or full.
      }
    },
  ] as const;
}
