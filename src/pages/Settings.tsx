import { useEffect, useState } from "react";
import { Moon, Sparkles } from "lucide-react";
import { Link, useSearchParams } from "react-router";
import { DataError } from "../components/State";
import { IllustratedHeading } from "../components/IllustratedHeading";
import { NotificationSettings } from "../features/reminders/NotificationSettings";
import { useReminders } from "../features/reminders/reminder-store";
import { MeditationSettings } from "../features/meditation/MeditationSettings";
import { useMeditation } from "../features/meditation/meditation-store";
import { StudioForm } from "../features/settings/StudioForm";
import { DesktopBehavior } from "../features/settings/DesktopBehavior";
import { ConnectedWorkspace } from "../features/settings/ConnectedWorkspace";
import { PrivacyOverview } from "../features/settings/PrivacyOverview";
import { DataManagement } from "../features/settings/DataManagement";
import { DataProtection } from "../features/settings/DataProtection";
import { GenieSettings } from "../features/settings/GenieSettings";
import { useUniverse } from "../stores/universe";
import { initialStudio } from "../features/settings/studio";
import { message } from "../services/storage";
import { webWorkspace } from "../services/web-workspace";
import { useWorkspaceMode } from "../features/workspace/workspace-mode";
import "../styles/meditation.css";

const sections = [
  [
    "Personalize",
    [
      ["appearance", "Appearance"],
      ["profile", "Profile"],
      ["effects", "Effects and Sounds"],
      ["sound", "Sound Studio"],
      ["accessibility", "Accessibility"],
      ["welcome-guide", "Welcome guide"],
    ],
  ],
  [
    "Daily use",
    [
      ["focus", "Focus"],
      ["notifications", "Notifications"],
      ["desktop", "Desktop behavior"],
      ["genie", "Little Genie AI"],
    ],
  ],
  [
    "Privacy and data",
    [
      ["privacy", "Privacy"],
      ["protection", "Data Protection"],
      ["backup", "Backup and restore"],
      ["workspace", "Connected workspace"],
    ],
  ],
] as const;

function openSection(id: string) {
  const section = document.getElementById(`settings-${id}`);
  section?.scrollIntoView?.();
  const heading = section?.querySelector<HTMLElement>("h2");
  if (heading) {
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }
}

export function Settings() {
  const { preferences, setPreferences, loadError, load } = useUniverse();
  const connectedMode = useWorkspaceMode((state) => state.mode === "connected");
  const [welcomeError, setWelcomeError] = useState("");
  const [welcomeStatus, setWelcomeStatus] = useState("");
  const meditation = useMeditation((state) => state.snapshot?.preferences);
  const notificationsReady = useReminders((state) => !!state.data);
  const [params] = useSearchParams();
  const requested = params.get("section");
  useEffect(() => {
    if (requested === "notifications" && notificationsReady)
      openSection(requested);
  }, [requested, notificationsReady]);
  return (
    <>
      <IllustratedHeading
        title="Settings"
        description="Make this universe feel like yours."
        tone="studio"
        art={["reading-lamp", "polaroid"]}
      />
      <nav className="studio-directory" aria-label="Settings sections">
        {sections.map(([group, links]) => {
          const visibleLinks = links.filter(
            ([id]) => id !== "genie" || webWorkspace,
          );
          if (!visibleLinks.length) return null;
          return (
            <div key={group} className="surface studio-directory-group">
              <h2>{group}</h2>
              <div className="studio-nav">
                {visibleLinks.map(([id, label]) => (
                  <button
                    className="button secondary"
                    type="button"
                    key={id}
                    onClick={() => openSection(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </nav>
      {loadError && <DataError error={loadError} retry={() => void load()} />}
      {preferences && (
        <StudioForm initial={preferences} save={setPreferences} />
      )}
      <GenieSettings />
      <section
        className="surface form-stack settings-card"
        id="settings-welcome-guide"
        aria-labelledby="welcome-guide-settings-title"
      >
        <h2 id="welcome-guide-settings-title">
          <Sparkles size={19} aria-hidden="true" /> Welcome guide
        </h2>
        <p className="muted">
          Revisit your theme, display name, effects, and optional reminder
          preferences at any time.
        </p>
        {welcomeError && <DataError error={welcomeError} />}
        <div className="form-actions">
          <span role="status">{welcomeStatus}</span>
          <button
            className="button secondary"
            type="button"
            disabled={!preferences}
            onClick={async () => {
              if (!preferences) return;
              setWelcomeError("");
              setWelcomeStatus("");
              try {
                await setPreferences({
                  ...preferences,
                  studio: {
                    ...(preferences.studio ?? initialStudio(preferences.theme)),
                    welcomeComplete: false,
                  },
                });
                setWelcomeStatus(
                  "The guide is open. Skip setup to return here.",
                );
              } catch (error) {
                setWelcomeError(message(error));
              }
            }}
          >
            Open welcome guide
          </button>
        </div>
      </section>
      <div id="settings-notifications">
        <NotificationSettings showStartup={false} />
      </div>
      <DesktopBehavior />
      <PrivacyOverview />
      {connectedMode ? (
        <>
          <section className="surface settings-card" id="settings-protection">
            <h2>Data Protection</h2>
            <p className="muted">
              Encryption status and recovery controls in the Windows app
              describe My Local Universe only. Switch to Standalone Workspace
              before reviewing or changing local database protection.
            </p>
          </section>
          <section className="surface settings-card" id="settings-backup">
            <h2>Backup and restore</h2>
            <p className="muted">
              Windows backup, restore, export, and deletion controls apply to My
              Local Universe. They are unavailable while Connected Workspace is
              active, so records cannot be mistaken for the shared workspace.
            </p>
          </section>
        </>
      ) : (
        <>
          <DataProtection />
          <DataManagement />
        </>
      )}
      <section className="surface settings-card">
        <h2>
          <Moon size={19} aria-hidden="true" /> Meditation preferences
        </h2>
        <p className="muted">
          Set your default timer duration, ambient mix, breathing pace, and
          daily reminder.
        </p>
        {connectedMode ? (
          <p className="muted">
            Meditation sessions and preferences are not connected in this
            Windows preview. Switch to My Local Universe to use its local timer.
          </p>
        ) : (
          <Link className="text-link" to="/meditation">
            Open Moonlight Meditation
          </Link>
        )}
      </section>
      {!connectedMode && meditation && (
        <MeditationSettings preferences={meditation} />
      )}
      <ConnectedWorkspace />
      <p className="surface">
        <Link className="text-link" to="/about">
          About TA-DA {__APP_VERSION__}
        </Link>
      </p>
    </>
  );
}
