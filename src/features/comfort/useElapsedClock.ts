import { useEffect, useState } from "react";

type Clock = { offset: number; started: number | null; shown: number };

export function useElapsedClock(step: number, limit = Infinity) {
  const [clock, setClock] = useState<Clock | null>(null);
  const started = clock?.started ?? null;
  const offset = clock?.offset ?? 0;

  useEffect(() => {
    if (started === null) return;
    const start = started;
    const refresh = () => {
      if (document.hidden) return;
      const elapsed = Math.min(
        limit,
        offset + Math.max(0, performance.now() - start),
      );
      setClock((current) => {
        if (!current || current.started !== start) return current;
        return elapsed >= limit
          ? { offset: elapsed, shown: elapsed, started: null }
          : { ...current, shown: elapsed };
      });
    };
    const changeVisibility = () => {
      if (!document.hidden) return refresh();
      const elapsed = Math.min(
        limit,
        offset + Math.max(0, performance.now() - start),
      );
      setClock((current) =>
        current?.started === start
          ? { offset: elapsed, shown: elapsed, started: null }
          : current,
      );
    };
    const timer = window.setInterval(refresh, step);
    document.addEventListener("visibilitychange", changeVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", changeVisibility);
    };
  }, [started, offset, step, limit]);

  return {
    elapsed: clock?.shown ?? 0,
    active: clock !== null,
    running: started !== null,
    begin: () => setClock({ offset: 0, shown: 0, started: performance.now() }),
    pause: () => {
      if (started === null) return;
      const elapsed = Math.min(
        limit,
        offset + Math.max(0, performance.now() - started),
      );
      setClock({ offset: elapsed, shown: elapsed, started: null });
    },
    resume: () => {
      if (clock && started === null && offset < limit)
        setClock({ ...clock, started: performance.now() });
    },
    finish: () => setClock({ offset: limit, shown: limit, started: null }),
    stop: () => setClock(null),
  };
}
