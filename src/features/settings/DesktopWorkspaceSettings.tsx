import { useEffect, useState } from "react";
import { Cloud, HardDrive, ShieldCheck } from "lucide-react";
import { DataError } from "../../components/State";
import { message } from "../../services/storage";
import {
  connectWorkspace,
  forgetWorkspaceCredential,
  initializeWorkspaceMode,
  signOutWorkspace,
  testWorkspaceServer,
  useWorkspaceMode,
  useStandaloneWorkspace,
  type WorkspaceConnection,
  type WorkspaceTestResult,
} from "../workspace/workspace-mode";
import { useFocus } from "../focus/focus-store";
import { useMeditation } from "../meditation/meditation-store";
import { useDream } from "../dreamscape/dream-store";
import {
  ConnectionCenter,
  useDeviceNetworkState,
} from "../workspace/ConnectionCenter";
import { normalizeWorkspaceAddress } from "../workspace/connection-utils";

const statusLabels: Record<WorkspaceConnection, string> = {
  standalone: "Local-only workspace",
  notConfigured: "Not configured",
  checking: "Checking the server",
  reconnecting: "Reconnecting to the shared workspace",
  serverAvailable: "Server available. Sign-in is still required.",
  connected: "Connected and authenticated",
  disconnected: "The request timed out. Check the server before retrying.",
  authenticationRequired: "Sign-in required",
  authenticationRejected: "Access key rejected",
  serverUnavailable: "Shared server unavailable",
  incompatibleServer: "This server version is not compatible",
  identityChanged: "The server now identifies a different workspace",
};

export function DesktopWorkspaceSettings() {
  const mode = useWorkspaceMode((state) => state.mode);
  const origin = useWorkspaceMode((state) => state.origin);
  const serverId = useWorkspaceMode((state) => state.serverId);
  const connection = useWorkspaceMode((state) => state.connection);
  const credentialSaved = useWorkspaceMode((state) => state.credentialSaved);
  const lastAuthoritativeResponseAt = useWorkspaceMode(
    (state) => state.lastAuthoritativeResponseAt,
  );
  const pendingOperations = useWorkspaceMode(
    (state) => state.pendingOperations,
  );
  const [serverAddress, setServerAddress] = useState(origin ?? "");
  const [accessKey, setAccessKey] = useState("");
  const [remember, setRemember] = useState(false);
  const [privacyAcknowledged, setPrivacyAcknowledged] = useState(false);
  const [tested, setTested] = useState<{
    origin: string;
    result: WorkspaceTestResult;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const networkOnline = useDeviceNetworkState();
  const focusActive = useFocus((state) =>
    Boolean(state.snapshot?.timer.timerId || state.snapshot?.pendingCompletion),
  );
  const meditationActive = useMeditation((state) =>
    Boolean(state.snapshot?.active || state.snapshot?.pendingCompletion),
  );
  const dreamHasUnsavedWork = useDream((state) => {
    return (
      state.busy ||
      Object.values(state.work).some(
        (entry) => entry.saving || entry.current !== entry.saved,
      )
    );
  });

  useEffect(() => {
    if (origin) setServerAddress(origin);
  }, [origin]);

  const normalizedAddress = serverAddress.trim();
  const testMatches =
    tested?.origin === normalizedAddress &&
    tested.result.connection === "serverAvailable" &&
    Boolean(tested.result.serverId);

  async function checkServer() {
    setBusy(true);
    setError("");
    setTested(null);
    try {
      const checkedAddress = normalizeWorkspaceAddress(serverAddress);
      setServerAddress(checkedAddress);
      const result = await testWorkspaceServer(checkedAddress);
      setTested({ origin: checkedAddress, result });
      if (
        mode === "connected" &&
        result.connection === "serverAvailable" &&
        result.serverId === serverId
      )
        await initializeWorkspaceMode();
    } catch (reason) {
      setError(message(reason));
    } finally {
      setBusy(false);
    }
  }

  function switchingBlocker(reauthenticating = false) {
    if (pendingOperations > 0) {
      return "Wait for the current TA-DA operation to finish before switching.";
    }
    if (!reauthenticating && (focusActive || meditationActive)) {
      return "Finish active timers and save or explicitly discard pending completions before switching. Paused timers also belong to this workspace.";
    }
    if (dreamHasUnsavedWork) {
      return "Save or discard the Dreamscape draft and finish any image upload before switching.";
    }
    if (document.querySelector('[role="dialog"]')) {
      return "Close or finish the open dialog before switching workspaces.";
    }
    return "";
  }

  async function connect() {
    const blocker = switchingBlocker(
      mode === "connected" &&
        origin === normalizedAddress &&
        serverId === tested?.result.serverId,
    );
    if (blocker) {
      setError(blocker);
      return;
    }
    if (!testMatches || !tested?.result.serverId) {
      setError(
        "Test this exact server address before entering its access key.",
      );
      return;
    }
    if (!privacyAcknowledged) {
      setError("Review and accept the privacy notice before connecting.");
      return;
    }
    if (
      !window.confirm(
        "Use this authenticated shared workspace on this Windows device? This does not copy local records. Shared workspace records, including private entries already on that server, remain available to the account and server host.",
      )
    )
      return;
    setBusy(true);
    setError("");
    try {
      await connectWorkspace({
        origin: normalizedAddress,
        accessKey,
        remember,
        expectedServerId: tested.result.serverId,
        privacyAcknowledged,
      });
      setAccessKey("");
      window.location.reload();
    } catch (reason) {
      setAccessKey("");
      setError(message(reason));
      await initializeWorkspaceMode();
      if (useWorkspaceMode.getState().mode !== mode) window.location.reload();
    } finally {
      setBusy(false);
    }
  }

  async function returnToLocal() {
    const blocker = switchingBlocker();
    if (blocker) {
      setError(blocker);
      return;
    }
    if (
      !window.confirm(
        "Return to My Local Universe? Connected records stay on the shared server, and local records stay in this Windows workspace.",
      )
    )
      return;
    setBusy(true);
    setError("");
    try {
      await useStandaloneWorkspace();
      window.location.reload();
    } catch (reason) {
      setError(message(reason));
      await initializeWorkspaceMode();
      if (useWorkspaceMode.getState().mode !== mode) window.location.reload();
    } finally {
      setBusy(false);
    }
  }

  async function forgetCredential() {
    setBusy(true);
    setError("");
    try {
      await forgetWorkspaceCredential();
    } catch (reason) {
      setError(message(reason));
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    if (
      !window.confirm(
        "Sign out from this Windows device and remove its saved access key? The shared workspace will not be deleted. Any active focus or meditation timer stays on this device; saving its completion will require signing in again.",
      )
    )
      return;
    setBusy(true);
    setError("");
    try {
      await signOutWorkspace();
      window.location.reload();
    } catch (reason) {
      setError(message(reason));
      setBusy(false);
    }
  }

  const reachabilityLabels = {
    notConfigured: "Server not configured",
    notChecked: "Not checked",
    checking: "Checking the TA-DA server",
    reconnecting: "Reconnecting to the TA-DA server",
    serverAvailable: "TA-DA server responds",
    serverUnavailable: "Server is unavailable",
    disconnected: "Request timed out",
    incompatibleServer: "Server protocol is incompatible",
    identityChanged: "Unexpected workspace identity",
    authenticationRequired: "Server reached · sign-in required",
    authenticationRejected: "Server reached · access key rejected",
    connected: "Server reached and authenticated",
    standalone: "No shared server selected",
  } as const;
  const probeIsCurrent = tested?.origin === normalizedAddress;
  const probeResult = probeIsCurrent ? (tested?.result ?? null) : null;
  const probeIdentityChanged = Boolean(
    probeResult?.serverId && serverId && probeResult.serverId !== serverId,
  );
  const serverStatus = !normalizedAddress
    ? reachabilityLabels.notConfigured
    : probeIdentityChanged
      ? reachabilityLabels.identityChanged
      : probeResult
        ? reachabilityLabels[probeResult.connection]
        : mode === "connected" && connection === "connected"
          ? reachabilityLabels.connected
          : mode === "connected" &&
              (connection === "serverUnavailable" ||
                connection === "disconnected" ||
                connection === "reconnecting")
            ? reachabilityLabels[connection]
            : reachabilityLabels.notChecked;
  const authenticationStatus =
    mode === "standalone"
      ? "Standalone · no shared sign-in"
      : statusLabels[connection];
  const displayedServerId = probeResult?.serverId
    ? probeResult.serverId
    : serverId;

  return (
    <section className="surface form-stack" id="settings-workspace">
      <h2>
        {mode === "connected" ? (
          <Cloud size={20} aria-hidden="true" />
        ) : (
          <HardDrive size={20} aria-hidden="true" />
        )}
        Workspace
      </h2>
      <p>
        <strong>
          {mode === "connected" ? "My Connected Universe" : "My Local Universe"}
        </strong>
        {" · "}
        <span role="status">{statusLabels[connection]}</span>
      </p>
      {mode === "connected" && (
        <p className="muted">
          Connected Windows supports Tasks, Study Galaxy, Skill Constellation,
          Tiny Rituals, Reading Shelf, Hobby Haven, ordinary planner records,
          completed focus and meditation sessions, Reminder Center schedules,
          Journey summaries, Dreamscape boards and images, book covers, and
          certificate attachments. Private reflections, hobby images, active
          timers, audio, PC Activity, and device settings stay local.
        </p>
      )}
      {mode === "standalone" && (
        <p className="muted">
          Your existing encrypted Windows workspace remains local and works
          without a server. Connecting never imports or merges its records.
        </p>
      )}
      <p className="muted">
        PC Activity, window and tray behavior, appearance preferences, and local
        filesystem paths stay on this device. Little Genie remains unavailable
        in the Windows app.
      </p>
      <div className="form-stack">
        <label htmlFor="workspace-server-origin">Shared server address</label>
        <input
          id="workspace-server-origin"
          type="url"
          autoComplete="url"
          placeholder="https://your-private-ta-da-address"
          value={serverAddress}
          onChange={(event) => {
            setServerAddress(event.target.value);
            setTested(null);
            setAccessKey("");
            setPrivacyAcknowledged(false);
          }}
          aria-describedby="workspace-origin-help"
          disabled={busy}
        />
        <p className="muted" id="workspace-origin-help">
          Use HTTPS for a network connection. HTTP is accepted only for a
          same-device loopback address such as http://127.0.0.1:8787. The server
          must be running and reachable.
        </p>
        <div className="studio-nav">
          <button
            className="button secondary"
            type="button"
            disabled={busy || !normalizedAddress}
            onClick={() => void checkServer()}
          >
            {busy ? "Checking…" : "Test server"}
          </button>
        </div>
        {tested && (
          <p role="status">
            {statusLabels[tested.result.connection]}
            {tested.result.serverId
              ? " · Workspace " + tested.result.serverId
              : ""}
          </p>
        )}
      </div>
      <ConnectionCenter
        address={normalizedAddress || null}
        networkOnline={networkOnline}
        serverStatus={serverStatus}
        serverIdentity={displayedServerId}
        authenticationStatus={authenticationStatus}
        authoritativeResponseAt={lastAuthoritativeResponseAt}
        onCheck={normalizedAddress ? () => void checkServer() : undefined}
        checking={busy}
      />
      <div className="form-stack">
        <label htmlFor="workspace-access-key">Workspace access key</label>
        <input
          id="workspace-access-key"
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={accessKey}
          onChange={(event) => setAccessKey(event.target.value)}
          aria-describedby="workspace-key-help"
          disabled={busy}
        />
        <p className="muted" id="workspace-key-help">
          The key is sent to the tested server over HTTPS or loopback HTTP. It
          is never returned to the interface. Remembering it is optional and
          uses Windows DPAPI for this Windows account.
        </p>
        <label className="check-row">
          <input
            type="checkbox"
            checked={remember}
            onChange={(event) => setRemember(event.target.checked)}
            disabled={busy}
          />
          <span>Remember the access key on this Windows account</span>
        </label>
        <label className="check-row">
          <input
            type="checkbox"
            checked={privacyAcknowledged}
            onChange={(event) => setPrivacyAcknowledged(event.target.checked)}
            disabled={busy}
          />
          <span>
            <ShieldCheck size={17} aria-hidden="true" /> I understand the shared
            workspace may already contain journals, moods, and private
            reflections. Connecting does not import my local records; the
            workspace key still grants access to the shared workspace.
          </span>
        </label>
        <button
          className="button primary"
          type="button"
          disabled={
            busy ||
            !accessKey ||
            !testMatches ||
            !privacyAcknowledged ||
            pendingOperations > 0
          }
          onClick={() => void connect()}
        >
          Connect to My Connected Universe
        </button>
      </div>
      {mode === "connected" && (
        <div className="studio-nav">
          <button
            className="button secondary"
            type="button"
            disabled={busy || pendingOperations > 0}
            onClick={() => void returnToLocal()}
          >
            Use My Local Universe
          </button>
        </div>
      )}
      {credentialSaved && (
        <div className="form-stack">
          <button
            className="button secondary"
            type="button"
            disabled={busy}
            onClick={() => void forgetCredential()}
          >
            Forget saved access key
          </button>
          <p className="muted">
            Forgetting removes this Windows account’s DPAPI-protected copy. It
            does not end an already active sign-in on this device.
          </p>
        </div>
      )}
      {mode === "connected" && (
        <button
          className="button secondary"
          type="button"
          disabled={busy || pendingOperations > 0}
          onClick={() => void signOut()}
        >
          Sign out on this Windows device
        </button>
      )}
      <p className="muted">
        Unsupported pages stay blocked in Connected Workspace; TA-DA will not
        read or write those records in the local database as a fallback. Switch
        to Standalone to use them. Only one completion per timer can wait in
        protected local recovery; ordinary offline edits are not queued.
      </p>
      {mode === "connected" && (
        <>
          <p className="muted">
            Shared reminder schedules appear in Reminder Center while the server
            is reachable. Connected Windows does not deliver shared native
            toasts. Timer runtime, breathing and audio stay on this device.
            Shared completion recovery requires this Windows account and the
            original server identity.
          </p>
          <p className="muted">
            Data Protection status describes this device's standalone database.
            Backup, restore, export, delete, and encryption changes are disabled
            until you explicitly return to Standalone Workspace.
          </p>
        </>
      )}
      {error && <DataError error={error} />}
    </section>
  );
}
