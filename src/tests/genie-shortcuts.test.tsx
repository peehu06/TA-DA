import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { TaskRow } from "../features/tasks/TaskRow";
import { GenieShortcutMenu } from "../features/starmind/GenieShortcutMenu";
import {
  canOpenLittleGenie,
  isAllowedLittleGeniePrompt,
  LittleGenieIntentContext,
} from "../features/starmind/GenieIntent";
import { geniePrompts } from "../features/starmind/genie-prompts";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test("a page shortcut prepares an editable prompt without calling any API", async () => {
  const user = userEvent.setup();
  const prepare = vi.fn(() => true);
  const fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  render(
    <LittleGenieIntentContext.Provider value={{ available: true, prepare }}>
      <GenieShortcutMenu area="Study Galaxy" shortcuts={geniePrompts.study} />
    </LittleGenieIntentContext.Provider>,
  );

  await user.click(screen.getByText("Ask Little Genie"));
  await user.click(screen.getByRole("button", { name: "Explain a topic" }));

  expect(prepare).toHaveBeenCalledWith({
    prompt: geniePrompts.study[0].prompt,
  });
  expect(fetchMock).not.toHaveBeenCalled();
});

test("a task shortcut passes only its allowlisted task ID and prompt", async () => {
  const user = userEvent.setup();
  const prepare = vi.fn(() => true);
  const fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  render(
    <LittleGenieIntentContext.Provider value={{ available: true, prepare }}>
      <TaskRow
        task={{
          id: "task-123",
          title: "Prepare a chapter",
          description: "Private detail never copied into the prompt",
          category: "Study",
          priority: "normal",
          createdAt: 1,
          updatedAt: 1,
          completedAt: null,
          dueAt: null,
        }}
        genieShortcut
      />
    </LittleGenieIntentContext.Provider>,
  );

  await user.click(
    screen.getByRole("button", {
      name: "Open a fresh Little Genie chat to break down Prepare a chapter",
    }),
  );

  expect(prepare).toHaveBeenCalledWith({
    prompt: geniePrompts.taskBreakdown.prompt,
    context: { kind: "task", id: "task-123" },
  });
  expect(JSON.stringify(prepare.mock.calls)).not.toContain(
    "Private detail never copied into the prompt",
  );
  expect(fetchMock).not.toHaveBeenCalled();
});

test("unsupported modes and routes do not expose contextual assistant actions", () => {
  const prepare = vi.fn(() => true);
  const { rerender } = render(
    <LittleGenieIntentContext.Provider value={{ available: false, prepare }}>
      <GenieShortcutMenu area="Study Galaxy" shortcuts={geniePrompts.study} />
    </LittleGenieIntentContext.Provider>,
  );
  expect(screen.queryByText("Ask Little Genie")).toBeNull();

  expect(canOpenLittleGenie("/tasks", true, false)).toBe(true);
  expect(canOpenLittleGenie("/tasks", false, false)).toBe(false);
  expect(canOpenLittleGenie("/tasks", true, true)).toBe(false);
  for (const path of [
    "/comfort",
    "/meditation",
    "/activity",
    "/settings",
    "/reminders",
  ]) {
    expect(canOpenLittleGenie(path, true, false)).toBe(false);
  }

  rerender(
    <LittleGenieIntentContext.Provider value={{ available: true, prepare }}>
      <GenieShortcutMenu area="Study Galaxy" shortcuts={geniePrompts.study} />
    </LittleGenieIntentContext.Provider>,
  );
  expect(screen.getByText("Ask Little Genie")).toBeVisible();
});

test("context requests accept only supported task references", () => {
  expect(
    isAllowedLittleGeniePrompt({
      prompt: "Help me break down the selected task.",
      context: { kind: "task", id: "task-123" },
    }),
  ).toBe(true);
  expect(
    isAllowedLittleGeniePrompt({
      prompt: "Explain this board.",
      context: { kind: "board", id: "board-1" },
    }),
  ).toBe(false);
  expect(
    isAllowedLittleGeniePrompt({
      prompt: "Help with a task.",
      context: { kind: "task", id: "task-1", description: "private" },
    }),
  ).toBe(false);
  expect(
    isAllowedLittleGeniePrompt({
      prompt: "x".repeat(2_001),
    }),
  ).toBe(false);
});
