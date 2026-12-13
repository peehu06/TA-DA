import { useEffect, useState } from "react";
import { Check, Clipboard, Wifi, WifiOff } from "lucide-react";
import { DataError } from "../../components/State";
import {
  connectionAddressHint,
  copyWorkspaceAddress,
  formatConnectionTime,
  supportedNotificationSummary,
} from "./connection-utils";
import { installGuidance } from "./pwa-runtime";

export function useDeviceNetworkState() {
  const [online, setOnline] = useState<boolean | null>(() =>
    typeof navigator === "undefined" ? null : navigator.onLine,
  );
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  return online;
}

export interface ConnectionCenterProps {
  address: string | null;
  networkOnline: boolean | null;
  serverStatus: string;
  serverIdentity?: string | null;
  authenticationStatus: string;
  authoritativeResponseAt: number | null;
  onCheck?: () => void;
  checking?: boolean;
  error?: string;
}

export function ConnectionCenter({
  address,
  networkOnline,
  serverStatus,
  serverIdentity = null,
  authenticationStatus,
  authoritativeResponseAt,
  onCheck,
  checking = false,
  error = "",
}: ConnectionCenterProps) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState("");

  async function copyAddress() {
    if (!address) return;
    setCopyError("");
    try {
      await copyWorkspaceAddress(address);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch (reason) {
      setCopied(false);
      setCopyError(
        reason instanceof Error
          ? reason.message
          : "Could not copy the address.",
      );
    }
  }

  return (
    <section
      className="surface form-stack connection-center"
      aria-labelledby="connection-center-title"
    >
      <div className="connection-center-heading">
        <div>
          <p className="eyebrow">Your devices, one shared workspace</p>
          <h3 id="connection-center-title">Connection Center</h3>
        </div>
        {networkOnline === false ? (
          <WifiOff aria-hidden="true" />
        ) : (
          <Wifi aria-hidden="true" />
        )}
      </div>
      <dl className="connection-center-grid">
        <div>
          <dt>Device network</dt>
          <dd role="status">
            {networkOnline === null
              ? "Not reported by this device"
              : networkOnline
                ? "Online according to this device"
                : "Offline according to this device"}
          </dd>
          <small>
            Network status alone does not confirm the server is reachable.
          </small>
        </div>
        <div>
          <dt>TA-DA server</dt>
          <dd role="status">{serverStatus}</dd>
          {serverIdentity && <small>Workspace ID · {serverIdentity}</small>}
        </div>
        <div>
          <dt>Sign-in</dt>
          <dd role="status">{authenticationStatus}</dd>
        </div>
        <div>
          <dt>Authoritative records</dt>
          <dd role="status">{formatConnectionTime(authoritativeResponseAt)}</dd>
        </div>
      </dl>
      {address && (
        <div className="connection-address">
          <div>
            <strong>Workspace address</strong>
            <code>{address}</code>
            <small>{connectionAddressHint(address)}</small>
          </div>
          <button
            type="button"
            className="button secondary"
            onClick={() => void copyAddress()}
          >
            {copied ? (
              <Check size={16} aria-hidden="true" />
            ) : (
              <Clipboard size={16} aria-hidden="true" />
            )}
            {copied ? "Copied" : "Copy address"}
          </button>
        </div>
      )}
      {onCheck && (
        <div className="studio-nav">
          <button
            type="button"
            className="button secondary"
            disabled={checking}
            onClick={onCheck}
          >
            {checking ? "Checking…" : "Check connection"}
          </button>
        </div>
      )}
      {error && <DataError error={error} />}
      {copyError && <p role="status">{copyError}</p>}
      <p className="muted">
        A responding server, a successful sign-in, and a successful record
        request are separate checks. Previously loaded records may be stale
        after a connection loss. Connected edits are not queued and never fall
        back to Standalone data.
      </p>
      <p className="muted">{supportedNotificationSummary()}</p>
      <details className="connection-device-guide">
        <summary>Server start, stop, and troubleshooting</summary>
        <p>
          This build can test a configured TA-DA server, but it does not start,
          restart, or stop the server process. The server binary is not bundled
          with the desktop app, so TA-DA cannot safely claim ownership of a
          separately started process or prevent duplicates across app restarts.
        </p>
        <p>
          Start or stop the server using the setup chosen by its owner. If its
          address does not respond, check that process and its startup log. A
          port conflict needs to be resolved in that server setup; TA-DA will
          not kill another process or retry a different port automatically.
        </p>
        <p>
          The included server listens on this computer only. A phone needs an
          owner-configured private HTTPS path to reach it; installing the PWA
          does not add that network path. Do not use public port forwarding or
          disable security controls.
        </p>
      </details>
      <WorkspaceDeviceGuide />
    </section>
  );
}

export function WorkspaceDeviceGuide() {
  return (
    <details className="connection-device-guide">
      <summary>Set up a phone, tablet, or another computer</summary>
      <ol>
        <li>
          The workspace server must be running and reachable from that device.
        </li>
        <li>
          Use the same verified HTTPS address. Network access requires an
          owner-managed private route; TA-DA does not open a public port or
          change firewall settings.
        </li>
        <li>
          Sign in on the other device with an authorized workspace access key.
          Installing TA-DA does not connect to the server or sign you in.
        </li>
      </ol>
      <p className="muted">
        {installGuidance(navigator.userAgent)} Install prompts depend on the
        browser and secure HTTPS setup. TA-DA is not published in an app store.
      </p>
      <p className="muted">
        If a phone needs a scannable address, copy the address here and enter it
        manually. TA-DA does not create a QR code or include credentials in a
        share link.
      </p>
    </details>
  );
}
