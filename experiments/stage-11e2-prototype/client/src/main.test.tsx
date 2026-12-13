import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./main";

function response(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

function session(identity: string) {
  const isA = identity === "synthetic-a";
  return {
    signedIn: true,
    identity,
    displayName: isA ? "Nova A" : "Sol B",
    workspaceId: isA ? "workspace-a" : "workspace-b",
    workspaceName: isA ? "Nova A Workspace" : "Sol B Workspace",
    role: "owner",
  };
}

function task(id: string, title: string, workspaceId: string) {
  return {
    id,
    title,
    workspaceId,
    description: "Synthetic only",
    categoryId: null,
    priority: "normal" as const,
    completedAt: null,
    revision: 1,
    updatedAt: 1,
  };
}

describe("Stage 11E.2 isolated client", () => {
  beforeEach(() => vi.stubGlobal("fetch", vi.fn()));
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("clears the previous workspace and ignores its late task response after switching identities", async () => {
    let activeIdentity: string | null = null;
    let resolveLateA!: (value: Response) => void;
    const fetchMock = vi.mocked(fetch).mockImplementation((input, init) => {
      const path = String(input);
      const method = init?.method ?? "GET";
      if (path === "/api/session" && method === "GET") {
        return Promise.resolve(
          activeIdentity
            ? response(session(activeIdentity))
            : response({ message: "Sign in" }, 401),
        );
      }
      if (path === "/api/dev/session" && method === "POST") {
        const identity = (
          JSON.parse(String(init?.body)) as { identity: string }
        ).identity;
        activeIdentity = identity;
        return Promise.resolve(response(session(identity)));
      }
      if (path === "/api/session" && method === "DELETE") {
        activeIdentity = null;
        return Promise.resolve(response(null, 204));
      }
      if (path === "/api/tasks" && activeIdentity === "synthetic-a") {
        return new Promise<Response>((resolve) => {
          resolveLateA = resolve;
        });
      }
      if (path === "/api/tasks" && activeIdentity === "synthetic-b") {
        return Promise.resolve(
          response([
            task("task-b", "B's private synthetic task", "workspace-b"),
          ]),
        );
      }
      if (path === "/api/categories") return Promise.resolve(response([]));
      if (path.startsWith("/api/sync")) {
        return Promise.resolve(response({ nextCursor: 0 }));
      }
      return Promise.resolve(
        response({ message: "Unexpected test route" }, 404),
      );
    });

    render(<App />);
    fireEvent.click(
      await screen.findByRole("button", { name: "Sign in as User A" }),
    );
    await screen.findByText("Nova A Workspace");
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith("/api/tasks", expect.any(Object)),
    );

    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await waitFor(() =>
      expect(
        (
          screen.getByRole("button", {
            name: "Sign in as User B",
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(false),
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "Sign in as User B" }),
    );
    expect(await screen.findByText("B's private synthetic task")).toBeTruthy();

    resolveLateA(
      response([task("task-a", "A's late synthetic task", "workspace-a")]),
    );
    await waitFor(() =>
      expect(screen.getByText("B's private synthetic task")).toBeTruthy(),
    );
    expect(screen.queryByText("A's late synthetic task")).toBeNull();
    expect(screen.getByText("Sol B Workspace")).toBeTruthy();
  });

  it("shows a stale-edit conflict and refreshes the server copy instead of overwriting it", async () => {
    let currentTask = task("task-a", "Original title", "workspace-a");
    const fetchMock = vi.mocked(fetch).mockImplementation((input, init) => {
      const path = String(input);
      const method = init?.method ?? "GET";
      if (path === "/api/session" && method === "GET") {
        return Promise.resolve(response({ message: "Sign in" }, 401));
      }
      if (path === "/api/dev/session") {
        return Promise.resolve(response(session("synthetic-a")));
      }
      if (path === "/api/tasks" && method === "GET") {
        return Promise.resolve(response([currentTask]));
      }
      if (path === "/api/categories") return Promise.resolve(response([]));
      if (path.startsWith("/api/sync")) {
        return Promise.resolve(response({ nextCursor: 1 }));
      }
      if (path === "/api/tasks/task-a" && method === "PATCH") {
        expect(JSON.parse(String(init?.body)).expectedRevision).toBe(1);
        currentTask = {
          ...currentTask,
          title: "Other device's title",
          revision: 2,
        };
        return Promise.resolve(
          response(
            {
              error: "operation_conflict",
              message: "The operation conflicts with the current record state.",
              currentRevision: 2,
              currentTask,
            },
            409,
          ),
        );
      }
      return Promise.resolve(
        response({ message: "Unexpected test route" }, 404),
      );
    });

    render(<App />);
    fireEvent.click(
      await screen.findByRole("button", { name: "Sign in as User A" }),
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "Original title" }),
    );
    fireEvent.change(screen.getByLabelText("Edit task title"), {
      target: { value: "Stale local draft" },
    });
    currentTask = {
      ...currentTask,
      title: "Other device's title",
      revision: 2,
    };
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Refresh from server" }),
      );
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/sync?after=1",
      expect.any(Object),
    );
    expect(
      (screen.getByLabelText("Edit task title") as HTMLInputElement).value,
    ).toBe("Stale local draft");
    fireEvent.click(screen.getByRole("button", { name: "Save revision" }));

    expect(
      await screen.findByText(
        "Another device changed this task first. The latest server copy is shown; your draft was not applied.",
      ),
    ).toBeTruthy();
    expect(
      await screen.findByRole("button", { name: "Other device's title" }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Stale local draft" }),
    ).toBeNull();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/tasks/task-a",
      expect.objectContaining({ method: "PATCH" }),
    );
  });

  it.each(["subtasks", "create task"])(
    "discards late %s responses and clears drafts when switching accounts",
    async (operation) => {
      let activeIdentity: string | null = null;
      let resolveLate!: (value: Response) => void;
      let lateSignal: AbortSignal | null | undefined;
      vi.mocked(fetch).mockImplementation((input, init) => {
        const path = String(input);
        const method = init?.method ?? "GET";
        if (path === "/api/session" && method === "GET")
          return Promise.resolve(response({ message: "Sign in" }, 401));
        if (path === "/api/dev/session") {
          activeIdentity = (
            JSON.parse(String(init?.body)) as { identity: string }
          ).identity;
          return Promise.resolve(response(session(activeIdentity)));
        }
        if (path === "/api/session" && method === "DELETE") {
          activeIdentity = null;
          return Promise.resolve(response(null, 204));
        }
        if (
          path === "/api/tasks/task-a/subtasks" ||
          (path === "/api/tasks" && method === "POST")
        ) {
          lateSignal = init?.signal;
          return new Promise<Response>((resolve) => {
            resolveLate = resolve;
          });
        }
        if (path === "/api/tasks")
          return Promise.resolve(
            response(
              activeIdentity === "synthetic-a"
                ? [task("task-a", "A task", "workspace-a")]
                : [task("task-b", "B task", "workspace-b")],
            ),
          );
        if (path === "/api/categories") return Promise.resolve(response([]));
        if (path.startsWith("/api/sync"))
          return Promise.resolve(response({ nextCursor: 0 }));
        return Promise.resolve(
          response({ message: "Unexpected test route" }, 404),
        );
      });

      render(<App />);
      fireEvent.click(
        await screen.findByRole("button", { name: "Sign in as User A" }),
      );
      await screen.findByRole("button", { name: "A task" });
      fireEvent.change(screen.getByLabelText("New task title"), {
        target: { value: "A draft" },
      });
      if (operation === "subtasks") {
        fireEvent.click(
          screen.getByRole("button", { name: "Show subtasks for A task" }),
        );
      } else {
        fireEvent.click(screen.getByRole("button", { name: "Add task" }));
      }
      await waitFor(() => expect(resolveLate).toBeTypeOf("function"));
      fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
      await waitFor(() =>
        expect(
          (
            screen.getByRole("button", {
              name: "Sign in as User B",
            }) as HTMLButtonElement
          ).disabled,
        ).toBe(false),
      );
      fireEvent.click(
        screen.getByRole("button", { name: "Sign in as User B" }),
      );
      await screen.findByRole("button", { name: "B task" });
      const title = screen.getByLabelText("New task title") as HTMLInputElement;
      expect(title.value).toBe("");
      expect(lateSignal?.aborted).toBe(true);
      fireEvent.change(title, { target: { value: "B fresh draft" } });
      await act(async () =>
        resolveLate(
          operation === "subtasks"
            ? response({ message: "A-only old request failed" }, 500)
            : response(
                { task: task("late-a", "A late task", "workspace-a") },
                201,
              ),
        ),
      );
      expect(title.value).toBe("B fresh draft");
      expect(screen.queryByText("A-only old request failed")).toBeNull();
      expect(screen.queryByText("A late task")).toBeNull();
      expect(screen.getByText("Sol B Workspace")).toBeTruthy();
    },
  );
});
