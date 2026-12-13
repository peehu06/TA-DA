import { useState } from "react";
import { Archive, Download, FileCheck2, Trash2 } from "lucide-react";
import { Link } from "react-router";
import { DataError } from "../../components/State";
import { Dialog, DialogClose } from "../../components/ui/dialog";
import { webWorkspace } from "../../services/web-workspace";
import { windowsActivity } from "../activity/activity-store";
import {
  useDataManagement,
  type BackupSummary,
  type DeleteGroup,
  type Group,
} from "./data-store";

const groups: Record<Group, string> = {
  tasks: "Tasks",
  study: "Study records",
  skills: "Skill records",
  focus: "Focus history",
  meditation: "Meditation history",
  habits: "Habit history",
  reading: "Reading records",
  plans: "Monthly plans",
};
const deletions: Record<DeleteGroup, string> = {
  journal: "Journal history and saved thoughts",
  mood: "Mood history",
  habitHistory: "Habit and water history",
  focusHistory: "Focus history",
  planner: "All monthly plans",
  unreferencedMedia: "Unreferenced Dreamscape media",
  all: "All workspace data",
};
const receiptKey = "tada:recovery-receipt";

function selected<T>(current: T[], value: T, checked: boolean) {
  return checked
    ? [...current, value]
    : current.filter((item) => item !== value);
}

export function DataManagement() {
  const { busy, error, backup, inspect, restore, exportSelected, remove } =
    useDataManagement();
  const [backupPc, setBackupPc] = useState(false);
  const [wipePc, setWipePc] = useState(false);
  const [normal, setNormal] = useState<Group[]>([]);
  const [file, setFile] = useState<File>();
  const [summary, setSummary] = useState<BackupSummary | null>(null);
  const [deleteGroup, setDeleteGroup] = useState<DeleteGroup>("journal");
  const [deleting, setDeleting] = useState(false);
  const [phrase, setPhrase] = useState("");
  const [backupPassword, setBackupPassword] = useState("");
  const [backupConfirmation, setBackupConfirmation] = useState("");
  const [archivePassword, setArchivePassword] = useState("");
  const [recoveryPassword, setRecoveryPassword] = useState("");
  const [recoveryConfirmation, setRecoveryConfirmation] = useState("");
  const ready = (password: string, confirmation: string) =>
    Array.from(password).length >= 12 && password === confirmation;
  const recoveryReady = ready(recoveryPassword, recoveryConfirmation);
  function clearRecovery() {
    setRecoveryPassword("");
    setRecoveryConfirmation("");
  }
  const recoveryFields = (
    <div className="form-stack">
      <label>
        New recovery backup password
        <input
          type="password"
          autoComplete="new-password"
          maxLength={1024}
          value={recoveryPassword}
          onChange={(e) => setRecoveryPassword(e.target.value)}
        />
      </label>
      <label>
        Confirm recovery backup password
        <input
          type="password"
          autoComplete="new-password"
          maxLength={1024}
          value={recoveryConfirmation}
          onChange={(e) => setRecoveryConfirmation(e.target.value)}
        />
      </label>
      <p className="muted">
        Use at least 12 characters and keep the password separately. TA-DA
        cannot recover it.
      </p>
    </div>
  );
  const [status, setStatus] = useState("");
  const [receipt] = useState(() => {
    const saved = window.sessionStorage.getItem(receiptKey);
    window.sessionStorage.removeItem(receiptKey);
    return saved;
  });
  function finish(label: string, recoveryFile: string) {
    window.sessionStorage.setItem(
      receiptKey,
      `${label} · Recovery backup: recovery-backups/${recoveryFile}`,
    );
    window.location.reload();
  }
  function closeRestore() {
    setSummary(null);
    setPhrase("");
    setArchivePassword("");
    clearRecovery();
  }
  function closeDeletion() {
    setDeleting(false);
    setPhrase("");
    clearRecovery();
  }
  return (
    <>
      <section className="surface form-stack" id="settings-backup">
        <h2>
          <Archive size={20} aria-hidden="true" /> Backup and restore
        </h2>
        <p className="muted">
          {webWorkspace
            ? "Download a copy of this server’s database and its Dreamscape media."
            : "Choose where to save a local copy of your database, images, and attachments."}{" "}
          New backups encrypt the database, attachments and media with the
          password you choose.
        </p>
        {windowsActivity && (
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={backupPc}
              onChange={(event) => setBackupPc(event.target.checked)}
            />{" "}
            Include this PC’s separate activity data in this backup
          </label>
        )}
        <div className="studio-fields">
          <label>
            New backup password
            <input
              type="password"
              autoComplete="new-password"
              maxLength={1024}
              value={backupPassword}
              onChange={(e) => setBackupPassword(e.target.value)}
            />
          </label>
          <label>
            Confirm backup password
            <input
              type="password"
              autoComplete="new-password"
              maxLength={1024}
              value={backupConfirmation}
              onChange={(e) => setBackupConfirmation(e.target.value)}
            />
          </label>
        </div>
        <p className="muted">
          Use at least 12 characters. Keep the password somewhere separate from
          the backup.
        </p>
        <div className="studio-nav">
          <button
            className="button primary"
            disabled={busy || !ready(backupPassword, backupConfirmation)}
            onClick={async () => {
              const saved = await backup(backupPc, backupPassword);
              if (saved) {
                setStatus(saved);
                setBackupPassword("");
                setBackupConfirmation("");
              }
            }}
          >
            <Archive size={16} />{" "}
            {webWorkspace ? "Download workspace backup" : "Create backup"}
          </button>
        </div>
        <h3>Review a backup</h3>
        <label>
          Archive password
          <input
            type="password"
            autoComplete="off"
            maxLength={1024}
            value={archivePassword}
            onChange={(e) => setArchivePassword(e.target.value)}
          />
        </label>
        <p className="muted">
          Leave the password blank for a legacy plaintext archive.
        </p>
        {webWorkspace && (
          <label>
            Backup file
            <input
              type="file"
              accept=".tada"
              disabled={busy}
              onChange={(event) => {
                setFile(event.target.files?.[0]);
                setSummary(null);
              }}
            />
          </label>
        )}
        <p className="muted">
          {webWorkspace
            ? "Review sends the selected file to this workspace server for validation. Restoring replaces records for every connected browser."
            : "Review validates the file on this PC before you decide whether to replace local records."}
        </p>
        <div>
          <button
            className="button secondary"
            disabled={busy || (webWorkspace && !file)}
            onClick={async () => {
              const result = await inspect(archivePassword, file);
              if (result) {
                setPhrase("");
                clearRecovery();
                setSummary(result);
              }
            }}
          >
            <FileCheck2 size={16} />{" "}
            {webWorkspace
              ? "Review backup on this server"
              : "Choose a backup to review"}
          </button>
        </div>
        {receipt && <p role="status">{receipt}</p>}
        {status && <p role="status">{status}</p>}
        {busy && <p role="status">Working with your data…</p>}
        {error && !summary && !deleting && <DataError error={error} />}
      </section>
      <section className="surface form-stack">
        <h2>
          <Download size={20} aria-hidden="true" /> Export selected records
        </h2>
        <p className="muted">
          JSON exports contain progress fields such as dates, durations, and
          completion status. Use an encrypted backup for full records.
        </p>
        <div className="studio-fields">
          {(Object.keys(groups) as Group[]).map((group) => (
            <label key={group} className="checkbox-label">
              <input
                type="checkbox"
                checked={normal.includes(group)}
                onChange={(event) =>
                  setNormal(selected(normal, group, event.target.checked))
                }
              />
              {groups[group]}
            </label>
          ))}
        </div>
        <div className="studio-nav">
          <button
            className="button secondary"
            disabled={busy || normal.length === 0}
            onClick={async () => {
              const saved = await exportSelected({
                groups: normal,
              });
              if (saved) setStatus(saved);
            }}
          >
            Export JSON
          </button>
          <Link className="button secondary" to="/journey">
            Progress reports in My Journey
          </Link>
        </div>
      </section>
      <section className="surface form-stack">
        <h2>
          <Trash2 size={20} aria-hidden="true" /> Delete data
        </h2>
        <p className="muted">
          TA-DA creates a recovery backup before bulk deletion. Copies can still
          exist in backups and on storage media.
        </p>
        <label>
          Records to delete
          <select
            value={deleteGroup}
            onChange={(event) =>
              setDeleteGroup(event.target.value as DeleteGroup)
            }
          >
            {(Object.keys(deletions) as DeleteGroup[]).map((group) => (
              <option key={group} value={group}>
                {deletions[group]}
              </option>
            ))}
          </select>
        </label>
        {deleteGroup === "all" && windowsActivity && (
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={wipePc}
              onChange={(event) => setWipePc(event.target.checked)}
            />{" "}
            Also reset this PC’s activity and include it in the local recovery
            backup
          </label>
        )}
        <div className="studio-nav">
          <button
            className="button danger"
            disabled={busy}
            onClick={() => {
              setPhrase("");
              clearRecovery();
              setDeleting(true);
            }}
          >
            Review deletion
          </button>
          <Link className="button secondary" to="/comfort">
            Manage individual journal entries
          </Link>
          <Link className="button secondary" to="/dreamscape">
            Manage vision boards and their images
          </Link>
          <Link className="button secondary" to="/plan">
            Manage individual plans
          </Link>
        </div>
      </section>
      {summary && (
        <Dialog
          title="Replace workspace data?"
          description="TA-DA will save a recovery backup before replacing the records in this edition."
          busy={busy}
          dirty={Boolean(
            archivePassword ||
            recoveryPassword ||
            recoveryConfirmation ||
            phrase,
          )}
          onClose={closeRestore}
        >
          <dl className="studio-shortcuts">
            <div>
              <dt>Archive protection</dt>
              <dd>
                {summary.encrypted
                  ? "Password encrypted"
                  : "Legacy plaintext file. Keep it private."}
              </dd>
            </div>
            <div>
              <dt>Backup date</dt>
              <dd>{new Date(summary.createdAt).toLocaleString()}</dd>
            </div>
            <div>
              <dt>Application and schema</dt>
              <dd>
                TA-DA {summary.appVersion} · {summary.schemaVersion}
              </dd>
            </div>
            <div>
              <dt>Included data</dt>
              <dd>
                Database and attachments · {summary.mediaCount} Dreamscape files
                · {(summary.bytes / 1024 / 1024).toFixed(1)} MiB
                {summary.includesPcActivity ? " · PC Activity included" : ""}
              </dd>
            </div>
          </dl>
          {recoveryFields}
          <label className="form-stack">
            Type RESTORE to confirm
            <input
              value={phrase}
              onChange={(event) => setPhrase(event.target.value)}
              data-initial-focus
            />
          </label>
          {error && <DataError error={error} />}
          <div className="form-actions">
            <DialogClose className="button secondary" disabled={busy}>
              Cancel
            </DialogClose>
            <button
              className="button danger"
              disabled={busy || !recoveryReady || phrase !== "RESTORE"}
              onClick={async () => {
                const restored = await restore(
                  summary,
                  archivePassword,
                  recoveryPassword,
                  file,
                );
                if (restored)
                  finish("Workspace restored.", restored.recoveryFile);
              }}
            >
              Restore and replace
            </button>
          </div>
        </Dialog>
      )}
      {deleting && (
        <Dialog
          title={`Delete ${deletions[deleteGroup].toLowerCase()}?`}
          description="This removes records from the current workspace and keeps the recovery backup in its private data folder."
          busy={busy}
          dirty={Boolean(recoveryPassword || recoveryConfirmation || phrase)}
          onClose={closeDeletion}
        >
          <label className="form-stack">
            Type DELETE to confirm
            <input
              value={phrase}
              onChange={(event) => setPhrase(event.target.value)}
              data-initial-focus
            />
          </label>
          {recoveryFields}
          {error && <DataError error={error} />}
          <div className="form-actions">
            <DialogClose className="button secondary" disabled={busy}>
              Cancel
            </DialogClose>
            <button
              className="button danger"
              disabled={busy || !recoveryReady || phrase !== "DELETE"}
              onClick={async () => {
                const result = await remove({
                  group: deleteGroup,
                  confirmed: true,
                  includeActivity: deleteGroup === "all" && wipePc,
                  recoveryPassword,
                });
                if (result)
                  finish("Selected data deleted.", result.recoveryFile);
              }}
            >
              Delete selected data
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}
