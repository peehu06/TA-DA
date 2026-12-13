import { create } from "zustand";
import { message } from "../../services/storage";
import { useReminders } from "../reminders/reminder-store";
import {
  dreamStorage,
  type Asset,
  type DreamAction,
  type DreamData,
  type Layout,
} from "./dream-service";

interface Work {
  current: Layout;
  saved: Layout;
  revision: number;
  past: Layout[];
  future: Layout[];
  group?: string;
  saving: boolean;
  error: string | null;
}
interface DreamState {
  data: DreamData | null;
  selected: string | null;
  work: Record<string, Work>;
  error: string | null;
  busy: boolean;
  busyMessage: string | null;
  select: (id: string | null) => void;
  clearError: () => void;
  sync: (action?: DreamAction) => Promise<boolean>;
  change: (
    id: string,
    change: (layout: Layout) => Layout,
    group?: string,
  ) => void;
  undo: (id: string) => void;
  redo: (id: string) => void;
  endGroup: (id: string) => void;
  flush: (id: string) => Promise<boolean>;
  discardDraft: (id: string) => Promise<boolean>;
  importImages: (id: string, files: File[]) => Promise<Asset[]>;
  cancelImport: () => Promise<void>;
}

const pending = new Map<string, Promise<boolean>>();
let activeImport: { id: string; file: File } | null = null;
let cancelImportRequested = false;

function loaded(layout: Layout, revision: number): Work {
  return {
    current: layout,
    saved: layout,
    revision,
    past: [],
    future: [],
    saving: false,
    error: null,
  };
}

function merge(
  data: DreamData,
  old: DreamState,
  removeFromUndo?: { id: string; assetId: string },
) {
  const work: Record<string, Work> = {};
  for (const board of data.boards) {
    const prior = old.work[board.id];
    if (!prior) work[board.id] = loaded(board.layout, board.revision);
    else if (
      prior.current !== prior.saved ||
      prior.saving ||
      prior.revision > board.revision
    )
      work[board.id] = prior;
    else if (prior.revision === board.revision) {
      const uses = (layout: Layout, assetId: string) =>
        layout.items.some(
          (item) =>
            item.content.kind === "image" && item.content.assetId === assetId,
        );
      const prune =
        removeFromUndo?.id === board.id ? removeFromUndo.assetId : null;
      work[board.id] = {
        ...prior,
        current: board.layout,
        saved: board.layout,
        past: prune
          ? prior.past.filter((row) => !uses(row, prune))
          : prior.past,
        future: prune
          ? prior.future.filter((row) => !uses(row, prune))
          : prior.future,
      };
    } else work[board.id] = loaded(board.layout, board.revision);
  }
  return work;
}

export const useDream = create<DreamState>((set, get) => {
  function write(id: string, alter: (value: Work) => Work) {
    const current = get().work[id];
    if (current)
      set((state) => ({ work: { ...state.work, [id]: alter(current) } }));
  }
  async function save(id: string) {
    while (true) {
      const work = get().work[id];
      if (!work || work.current === work.saved) return true;
      write(id, (row) => ({ ...row, saving: true, error: null }));
      try {
        const result = await dreamStorage.layout(
          id,
          work.revision,
          work.current,
        );
        write(id, (row) =>
          row.current === work.current
            ? {
                ...row,
                current: result.layout,
                saved: result.layout,
                revision: result.revision,
                saving: false,
              }
            : {
                ...row,
                saved: work.current,
                revision: result.revision,
                saving: true,
              },
        );
      } catch (error) {
        write(id, (row) => ({ ...row, saving: false, error: message(error) }));
        return false;
      }
    }
  }
  function flush(id: string) {
    const running = pending.get(id);
    if (running) return running;
    const request = save(id).finally(() => pending.delete(id));
    pending.set(id, request);
    return request;
  }
  function travel(id: string, forward: boolean) {
    const work = get().work[id];
    if (!work) return;
    const source = forward ? work.future : work.past;
    if (!source.length) return;
    write(id, (row) => ({
      ...row,
      current: source[source.length - 1],
      group: undefined,
      future: forward ? row.future.slice(0, -1) : [...row.future, row.current],
      past: forward ? [...row.past, row.current] : row.past.slice(0, -1),
    }));
    void flush(id);
  }

  return {
    data: null,
    selected: null,
    work: {},
    error: null,
    busy: false,
    busyMessage: null,
    async cancelImport() {
      cancelImportRequested = true;
      const active = activeImport;
      if (!active) return;
      set({
        busyMessage:
          "Canceling upload… checking whether it reached the workspace.",
      });
      await dreamStorage.cancelImage(active.id, active.file).catch(() => {});
    },
    clearError: () => set({ error: null }),
    select: (id) => set({ selected: id, error: null }),
    async sync(action) {
      if (get().busy) return false;
      set({
        busy: true,
        busyMessage: "Updating Dreamscape…",
        error: null,
      });
      try {
        if (
          action &&
          (action.type === "duplicate" ||
            action.type === "archive" ||
            action.type === "deleteBoard" ||
            action.type === "removeAsset") &&
          !(await flush(action.id))
        ) {
          set({ error: "Save the latest layout before continuing." });
          return false;
        }
        const { data, selected } = await dreamStorage.data(action);
        set((prior) => ({
          data,
          work: merge(
            data,
            prior,
            action?.type === "removeAsset" ? action : undefined,
          ),
          selected:
            selected ??
            (data.boards.some((row) => row.id === prior.selected)
              ? prior.selected
              : null),
        }));
        if (action?.type === "saveLetter" || action?.type === "deleteLetter")
          void useReminders.getState().refresh();
        return true;
      } catch (error) {
        set({ error: message(error) });
        return false;
      } finally {
        set({ busy: false, busyMessage: null });
      }
    },
    change(id, alter, group) {
      const work = get().work[id];
      if (!work) return;
      const current = alter(work.current);
      if (current === work.current) return;
      write(id, (row) => ({
        ...row,
        current,
        group,
        past:
          group && row.group === group
            ? row.past
            : [...row.past.slice(-49), row.current],
        future: [],
      }));
      void flush(id);
    },
    undo: (id) => travel(id, false),
    redo: (id) => travel(id, true),
    endGroup: (id) => write(id, (row) => ({ ...row, group: undefined })),
    flush,
    async discardDraft(id) {
      if (!(await get().sync())) return false;
      const board = get().data?.boards.find((row) => row.id === id);
      if (!board) return false;
      write(id, () => loaded(board.layout, board.revision));
      return true;
    },
    async importImages(id, files) {
      if (get().busy) {
        set({
          error:
            "Dreamscape is busy. Try again after the current operation finishes.",
        });
        return [];
      }
      set({ busy: true, error: null });
      cancelImportRequested = false;
      const assets: Asset[] = [];
      const failures: string[] = [];
      try {
        for (const [index, file] of files.entries()) {
          if (cancelImportRequested) break;
          activeImport = { id, file };
          set({
            busyMessage: `Preparing image ${index + 1} of ${files.length}…`,
          });
          try {
            const asset = await dreamStorage.importImage(id, file, (phase) =>
              set({
                busyMessage:
                  phase === "preparing"
                    ? `Checking file size and preparing image ${index + 1} of ${files.length}…`
                    : phase === "uploading"
                      ? `Uploading image ${index + 1} of ${files.length}…`
                      : `Image ${index + 1} of ${files.length} is saved and linked to this board.`,
              }),
            );
            assets.push(asset);
            set((state) => ({
              data: state.data && {
                ...state.data,
                boards: state.data.boards.map((board) =>
                  board.id === id
                    ? { ...board, assets: [asset, ...board.assets] }
                    : board,
                ),
              },
            }));
          } catch (error) {
            failures.push(`${file.name}: ${message(error)}`);
          } finally {
            activeImport = null;
          }
        }
        if (failures.length) {
          const details = failures.slice(0, 4).join(" · ");
          const extra = failures.length - 4;
          set({
            error:
              extra > 0
                ? `${details} · ${extra} more files could not be imported.`
                : details,
          });
        }
      } finally {
        activeImport = null;
        if (cancelImportRequested)
          set({
            error:
              "Upload canceled. The shared server may already have saved the current file. Refresh the library before retrying; the request receipt prevents a duplicate.",
          });
        set({ busy: false, busyMessage: null });
      }
      return assets;
    },
  };
});

if (typeof window !== "undefined")
  window.addEventListener("beforeunload", (event) => {
    if (
      Object.values(useDream.getState().work).some(
        (entry) => entry.current !== entry.saved,
      )
    )
      event.preventDefault();
  });
