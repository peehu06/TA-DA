import React, { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Check,
  ChevronDown,
  CircleAlert,
  Cloud,
  LoaderCircle,
  LogOut,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
} from "lucide-react";
import "@fontsource-variable/dm-sans";
import "@fontsource-variable/fraunces";
import "./style.css";
import {
  ApiError,
  usePrototypeStorage,
  type Session,
  type Category,
  type Subtask,
  type Task,
} from "./storage";

function opId() {
  return crypto.randomUUID();
}

export function App() {
  const api = usePrototypeStorage((state) => state.request);
  const [session, setSession] = useState<Session | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [subtasks, setSubtasks] = useState<Record<string, Subtask[]>>({});
  const [newTitle, setNewTitle] = useState("");
  const [newCategoryId, setNewCategoryId] = useState("");
  const [newPriority, setNewPriority] = useState<Task["priority"]>("normal");
  const [categoryName, setCategoryName] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [subtaskTitle, setSubtaskTitle] = useState("");
  const [editId, setEditId] = useState<string | null>(null);
  const [editRevision, setEditRevision] = useState(0);
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editCategoryId, setEditCategoryId] = useState("");
  const [editPriority, setEditPriority] = useState<Task["priority"]>("normal");
  const [cursor, setCursor] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [problem, setProblem] = useState("");
  const generation = useRef(0);
  const cursorRef = useRef(0);
  const controllers = useRef(new Set<AbortController>());

  const controller = useCallback(() => {
    const value = new AbortController();
    controllers.current.add(value);
    value.signal.addEventListener(
      "abort",
      () => controllers.current.delete(value),
      { once: true },
    );
    return value;
  }, []);

  const request = useCallback(
    async <T,>(path: string, init: RequestInit = {}): Promise<T> => {
      const ownGeneration = generation.current;
      const abort = controller();
      try {
        const result = await api<T>(path, { ...init, signal: abort.signal });
        if (abort.signal.aborted || ownGeneration !== generation.current)
          throw new DOMException("The workspace changed.", "AbortError");
        return result;
      } catch (error) {
        if (abort.signal.aborted || ownGeneration !== generation.current)
          throw new DOMException("The workspace changed.", "AbortError");
        throw error;
      } finally {
        controllers.current.delete(abort);
      }
    },
    [api, controller],
  );

  const clearWorkspaceState = useCallback(() => {
    for (const value of controllers.current) value.abort();
    controllers.current.clear();
    setTasks([]);
    setCategories([]);
    setSubtasks({});
    setExpanded(null);
    setEditId(null);
    setEditRevision(0);
    setNewTitle("");
    setNewCategoryId("");
    setNewPriority("normal");
    setCategoryName("");
    setSubtaskTitle("");
    setEditTitle("");
    setEditDescription("");
    setEditCategoryId("");
    setEditPriority("normal");
    cursorRef.current = 0;
    setCursor(0);
    setSession(null);
    setLoading(false);
    setBusy(false);
  }, []);

  const refresh = useCallback(
    async (expectedGeneration = generation.current) => {
      const abort = controller();
      try {
        const [nextTasks, nextCategories, changes] = await Promise.all([
          api<Task[]>("/api/tasks", { signal: abort.signal }),
          api<Category[]>("/api/categories", { signal: abort.signal }),
          api<{ nextCursor: number }>(`/api/sync?after=${cursorRef.current}`, {
            signal: abort.signal,
          }),
        ]);
        if (expectedGeneration !== generation.current || abort.signal.aborted)
          return false;
        setTasks(nextTasks);
        setCategories(nextCategories);
        cursorRef.current = changes.nextCursor;
        setCursor(changes.nextCursor);
        setProblem("");
        setNotice("Workspace refreshed from the local server.");
        return true;
      } catch (error) {
        if (abort.signal.aborted || expectedGeneration !== generation.current)
          return false;
        if (error instanceof ApiError && error.status === 401) {
          generation.current += 1;
          clearWorkspaceState();
          setProblem(
            "Your synthetic session expired. Sign in again to continue.",
          );
        } else {
          setProblem(
            error instanceof Error
              ? error.message
              : "Could not refresh this workspace.",
          );
        }
        return false;
      } finally {
        controllers.current.delete(abort);
        if (expectedGeneration === generation.current) setLoading(false);
      }
    },
    [api, clearWorkspaceState, controller],
  );

  useEffect(() => {
    const current = generation.current;
    const abort = controller();
    api<Session>("/api/session", { signal: abort.signal })
      .then((value) => {
        if (current !== generation.current || abort.signal.aborted) return;
        setSession(value);
        void refresh(current);
      })
      .catch((error: unknown) => {
        if (
          !abort.signal.aborted &&
          current === generation.current &&
          !(error instanceof ApiError && error.status === 401)
        ) {
          setProblem(
            "Start the local Stage 11E.2 backend, then reload this page.",
          );
        }
        if (current === generation.current && !abort.signal.aborted)
          setLoading(false);
      })
      .finally(() => controllers.current.delete(abort));
    return () => abort.abort();
  }, [api, controller, refresh]);

  async function signIn(identity: "synthetic-a" | "synthetic-b") {
    generation.current += 1;
    const ownGeneration = generation.current;
    clearWorkspaceState();
    setProblem("");
    setNotice("");
    setBusy(true);
    const abort = controller();
    try {
      const next = await api<Session>("/api/dev/session", {
        method: "POST",
        body: JSON.stringify({ identity }),
        signal: abort.signal,
      });
      if (ownGeneration !== generation.current || abort.signal.aborted) return;
      setSession(next);
      setNotice(
        `Signed in as ${next.displayName}. This is a synthetic test identity.`,
      );
      await refresh(ownGeneration);
    } catch (error) {
      if (!abort.signal.aborted && ownGeneration === generation.current) {
        setProblem(
          error instanceof Error ? error.message : "Synthetic sign-in failed.",
        );
      }
    } finally {
      controllers.current.delete(abort);
      if (ownGeneration === generation.current) setBusy(false);
    }
  }

  async function signOut() {
    generation.current += 1;
    const ownGeneration = generation.current;
    clearWorkspaceState();
    setBusy(true);
    setNotice("Signed out. Workspace records were cleared from this view.");
    setProblem("");
    const abort = controller();
    try {
      await api<void>("/api/session", {
        method: "DELETE",
        signal: abort.signal,
      });
    } catch {
      if (ownGeneration === generation.current) {
        setProblem(
          "The local view was cleared, but server sign-out could not be confirmed. Close this tab until the server is available.",
        );
      }
    } finally {
      controllers.current.delete(abort);
      if (ownGeneration === generation.current) setBusy(false);
    }
  }

  async function createTask(event: React.FormEvent) {
    event.preventDefault();
    if (!newTitle.trim()) return;
    const ownGeneration = generation.current;
    setBusy(true);
    setProblem("");
    try {
      await request("/api/tasks", {
        method: "POST",
        body: JSON.stringify({
          operationId: opId(),
          title: newTitle.trim(),
          description: "",
          categoryId: newCategoryId || null,
          priority: newPriority,
        }),
      });
      setNewTitle("");
      setNotice("Task added to this synthetic workspace.");
      await refresh(ownGeneration);
    } catch (error) {
      report(error);
    } finally {
      if (ownGeneration === generation.current) setBusy(false);
    }
  }

  async function createCategory(event: React.FormEvent) {
    event.preventDefault();
    if (!categoryName.trim()) return;
    const ownGeneration = generation.current;
    setBusy(true);
    try {
      await request("/api/categories", {
        method: "POST",
        body: JSON.stringify({
          operationId: opId(),
          name: categoryName.trim(),
        }),
      });
      setCategoryName("");
      setNotice("Category created.");
      await refresh(ownGeneration);
    } catch (error) {
      report(error);
    } finally {
      if (ownGeneration === generation.current) setBusy(false);
    }
  }

  function beginEdit(task: Task) {
    setEditId(task.id);
    setEditRevision(task.revision);
    setEditTitle(task.title);
    setEditDescription(task.description);
    setEditCategoryId(task.categoryId ?? "");
    setEditPriority(task.priority);
  }

  async function saveEdit(task: Task) {
    const ownGeneration = generation.current;
    setBusy(true);
    try {
      await request(`/api/tasks/${task.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          operationId: opId(),
          expectedRevision: editRevision,
          title: editTitle.trim(),
          description: editDescription,
          categoryId: editCategoryId || null,
          priority: editPriority,
        }),
      });
      setEditId(null);
      setNotice("Task saved with revision checking.");
      await refresh(ownGeneration);
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        if (await refresh(ownGeneration)) {
          setEditId(null);
          setProblem(
            "Another device changed this task first. The latest server copy is shown; your draft was not applied.",
          );
        }
      } else report(error);
    } finally {
      if (ownGeneration === generation.current) setBusy(false);
    }
  }

  async function setCompleted(task: Task, completed: boolean) {
    const ownGeneration = generation.current;
    setBusy(true);
    try {
      await request(`/api/tasks/${task.id}/complete`, {
        method: "POST",
        body: JSON.stringify({
          operationId: opId(),
          expectedRevision: task.revision,
          completed,
        }),
      });
      await refresh(ownGeneration);
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        if (await refresh(ownGeneration))
          setProblem(
            "That task changed on another device. Its current copy was refreshed.",
          );
      } else report(error);
    } finally {
      if (ownGeneration === generation.current) setBusy(false);
    }
  }

  async function removeTask(task: Task) {
    if (!window.confirm(`Move “${task.title}” to the deleted state?`)) return;
    const ownGeneration = generation.current;
    setBusy(true);
    try {
      await request(`/api/tasks/${task.id}`, {
        method: "DELETE",
        body: JSON.stringify({
          operationId: opId(),
          expectedRevision: task.revision,
        }),
      });
      setNotice("Task deletion was recorded for sync.");
      await refresh(ownGeneration);
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        if (await refresh(ownGeneration))
          setProblem(
            "That task changed on another device. Its current copy was refreshed.",
          );
      } else report(error);
    } finally {
      if (ownGeneration === generation.current) setBusy(false);
    }
  }

  async function toggleSubtasks(task: Task) {
    if (expanded === task.id) {
      setExpanded(null);
      return;
    }
    setExpanded(task.id);
    if (subtasks[task.id]) return;
    try {
      const value = await request<Subtask[]>(`/api/tasks/${task.id}/subtasks`);
      setSubtasks((existing) => ({ ...existing, [task.id]: value }));
    } catch (error) {
      report(error);
    }
  }

  async function addSubtask(task: Task, event: React.FormEvent) {
    event.preventDefault();
    if (!subtaskTitle.trim()) return;
    try {
      await request(`/api/tasks/${task.id}/subtasks`, {
        method: "POST",
        body: JSON.stringify({
          operationId: opId(),
          title: subtaskTitle.trim(),
        }),
      });
      setSubtaskTitle("");
      const value = await request<Subtask[]>(`/api/tasks/${task.id}/subtasks`);
      setSubtasks((existing) => ({ ...existing, [task.id]: value }));
    } catch (error) {
      report(error);
    }
  }

  async function toggleSubtask(task: Task, subtask: Subtask) {
    try {
      const response = await request<{ subtask: Subtask }>(
        `/api/subtasks/${subtask.id}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            operationId: opId(),
            expectedRevision: subtask.revision,
            completed: !subtask.completed,
          }),
        },
      );
      setSubtasks((existing) => ({
        ...existing,
        [task.id]: (existing[task.id] ?? []).map((item) =>
          item.id === subtask.id ? response.subtask : item,
        ),
      }));
    } catch (error) {
      report(error);
    }
  }

  function report(error: unknown) {
    if (error instanceof Error && error.name === "AbortError") return;
    if (error instanceof ApiError && error.status === 401) {
      generation.current += 1;
      clearWorkspaceState();
      setProblem("Your synthetic session expired. Sign in again to continue.");
      return;
    }
    setProblem(
      error instanceof Error ? error.message : "The request did not complete.",
    );
  }

  const activeTasks = tasks.filter((task) => !task.completedAt);
  const completedTasks = tasks.filter((task) => task.completedAt);

  return (
    <main className="page-shell">
      <div className="starscape" aria-hidden="true">
        <span>✦</span>
        <span>✧</span>
        <span>✦</span>
        <span>·</span>
      </div>
      <header className="topbar">
        <a
          className="brand"
          href="#top"
          aria-label="TA-DA Stage 11E.2 synthetic lab home"
        >
          <span className="brand-mark">
            <Sparkles size={19} />
          </span>
          <span>
            TA-DA <small>LOCAL LAB</small>
          </span>
        </a>
        {session ? (
          <div className="session-chip">
            <Cloud size={16} aria-hidden="true" />
            <span>
              {session.displayName} · {session.role}
            </span>
            <button
              className="icon-button"
              onClick={() => void signOut()}
              aria-label="Sign out"
              title="Sign out"
            >
              <LogOut size={17} />
            </button>
          </div>
        ) : (
          <span className="offline-pill">
            <span className="pulse" /> Isolated synthetic data
          </span>
        )}
      </header>

      <section className="hero" id="top">
        <div className="eyebrow">
          <span className="eyebrow-line" /> STAGE 11E.2 · PRIVATE LOOPBACK DEMO
        </div>
        <h1>
          Your work, <em>in its own orbit.</em>
        </h1>
        <p>
          Explore separate task spaces with fictional users. Nothing here
          imports or changes your existing TA-DA workspace.
        </p>
      </section>

      {!session ? (
        <section className="signin-panel card" aria-labelledby="signin-title">
          <div className="section-icon">
            <Sparkles size={19} />
          </div>
          <div className="signin-copy">
            <h2 id="signin-title">Choose a synthetic identity</h2>
            <p>
              This development-only sign-in has no passwords and is not
              production authentication.
            </p>
          </div>
          <div className="signin-actions">
            <button
              className="primary-button"
              onClick={() => void signIn("synthetic-a")}
              disabled={busy}
            >
              Sign in as User A
            </button>
            <button
              className="secondary-button"
              onClick={() => void signIn("synthetic-b")}
              disabled={busy}
            >
              Sign in as User B
            </button>
          </div>
          <div className="safety-note">
            <span>✦</span> Separate synthetic workspaces · loopback only · no
            cloud services
          </div>
        </section>
      ) : (
        <>
          <section className="workspace-banner card">
            <div className="planet-icon" aria-hidden="true">
              <span />
            </div>
            <div className="workspace-meta">
              <span className="label">ACTIVE WORKSPACE</span>
              <strong>{session.workspaceName}</strong>
              <code>{session.workspaceId}</code>
            </div>
            <button
              className="refresh-button"
              onClick={() => void refresh()}
              disabled={loading || busy}
            >
              {loading ? (
                <LoaderCircle className="spin" size={17} />
              ) : (
                <RefreshCw size={16} />
              )}
              Refresh from server
            </button>
            <div className="sync-status">
              <span className="live-dot" /> local server connected
            </div>
          </section>

          <section className="content-grid">
            <div className="main-column">
              <section
                className="card task-panel"
                aria-labelledby="tasks-title"
              >
                <div className="panel-heading">
                  <div>
                    <span className="label">TODAY, AT YOUR PACE</span>
                    <h2 id="tasks-title">
                      Tasks <span className="count">{activeTasks.length}</span>
                    </h2>
                  </div>
                  <div className="orbit-glyph" aria-hidden="true">
                    ✧
                  </div>
                </div>
                <form
                  className="new-task-form"
                  onSubmit={(event) => void createTask(event)}
                >
                  <label className="sr-only" htmlFor="new-task-title">
                    New task title
                  </label>
                  <input
                    id="new-task-title"
                    value={newTitle}
                    onChange={(event) => setNewTitle(event.target.value)}
                    maxLength={120}
                    placeholder="Add a small next step…"
                  />
                  <label className="sr-only" htmlFor="new-task-category">
                    Task category
                  </label>
                  <select
                    id="new-task-category"
                    value={newCategoryId}
                    onChange={(event) => setNewCategoryId(event.target.value)}
                  >
                    <option value="">No category</option>
                    {categories.map((category) => (
                      <option key={category.id} value={category.id}>
                        {category.name}
                      </option>
                    ))}
                  </select>
                  <label className="sr-only" htmlFor="new-task-priority">
                    Task priority
                  </label>
                  <select
                    id="new-task-priority"
                    value={newPriority}
                    onChange={(event) =>
                      setNewPriority(event.target.value as Task["priority"])
                    }
                  >
                    <option value="low">Gentle</option>
                    <option value="normal">Steady</option>
                    <option value="high">Important</option>
                  </select>
                  <button
                    className="add-button"
                    disabled={!newTitle.trim() || busy}
                    aria-label="Add task"
                  >
                    <Plus size={19} />
                  </button>
                </form>

                {loading && tasks.length === 0 ? (
                  <div className="empty-state">
                    <LoaderCircle className="spin" size={20} />
                    <span>Finding this workspace…</span>
                  </div>
                ) : null}
                {!loading &&
                activeTasks.length === 0 &&
                completedTasks.length === 0 ? (
                  <div className="empty-state">
                    <span className="empty-star">✧</span>
                    <strong>A little room to begin</strong>
                    <span>
                      Add a task above. It will only appear in this synthetic
                      workspace.
                    </span>
                  </div>
                ) : null}
                <div className="task-list">
                  {activeTasks.map((task) => (
                    <article className="task-row" key={task.id}>
                      {editId === task.id ? (
                        <form
                          className="edit-form"
                          onSubmit={(event) => {
                            event.preventDefault();
                            void saveEdit(task);
                          }}
                        >
                          <label
                            className="sr-only"
                            htmlFor={`edit-title-${task.id}`}
                          >
                            Edit task title
                          </label>
                          <input
                            id={`edit-title-${task.id}`}
                            value={editTitle}
                            maxLength={120}
                            onChange={(event) =>
                              setEditTitle(event.target.value)
                            }
                          />
                          <label
                            className="sr-only"
                            htmlFor={`edit-description-${task.id}`}
                          >
                            Task description
                          </label>
                          <textarea
                            id={`edit-description-${task.id}`}
                            value={editDescription}
                            maxLength={2000}
                            onChange={(event) =>
                              setEditDescription(event.target.value)
                            }
                            placeholder="Description"
                          />
                          <div className="edit-row">
                            <select
                              aria-label="Edit category"
                              value={editCategoryId}
                              onChange={(event) =>
                                setEditCategoryId(event.target.value)
                              }
                            >
                              <option value="">No category</option>
                              {categories.map((category) => (
                                <option key={category.id} value={category.id}>
                                  {category.name}
                                </option>
                              ))}
                            </select>
                            <select
                              aria-label="Edit priority"
                              value={editPriority}
                              onChange={(event) =>
                                setEditPriority(
                                  event.target.value as Task["priority"],
                                )
                              }
                            >
                              <option value="low">Gentle</option>
                              <option value="normal">Steady</option>
                              <option value="high">Important</option>
                            </select>
                            <button
                              className="primary-button compact"
                              disabled={busy}
                            >
                              Save revision
                            </button>
                            <button
                              type="button"
                              className="text-button"
                              onClick={() => setEditId(null)}
                            >
                              Cancel
                            </button>
                          </div>
                        </form>
                      ) : (
                        <>
                          <button
                            className="check-button"
                            onClick={() => void setCompleted(task, true)}
                            aria-label={`Complete ${task.title}`}
                            disabled={busy}
                          >
                            <Check size={15} />
                          </button>
                          <div className="task-copy">
                            <button
                              className="task-title"
                              onClick={() => beginEdit(task)}
                            >
                              {task.title}
                            </button>
                            {task.description ? (
                              <p>{task.description}</p>
                            ) : null}
                            <div className="task-meta">
                              <span className={`priority ${task.priority}`}>
                                {task.priority}
                              </span>
                              {categories.find(
                                (category) => category.id === task.categoryId,
                              ) ? (
                                <span>
                                  {
                                    categories.find(
                                      (category) =>
                                        category.id === task.categoryId,
                                    )?.name
                                  }
                                </span>
                              ) : null}
                              <span>rev {task.revision}</span>
                            </div>
                          </div>
                          <button
                            className="subtask-toggle"
                            onClick={() => void toggleSubtasks(task)}
                            aria-expanded={expanded === task.id}
                            aria-label={`Show subtasks for ${task.title}`}
                          >
                            <ChevronDown
                              size={16}
                              className={expanded === task.id ? "rotate" : ""}
                            />
                          </button>
                          <button
                            className="delete-button"
                            onClick={() => void removeTask(task)}
                            aria-label={`Delete ${task.title}`}
                            disabled={busy}
                          >
                            <Trash2 size={16} />
                          </button>
                        </>
                      )}
                      {expanded === task.id && editId !== task.id ? (
                        <div className="subtask-area">
                          <h3>Small steps</h3>
                          {(subtasks[task.id] ?? []).map((subtask) => (
                            <label className="subtask-line" key={subtask.id}>
                              <input
                                type="checkbox"
                                checked={subtask.completed}
                                onChange={() =>
                                  void toggleSubtask(task, subtask)
                                }
                              />
                              <span
                                className={subtask.completed ? "is-done" : ""}
                              >
                                {subtask.title}
                              </span>
                            </label>
                          ))}
                          <form
                            className="subtask-form"
                            onSubmit={(event) => void addSubtask(task, event)}
                          >
                            <label
                              className="sr-only"
                              htmlFor={`subtask-${task.id}`}
                            >
                              New subtask
                            </label>
                            <input
                              id={`subtask-${task.id}`}
                              value={subtaskTitle}
                              onChange={(event) =>
                                setSubtaskTitle(event.target.value)
                              }
                              placeholder="Add a small step"
                              maxLength={120}
                            />
                            <button
                              className="text-button"
                              disabled={!subtaskTitle.trim()}
                            >
                              Add step
                            </button>
                          </form>
                        </div>
                      ) : null}
                    </article>
                  ))}
                </div>

                {completedTasks.length > 0 ? (
                  <details className="completed-list">
                    <summary>Completed · {completedTasks.length}</summary>
                    {completedTasks.map((task) => (
                      <div className="completed-row" key={task.id}>
                        <button
                          className="undo-button"
                          onClick={() => void setCompleted(task, false)}
                          aria-label={`Reopen ${task.title}`}
                        >
                          <Check size={14} />
                        </button>
                        <span>{task.title}</span>
                        <small>rev {task.revision}</small>
                      </div>
                    ))}
                  </details>
                ) : null}
              </section>
            </div>

            <aside className="side-column">
              <section className="card side-card">
                <div className="side-heading">
                  <span className="side-icon">✦</span>
                  <div>
                    <span className="label">COLLECTIONS</span>
                    <h2>Task categories</h2>
                  </div>
                </div>
                <div className="category-list">
                  {categories.length ? (
                    categories.map((category) => (
                      <span className="category-chip" key={category.id}>
                        <i />
                        {category.name}
                      </span>
                    ))
                  ) : (
                    <p className="muted">
                      Create a category to group your tasks.
                    </p>
                  )}
                </div>
                <form
                  className="category-form"
                  onSubmit={(event) => void createCategory(event)}
                >
                  <label className="sr-only" htmlFor="new-category">
                    New category name
                  </label>
                  <input
                    id="new-category"
                    value={categoryName}
                    onChange={(event) => setCategoryName(event.target.value)}
                    placeholder="A new category"
                    maxLength={40}
                  />
                  <button
                    aria-label="Create category"
                    disabled={!categoryName.trim() || busy}
                  >
                    <Plus size={17} />
                  </button>
                </form>
              </section>
              <section className="card sync-card">
                <div className="side-heading">
                  <span className="side-icon moon">☾</span>
                  <div>
                    <span className="label">SYNC LEDGER</span>
                    <h2>Change cursor</h2>
                  </div>
                </div>
                <p>
                  Refresh asks this local server for changes after the last
                  cursor. No realtime push or background sync is running.
                </p>
                <div className="cursor-row">
                  <span>Current sequence</span>
                  <code>{cursor}</code>
                </div>
                <button
                  className="secondary-button full-width"
                  onClick={() => void refresh()}
                  disabled={loading || busy}
                >
                  <RefreshCw size={15} /> Poll now
                </button>
              </section>
              <div className="device-tip">
                <Sparkles size={16} />
                <p>
                  For a two-device rehearsal, open this page in two separate
                  browser profiles and sign both in as User A.
                </p>
              </div>
            </aside>
          </section>
        </>
      )}

      {problem ? (
        <div className="toast error" role="alert">
          <CircleAlert size={17} />
          {problem}
          <button onClick={() => setProblem("")} aria-label="Dismiss error">
            ×
          </button>
        </div>
      ) : null}
      {notice && !problem ? (
        <div className="toast" role="status">
          <Check size={16} />
          {notice}
          <button onClick={() => setNotice("")} aria-label="Dismiss message">
            ×
          </button>
        </div>
      ) : null}
      <footer>
        <span>TA-DA · Stage 11E.2 prototype</span>
        <span>Loopback only · synthetic data · no cloud connection</span>
      </footer>
    </main>
  );
}

const root = document.getElementById("root");
if (root)
  createRoot(root).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
