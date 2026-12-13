import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, expect, test, vi } from "vitest";
import { StarMind } from "../pages/StarMind";
import { Markdown } from "../features/starmind/Markdown";
import { usePlanner, type Snapshot } from "../features/planner/planner-store";
import { useUniverse } from "../stores/universe";

function jsonResponse(data: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => "application/json" },
    json: async () => data,
    body: null,
  } as unknown as Response;
}

function settingsResponse(enabled = true, configured = true) {
  return jsonResponse({
    enabled,
    configured,
    requestsPerDay: 5,
    requestsUsedToday: 0,
  });
}

function renderStarMind() {
  return render(
    <MemoryRouter>
      <StarMind />
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, "clipboard");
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

test("StarMind submits only the task context the user selected and renders Markdown", async () => {
  const user = userEvent.setup();
  useUniverse.setState({
    tasks: [
      {
        id: "selected-task",
        title: "Review notes",
        description: "private details are not sent",
        category: "Study",
        priority: "normal",
        createdAt: 1,
        updatedAt: 1,
        completedAt: null,
        dueAt: null,
      },
      {
        id: "other-task",
        title: "Unselected errand",
        description: "not selected",
        category: "Personal",
        priority: "low",
        createdAt: 1,
        updatedAt: 1,
        completedAt: null,
        dueAt: null,
      },
    ],
    load: async () => {},
  });
  const fetchMock = vi.fn((_url: string, init?: RequestInit) =>
    Promise.resolve(
      init?.method === "POST"
        ? jsonResponse({
            content: "## A gentle plan\n\n- Start with one page.",
          })
        : settingsResponse(),
    ),
  );
  vi.stubGlobal("fetch", fetchMock);
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
    configurable: true,
    value: vi.fn(),
  });

  renderStarMind();
  await screen.findByText(
    "Little Genie is ready for a user-triggered request.",
  );
  await user.click(screen.getByRole("checkbox", { name: /Review notes/ }));
  await user.click(screen.getByRole("button", { name: "Plan my day" }));
  expect(
    screen.getByRole("textbox", { name: "Message Little Genie" }),
  ).toHaveValue(
    "Help me make a realistic plan for today. Ask me what matters most if needed.",
  );
  expect(
    fetchMock.mock.calls.filter(([, init]) => init?.method === "POST"),
  ).toHaveLength(0);
  await user.click(screen.getByRole("button", { name: "Send message" }));
  expect(
    screen.getByRole("group", {
      name: "Review selected information before sharing",
    }),
  ).toBeVisible();
  expect(
    fetchMock.mock.calls.filter(([, init]) => init?.method === "POST"),
  ).toHaveLength(0);
  await user.click(
    screen.getByRole("button", { name: "Send once with selected context" }),
  );

  expect(
    await screen.findByRole("heading", { name: "A gentle plan" }),
  ).toBeVisible();
  expect(screen.getByText("Start with one page.")).toBeVisible();
  const postCall = fetchMock.mock.calls.find(
    ([, init]) => init?.method === "POST",
  );
  if (!postCall) throw new Error("Expected a Gemini request.");
  const body = JSON.parse(postCall[1]?.body as string) as {
    messages: { content: string }[];
  };
  expect(body.messages[0].content).toContain("Task: Review notes");
  expect(body.messages[0].content).not.toContain("Unselected errand");
  expect(body.messages[0].content).not.toContain(
    "private details are not sent",
  );
  expect(useUniverse.getState().tasks[0].completedAt).toBeNull();
});

test("study-goal details require a one-time preview and approval", async () => {
  const user = userEvent.setup();
  const planId = "plan-1";
  const goalId = "goal-1";
  const privateDescription = "private planner description stays out of context";
  const data: Snapshot = {
    today: "2026-12-10",
    plans: [
      {
        id: planId,
        title: "Study gently",
        description: privateDescription,
        startsOn: "2026-12-01",
        endsOn: "2026-12-30",
        color: "lavender",
        cover: "moon",
        rewards: false,
        status: "active",
        dayNumber: 10,
        dayCount: 30,
        goalCount: 1,
        goalsComplete: 0,
        todayActivities: [],
        nextMilestone: null,
      },
    ],
    detail: {
      id: planId,
      goals: [
        {
          id: goalId,
          planId,
          title: "Review algebra topics",
          description: privateDescription,
          category: "Study",
          priority: "gentle",
          startsOn: "2026-12-01",
          endsOn: "2026-12-30",
          target: 5,
          unit: "topics",
          metric: "topics",
          filterId: null,
          completedAt: null,
          value: 2,
        },
      ],
      activities: [],
      milestones: [],
      days: [],
      targets: [],
      progress: [],
      reflections: [],
      reminders: [],
      review: {},
      tasks: [],
      exams: [],
      filters: [],
      habitSchedule: [],
      habitEntries: [],
    },
  };
  usePlanner.setState({
    data,
    selected: planId,
    refresh: async () => {},
    select: () => {},
  });
  const fetchMock = vi.fn((_url: string, init?: RequestInit) =>
    Promise.resolve(
      init?.method === "POST"
        ? jsonResponse({ content: "Try three short review blocks." })
        : settingsResponse(),
    ),
  );
  vi.stubGlobal("fetch", fetchMock);
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
    configurable: true,
    value: vi.fn(),
  });

  renderStarMind();
  await screen.findByText(
    "Little Genie is ready for a user-triggered request.",
  );
  await user.selectOptions(screen.getByLabelText("Choose a plan"), planId);
  await user.click(
    screen.getByRole("checkbox", { name: /Review algebra topics/ }),
  );
  await user.type(
    screen.getByRole("textbox", { name: "Message Little Genie" }),
    "Suggest a revision approach",
  );
  await user.click(screen.getByRole("button", { name: "Send message" }));

  expect(
    screen.getByRole("group", {
      name: "Review selected information before sharing",
    }),
  ).toBeVisible();
  expect(
    screen.getByText(/Study or plan goal: Review algebra topics/),
  ).toBeVisible();
  expect(
    fetchMock.mock.calls.filter(([, init]) => init?.method === "POST"),
  ).toHaveLength(0);

  await user.click(
    screen.getByRole("button", { name: "Send once with selected context" }),
  );
  await screen.findByText("Try three short review blocks.");
  const postCall = fetchMock.mock.calls.find(
    ([, init]) => init?.method === "POST",
  );
  if (!postCall) throw new Error("Expected a user-approved context request.");
  const body = JSON.parse(postCall[1]?.body as string) as {
    messages: { content: string }[];
  };
  expect(body.messages[0].content).toContain(
    "Study or plan goal: Review algebra topics",
  );
  expect(body.messages[0].content).not.toContain(privateDescription);
});

test("a missing prepared task cannot silently fall back to a prompt-only send", async () => {
  const user = userEvent.setup();
  const fetchMock = vi.fn((_url: string, init?: RequestInit) =>
    Promise.resolve(
      init?.method === "POST"
        ? jsonResponse({ content: "This should never arrive." })
        : settingsResponse(),
    ),
  );
  vi.stubGlobal("fetch", fetchMock);
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
    configurable: true,
    value: vi.fn(),
  });

  render(
    <MemoryRouter>
      <StarMind
        presentation="panel"
        preparedRequest={{
          id: "stale-task-context",
          prompt: "Break down the selected task.",
          context: { kind: "task", id: "task-no-longer-exists" },
        }}
      />
    </MemoryRouter>,
  );
  await screen.findByText(
    "Little Genie is ready for a user-triggered request.",
  );
  await user.click(screen.getByRole("button", { name: "Send message" }));

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Some selected details are no longer available",
  );
  expect(
    fetchMock.mock.calls.filter(([, init]) => init?.method === "POST"),
  ).toHaveLength(0);
});

test("Little Genie cancels an in-flight response when Stop is selected", async () => {
  const user = userEvent.setup();
  const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
    if (init?.method !== "POST") return Promise.resolve(settingsResponse());
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          new TextEncoder().encode('data: {"delta":"Partial answer"}\n\n'),
        );
        init.signal?.addEventListener(
          "abort",
          () => controller.error(new DOMException("Aborted", "AbortError")),
          { once: true },
        );
      },
    });
    return Promise.resolve({
      ok: true,
      headers: { get: () => "text/event-stream" },
      body,
    } as unknown as Response);
  });
  vi.stubGlobal("fetch", fetchMock);
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
    configurable: true,
    value: vi.fn(),
  });

  renderStarMind();
  await screen.findByText(
    "Little Genie is ready for a user-triggered request.",
  );
  await user.type(
    screen.getByRole("textbox", { name: "Message Little Genie" }),
    "Explain fractions",
  );
  await user.click(screen.getByRole("button", { name: "Send message" }));
  await user.click(
    await screen.findByRole("button", { name: "Stop response" }),
  );

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Response stopped before it finished",
  );
  expect(
    screen.getByRole("textbox", { name: "Message Little Genie" }),
  ).toHaveValue("Explain fractions");
  expect(fetchMock.mock.calls[1]?.[1]?.signal?.aborted).toBe(true);
  expect(screen.getByText("Incomplete response")).toBeInTheDocument();
});

test("disabled Little Genie allows prompt preparation without sending", async () => {
  const user = userEvent.setup();
  const fetchMock = vi.fn().mockResolvedValue(settingsResponse(false, false));
  vi.stubGlobal("fetch", fetchMock);
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
    configurable: true,
    value: vi.fn(),
  });

  renderStarMind();
  await screen.findByText(/Little Genie is not configured yet/);
  await user.click(
    screen.getByRole("button", { name: "Explain a study topic" }),
  );

  expect(
    screen.getByRole("textbox", { name: "Message Little Genie" }),
  ).toHaveValue(
    "Explain this study topic in clear, simple steps, then give me one example.",
  );
  expect(screen.getByRole("button", { name: "Send message" })).toBeDisabled();
  expect(
    fetchMock.mock.calls.filter(([, init]) => init?.method === "POST"),
  ).toHaveLength(0);
});

test("failed requests keep the draft and only retry after explicit action", async () => {
  const user = userEvent.setup();
  let postCount = 0;
  const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
    if (init?.method !== "POST") return Promise.resolve(settingsResponse());
    postCount++;
    return Promise.resolve(
      postCount === 1
        ? jsonResponse(
            { message: "The Gemini service is temporarily unavailable." },
            503,
          )
        : jsonResponse({ content: "Binary search halves the range." }),
    );
  });
  vi.stubGlobal("fetch", fetchMock);
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
    configurable: true,
    value: vi.fn(),
  });

  const { container } = renderStarMind();
  await screen.findByText(
    "Little Genie is ready for a user-triggered request.",
  );
  const prompt = screen.getByRole("textbox", { name: "Message Little Genie" });
  await user.type(prompt, "Explain binary search");
  await user.click(screen.getByRole("button", { name: "Send message" }));
  await screen.findByText("The Gemini service is temporarily unavailable.");

  expect(prompt).toHaveValue("Explain binary search");
  expect(postCount).toBe(1);
  await user.click(screen.getByRole("button", { name: "Retry request" }));
  expect(
    await screen.findByText("Binary search halves the range."),
  ).toBeVisible();
  expect(postCount).toBe(2);
  expect(container.querySelectorAll(".starmind-message.user")).toHaveLength(1);
});

test("provider quota errors preserve the draft without offering an immediate retry", async () => {
  const user = userEvent.setup();
  const fetchMock = vi.fn((_url: string, init?: RequestInit) =>
    Promise.resolve(
      init?.method === "POST"
        ? jsonResponse(
            {
              message:
                "Google Gemini reported a provider quota or rate limit. TA-DA did not retry or switch providers.",
            },
            429,
          )
        : settingsResponse(),
    ),
  );
  vi.stubGlobal("fetch", fetchMock);
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
    configurable: true,
    value: vi.fn(),
  });

  renderStarMind();
  await screen.findByText(
    "Little Genie is ready for a user-triggered request.",
  );
  const composer = screen.getByRole("textbox", {
    name: "Message Little Genie",
  });
  await user.type(composer, "Explain geometry");
  await user.click(screen.getByRole("button", { name: "Send message" }));

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "provider quota or rate limit",
  );
  expect(composer).toHaveValue("Explain geometry");
  expect(screen.queryByRole("button", { name: "Retry request" })).toBeNull();
  expect(
    fetchMock.mock.calls.filter(([, init]) => init?.method === "POST"),
  ).toHaveLength(1);
});

test("network failures preserve the draft and do not retry automatically", async () => {
  const user = userEvent.setup();
  let postCount = 0;
  const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
    if (init?.method !== "POST") return Promise.resolve(settingsResponse());
    postCount++;
    return Promise.reject(new TypeError("Failed to fetch"));
  });
  vi.stubGlobal("fetch", fetchMock);
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
    configurable: true,
    value: vi.fn(),
  });

  renderStarMind();
  await screen.findByText(
    "Little Genie is ready for a user-triggered request.",
  );
  const composer = screen.getByRole("textbox", {
    name: "Message Little Genie",
  });
  await user.type(composer, "Explain photosynthesis");
  await user.click(screen.getByRole("button", { name: "Send message" }));

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Check your connection and Gemini project availability",
  );
  expect(composer).toHaveValue("Explain photosynthesis");
  expect(postCount).toBe(1);
  expect(screen.getByRole("button", { name: "Retry request" })).toBeVisible();
});

test("selected context can be removed from the exact one-time preview", async () => {
  const user = userEvent.setup();
  const fetchMock = vi.fn((_url: string, init?: RequestInit) =>
    Promise.resolve(
      init?.method === "POST"
        ? jsonResponse({ content: "Here is a small first step." })
        : settingsResponse(),
    ),
  );
  vi.stubGlobal("fetch", fetchMock);
  useUniverse.setState({
    tasks: [
      {
        id: "selected-task",
        title: "Private project title",
        description: "never shared",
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
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
    configurable: true,
    value: vi.fn(),
  });

  renderStarMind();
  await screen.findByText(
    "Little Genie is ready for a user-triggered request.",
  );
  await user.click(
    screen.getByRole("checkbox", { name: /Private project title/ }),
  );
  await user.type(
    screen.getByRole("textbox", { name: "Message Little Genie" }),
    "Break down this task",
  );
  await user.click(screen.getByRole("button", { name: "Send message" }));
  await user.click(
    screen.getByRole("button", {
      name: "Remove task Private project title from this request",
    }),
  );
  expect(
    screen.getByText(/Only your typed prompt will be sent if you continue/),
  ).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Send prompt only" }));

  const postCall = fetchMock.mock.calls.find(
    ([, init]) => init?.method === "POST",
  );
  if (!postCall) throw new Error("Expected a Gemini request.");
  const body = JSON.parse(postCall[1]?.body as string) as {
    messages: { content: string }[];
  };
  expect(body.messages[0].content).toBe("Break down this task");
  expect(body.messages[0].content).not.toContain("Private project title");
});

test("responses can be copied and the in-memory conversation can be cleared", async () => {
  const user = userEvent.setup();
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
  const fetchMock = vi.fn((_url: string, init?: RequestInit) =>
    Promise.resolve(
      init?.method === "POST"
        ? jsonResponse({ content: "A gentle answer." })
        : settingsResponse(),
    ),
  );
  vi.stubGlobal("fetch", fetchMock);
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
    configurable: true,
    value: vi.fn(),
  });

  renderStarMind();
  await screen.findByText(
    "Little Genie is ready for a user-triggered request.",
  );
  await user.type(
    screen.getByRole("textbox", { name: "Message Little Genie" }),
    "What is a small next step?",
  );
  await user.click(screen.getByRole("button", { name: "Send message" }));
  await screen.findByText("A gentle answer.");
  await user.click(
    screen.getByRole("button", { name: "Copy Little Genie response 1" }),
  );
  expect(writeText).toHaveBeenCalledWith("A gentle answer.");
  await user.click(screen.getByRole("button", { name: "Clear conversation" }));
  expect(
    screen.getByRole("heading", { name: "What would you like help with?" }),
  ).toBeVisible();
  expect(screen.getByText(/Conversation cleared/)).toBeInTheDocument();
});

test("rendered Markdown keeps HTML and script-like content as inert text", () => {
  const { container } = render(
    <Markdown
      content={
        '```html\n<img src=x onerror="alert(1)">\n```\n\n<script>alert(2)</script>'
      }
    />,
  );

  expect(container.querySelector("img")).toBeNull();
  expect(container.querySelector("script")).toBeNull();
  expect(container.querySelector("pre code")).toHaveTextContent(
    '<img src=x onerror="alert(1)">',
  );
  expect(screen.getByText("<script>alert(2)</script>")).toBeInTheDocument();
});
