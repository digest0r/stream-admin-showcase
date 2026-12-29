import { useState } from "react";

/** A yes/no preference kept in this browser's local storage under `key`; `fallback` until the person changes it. */
export function useStoredFlag(key: string, fallback: boolean): [boolean, (value: boolean) => void] {
  const [value, setValue] = useState(() => read(key) ?? fallback);

  function store(next: boolean) {
    setValue(next);

    try {
      localStorage.setItem(key, String(next));
    } catch {
      // Storage can be full or blocked; the choice then lasts only for this page.
    }
  }

  return [value, store];
}

function read(key: string) {
  try {
    const stored = localStorage.getItem(key);
    return stored === null ? null : stored === "true";
  } catch {
    return null;
  }
}
