import { useRef } from "react";
import { createPortal } from "react-dom";
import type { CursorPreferences } from "../settings/studio";
import { useCursorParticles } from "./useCursorParticles";
import "../../styles/stardust.css";

export function StardustCursor({
  preferences,
  disabled = false,
  preview = false,
  focusPage = false,
  checkExercise = false,
}: {
  preferences: CursorPreferences;
  disabled?: boolean;
  preview?: boolean;
  focusPage?: boolean;
  checkExercise?: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useCursorParticles(
    canvas,
    preferences,
    disabled,
    preview,
    focusPage,
    checkExercise,
  );
  if (disabled || preferences.preset === "off") return null;
  const layer = (
    <canvas
      ref={canvas}
      className={
        preview
          ? "stardust-canvas stardust-local"
          : "stardust-canvas stardust-global"
      }
      aria-hidden="true"
    />
  );
  return preview ? layer : createPortal(layer, document.body);
}
