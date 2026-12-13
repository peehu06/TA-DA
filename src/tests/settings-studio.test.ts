import { expect, it } from "vitest";
import {
  accessibleAccent,
  contrastRatio,
  initialStudio,
  presets,
} from "../features/settings/studio";

it("keeps preset and custom accents readable on the settings surfaces", () => {
  for (const name of Object.keys(presets) as (keyof typeof presets)[]) {
    const { background, text, accent } = presets[name];
    expect(contrastRatio(background, text)).toBeGreaterThan(7);
    expect(contrastRatio(background, accent)).toBeGreaterThan(5.5);
    expect(
      contrastRatio(background, accessibleAccent(background, name)),
    ).toBeGreaterThan(5.5);
  }
});

it("keeps both saved legacy themes and preserves device timer defaults until opted in", () => {
  expect(initialStudio("dark").preset).toBe("midnight");
  expect(initialStudio("light").preset).toBe("lavender");
  expect(initialStudio("light").focusDefaults).toBeNull();
  expect(initialStudio().audio.tasks).toBe(false);
});
