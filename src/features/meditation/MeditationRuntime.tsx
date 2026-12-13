import { useEffect } from "react";
import { useMeditation } from "./meditation-store";

export function MeditationRuntime() {
  useEffect(() => {
    function refresh() {
      void useMeditation.getState().sync();
    }
    const interval = window.setInterval(() => {
      const { snapshot, failedAt } = useMeditation.getState();
      const deadline = snapshot?.active?.endsAt;
      const now = Date.now();
      if (deadline != null && deadline <= now && now - failedAt > 4000)
        refresh();
    }, 500);
    function onVisible() {
      if (!document.hidden) refresh();
    }
    refresh();
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  return null;
}
