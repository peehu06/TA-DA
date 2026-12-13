import { useState } from "react";
import { Cloud } from "lucide-react";
import { message } from "../../services/storage";
import {
  changeWorkspaceSession,
  readWorkspaceSession,
  sessionExpired,
  useWorkspaceConnection,
  workspaceRetry,
  webWorkspace,
} from "../../services/web-workspace";
import { PwaSettings } from "../workspace/PortableWorkspace";
import {
  ConnectionCenter,
  useDeviceNetworkState,
} from "../workspace/ConnectionCenter";
import { DesktopWorkspaceSettings } from "./DesktopWorkspaceSettings";

const labels = {
  checking: "Checking connection…",
  reconnecting: "Reconnecting to shared workspace…",
  connected: "Connected to shared workspace",
  disconnected: "This device is offline",
  unavailable: "Workspace request unavailable",
  signedOut: "Signed out",
  authenticationRejected: "Access key not accepted",
  incompatibleServer: "Incompatible TA-DA server",
  identityChanged: "Workspace identity changed · review before signing in",
};

const reachabilityLabels = {
  notChecked: "Not checked",
  checking: "Checking the TA-DA server",
  reconnecting: "Reconnecting to the TA-DA server",
  available: "TA-DA server responds",
  unavailable: "Server is unavailable",
  incompatible: "Server protocol is incompatible",
  identityChanged: "Unexpected workspace identity",
};

export function ConnectedWorkspace() {
  const status = useWorkspaceConnection((state) => state.status);
  const serverReachability = useWorkspaceConnection(
    (state) => state.serverReachability,
  );
  const serverId = useWorkspaceConnection((state) => state.serverId);
  const lastAuthoritativeResponseAt = useWorkspaceConnection(
    (state) => state.lastAuthoritativeResponseAt,
  );
  const networkOnline = useDeviceNetworkState();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function refresh() {
    setBusy(true);
    setError("");
    try {
      const signedIn = await readWorkspaceSession();
      if (signedIn) window.dispatchEvent(new Event(workspaceRetry));
      else window.dispatchEvent(new Event(sessionExpired));
    } catch (reason) {
      setError(message(reason));
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    setBusy(true);
    setError("");
    try {
      await changeWorkspaceSession();
      window.dispatchEvent(new Event(sessionExpired));
    } catch (reason) {
      setError(message(reason));
      setBusy(false);
    }
  }

  if (!webWorkspace) return <DesktopWorkspaceSettings />;

  const authenticationStatus =
    status === "connected"
      ? "Signed in"
      : status === "signedOut"
        ? "Sign-in required"
        : status === "authenticationRejected"
          ? "Access key rejected"
          : status === "identityChanged"
            ? "Blocked until the new identity is reviewed"
            : status === "incompatibleServer"
              ? "Unavailable · incompatible server"
              : labels[status];

  return (
    <section className="surface form-stack" id="settings-workspace">
      <h2>
        <Cloud size={20} /> Connected workspace
      </h2>
      <>
        <ConnectionCenter
          address={window.location.origin}
          networkOnline={networkOnline}
          serverStatus={reachabilityLabels[serverReachability]}
          serverIdentity={serverId}
          authenticationStatus={authenticationStatus}
          authoritativeResponseAt={lastAuthoritativeResponseAt}
          onCheck={() => void refresh()}
          checking={busy}
          error={error}
        />
        <p className="muted">
          TA-DA displays saved server data when available. If a request fails,
          it does not create offline edits or queue changes for later. Check the
          connection before retrying an action that timed out.
        </p>
        <div className="studio-nav">
          <button
            type="button"
            className="button secondary"
            disabled={busy}
            onClick={() => void refresh()}
          >
            {busy ? "Checking…" : "Check connection"}
          </button>
          <button
            type="button"
            className="button secondary"
            disabled={busy}
            onClick={() => void signOut()}
          >
            Sign out on this device
          </button>
        </div>
        <PwaSettings />
      </>
    </section>
  );
}
