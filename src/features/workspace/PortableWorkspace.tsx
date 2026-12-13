import { useState } from "react";
import { CloudOff, Download, RefreshCw, Sparkles } from "lucide-react";
import { DataError } from "../../components/State";
import {
  readWorkspaceSession,
  sessionExpired,
  useWorkspaceConnection,
  workspaceRetry,
} from "../../services/web-workspace";
import {
  applyPwaUpdate,
  dismissPwaUpdate,
  installGuidance,
  installPwa,
  usePwa,
} from "./pwa-runtime";

export function WorkspaceConnectionNotice() {
  const status = useWorkspaceConnection((state) => state.status);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (status === "connected" || status === "checking") return null;
  const offline = status === "disconnected";
  const message = offline
    ? "You’re offline. The app shell can open, but shared data needs a connection. Changes are not queued for later sync."
    : status === "signedOut"
      ? "Your workspace session ended. Reopen your access key to continue."
      : status === "authenticationRejected"
        ? "The workspace did not accept that access key. Check it and try again."
        : "The shared workspace is not responding. Check any timed-out action before retrying it.";

  async function retry() {
    setBusy(true);
    setError("");
    try {
      const signedIn = await readWorkspaceSession();
      if (signedIn) window.dispatchEvent(new Event(workspaceRetry));
      else window.dispatchEvent(new Event(sessionExpired));
    } catch (reason) {
      setError(
        typeof reason === "string" ? reason : "Connection check failed.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <aside className="workspace-status-notice" role="status" aria-live="polite">
      <CloudOff size={17} aria-hidden="true" />
      <div>
        <strong>{offline ? "Offline mode" : "Workspace connection"}</strong>
        <p>{message}</p>
        <p>
          Any records still visible are the last confirmed workspace snapshot
          and may be out of date. New workspace requests are unavailable until
          the connection is restored.
        </p>
        {error && <DataError error={error} />}
      </div>
      <button
        type="button"
        className="button secondary"
        disabled={busy}
        onClick={() => void retry()}
      >
        <RefreshCw size={15} aria-hidden="true" />
        {busy ? "Checking…" : "Retry"}
      </button>
    </aside>
  );
}

export function PwaUpdateNotice() {
  const available = usePwa((state) => state.updateAvailable);
  const dismissed = usePwa((state) => state.updatePromptDismissed);
  const applying = usePwa((state) => state.updateApplying);
  const updateMessage = usePwa((state) => state.updateMessage);
  if (!available || dismissed) return null;
  return (
    <aside className="workspace-status-notice" role="status" aria-live="polite">
      <Sparkles size={17} aria-hidden="true" />
      <div>
        <strong>A TA-DA update is ready</strong>
        <p>
          It will wait until you choose to apply it. The app reloads only after
          you confirm.
        </p>
        {updateMessage && <p>{updateMessage}</p>}
      </div>
      {applying ? (
        <span>Applying…</span>
      ) : (
        <div className="studio-nav">
          <button
            type="button"
            className="button primary"
            onClick={() => void applyPwaUpdate()}
          >
            Apply update
          </button>
          <button
            type="button"
            className="button secondary"
            onClick={dismissPwaUpdate}
          >
            Later
          </button>
        </div>
      )}
    </aside>
  );
}

export function PwaSettings() {
  const {
    supported,
    installed,
    installPrompt,
    installMessage,
    updateAvailable,
    updateApplying,
    updatePromptDismissed,
    updateMessage,
  } = usePwa();
  const isAppleMobile = /iPhone|iPad|iPod/i.test(navigator.userAgent);
  const installText = installed
    ? "Installed on this device"
    : installGuidance(navigator.userAgent);

  return (
    <section
      className="portable-app-settings form-stack"
      id="settings-pwa"
      aria-labelledby="portable-app-heading"
    >
      <h3 id="portable-app-heading">
        <Download size={18} aria-hidden="true" /> Installable app
      </h3>
      <p className="muted" role="status">
        {installText}
      </p>
      {installMessage && <p role="status">{installMessage}</p>}
      {installPrompt && !installed && (
        <button
          type="button"
          className="button secondary"
          onClick={() => void installPwa()}
        >
          <Download size={16} aria-hidden="true" /> Install TA-DA
        </button>
      )}
      {isAppleMobile && !installed && (
        <p className="muted">
          Safari on iPhone and iPad uses its Share menu; this browser does not
          expose an automatic install prompt.
        </p>
      )}
      {supported === false && (
        <p className="muted">
          Offline app-shell support is unavailable in this browser session. You
          can still use TA-DA in a browser tab while connected.
        </p>
      )}
      {updateAvailable && updatePromptDismissed && (
        <button
          type="button"
          className="button secondary"
          onClick={() =>
            usePwa.getState().set({ updatePromptDismissed: false })
          }
        >
          Review the available TA-DA update
        </button>
      )}
      {updateAvailable && !updatePromptDismissed && (
        <div className="portable-update surface form-stack">
          <strong>
            <Sparkles size={16} aria-hidden="true" /> A TA-DA update is ready
          </strong>
          <p className="muted">
            The update will be applied only when you choose it. Your app will
            reload after you confirm.
          </p>
          {updateMessage && <p role="status">{updateMessage}</p>}
          {updateApplying ? (
            <span role="status">Applying update…</span>
          ) : (
            <div className="studio-nav">
              <button
                type="button"
                className="button primary"
                onClick={() => void applyPwaUpdate()}
              >
                Apply update
              </button>
              <button
                type="button"
                className="button secondary"
                onClick={dismissPwaUpdate}
              >
                Later
              </button>
            </div>
          )}
        </div>
      )}
      <p className="muted">
        TA-DA keeps only the static app shell and versioned assets for offline
        opening. Workspace API responses and personal records are never cached
        by the service worker. Reading and saving workspace data still require
        the shared server.
      </p>
      <p className="muted">
        Browser notifications are not implemented for this PWA. Reminder
        schedules appear in Reminder Center while the app can reach its server;
        the browser cannot deliver them after the app or browser is closed.
        Desktop notifications remain controlled by Windows and its notification
        settings.
      </p>
    </section>
  );
}
