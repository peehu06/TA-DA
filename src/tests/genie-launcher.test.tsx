import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, expect, test, vi } from "vitest";
import { GenieLauncher } from "../features/starmind/GenieLauncher";
import type { LittleGeniePrompt } from "../features/starmind/GenieIntent";
import { usePlanner } from "../features/planner/planner-store";
import { useUniverse } from "../stores/universe";

const originalShowModal = HTMLDialogElement.prototype.showModal;
const originalClose = HTMLDialogElement.prototype.close;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  if (originalShowModal) {
    Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
      configurable: true,
      value: originalShowModal,
    });
  } else {
    Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
  }
  if (originalClose) {
    Object.defineProperty(HTMLDialogElement.prototype, "close", {
      configurable: true,
      value: originalClose,
    });
  } else {
    Reflect.deleteProperty(HTMLDialogElement.prototype, "close");
  }
  useUniverse.setState({
    tasks: [],
    preferences: null,
    load: async () => {},
  });
  usePlanner.setState({
    data: null,
    selected: null,
    refresh: async () => {},
    select: () => {},
  });
});

function installDialogMethods() {
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.setAttribute("open", "");
    },
  });
  Object.defineProperty(HTMLDialogElement.prototype, "close", {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.removeAttribute("open");
      this.dispatchEvent(new Event("close"));
    },
  });
}

test("Little Genie opens as a dialog, minimizes with its draft, and closes safely", async () => {
  const user = userEvent.setup();
  installDialogMethods();
  const fetchMock = vi.fn().mockResolvedValue({
    ok: true,
    headers: { get: () => "application/json" },
    json: async () => ({ configured: false, enabled: false }),
  });
  vi.stubGlobal("fetch", fetchMock);

  render(
    <MemoryRouter>
      <GenieLauncher
        visible
        suppressed={false}
        requestsAllowed
        request={null}
        onRequestHandled={() => {}}
      />
    </MemoryRouter>,
  );
  const launcher = screen.getByRole("button", {
    name: "Open Little Genie assistant",
  });
  await user.click(launcher);
  const dialog = await screen.findByRole("dialog");
  await screen.findByRole("heading", { name: "Little Genie" });
  expect(dialog).toHaveAttribute("aria-modal", "true");
  expect(dialog).toHaveAttribute("open");
  expect(
    fetchMock.mock.calls.filter(([, init]) => init?.method === "POST"),
  ).toHaveLength(0);

  const prompt = screen.getByRole("textbox", { name: "Message Little Genie" });
  await user.type(prompt, "Keep this draft while I check something");
  await user.click(
    screen.getByRole("button", { name: "Minimize Little Genie" }),
  );
  await waitFor(() => expect(dialog).not.toHaveAttribute("open"));
  expect(launcher).toHaveAttribute("aria-expanded", "false");

  await user.click(launcher);
  expect(
    screen.getByRole("textbox", { name: "Message Little Genie" }),
  ).toHaveValue("Keep this draft while I check something");
  expect(
    fetchMock.mock.calls.filter(([, init]) => init?.method === "POST"),
  ).toHaveLength(0);

  await user.click(
    screen.getByRole("button", {
      name: "Close Little Genie and clear this chat",
    }),
  );
  await waitFor(() =>
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
  );
});

test("closing Little Genie discards its session-only conversation", async () => {
  const user = userEvent.setup();
  installDialogMethods();
  const fetchMock = vi.fn((_url: string, init?: RequestInit) =>
    Promise.resolve(
      init?.method === "POST"
        ? {
            ok: true,
            headers: { get: () => "application/json" },
            json: async () => ({ content: "A session-only answer." }),
          }
        : {
            ok: true,
            headers: { get: () => "application/json" },
            json: async () => ({ configured: true, enabled: true }),
          },
    ),
  );
  vi.stubGlobal("fetch", fetchMock);
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
    configurable: true,
    value: vi.fn(),
  });

  render(
    <MemoryRouter>
      <GenieLauncher
        visible
        suppressed={false}
        requestsAllowed
        request={null}
        onRequestHandled={() => {}}
      />
    </MemoryRouter>,
  );
  const launcher = screen.getByRole("button", {
    name: "Open Little Genie assistant",
  });
  await user.click(launcher);
  await screen.findByText(
    "Little Genie is ready for a user-triggered request.",
  );
  await user.type(
    screen.getByRole("textbox", { name: "Message Little Genie" }),
    "Give me one gentle study tip",
  );
  await user.click(screen.getByRole("button", { name: "Send message" }));
  expect(await screen.findByText("A session-only answer.")).toBeVisible();

  await user.click(
    screen.getByRole("button", {
      name: "Close Little Genie and clear this chat",
    }),
  );
  await waitFor(() =>
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
  );
  await user.click(launcher);
  await screen.findByText(
    "Little Genie is ready for a user-triggered request.",
  );
  expect(screen.queryByText("A session-only answer.")).not.toBeInTheDocument();
  expect(
    fetchMock.mock.calls.filter(([, init]) => init?.method === "POST"),
  ).toHaveLength(1);
});

test("the launcher can be hidden or suppressed without mounting a dialog", () => {
  const { rerender } = render(
    <MemoryRouter>
      <GenieLauncher
        visible={false}
        suppressed={false}
        requestsAllowed
        request={null}
        onRequestHandled={() => {}}
      />
    </MemoryRouter>,
  );
  expect(
    screen.queryByRole("button", { name: "Open Little Genie assistant" }),
  ).not.toBeInTheDocument();

  rerender(
    <MemoryRouter>
      <GenieLauncher
        visible
        suppressed
        requestsAllowed
        request={null}
        onRequestHandled={() => {}}
      />
    </MemoryRouter>,
  );
  expect(
    screen.queryByRole("button", { name: "Open Little Genie assistant" }),
  ).not.toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

test("a contextual task action opens an editable draft and waits for approval", async () => {
  const user = userEvent.setup();
  installDialogMethods();
  useUniverse.setState({
    tasks: [
      {
        id: "task-123",
        title: "Review algebra",
        description: "This private description stays local.",
        category: "Study",
        priority: "normal",
        createdAt: 1,
        updatedAt: 1,
        completedAt: null,
        dueAt: null,
      },
    ],
    load: async () => {},
  });
  const fetchMock = vi.fn((_url: string, _init?: RequestInit) =>
    Promise.resolve({
      ok: true,
      headers: { get: () => "application/json" },
      json: async () => ({
        configured: true,
        enabled: true,
        requestsPerDay: 5,
        requestsUsedToday: 0,
      }),
    } as unknown as Response),
  );
  vi.stubGlobal("fetch", fetchMock);
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
    configurable: true,
    value: vi.fn(),
  });
  const request: LittleGeniePrompt = {
    id: "intent-1",
    prompt: "Help me break down the task I explicitly share.",
    context: { kind: "task", id: "task-123" },
  };
  const handled = vi.fn();

  render(
    <MemoryRouter>
      <GenieLauncher
        visible={false}
        suppressed
        requestsAllowed
        request={request}
        onRequestHandled={handled}
      />
    </MemoryRouter>,
  );

  const dialog = await screen.findByRole("dialog");
  const prompt = screen.getByRole("textbox", { name: "Message Little Genie" });
  expect(prompt).toHaveValue(request.prompt);
  expect(
    screen.getByRole("checkbox", { name: /Review algebra/ }),
  ).toBeChecked();
  expect(dialog).toHaveAttribute("open");
  expect(handled).toHaveBeenCalledWith(request.id);
  expect(
    fetchMock.mock.calls.filter(([, init]) => init?.method === "POST"),
  ).toHaveLength(0);

  await user.click(screen.getByRole("button", { name: "Send message" }));
  expect(
    screen.getByRole("group", {
      name: "Review selected information before sharing",
    }),
  ).toBeVisible();
  expect(screen.getByText(/Task: Review algebra/)).toBeVisible();
  expect(
    screen.queryByText("This private description stays local."),
  ).toBeNull();
  expect(
    fetchMock.mock.calls.filter(([, init]) => init?.method === "POST"),
  ).toHaveLength(0);
});

test("an intent is discarded instead of interrupting an unsupported mode", async () => {
  const handled = vi.fn();
  render(
    <MemoryRouter>
      <GenieLauncher
        visible={false}
        suppressed
        requestsAllowed={false}
        request={{ id: "intent-blocked", prompt: "Draft only" }}
        onRequestHandled={handled}
      />
    </MemoryRouter>,
  );
  await waitFor(() => expect(handled).toHaveBeenCalledWith("intent-blocked"));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Open Little Genie assistant" }),
  ).not.toBeInTheDocument();
});
