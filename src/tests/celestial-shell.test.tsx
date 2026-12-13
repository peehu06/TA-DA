import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { CelestialBackground } from "../components/CelestialBackground";
import { Sticker, stickerCollections } from "../components/Sticker";

const files = import.meta.glob<string>("../assets/stickers/*.svg", {
  eager: true,
  import: "default",
  query: "?raw",
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("ships a lightweight original SVG for each sticker without active content", () => {
  const names = Object.values(stickerCollections).flat();
  expect(new Set(names).size).toBeGreaterThanOrEqual(40);
  expect(Object.keys(files)).toHaveLength(names.length);
  for (const name of names) {
    const svg = files[`../assets/stickers/${name}.svg`];
    expect(svg.length).toBeLessThan(2048);
    const parsed = new DOMParser().parseFromString(svg, "image/svg+xml");
    expect(parsed.documentElement.localName).toBe("svg");
    for (const node of parsed.querySelectorAll("*")) {
      expect(["svg", "g", "path", "circle", "ellipse", "rect"]).toContain(
        node.localName,
      );
      expect(
        node
          .getAttributeNames()
          .some((attribute) => /^(on|.*href$|style$)/.test(attribute)),
      ).toBe(false);
    }
  }
  const { container } = render(<Sticker name="reading-lamp" />);
  expect(container.querySelector("img")?.getAttribute("aria-hidden")).toBe(
    "true",
  );
  expect(container.querySelector("img")?.getAttribute("draggable")).toBe(
    "false",
  );
});

it("pauses the ambient layer when the document is hidden and clears the flag on teardown", () => {
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const { unmount } = render(<CelestialBackground quiet />);
  expect(document.documentElement.hasAttribute("data-ambient-paused")).toBe(
    false,
  );
  hidden.mockReturnValue(true);
  document.dispatchEvent(new Event("visibilitychange"));
  expect(document.documentElement.hasAttribute("data-ambient-paused")).toBe(
    true,
  );
  unmount();
  expect(document.documentElement.hasAttribute("data-ambient-paused")).toBe(
    false,
  );
});
