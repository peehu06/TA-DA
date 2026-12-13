import { invoke, isTauri } from "@tauri-apps/api/core";
import { call } from "../../services/storage";
import { webWorkspace } from "../../services/web-workspace";
import { useWorkspaceMode } from "../workspace/workspace-mode";

export const WIDTH = 1600;
export const HEIGHT = 1000;
export const resolutions = [1600, 1920, 2560, 3200];
export const imageTypes =
  ".png,.jpg,.jpeg,.jfif,.webp,image/png,image/jpeg,image/webp";
export const templates = {
  futureEra: "My Future Era",
  academicDreams: "Academic Dreams",
  careerVision: "Career Vision",
  littleThings: "Little Things I Love",
  peacefulLife: "My Peaceful Life",
  creativeGoals: "Creative Goals",
  blank: "Blank Canvas",
} as const;
export const templateDescriptions: Record<keyof typeof templates, string> = {
  futureEra: "A spacious page for possibilities and gentle next steps.",
  academicDreams: "Collect subjects, questions, and ideas you want to explore.",
  careerVision: "Reflect on meaningful work, strengths, and directions.",
  littleThings: "Keep small joys and favorite details close at hand.",
  peacefulLife: "Gather the places and rituals that help you feel at home.",
  creativeGoals: "Make room for projects, experiments, and new ideas.",
  blank: "Begin with an open canvas and choose every element yourself.",
};
export const fonts = {
  fraunces: "Fraunces Variable",
  sans: "DM Sans Variable",
  mono: "Consolas",
} as const;
export const targetNames = {
  task: "Task",
  subject: "Subject",
  skill: "Skill",
  goal: "Learning goal",
  monthlyPlan: "Monthly plan",
  monthlyGoal: "Monthly goal",
} as const;

export type LinkKind = keyof typeof targetNames;
export type BoardLink = { kind: LinkKind; id: string };
export type Target = BoardLink & { title: string };
export type Appearance = {
  background: string;
  accent: string;
  gradient: boolean;
  stars: boolean;
  guides: boolean;
};
export type ImageContent = {
  kind: "image";
  assetId: string;
  zoom: number;
  cropX: number;
  cropY: number;
};
export type TextContent = {
  kind: "text";
  text: string;
  font: keyof typeof fonts;
  size: number;
  color: string;
  align: "left" | "center" | "right";
};
export type StickerContent = {
  kind: "sticker";
  sticker: string;
  color: string;
};
export type Content = ImageContent | TextContent | StickerContent;
export type Geometry = {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
};
export type Item = Geometry & {
  id: string;
  content: Content;
  link: BoardLink | null;
};
export type Layout = { appearance: Appearance; items: Item[] };
export type Asset = { id: string; name: string; width: number; height: number };
export interface Board {
  id: string;
  title: string;
  description: string;
  archivedAt: number | null;
  coverAssetId: string | null;
  revision: number;
  favorite: boolean;
  updatedAt: number;
  layout: Layout;
  assets: Asset[];
}
export interface LetterInput {
  title: string;
  body: string;
  writtenOn: string;
  readOn: string | null;
  reminderMinute: number | null;
}
export interface Letter extends LetterInput {
  id: string;
  reminderId: string | null;
}
export interface DreamData {
  boards: Board[];
  targets: Target[];
  letters: Letter[];
  revision?: string;
}
export type DreamAction =
  | {
      type: "createBoard";
      id?: string;
      title: string;
      description: string;
      template: keyof typeof templates;
    }
  | { type: "editBoard"; id: string; title: string; description: string }
  | { type: "duplicate"; id: string; newId?: string }
  | { type: "deleteBoard"; id: string }
  | { type: "archive"; id: string; archived: boolean }
  | { type: "favorite"; id: string; favorite: boolean }
  | { type: "cover"; id: string; assetId: string | null }
  | { type: "removeAsset"; id: string; assetId: string }
  | ({ type: "saveLetter"; id: string | null } & LetterInput)
  | { type: "deleteLetter"; id: string };

const connectedDreamscape = () =>
  webWorkspace || useWorkspaceMode.getState().mode === "connected";
let connectedRevision: string | null = null;
let legacyRevision: string | null = null;
let pendingDreamUpdate: {
  fingerprint: string;
  action: DreamAction;
  expectedRevision: string;
  requestId: string;
} | null = null;
let pendingLetterUpdate: {
  fingerprint: string;
  action: DreamAction;
  expectedRevision: string;
  requestId: string;
} | null = null;
const pendingLayouts = new Map<
  string,
  { fingerprint: string; expectedRevision: string; requestId: string }
>();
type UploadRetry = {
  boardId: string;
  assetId: string;
  requestId: string;
  expectedRevision: string;
  uploadedAsset?: Asset;
};
const uploadRequests = new Map<string, UploadRetry>();
const uploadControllers = new Map<string, AbortController>();
function requestId() {
  return globalThis.crypto.randomUUID();
}
function fileRequestKey(boardId: string, file: File) {
  return `${dreamMediaScope()}\u0000${boardId}\u0000${file.name}\u0000${file.size}\u0000${file.lastModified}`;
}

export function dreamMediaScope() {
  const workspace = useWorkspaceMode.getState();
  if (webWorkspace)
    return `web:${globalThis.location?.origin ?? "current-origin"}`;
  if (workspace.mode === "connected")
    return `connected:${workspace.origin ?? "unknown"}:${workspace.serverId ?? "unknown"}`;
  return "standalone";
}

export function blobPayload(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== "string" || !reader.result.includes(","))
        reject("Could not read this image.");
      else resolve(reader.result.slice(reader.result.indexOf(",") + 1));
    };
    reader.onerror = () => reject("Could not read this image.");
    reader.onabort = () => reject("Reading this image was interrupted.");
    reader.readAsDataURL(blob);
  });
}

export const dreamStorage = {
  async present(enabled: boolean) {
    if (!webWorkspace) return call<void>("set_dream_presentation", { enabled });
    try {
      if (enabled) await document.documentElement.requestFullscreen?.();
      else if (document.fullscreenElement) await document.exitFullscreen?.();
    } catch {
      // The board also has an in-page presentation mode.
    }
  },
  async data(action?: DreamAction) {
    if (!connectedDreamscape())
      return call<{ data: DreamData; selected: string | null }>(
        "update_dreamscape",
        { action: action ?? null },
      );
    if (action?.type === "saveLetter" || action?.type === "deleteLetter") {
      if (!webWorkspace)
        throw "Future-self letters stay in this device’s private workspace and are not shared.";
      if (!legacyRevision)
        throw "Refresh Dreamscape before making a letter change.";
      const fingerprint = JSON.stringify(action);
      if (pendingLetterUpdate?.fingerprint !== fingerprint) {
        pendingLetterUpdate = {
          fingerprint,
          action,
          expectedRevision: legacyRevision,
          requestId: requestId(),
        };
      }
      const pending = pendingLetterUpdate;
      const result = await call<{ data: DreamData; selected: string | null }>(
        "legacy_dreamscape_update",
        {
          action: pending.action,
          expectedRevision: pending.expectedRevision,
          requestId: pending.requestId,
        },
      );
      legacyRevision = result.data.revision ?? null;
      pendingLetterUpdate = null;
      return result;
    }
    if (!action) {
      const data = webWorkspace
        ? await call<DreamData>("legacy_dreamscape_data")
        : await call<DreamData>("connected_dreamscape_data");
      if (webWorkspace) {
        legacyRevision = data.revision ?? null;
        const boardData = await call<DreamData>("connected_dreamscape_data");
        connectedRevision = boardData.revision ?? null;
      } else connectedRevision = data.revision ?? null;
      pendingDreamUpdate = null;
      pendingLetterUpdate = null;
      pendingLayouts.clear();
      for (const [key, retry] of uploadRequests) {
        const asset = data.boards
          .find((board) => board.id === retry.boardId)
          ?.assets.find((entry) => entry.id === retry.assetId);
        if (asset) retry.uploadedAsset = asset;
        else uploadRequests.delete(key);
      }
      return { data, selected: null };
    }
    if (!connectedRevision) throw "Refresh Dreamscape before making a change.";
    const fingerprint = JSON.stringify(action);
    if (pendingDreamUpdate?.fingerprint !== fingerprint) {
      const id = requestId();
      let sharedAction = action;
      if (action.type === "createBoard")
        sharedAction = { ...action, id: action.id ?? id };
      if (action.type === "duplicate")
        sharedAction = { ...action, newId: action.newId ?? id };
      pendingDreamUpdate = {
        fingerprint,
        action: sharedAction,
        expectedRevision: connectedRevision,
        requestId: id,
      };
    }
    const pending = pendingDreamUpdate;
    const result = await call<{ data: DreamData; selected: string | null }>(
      "connected_dreamscape_update",
      {
        action: pending.action,
        expectedRevision: pending.expectedRevision,
        requestId: pending.requestId,
      },
    );
    connectedRevision = result.data.revision ?? null;
    pendingDreamUpdate = null;
    if (!webWorkspace) return result;
    const latest = await call<DreamData>("legacy_dreamscape_data");
    legacyRevision = latest.revision ?? null;
    return { ...result, data: latest };
  },
  async layout(id: string, revision: number, layout: Layout) {
    if (!connectedDreamscape())
      return call<{ revision: number; layout: Layout }>("save_dream_layout", {
        id,
        revision,
        layout,
      });
    if (!connectedRevision)
      throw "Refresh Dreamscape before saving this layout.";
    const fingerprint = JSON.stringify([revision, layout]);
    let pending = pendingLayouts.get(id);
    if (pending?.fingerprint !== fingerprint) {
      pending = {
        fingerprint,
        expectedRevision: connectedRevision,
        requestId: requestId(),
      };
      pendingLayouts.set(id, pending);
    }
    const data = await call<DreamData>("connected_dream_layout", {
      id,
      revision,
      layout,
      expectedRevision: pending.expectedRevision,
      requestId: pending.requestId,
    });
    connectedRevision = data.revision ?? null;
    pendingLayouts.delete(id);
    if (webWorkspace) {
      const latest = await call<DreamData>("legacy_dreamscape_data");
      legacyRevision = latest.revision ?? null;
    }
    const board = data.boards.find((entry) => entry.id === id);
    if (!board)
      throw "This shared board is no longer available. Your draft is preserved.";
    return { revision: board.revision, layout: board.layout };
  },
  async importImage(
    id: string,
    file: File,
    onPhase?: (phase: "preparing" | "uploading" | "confirmed") => void,
  ) {
    onPhase?.("preparing");
    if (!file.size) throw "This file is empty.";
    if (file.size > 12 * 1024 * 1024) throw "Choose an image up to 12 MiB.";
    if (!connectedDreamscape())
      return call<Asset>("import_dream_image", {
        id,
        name: file.name,
        payload: await blobPayload(file),
      });
    if (!connectedRevision)
      throw "Refresh Dreamscape before uploading an image.";
    const key = fileRequestKey(id, file);
    const retry = uploadRequests.get(key) ?? {
      boardId: id,
      assetId: requestId(),
      requestId: requestId(),
      expectedRevision: connectedRevision,
    };
    uploadRequests.set(key, retry);
    if (retry.uploadedAsset) {
      uploadRequests.delete(key);
      onPhase?.("confirmed");
      return retry.uploadedAsset;
    }
    const controller = new AbortController();
    uploadControllers.set(retry.requestId, controller);
    try {
      const payload = await blobPayload(file);
      if (controller.signal.aborted) throw "The upload was canceled.";
      onPhase?.("uploading");
      const result = await call<{ asset: Asset; revision: string }>(
        "connected_dream_image_import",
        {
          boardId: id,
          assetId: retry.assetId,
          name: file.name,
          payload,
          expectedRevision: retry.expectedRevision,
          requestId: retry.requestId,
        },
        controller.signal,
      );
      connectedRevision = result.revision;
      if (webWorkspace) {
        const latest = await call<DreamData>("legacy_dreamscape_data");
        legacyRevision = latest.revision ?? null;
      }
      uploadRequests.delete(key);
      onPhase?.("confirmed");
      return result.asset;
    } catch (error) {
      if (
        typeof error === "string" &&
        error.includes("Shared records changed on the server.")
      )
        uploadRequests.delete(key);
      throw error;
    } finally {
      uploadControllers.delete(retry.requestId);
    }
  },
  async cancelImage(id: string, file: File) {
    const request = uploadRequests.get(fileRequestKey(id, file));
    if (!request) return;
    uploadControllers.get(request.requestId)?.abort();
    if (!webWorkspace && isTauri())
      await invoke<boolean>("workspace_cancel_request", {
        requestId: request.requestId,
      });
  },
  async image(id: string) {
    if (connectedDreamscape()) {
      const encoded = await call<string>("connected_dream_asset", { id });
      const data = Uint8Array.from(atob(encoded), (character) =>
        character.charCodeAt(0),
      );
      return new Blob([data], { type: "image/png" });
    }
    const result = await call<ArrayBuffer | number[]>("dream_asset", { id });
    const data =
      result instanceof ArrayBuffer ? result : Uint8Array.from(result);
    return new Blob([data], { type: "image/png" });
  },
  async export(name: string, blob: Blob) {
    if (webWorkspace) {
      const download = document.createElement("a");
      const url = URL.createObjectURL(blob);
      download.href = url;
      download.download = `${
        name
          .replace(/[\\/:*?"<>|]/g, "-")
          .trim()
          .slice(0, 100) || "Dreamscape"
      }.png`;
      download.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
      return download.download;
    }
    return call<string | null>("export_dream_png", {
      name,
      payload: await blobPayload(blob),
    });
  },
};
