import { useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { DataError } from "../../components/State";
import { Dialog, DialogClose } from "../../components/ui/dialog";
import { webWorkspace } from "../../services/web-workspace";
import { windowsActivity } from "../activity/activity-store";
import { useDataManagement, type DatabaseStatus } from "./data-store";

export function DataProtection() {
  const { protection, protect, busy, error } = useDataManagement();
  const [status, setStatus] = useState<{
    primary: DatabaseStatus;
    activity?: DatabaseStatus;
  }>();
  const [selected, setSelected] = useState<"primary" | "activity" | null>(null);
  const [password, setPassword] = useState("");
  const [verify, setVerify] = useState("");
  const [phrase, setPhrase] = useState("");
  const [receipt, setReceipt] = useState("");
  const [loadError, setLoadError] = useState(false);
  useEffect(() => {
    if (!webWorkspace && !windowsActivity) return;
    let active = true;
    void protection().then((data) => {
      if (active) {
        setStatus(data);
        setLoadError(!data);
      }
    });
    return () => {
      active = false;
    };
  }, [protection]);
  function close() {
    setSelected(null);
    setPassword("");
    setVerify("");
    setPhrase("");
  }
  function describe(value?: DatabaseStatus) {
    if (!value) return loadError ? "Status unavailable" : "Checking…";
    return value.encrypted
      ? "SQLCipher encryption enabled"
      : "Legacy SQLite stores records in plaintext";
  }
  return (
    <section id="settings-protection" className="surface form-stack">
      <h2>
        <ShieldCheck size={20} aria-hidden="true" /> Data Protection
      </h2>
      <dl className="studio-shortcuts privacy-items">
        <div>
          <dt>Workspace database</dt>
          <dd>{describe(status?.primary)}</dd>
        </div>
        {windowsActivity && (
          <div>
            <dt>PC Activity database</dt>
            <dd>{describe(status?.activity)}</dd>
          </div>
        )}
        <div>
          <dt>New backup files</dt>
          <dd>Password protected, including recovery backups</dd>
        </div>
      </dl>
      <p className="muted">
        {webWorkspace
          ? "The server unlocks the database for signed-in clients. The host can read records while the service is running. Use HTTPS for remote access."
          : "Windows protects the database key for your Windows account. Use a password-protected backup to recover on another device."}
      </p>
      <p className="muted">
        Older backups and exported board images can contain readable private
        information. Store your backup password separately. TA-DA cannot recover
        a forgotten password.
      </p>
      {!!status?.primary.legacyMediaFiles && (
        <p className="muted">
          Legacy Dreamscape files remain in the data directory. Migration moves
          referenced images into the database. Earlier copies can still exist in
          backups or filesystem history.
        </p>
      )}
      {webWorkspace &&
        status?.primary &&
        !status.primary.encrypted &&
        !status.primary.upgradeAvailable && (
          <p className="muted">
            The workspace owner must configure a host-only database key file
            before enabling encryption.
          </p>
        )}
      <div className="studio-nav">
        {status?.primary.upgradeAvailable && (
          <button
            className="button secondary"
            disabled={busy}
            onClick={() => setSelected("primary")}
          >
            Encrypt workspace database
          </button>
        )}
        {status?.activity?.upgradeAvailable && (
          <button
            className="button secondary"
            disabled={busy}
            onClick={() => setSelected("activity")}
          >
            Encrypt PC Activity database
          </button>
        )}
      </div>
      {receipt && <p role="status">{receipt}</p>}
      {loadError && (
        <DataError
          error={error || "Could not check the database encryption status."}
          retry={async () => {
            const data = await protection();
            setStatus(data);
            setLoadError(!data);
          }}
        />
      )}
      {selected && (
        <Dialog
          title="Encrypt the existing database?"
          description="TA-DA creates and verifies an encrypted recovery backup before replacing the database. Keep the password somewhere safe before continuing."
          busy={busy}
          dirty={Boolean(password || verify || phrase)}
          onClose={close}
        >
          <div className="form-stack">
            <label>
              Recovery backup password
              <input
                type="password"
                autoComplete="new-password"
                maxLength={1024}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            <label>
              Confirm recovery backup password
              <input
                type="password"
                autoComplete="new-password"
                maxLength={1024}
                value={verify}
                onChange={(e) => setVerify(e.target.value)}
              />
            </label>
            <label>
              Type ENCRYPT to confirm
              <input
                value={phrase}
                data-initial-focus
                onChange={(e) => setPhrase(e.target.value)}
              />
            </label>
            {error && <DataError error={error} />}
            <div className="form-actions">
              <DialogClose className="button secondary" disabled={busy}>
                Cancel
              </DialogClose>
              <button
                className="button primary"
                disabled={
                  busy ||
                  Array.from(password).length < 12 ||
                  password !== verify ||
                  phrase !== "ENCRYPT"
                }
                onClick={async () => {
                  const result = await protect(
                    selected === "activity",
                    password,
                  );
                  if (!result) return;
                  setReceipt(
                    result.recoveryFile
                      ? `Encrypted recovery backup saved to recovery-backups/${result.recoveryFile}`
                      : "Database already encrypted.",
                  );
                  close();
                  const data = await protection();
                  setStatus(data);
                  setLoadError(!data);
                }}
              >
                Encrypt database
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </section>
  );
}
