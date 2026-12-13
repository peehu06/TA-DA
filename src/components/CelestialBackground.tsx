import { useEffect } from "react";
import { useUniverse } from "../stores/universe";
import { Sticker } from "./Sticker";

export function CelestialBackground({ quiet }: { quiet: boolean }) {
  const effects = useUniverse((state) => state.preferences?.studio?.effects);
  useEffect(() => {
    const root = document.documentElement;
    const update = () =>
      root.toggleAttribute("data-ambient-paused", document.hidden);
    update();
    document.addEventListener("visibilitychange", update);
    return () => {
      document.removeEventListener("visibilitychange", update);
      root.removeAttribute("data-ambient-paused");
    };
  }, []);
  return (
    <div
      className="starfield"
      data-quiet-sky={quiet || undefined}
      aria-hidden="true"
    >
      <svg
        className="sky-constellation"
        viewBox="0 0 305 175"
        fill="none"
        aria-hidden="true"
      >
        <path d="m9 112 58 24 50-54 51 10 70-64 58 23m-128 41 47 68" />
        <g>
          <circle cx="9" cy="112" r="2" />
          <circle cx="67" cy="136" r="3.5" />
          <circle cx="117" cy="82" r="2.5" />
          <circle cx="168" cy="92" r="4" />
          <circle cx="238" cy="28" r="3" />
          <circle cx="296" cy="51" r="2" />
          <circle cx="215" cy="160" r="2" />
        </g>
      </svg>
      {effects?.intensity === "enhanced" && !quiet && (
        <>
          <span className="sky-cloud sky-cloud-dawn" />
          <span className="sky-cloud sky-cloud-dusk" />
          {effects.stickers && (
            <Sticker name="twin-stars" className="sky-sticker" size={36} />
          )}
        </>
      )}
      {effects?.shooting && !quiet && <span className="shooting-star" />}
    </div>
  );
}
