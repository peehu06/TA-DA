import {
  useCallback,
  useEffect,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { KeyRound } from "lucide-react";
import emblem from "../assets/tada-emblem.svg";
import { CelestialBackground } from "./CelestialBackground";
import { StartupScreen } from "./StartupScreen";
import { DataError } from "./State";
import {
  acceptWorkspaceIdentityChange,
  changeWorkspaceSession,
  readWorkspaceSession,
  sessionExpired,
  useWorkspaceConnection,
  workspaceSessionChanged,
} from "../services/web-workspace";

export function WorkspaceGate({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<
    | "checking"
    | "locked"
    | "unlocked"
    | "offline"
    | "unavailable"
    | "identityChanged"
    | "incompatibleServer"
  >("checking");
  const [key, setKey] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const serverId = useWorkspaceConnection((state) => state.serverId);
  const expectedServerId = useWorkspaceConnection(
    (state) => state.expectedServerId,
  );
  const check = useCallback(async () => {
    setStatus("checking");
    try {
      setStatus((await readWorkspaceSession()) ? "unlocked" : "locked");
    } catch {
      const connection = useWorkspaceConnection.getState().status;
      setStatus(
        connection === "disconnected"
          ? "offline"
          : connection === "identityChanged"
            ? "identityChanged"
            : connection === "incompatibleServer"
              ? "incompatibleServer"
              : "unavailable",
      );
    }
  }, []);
  useEffect(() => {
    void check();
    const expired = () => {
      setKey("");
      setError(
        "Your workspace session ended. Re-enter your access key to continue.",
      );
      setStatus("locked");
    };
    const offline = () => {
      useWorkspaceConnection.setState({ status: "disconnected" });
      setStatus("offline");
    };
    const online = () => void check();
    const sessionChanged = () => window.location.reload();
    window.addEventListener(sessionExpired, expired);
    window.addEventListener(workspaceSessionChanged, sessionChanged);
    window.addEventListener("offline", offline);
    window.addEventListener("online", online);
    return () => {
      window.removeEventListener(sessionExpired, expired);
      window.removeEventListener(workspaceSessionChanged, sessionChanged);
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", online);
    };
  }, [check]);

  if (status === "checking")
    return <StartupScreen status="Checking your shared workspace…" />;

  function reviewChangedIdentity() {
    if (!serverId) return;
    if (
      !window.confirm(
        `The server identity changed from ${expectedServerId ?? "the saved identity"} to ${serverId}. Continue only if you verified this change with the workspace owner. TA-DA has not sent your access key to the changed server.`,
      )
    )
      return;
    try {
      acceptWorkspaceIdentityChange();
      setError("");
      setStatus("locked");
    } catch (reason) {
      setError(
        typeof reason === "string"
          ? reason
          : "Could not save the identity review.",
      );
    }
  }

  async function signIn(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await changeWorkspaceSession(key.trim());
      setKey("");
      setStatus("unlocked");
    } catch (error) {
      setKey("");
      setError(
        typeof error === "string"
          ? error
          : "Could not reach the shared workspace.",
      );
      const connection = useWorkspaceConnection.getState().status;
      if (connection === "identityChanged") setStatus("identityChanged");
      else if (connection === "incompatibleServer")
        setStatus("incompatibleServer");
    } finally {
      setBusy(false);
    }
  }

  if (status === "unlocked") return children;
  return (
    <main className="workspace-gate">
      <CelestialBackground quiet />
      <section
        className="surface settings-card form-stack"
        aria-labelledby="workspace-gate-title"
      >
        <span className="brand-mark" aria-hidden="true">
          <img src={emblem} alt="" width={42} height={42} />
        </span>
        <h1 id="workspace-gate-title">TA-DA</h1>
        <p className="muted">A little magic in every day.</p>
        {(status === "offline" || status === "unavailable") && (
          <DataError
            error={
              status === "offline"
                ? "This device is offline. The app shell can open, but workspace data needs a connection."
                : "The shared workspace could not be reached. Workspace data is not available until it responds."
            }
            retry={() => void check()}
          />
        )}
        {status === "identityChanged" && (
          <div className="connection-identity-warning" role="alert">
            <strong>The workspace identity changed</strong>
            <p>
              TA-DA stopped before sending the access key. Verify the new
              identity with the workspace owner before continuing. A changed
              identity can mean the server was recreated or a different
              workspace is at this address.
            </p>
            <p>
              Saved identity: {expectedServerId ?? "not available"}
              <br />
              Server now responding: {serverId ?? "not available"}
            </p>
            {error && <DataError error={error} />}
            <button
              type="button"
              className="button secondary"
              onClick={reviewChangedIdentity}
            >
              I verified this change · continue to sign in
            </button>
          </div>
        )}
        {status === "incompatibleServer" && (
          <div className="connection-identity-warning" role="alert">
            <strong>Incompatible TA-DA server</strong>
            <p>
              This server does not provide the compatible identity and protocol
              checks required by this app. No access key was sent.
            </p>
            <button
              type="button"
              className="button secondary"
              onClick={() => void check()}
            >
              Check again
            </button>
          </div>
        )}
        {status === "locked" && (
          <>
            <p className="muted">
              Enter your workspace access key to open the same TA-DA data on
              this device.
            </p>
            <form
              className="form-stack"
              onSubmit={(event) => void signIn(event)}
            >
              <label>
                Workspace access key
                <input
                  type="password"
                  autoComplete="current-password"
                  required
                  maxLength={72}
                  value={key}
                  onChange={(event) => setKey(event.target.value)}
                />
              </label>
              {error && <DataError error={error} />}
              <button type="submit" className="button primary" disabled={busy}>
                <KeyRound size={16} /> {busy ? "Signing in…" : "Open workspace"}
              </button>
            </form>
          </>
        )}
      </section>
    </main>
  );
}
