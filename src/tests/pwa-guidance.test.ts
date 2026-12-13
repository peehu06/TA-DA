import { describe, expect, it } from "vitest";
import { installGuidance } from "../features/workspace/pwa-runtime";

describe("portable install guidance", () => {
  it("gives iPhone users the Safari Share path instead of a prompt that iOS lacks", () => {
    expect(
      installGuidance("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)"),
    ).toContain("Share");
  });

  it("names the Edge app installation path on Windows", () => {
    expect(
      installGuidance("Mozilla/5.0 (Windows NT 10.0) Edg/140.0"),
    ).toContain("Apps → Install this site as an app");
  });

  it("gives Android users the install menu path and a home-screen fallback", () => {
    expect(
      installGuidance("Mozilla/5.0 (Linux; Android 15) Chrome/140.0"),
    ).toContain("choose Install app");
    expect(
      installGuidance("Mozilla/5.0 (Linux; Android 15) Chrome/140.0"),
    ).toContain("Add to Home screen");
  });

  it("explains the desktop Chromium install icon", () => {
    expect(
      installGuidance("Mozilla/5.0 (Windows NT 10.0) Chrome/140.0"),
    ).toContain("install icon in the address bar");
  });
});
