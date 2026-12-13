import { useEffect, useState } from "react";
import { DataError } from "../components/State";
import { Sticker } from "../components/Sticker";
import { BreathingSanctuary } from "../features/comfort/BreathingSanctuary";
import {
  CornerAmbience,
  LittleStarPreferences,
} from "../features/comfort/ComfortPreferences";
import {
  ComfortShelf,
  PrivateJournal,
} from "../features/comfort/ComfortRecords";
import { GroundingActivities } from "../features/comfort/GroundingActivities";
import { ReleaseThought } from "../features/comfort/ReleaseThought";
import { SkyArt } from "../features/comfort/LittleSky";
import { useComfort } from "../features/comfort/comfort-store";
import { useUniverse } from "../stores/universe";
import "../styles/little-star.css";
import "../styles/sanctuary.css";

const sections = [
  { id: "release", label: "Release a thought", art: "smiling-star" },
  { id: "breathing", label: "Breathing", art: "lullaby-cloud" },
  { id: "grounding", label: "Grounding", art: "daisy" },
  { id: "journal", label: "Journal", art: "ruled-notebook" },
  { id: "shelf", label: "Comfort shelf", art: "open-book" },
  { id: "preferences", label: "Preferences", art: "moon-key" },
] as const;
type Section = (typeof sections)[number]["id"];
const query = "(prefers-reduced-motion: reduce)";

export function LittleStar() {
  const { snapshot, error, sync, clearError } = useComfort();
  const [section, setSection] = useState<Section>("release");
  const appReduce = useUniverse(
    (state) => state.preferences?.reducedMotion ?? false,
  );
  const [systemReduce, setSystemReduce] = useState(
    () => window.matchMedia?.(query).matches ?? false,
  );
  useEffect(() => {
    const media = window.matchMedia?.(query);
    if (!media) return;
    const change = (event: MediaQueryListEvent) =>
      setSystemReduce(event.matches);
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, []);
  useEffect(() => {
    if (!useComfort.getState().snapshot) void sync();
  }, [sync]);

  const prefs = snapshot?.preferences;
  const motion = Boolean(
    prefs &&
    !appReduce &&
    !systemReduce &&
    !prefs.reducedMotion &&
    prefs.animation !== "still",
  );
  return (
    <div
      className="little-page"
      data-little-scene={prefs?.scene ?? "moonlit"}
      data-little-motion={motion ? prefs?.animation : "still"}
    >
      <header className="surface page-heading little-page-heading little-entrance">
        <SkyArt />
        <div>
          <h1>Little Star</h1>
          <p>
            A quiet corner to pause, reflect, or spend a moment with the stars.
          </p>
        </div>
        {prefs && (
          <CornerAmbience ambience={prefs.ambience} volume={prefs.volume} />
        )}
      </header>
      {error && (
        <DataError
          error={error}
          retry={!snapshot ? () => void sync() : undefined}
        />
      )}
      {!snapshot && !error && (
        <p className="surface loading" role="status">
          Opening Little Star…
        </p>
      )}
      {snapshot && prefs && (
        <>
          <div
            className="little-section-picker"
            role="group"
            aria-label="Little Star sections"
          >
            {sections.map(({ id, label, art }) => (
              <button
                type="button"
                className="button secondary"
                key={id}
                aria-pressed={section === id}
                onClick={() => {
                  if (section !== id) {
                    clearError();
                    setSection(id);
                  }
                }}
              >
                <Sticker name={art} size={25} />
                {label}
              </button>
            ))}
          </div>
          {section === "release" && (
            <ReleaseThought preferences={prefs} motion={motion} />
          )}
          {section === "breathing" && (
            <BreathingSanctuary preferences={prefs} motion={motion} />
          )}
          {section === "grounding" && <GroundingActivities />}
          {section === "journal" && (
            <PrivateJournal
              journal={snapshot.journal}
              retain={prefs.retainJournal}
              previews={prefs.journalPreviews}
            />
          )}
          {section === "shelf" && <ComfortShelf shelf={snapshot.shelf} />}
          {section === "preferences" && (
            <LittleStarPreferences preferences={prefs} />
          )}
          <details className="surface little-card little-support">
            <summary>When you’d like more support</summary>
            <p className="muted">
              If you would like someone to talk with, you can reach out to a
              person you trust or a qualified professional.
            </p>
          </details>
        </>
      )}
    </div>
  );
}
