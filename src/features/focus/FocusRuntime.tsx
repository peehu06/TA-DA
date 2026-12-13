import { useEffect } from "react";
import { unlockFocusAudio } from "./focus-audio";
import { useFocus } from "./focus-store";
import { weekBoundaries } from "./focus-time";

export function FocusRuntime() {
  const sound = useFocus((state) => state.snapshot?.timer.soundEnabled);
  useEffect(() => {
    const check = (force = false) => {
      const { snapshot, days, sync, failedAt } = useFocus.getState();
      if (force) {
        void sync();
        return;
      }
      if (!snapshot || Date.now() - failedAt < 4000) return;
      const deadline = snapshot.timer.endsAt;
      if (
        (deadline !== null && deadline <= Date.now()) ||
        weekBoundaries().some((day, index) => day !== days[index])
      ) {
        void sync();
      }
    };
    const onFocus = () => check(true);
    const onVisible = () => {
      if (!document.hidden) check(true);
    };
    check(true);
    const interval = window.setInterval(check, 500);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  useEffect(() => {
    if (!sound) return;
    const unlock = () => {
      void unlockFocusAudio();
    };
    document.addEventListener("pointerdown", unlock, { once: true });
    document.addEventListener("keydown", unlock, { once: true });
    return () => {
      document.removeEventListener("pointerdown", unlock);
      document.removeEventListener("keydown", unlock);
    };
  }, [sound]);
  return null;
}
