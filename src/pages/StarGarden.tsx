import { connectedDaily } from "../features/workspace/daily-life";
import { SessionConnection } from "../features/workspace/SessionConnection";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Maximize2, Minimize2, Settings2 } from "lucide-react";
import { DataError } from "../components/State";
import { ActivitySummary } from "../features/activity/ActivitySummary";
import { Constellation } from "../features/focus/Constellation";
import { FocusControls } from "../features/focus/FocusControls";
import { FocusActivity, FocusHistory } from "../features/focus/FocusStats";
import { useFocus } from "../features/focus/focus-store";
import { useUniverse } from "../stores/universe";
import { CompactFocusControl } from "../features/settings/DesktopBehavior";
import { GardenSettings } from "../features/focus/GardenSettings";
import { gardenDefaults, initialStudio } from "../features/settings/studio";
import { useSanctuaryMode } from "../features/sanctuary/useSanctuaryMode";
import "../styles/focus.css";
import "../styles/sanctuary.css";

export function StarGarden() {
  const [searchParams] = useSearchParams();
  const { snapshot, days, notice, busy, error, sync } = useFocus();
  const tasks = useUniverse((state) => state.tasks);
  const preferences = useUniverse((state) => state.preferences);
  const [customizing, setCustomizing] = useState(false);
  const fullscreen = useSanctuaryMode();
  const storedGarden = preferences?.studio?.garden ?? gardenDefaults;
  const effects = preferences?.studio?.effects;
  const earned = snapshot?.stars ?? 0;
  const garden = {
    ...storedGarden,
    flower:
      (storedGarden.flower === "daisy" && earned < 1) ||
      (storedGarden.flower === "blossom" && earned < 7)
        ? gardenDefaults.flower
        : storedGarden.flower,
    motion:
      storedGarden.motion && !fullscreen.active && effects?.intensity !== "off",
    decorations:
      storedGarden.decorations &&
      !fullscreen.active &&
      effects?.artwork !== false,
  };
  const defaults = useUniverse(
    (state) => state.preferences?.studio?.focusDefaults,
  );
  useEffect(() => {
    void sync();
  }, [sync]);
  return (
    <>
      <header className="page-heading sanctuary-heading">
        <div>
          <h1>Star Garden</h1>
          <p>Make space for one thing at a time.</p>
        </div>
        {fullscreen.active ? (
          <button
            type="button"
            className="button secondary"
            data-sanctuary-exit
            onClick={fullscreen.exit}
          >
            <Minimize2 size={17} /> Exit full screen
          </button>
        ) : (
          <div className="sanctuary-actions">
            <button
              type="button"
              className="button secondary"
              disabled={!preferences}
              onClick={() => setCustomizing(true)}
            >
              <Settings2 size={17} /> Garden appearance
            </button>
            <button
              ref={fullscreen.trigger}
              type="button"
              className="button secondary"
              onClick={fullscreen.enter}
            >
              <Maximize2 size={17} /> Full-screen focus
            </button>
          </div>
        )}
      </header>
      {!fullscreen.active && <CompactFocusControl />}
      {error && <DataError error={error} retry={() => void sync()} />}
      {!snapshot && !error && (
        <p className="surface loading" role="status">
          Opening your garden…
        </p>
      )}
      {snapshot && (
        <>
          {connectedDaily() && (
            <SessionConnection
              status={snapshot}
              busy={busy}
              act={(type) => void sync({ type })}
            />
          )}
          <div className="focus-layout">
            <FocusControls
              key={`${snapshot.timer.focusMinutes}:${snapshot.timer.breakMinutes}:${snapshot.timer.taskId ?? ""}:${snapshot.timer.timerId ?? snapshot.timer.phase}:${snapshot.timer.timerId ? "" : JSON.stringify(defaults)}`}
              timer={snapshot.timer}
              defaults={defaults}
              initialTargetId={
                searchParams.get("subjectId") ?? searchParams.get("skillId")
              }
              initialTopicId={searchParams.get("topicId")}
              tasks={tasks}
              busy={busy}
              pendingCompletion={!!snapshot.pendingCompletion}
              sync={sync}
              garden={garden}
              bloom={notice === "focus" && snapshot.stars > 0}
            />
            {!fullscreen.active && !snapshot.historyUnavailable && (
              <div className="focus-aside">
                <Constellation
                  stars={snapshot.stars}
                  celebrate={
                    notice === "focus" &&
                    garden.motion &&
                    effects?.celebration !== false
                  }
                />
                <section
                  className="surface focus-next"
                  aria-label="Interval status"
                >
                  <p role="status">
                    {notice === "focus"
                      ? "Focus complete. A new star is yours."
                      : notice === "break"
                        ? "Break complete. Start focusing when you’re ready."
                        : snapshot.timer.phase === "focus"
                          ? "A break is ready after this focus interval."
                          : "Start your break when you’re ready."}
                  </p>
                </section>
                <FocusActivity
                  dailyMinutes={snapshot.dailyMinutes}
                  days={days}
                />
              </div>
            )}
          </div>
          {!fullscreen.active && !snapshot.historyUnavailable && (
            <>
              <ActivitySummary focusMinutes={snapshot.dailyMinutes[6]} />
              <FocusHistory
                snapshot={snapshot}
                busy={busy}
                changePage={(page) => void sync(undefined, page)}
              />
              <p className="muted sanctuary-hobby-link">
                Link a completed focus session from{" "}
                <Link className="text-link" to="/habits?tab=hobby">
                  Hobby Haven
                </Link>
                .
              </p>
            </>
          )}
        </>
      )}
      {customizing && !fullscreen.active && (
        <GardenSettings
          initial={storedGarden}
          stars={earned}
          close={() => setCustomizing(false)}
          save={async (garden) => {
            const { preferences, setPreferences } = useUniverse.getState();
            if (!preferences) throw "Preferences are unavailable.";
            await setPreferences({
              ...preferences,
              studio: {
                ...(preferences.studio ?? initialStudio(preferences.theme)),
                garden,
              },
            });
          }}
        />
      )}
    </>
  );
}
