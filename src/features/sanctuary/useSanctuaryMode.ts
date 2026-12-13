import { useEffect, useRef } from "react";
import { useSearchParams } from "react-router";

export function useSanctuaryMode() {
  const [params, setParams] = useSearchParams();
  const active = params.get("immersive") === "1";
  const ownFullscreen = useRef(false);
  const fullscreenRequest = useRef(0);
  const trigger = useRef<HTMLButtonElement>(null);

  function exit() {
    fullscreenRequest.current++;
    const next = new URLSearchParams(params);
    next.delete("immersive");
    setParams(next, { replace: true });
    if (ownFullscreen.current && document.fullscreenElement)
      void document.exitFullscreen().catch(() => {});
    ownFullscreen.current = false;
    requestAnimationFrame(() => trigger.current?.focus());
  }

  useEffect(() => {
    if (!active) return;
    document.querySelector<HTMLElement>("[data-sanctuary-exit]")?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      exit();
    };
    const onChange = () => {
      if (ownFullscreen.current && !document.fullscreenElement) exit();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("fullscreenchange", onChange);
    return () => {
      fullscreenRequest.current++;
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("fullscreenchange", onChange);
      if (ownFullscreen.current && document.fullscreenElement)
        void document.exitFullscreen().catch(() => {});
      ownFullscreen.current = false;
    };
  }, [active, params, setParams]);

  return {
    active,
    trigger,
    exit,
    enter() {
      const next = new URLSearchParams(params);
      next.set("immersive", "1");
      setParams(next, { replace: true });
      if (
        document.documentElement.requestFullscreen &&
        !document.fullscreenElement
      ) {
        const request = ++fullscreenRequest.current;
        ownFullscreen.current = true;
        void document.documentElement.requestFullscreen().then(
          () => {
            if (
              request !== fullscreenRequest.current &&
              !ownFullscreen.current &&
              document.fullscreenElement === document.documentElement
            )
              void document.exitFullscreen().catch(() => {});
          },
          () => {
            if (request === fullscreenRequest.current)
              ownFullscreen.current = false;
          },
        );
      }
    },
  };
}
