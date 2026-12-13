import { create } from "zustand";
import {
  message,
  sharedTaskWorkspace,
  storage,
  type Preferences,
  type PreferenceImageAction,
  type Task,
  type TaskInput,
  type TaskMutation,
  type TaskSnapshot,
} from "../services/storage";

interface Universe {
  tasks: Task[];
  taskRevision: string | null;
  preferences: Preferences | null;
  loading: boolean;
  loadError: string | null;
  load: () => Promise<void>;
  refresh: () => Promise<void>;
  save: (
    input: TaskInput,
    id: string | null,
    expectedUpdatedAt?: number | null,
  ) => Promise<void>;
  complete: (
    id: string,
    completed: boolean,
    expectedUpdatedAt?: number,
  ) => Promise<void>;
  remove: (id: string, expectedUpdatedAt?: number) => Promise<void>;
  setPreferences: (input: Preferences) => Promise<void>;
  updatePreferenceImage: (action: PreferenceImageAction) => Promise<void>;
}

export const useUniverse = create<Universe>((set, get) => {
  let revision = 0;
  let writes = 0;
  let refreshAfterWrites = false;
  const pendingTaskWrites = new Map<
    string,
    { revision: string; requestId: string; recordId: string }
  >();
  async function write(operation: () => Promise<void>) {
    revision++;
    writes++;
    try {
      await operation();
    } finally {
      writes--;
      if (!writes && refreshAfterWrites) {
        refreshAfterWrites = false;
        void get().refresh();
      }
    }
  }
  const updateTask = (task: Task) =>
    set(({ tasks }) => ({
      tasks: tasks.some(({ id }) => id === task.id)
        ? tasks.map((other) => (other.id === task.id ? task : other))
        : [task, ...tasks],
    }));
  const setTaskSnapshot = (snapshot: TaskSnapshot) =>
    set({ tasks: snapshot.tasks, taskRevision: snapshot.revision ?? null });
  async function sharedTaskWrite(
    action: TaskMutation,
    fingerprint: string,
    recordId: string,
  ) {
    const expectedRevision = get().taskRevision;
    if (!expectedRevision)
      throw "Refresh tasks before saving to the shared workspace.";
    let receipt = pendingTaskWrites.get(fingerprint);
    if (!receipt) {
      if (pendingTaskWrites.size >= 128)
        throw "Review pending task requests before making more changes.";
      receipt = {
        revision: expectedRevision,
        requestId: crypto.randomUUID(),
        recordId,
      };
      pendingTaskWrites.set(fingerprint, receipt);
    }
    try {
      const snapshot = await storage.updateTasks(
        action.type === "save" ? { ...action, id: receipt.recordId } : action,
        receipt.revision,
        receipt.requestId,
      );
      pendingTaskWrites.delete(fingerprint);
      setTaskSnapshot(snapshot);
    } catch (error) {
      if (message(error).includes("changed on the server")) {
        pendingTaskWrites.delete(fingerprint);
        refreshAfterWrites = true;
      }
      throw error;
    }
  }

  return {
    tasks: [],
    taskRevision: null,
    preferences: null,
    loading: false,
    loadError: null,
    async load() {
      if (!get().preferences || get().loadError) await get().refresh();
    },
    async refresh() {
      if (get().loading || writes) return;
      const previousRevision = revision;
      set({ loading: true, loadError: null });
      try {
        const [tasks, preferences] = await Promise.allSettled([
          storage.taskSnapshot(),
          storage.preferences(),
        ]);
        if (revision === previousRevision) {
          const updates: Partial<Universe> = { loadError: null };
          if (tasks.status === "fulfilled") {
            updates.tasks = tasks.value.tasks;
            updates.taskRevision = tasks.value.revision ?? null;
          } else updates.loadError = message(tasks.reason);
          if (preferences.status === "fulfilled")
            updates.preferences = preferences.value;
          else if (!updates.loadError)
            updates.loadError = message(preferences.reason);
          set(updates);
        }
      } catch (error) {
        if (revision === previousRevision) set({ loadError: message(error) });
      } finally {
        set({ loading: false });
      }
    },
    async save(input, id, expectedUpdatedAt) {
      await write(async () => {
        if (!sharedTaskWorkspace()) {
          updateTask(await storage.save(input, id));
          return;
        }
        const task = id ? get().tasks.find((row) => row.id === id) : null;
        if (id && !task)
          throw "This task is no longer available. Refresh before editing.";
        const recordId = id ?? crypto.randomUUID();
        const action: TaskMutation = {
          type: "save",
          id: recordId,
          input,
          expectedUpdatedAt:
            expectedUpdatedAt === undefined
              ? (task?.updatedAt ?? null)
              : expectedUpdatedAt,
        };
        const fingerprint = JSON.stringify([
          "save",
          id,
          input,
          expectedUpdatedAt === undefined
            ? (task?.updatedAt ?? null)
            : expectedUpdatedAt,
        ]);
        await sharedTaskWrite(action, fingerprint, recordId);
      });
    },
    async complete(id, completed, expectedUpdatedAt) {
      await write(async () => {
        if (!sharedTaskWorkspace()) {
          updateTask(await storage.complete(id, completed));
          return;
        }
        const task = get().tasks.find((row) => row.id === id);
        if (!task) throw "This task is no longer available. Refresh tasks.";
        const action: TaskMutation = {
          type: "complete",
          id,
          completed,
          expectedUpdatedAt: expectedUpdatedAt ?? task.updatedAt,
        };
        const fingerprint = JSON.stringify(action);
        await sharedTaskWrite(action, fingerprint, id);
      });
    },
    async remove(id, expectedUpdatedAt) {
      await write(async () => {
        if (!sharedTaskWorkspace()) {
          await storage.remove(id);
          set(({ tasks }) => ({
            tasks: tasks.filter((task) => task.id !== id),
          }));
          return;
        }
        const task = get().tasks.find((row) => row.id === id);
        if (!task) throw "This task is no longer available. Refresh tasks.";
        const action: TaskMutation = {
          type: "delete",
          id,
          expectedUpdatedAt: expectedUpdatedAt ?? task.updatedAt,
        };
        const fingerprint = JSON.stringify(action);
        await sharedTaskWrite(action, fingerprint, id);
      });
    },
    async setPreferences(input) {
      await write(async () =>
        set({ preferences: await storage.setPreferences(input) }),
      );
    },
    async updatePreferenceImage(action) {
      await write(async () =>
        set({ preferences: await storage.updatePreferenceImage(action) }),
      );
    },
  };
});
