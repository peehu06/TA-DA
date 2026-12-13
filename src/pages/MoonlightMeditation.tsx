import { connectedDaily } from "../features/workspace/daily-life";
import { SessionConnection } from "../features/workspace/SessionConnection";
import { useEffect, useState } from "react";
import { Maximize2, Minimize2 } from "lucide-react";
import { webWorkspace } from "../services/web-workspace";
import { DataError } from "../components/State";
import { BreathingGuide } from "../features/meditation/BreathingGuide";
import { MeditationAudio } from "../features/meditation/MeditationAudio";
import { MeditationHistory } from "../features/meditation/MeditationHistory";
import {
  DailyMeditationReminder,
  MeditationSettings,
} from "../features/meditation/MeditationSettings";
import { MeditationTimer } from "../features/meditation/MeditationTimer";
import { useMeditation } from "../features/meditation/meditation-store";
import { useUniverse } from "../stores/universe";
import {
  initialStudio,
  type MeditationScene,
} from "../features/settings/studio";
import { useSanctuaryMode } from "../features/sanctuary/useSanctuaryMode";
import { message } from "../services/storage";
import "../styles/meditation.css";
import "../styles/sanctuary.css";

const motionQuery = "(prefers-reduced-motion: reduce)";

export function MoonlightMeditation({ today }: { today: Date }) {
  const { snapshot, completedId, error, sync } = useMeditation();
  const reduced = useUniverse((state) => state.preferences?.reducedMotion);
  const scene = useUniverse(
    (state) => state.preferences?.studio?.meditationScene ?? "lake",
  );
  const appearanceReady = useUniverse((state) => state.preferences !== null);
  const fullscreen = useSanctuaryMode();
  const [showGuide, setShowGuide] = useState(true);
  const [sceneError, setSceneError] = useState("");
  const [savingScene, setSavingScene] = useState(false);
  const [systemReduced, setSystemReduced] = useState(
    () => window.matchMedia?.(motionQuery).matches ?? false,
  );
  useEffect(() => {
    const query = window.matchMedia?.(motionQuery);
    if (!query) return;
    const update = (event: MediaQueryListEvent) =>
      setSystemReduced(event.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    void sync();
  }, [sync]);

  if (!snapshot)
    return (
      <>
        <header className="page-heading">
          <div>
            <h1>Moonlight Meditation</h1>
            <p>Take a quiet moment at your own pace.</p>
          </div>
        </header>
        {error ? (
          <DataError error={error} retry={() => void sync()} />
        ) : (
          <p className="surface loading" role="status">
            Opening Moonlight Meditation…
          </p>
        )}
      </>
    );

  const { preferences } = snapshot;
  const motion = preferences.animate && !reduced && !systemReduced;
  async function saveScene(meditationScene: MeditationScene) {
    const { preferences, setPreferences } = useUniverse.getState();
    if (!preferences) return;
    setSceneError("");
    setSavingScene(true);
    try {
      await setPreferences({
        ...preferences,
        studio: {
          ...(preferences.studio ?? initialStudio(preferences.theme)),
          meditationScene,
        },
      });
    } catch (error) {
      setSceneError(message(error));
    } finally {
      setSavingScene(false);
    }
  }
  return (
    <div
      className="moon-page sanctuary-moon"
      data-moon-motion={motion && !fullscreen.active ? "full" : "reduced"}
    >
      {error && <DataError error={error} retry={() => void sync()} />}
      {sceneError && <DataError error={sceneError} />}
      <div className="sanctuary-actions moon-scene-controls">
        {fullscreen.active ? (
          <>
            <button
              type="button"
              className="button secondary"
              data-sanctuary-exit
              onClick={fullscreen.exit}
            >
              <Minimize2 size={17} /> Exit full screen
            </button>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={showGuide}
                onChange={(event) => setShowGuide(event.target.checked)}
              />{" "}
              Show breathing guide
            </label>
          </>
        ) : (
          <>
            <label>
              Scenery
              <select
                value={scene}
                disabled={!appearanceReady || savingScene}
                onChange={(event) =>
                  void saveScene(event.target.value as MeditationScene)
                }
              >
                <option value="lake">Moonlit Lake</option>
                <option value="cloudscape">Lavender Cloudscape</option>
                <option value="forest">Enchanted Night Forest</option>
              </select>
            </label>
            <button
              ref={fullscreen.trigger}
              type="button"
              className="button secondary"
              onClick={fullscreen.enter}
            >
              <Maximize2 size={17} /> Full-screen meditation
            </button>
          </>
        )}
      </div>
      {connectedDaily() && (
        <SessionConnection
          status={snapshot}
          busy={useMeditation.getState().busy}
          act={(type) => void sync({ type })}
        />
      )}
      <MeditationTimer
        snapshot={snapshot}
        completedId={completedId}
        motion={motion && !fullscreen.active}
        scene={scene}
      />
      <div className="moon-grid">
        {(!fullscreen.active || showGuide) && (
          <BreathingGuide preferences={preferences} motion={motion} />
        )}
        <MeditationAudio
          initialTracks={snapshot.tracks}
          initialMuted={snapshot.muted}
        />
      </div>
      {!fullscreen.active && (
        <>
          {!snapshot.historyUnavailable && (
            <MeditationHistory
              sessions={snapshot.sessions}
              completedId={completedId}
              today={today}
            />
          )}
          <div className="moon-grid">
            {!connectedDaily() && (
              <DailyMeditationReminder reminder={snapshot.reminder} />
            )}
            <MeditationSettings preferences={preferences} />
          </div>
          <p className="moon-footer muted">
            {connectedDaily() ? (
              "Only ordinary completion metadata is shared. Moods and private reflections are unavailable in Connected Workspace. Audio and breathing stay local."
            ) : (
              <>
                An optional relaxation activity. Mood check-ins and meditation
                history are stored{" "}
                {webWorkspace
                  ? "on your shared workspace server."
                  : "on this device."}
              </>
            )}
          </p>
        </>
      )}
    </div>
  );
}
