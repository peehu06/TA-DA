import { create } from "zustand";
import { call, message } from "../../services/storage";
import { sessionExpired, webWorkspace } from "../../services/web-workspace";

export interface BackupSummary {
  fingerprint: string;
  createdAt: number;
  appVersion: string;
  schemaVersion: number;
  mediaCount: number;
  includesPcActivity: boolean;
  bytes: number;
  encrypted: boolean;
}

export type Group =
  | "tasks"
  | "study"
  | "skills"
  | "focus"
  | "meditation"
  | "habits"
  | "reading"
  | "plans";
export type DeleteGroup =
  | "journal"
  | "mood"
  | "habitHistory"
  | "focusHistory"
  | "planner"
  | "unreferencedMedia"
  | "all";
interface Export {
  groups: Group[];
}
interface Deletion {
  group: DeleteGroup;
  confirmed: boolean;
  includeActivity: boolean;
  recoveryPassword: string;
}
interface RestoreReceipt {
  recoveryFile: string;
}
type DesktopAction =
  | { type: "backup"; includeActivity: boolean; password: string }
  | { type: "inspect"; password: string }
  | { type: "protectionStatus" }
  | { type: "protect"; activity: boolean; confirmed: boolean; password: string }
  | {
      type: "restore";
      fingerprint: string;
      confirmed: boolean;
      includeActivity: boolean;
      password: string;
      recoveryPassword: string;
    }
  | { type: "delete"; input: Deletion }
  | { type: "export"; input: Export };

async function webRequest(
  path: string,
  input?: BodyInit,
  headers?: HeadersInit,
) {
  let response: Response;
  try {
    response = await fetch(path, {
      cache: "no-store",
      method: input === undefined ? "GET" : "POST",
      body: input,
      headers,
    });
  } catch {
    throw "Could not reach the shared workspace.";
  }
  if (response.status === 401) window.dispatchEvent(new Event(sessionExpired));
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    throw body &&
      typeof body === "object" &&
      "message" in body &&
      typeof body.message === "string"
      ? body.message
      : response.status === 413
        ? "The workspace upload limit rejected this backup."
        : "Could not complete this workspace request.";
  }
  return response;
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function desktop<T>(action: DesktopAction) {
  return call<T>("desktop_data", { action });
}

function archiveRequest(file: File, ...passwords: [string, string]) {
  const encoder = new TextEncoder();
  const parts: BlobPart[] = [];
  for (const password of passwords) {
    const encoded = encoder.encode(password);
    if (encoded.length > 1024)
      throw "Passwords can use at most 1,024 UTF-8 bytes.";
    const header = new ArrayBuffer(2);
    new DataView(header).setUint16(0, encoded.length, true);
    parts.push(header, encoded);
  }
  return new Blob([...parts, file], { type: "application/octet-stream" });
}

export interface DatabaseStatus {
  encrypted: boolean;
  upgradeAvailable: boolean;
  legacyMediaFiles: number;
}
interface ProtectionStatus {
  primary: DatabaseStatus;
  activity?: DatabaseStatus;
}

interface DataStore {
  busy: boolean;
  error: string;
  backup: (
    includeActivity: boolean,
    password: string,
  ) => Promise<string | undefined>;
  inspect: (
    password: string,
    file?: File,
  ) => Promise<BackupSummary | null | undefined>;
  restore: (
    summary: BackupSummary,
    password: string,
    recoveryPassword: string,
    file?: File,
  ) => Promise<RestoreReceipt | undefined>;
  exportSelected: (input: Export) => Promise<string | undefined>;
  remove: (input: Deletion) => Promise<RestoreReceipt | undefined>;
  protection: () => Promise<ProtectionStatus | undefined>;
  protect: (
    activity: boolean,
    password: string,
  ) => Promise<{ recoveryFile: string | null } | undefined>;
}

export const useDataManagement = create<DataStore>((set, get) => {
  async function save<T>(operation: () => Promise<T>): Promise<T | undefined> {
    if (get().busy) return;
    set({ busy: true, error: "" });
    try {
      return await operation();
    } catch (error) {
      set({ error: message(error) });
    } finally {
      set({ busy: false });
    }
  }
  const backupUrl = "/api/backup";
  return {
    busy: false,
    error: "",
    backup: (includeActivity, password) =>
      save(async () => {
        if (webWorkspace) {
          const response = await webRequest(
            backupUrl,
            JSON.stringify({ password }),
            { "Content-Type": "application/json" },
          );
          download(await response.blob(), "ta-da-workspace.tada");
          return "Workspace backup downloaded.";
        }
        const result = await desktop<{ fileName: string } | null>({
          type: "backup",
          includeActivity,
          password,
        });
        return result ? `Saved ${result.fileName}.` : "";
      }),
    inspect: (password, file) =>
      save(async () => {
        if (!webWorkspace)
          return desktop<BackupSummary | null>({ type: "inspect", password });
        if (!file || !file.size || file.size > 256 * 1024 * 1024 + 52)
          throw "Choose a TA-DA backup up to 256 MiB.";
        return (
          await webRequest(
            `${backupUrl}/inspect`,
            archiveRequest(file, password, ""),
          )
        ).json() as Promise<BackupSummary>;
      }),
    restore: (summary, password, recoveryPassword, file) =>
      save(async () => {
        if (!webWorkspace)
          return desktop<RestoreReceipt>({
            type: "restore",
            fingerprint: summary.fingerprint,
            confirmed: true,
            includeActivity: summary.includesPcActivity,
            password,
            recoveryPassword,
          });
        if (!file) throw "Choose and review a backup first.";
        return (
          await webRequest(
            `${backupUrl}/restore`,
            archiveRequest(file, password, recoveryPassword),
            {
              "X-Tada-Restore-Confirmation": summary.fingerprint,
            },
          )
        ).json() as Promise<RestoreReceipt>;
      }),
    exportSelected: (input) =>
      save(async () => {
        if (webWorkspace) {
          const data = await call<unknown>("export_selected_data", { input });
          download(
            new Blob([JSON.stringify(data, null, 2)], {
              type: "application/json",
            }),
            "ta-da-records.json",
          );
          return "Records downloaded.";
        }
        const result = await desktop<{ fileName: string } | null>({
          type: "export",
          input,
        });
        return result ? `Saved ${result.fileName}.` : "";
      }),
    remove: (input) =>
      save(async () => {
        if (!webWorkspace)
          return desktop<RestoreReceipt>({ type: "delete", input });
        return (
          await webRequest(
            "/api/workspace-data/delete",
            JSON.stringify(input),
            { "Content-Type": "application/json" },
          )
        ).json() as Promise<RestoreReceipt>;
      }),
    protection: () =>
      save(async () =>
        webWorkspace
          ? ((
              await webRequest("/api/protection")
            ).json() as Promise<ProtectionStatus>)
          : desktop<ProtectionStatus>({ type: "protectionStatus" }),
      ),
    protect: (activity, password) =>
      save(async () =>
        webWorkspace
          ? ((
              await webRequest(
                "/api/protection",
                JSON.stringify({ password, confirmed: true }),
                { "Content-Type": "application/json" },
              )
            ).json() as Promise<{ recoveryFile: string | null }>)
          : desktop<{ recoveryFile: string | null }>({
              type: "protect",
              activity,
              confirmed: true,
              password,
            }),
      ),
  };
});
