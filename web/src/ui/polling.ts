/** Re-rendering on a clock and polling the Worker while the tab is visible. */
import { useCallback, useEffect, useRef, useState } from "react";

/** The current time, re-rendered every `everyMs`. */
export function useNow(everyMs = 1000): number {
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(timer);
  }, [everyMs]);

  return now;
}

/**
 * Runs `load` now, then `everyMs` after each load while the tab is visible, and again when the tab becomes visible.
 * `everyMs` may change between renders; the next wait uses the new value. Returns a function to reload on demand.
 */
export function usePoll(load: () => Promise<unknown>, everyMs: number): () => Promise<unknown> {
  const latest = useRef(load);
  latest.current = load;
  const delay = useRef(everyMs);
  delay.current = everyMs;
  const reschedule = useRef(() => {});
  const scheduledWith = useRef(everyMs);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;

    const schedule = () => {
      clearTimeout(timer);
      if (stopped) return;

      scheduledWith.current = delay.current;

      timer = setTimeout(async () => {
        if (document.visibilityState === "visible") await latest.current().catch(() => undefined);
        schedule();
      }, delay.current);
    };

    const onVisible = () => {
      if (document.visibilityState === "visible") void latest.current().catch(() => undefined);
    };

    reschedule.current = schedule;
    void latest.current().catch(() => undefined);
    schedule();
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  // A shorter interval takes effect now, not after the wait already scheduled with the old one.
  useEffect(() => {
    if (everyMs < scheduledWith.current) reschedule.current();
  }, [everyMs]);

  return useCallback(() => latest.current(), []);
}
