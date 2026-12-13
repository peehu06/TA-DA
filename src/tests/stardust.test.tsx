// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { StardustCursor } from "../features/effects/StardustCursor";
import { StudioForm } from "../features/settings/StudioForm";
import {
  cursorDefaults,
  cursorPreferences,
  initialStudio,
} from "../features/settings/studio";

const frames = new Map<number, FrameRequestCallback>();
const media = new Map<string, EventTarget & { matches: boolean }>();
const fill = vi.fn();
let frameId = 0;
let time = 0;

function match(query: string) {
  if (!media.has(query)) {
    media.set(
      query,
      Object.assign(new EventTarget(), {
        matches: query === "(any-pointer: fine)",
      }),
    );
  }
  return media.get(query)!;
}

function advance(ms: number) {
  time += ms;
  const queued = [...frames.values()];
  frames.clear();
  for (const draw of queued) draw(time);
}

beforeEach(() => {
  vi.stubGlobal("matchMedia", match);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("requestAnimationFrame", (draw: FrameRequestCallback) => {
    frames.set(++frameId, draw);
    return frameId;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
  vi.spyOn(performance, "now").mockImplementation(() => time);
  vi.spyOn(
    HTMLCanvasElement.prototype,
    "getBoundingClientRect",
  ).mockReturnValue(new DOMRect(0, 0, 800, 600));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    fill,
    beginPath: vi.fn(),
    lineTo: vi.fn(),
    closePath: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    clearRect: vi.fn(),
    setTransform: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    fillRect: vi.fn(),
    createLinearGradient: () => ({ addColorStop: vi.fn() }),
  } as unknown as CanvasRenderingContext2D);
});

afterEach(() => {
  cleanup();
  frames.clear();
  media.clear();
  time = 0;
  fill.mockClear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const move = (element: Element, options?: PointerEventInit) =>
  fireEvent.pointerMove(element, {
    clientX: 50,
    clientY: 60,
    pointerType: "mouse",
    ...options,
  });
const click = (element: Element, options?: PointerEventInit) =>
  fireEvent(
    element,
    new PointerEvent("click", {
      bubbles: true,
      detail: 1,
      clientX: 50,
      clientY: 60,
      pointerType: "mouse",
      ...options,
    }),
  );

it("draws small fading stars and schedules only one frame under sustained input", () => {
  const { container } = render(<StardustCursor preferences={cursorDefaults} />);
  const canvas = document.querySelector(".stardust-global");
  expect(canvas?.getAttribute("aria-hidden")).toBe("true");
  for (let index = 0; index < 300; index++) {
    time += 20;
    move(container, { clientX: index * 10 });
    expect(frames.size).toBe(1);
  }
  advance(16);
  expect(fill.mock.calls.length).toBeGreaterThan(0);
  expect(fill.mock.calls.length).toBeLessThanOrEqual(96);
  advance(801);
  expect(frames.size).toBe(0);
});

it("keeps normal controls interactive and avoids text, dragging, touch and board editing", () => {
  const activate = vi.fn();
  render(
    <div>
      <StardustCursor preferences={cursorDefaults} />
      <button onClick={activate}>Open task</button>
      <textarea aria-label="Private note" />
      <div data-stardust-ignore>Board editor</div>
    </div>,
  );
  const button = screen.getByRole("button");
  move(button, { buttons: 1 });
  move(button, { pointerType: "touch" });
  move(screen.getByRole("textbox"));
  move(screen.getByText("Board editor"));
  click(button, { detail: 0 });
  expect(frames.size).toBe(0);
  click(button);
  expect(activate).toHaveBeenCalledTimes(2);
  advance(16);
  expect(fill.mock.calls.length).toBeGreaterThan(3);
});

it("stops for accessibility, hidden or minimized windows, quiet exercises and full-screen focus", () => {
  const { container } = render(
    <StardustCursor preferences={cursorDefaults} focusPage checkExercise />,
  );
  const reduced = match("(prefers-reduced-motion: reduce)");
  const fine = match("(any-pointer: fine)");
  const full = match("(display-mode: fullscreen)");
  move(container);
  expect(frames.size).toBe(1);
  reduced.matches = true;
  reduced.dispatchEvent(new Event("change"));
  expect(frames.size).toBe(0);
  move(container);
  expect(frames.size).toBe(0);
  reduced.matches = false;
  fine.matches = false;
  move(container);
  expect(frames.size).toBe(0);
  fine.matches = true;
  full.matches = true;
  move(container);
  expect(frames.size).toBe(0);
  full.matches = false;
  container.setAttribute("data-stardust-quiet", "");
  move(container);
  expect(frames.size).toBe(0);
  container.removeAttribute("data-stardust-quiet");
  move(container);
  expect(frames.size).toBe(1);
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  document.dispatchEvent(new Event("visibilitychange"));
  move(container);
  expect(frames.size).toBe(0);
  hidden.mockReturnValue(false);
  window.dispatchEvent(new Event("blur"));
  move(container);
  expect(frames.size).toBe(0);
  window.dispatchEvent(new Event("focus"));
  move(container);
  expect(frames.size).toBe(1);
});

it("previews a chosen preset and saves custom settings or restored defaults through Studio", async () => {
  const save = vi.fn().mockResolvedValue(undefined);
  const initial = {
    displayName: "",
    theme: "dark",
    reducedMotion: false,
    studio: initialStudio(),
  } as const;
  const { container } = render(<StudioForm initial={initial} save={save} />);
  expect(cursorPreferences(false).preset).toBe("off");
  expect(cursorPreferences(true).preset).toBe("stardust");
  const preset = screen.getByLabelText("Cursor preset") as HTMLSelectElement;
  expect(preset.value).toBe("stardust");
  fireEvent.change(preset, { target: { value: "off" } });
  expect(container.querySelector("canvas")).toBeNull();
  fireEvent.change(preset, { target: { value: "galaxy" } });
  expect(container.querySelector(".stardust-local")).not.toBeNull();
  fireEvent.change(screen.getByLabelText("Trail length"), {
    target: { value: 12 },
  });
  fireEvent.click(screen.getByLabelText("Match theme colors"));
  fireEvent.input(screen.getByLabelText("Custom glitter color"), {
    target: { value: "#fcbba5" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save settings" }));
  await screen.findByText("Settings saved");
  expect(save.mock.lastCall?.[0].studio.effects.cursor).toEqual({
    ...cursorDefaults,
    preset: "galaxy",
    length: 12,
    themeColors: false,
    color: "#fcbba5",
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Restore cursor defaults" }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Save settings" }));
  await screen.findByText("Settings saved");
  expect(save.mock.lastCall?.[0].studio.effects.cursor).toEqual(cursorDefaults);
});
