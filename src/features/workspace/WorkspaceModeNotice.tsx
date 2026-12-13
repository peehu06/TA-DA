import { useState } from "react";
import { Link } from "react-router";
import { cancelConnectedRequests, useWorkspaceMode } from "./workspace-mode";

const labels = {
  standalone: "My Local Universe · Standalone Workspace",
  notConfigured: "Connection not configured",
  checking: "Checking the shared server",
  reconnecting: "Reconnecting to the shared workspace",
  serverAvailable: "Server available · sign-in required",
  connected: "Connected and authenticated",
  disconnected: "Request timed out · check the server before retrying",
  authenticationRequired: "Sign in required",
  authenticationRejected: "Access key rejected",
  serverUnavailable: "Shared server unavailable",
  incompatibleServer: "Server version is not compatible",
  identityChanged: "Workspace identity changed · review before reconnecting",
} as const;

export function WorkspaceModeNotice() {
  const mode = useWorkspaceMode((state) => state.mode);
  const origin = useWorkspaceMode((state) => state.origin);
  const serverId = useWorkspaceMode((state) => state.serverId);
  const connection = useWorkspaceMode((state) => state.connection);
  const initializationError = useWorkspaceMode(
    (state) => state.initializationError,
  );
  const pendingOperations = useWorkspaceMode(
    (state) => state.pendingOperations,
  );
  const [requestNotice, setRequestNotice] = useState("");
  if (mode !== "connected" && !initializationError) return null;
  return (
    <section className="workspace-mode-notice" aria-label="Active workspace">
      <div>
        <strong>
          {initializationError
            ? "Workspace settings need attention"
            : "My Connected Universe"}
        </strong>
        <span role="status">{initializationError ?? labels[connection]}</span>
        {mode === "connected" &&
          connection !== "connected" &&
          connection !== "checking" && (
            <small role="status">
              Previously loaded progress may be stale until the shared workspace
              responds again.
            </small>
          )}
        {mode === "connected" && origin && (
          <small>
            {origin}
            {serverId ? " · Workspace " + serverId : ""}
          </small>
        )}
        <small>
          Connected Windows support: Tasks, Study Galaxy, Skill Constellation,
          Tiny Rituals, Reading Shelf, Hobby Haven, My 30-Day Plan (ordinary
          records only), Star Garden and Moonlight completed sessions, Reminder
          Center schedules, My Journey / My Universe progress summaries,
          Dreamscape boards and images, Reading Shelf covers, and certificate
          attachments. Future-self letters, hobby images, private reflections,
          AI context, appearance settings, active timers, audio, and PC Activity
          stay on this device. Other record pages are not available here yet.
        </small>
        {requestNotice && <small role="status">{requestNotice}</small>}
      </div>
      <div className="workspace-mode-actions">
        {mode === "connected" && pendingOperations > 0 && (
          <button
            className="button secondary"
            type="button"
            onClick={() => {
              void cancelConnectedRequests()
                .then(() =>
                  setRequestNotice(
                    "Stopped waiting for the workspace request. The server may already have applied it; check the active records before retrying.",
                  ),
                )
                .catch(() =>
                  setRequestNotice(
                    "TA-DA could not cancel the pending request.",
                  ),
                );
            }}
          >
            Cancel pending request
          </button>
        )}
        {(connection !== "connected" || initializationError) && (
          <Link className="button secondary" to="/settings?section=workspace">
            Workspace settings
          </Link>
        )}
      </div>
    </section>
  );
}
