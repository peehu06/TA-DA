import type { CSSProperties } from "react";
import "../../styles/breathing-orb.css";

export function BreathingOrb({
  expansion,
  animated,
}: {
  expansion: number;
  animated: boolean;
}) {
  return (
    <div className="moon-orb-holder" aria-hidden="true">
      <span className="moon-orb-ring" />
      <span
        className={`moon-orb ${animated ? "is-breathing" : ""}`}
        style={{ "--breath-scale": 0.74 + 0.3 * expansion } as CSSProperties}
      />
    </div>
  );
}
