import { webWorkspace } from "../../services/web-workspace";
import { useWorkspaceMode } from "./workspace-mode";

export const connectedDaily = () =>
  !webWorkspace && useWorkspaceMode.getState().mode === "connected";

export type DailyWrite = { revision?: string; requestId: string };

export function assertOrdinaryDaily(action: unknown) {
  const inspect = (value: unknown): boolean => {
    if (!value || typeof value !== "object") return false;
    return Object.entries(value).some(
      ([key, item]) =>
        ((key === "notes" || key === "body") && item !== "") || inspect(item),
    );
  };
  const type = (action as { type?: string }).type;
  const mediaKind = (action as { kind?: string }).kind;
  const blockedMedia =
    (type === "saveImage" || type === "removeImage") && mediaKind !== "book";
  if (type === "saveReflection" || blockedMedia || inspect(action))
    throw "Private notes, reflections, and non-book media are unavailable in Connected Workspace.";
}
