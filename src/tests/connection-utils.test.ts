import { afterEach, describe, expect, it, vi } from "vitest";
import {
  connectionAddressHint,
  copyWorkspaceAddress,
  normalizeWorkspaceAddress,
  parseWorkspacePublicIdentity,
} from "../features/workspace/connection-utils";

let originalClipboard: PropertyDescriptor | undefined;

afterEach(() => {
  vi.restoreAllMocks();
  if (originalClipboard)
    Object.defineProperty(navigator, "clipboard", originalClipboard);
  else Reflect.deleteProperty(navigator, "clipboard");
  originalClipboard = undefined;
});

describe("workspace connection helpers", () => {
  it("accepts secure network origins and loopback-only local HTTP", () => {
    expect(normalizeWorkspaceAddress("https://workspace.example.test/")).toBe(
      "https://workspace.example.test",
    );
    expect(normalizeWorkspaceAddress("http://127.0.0.1:8787")).toBe(
      "http://127.0.0.1:8787",
    );
    expect(normalizeWorkspaceAddress("http://[::1]:8787")).toBe(
      "http://[::1]:8787",
    );
  });

  it("rejects credentials, paths, queries, and insecure network addresses", () => {
    for (const address of [
      "https://user:password@workspace.example.test",
      "https://workspace.example.test/path",
      "https://workspace.example.test/?key=secret",
      "http://192.168.1.20:8787",
    ])
      expect(() => normalizeWorkspaceAddress(address)).toThrow();
  });

  it("copies only a validated origin and never includes URL credentials", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    await expect(
      copyWorkspaceAddress("https://workspace.example.test/"),
    ).resolves.toBe("https://workspace.example.test");
    expect(writeText).toHaveBeenCalledWith("https://workspace.example.test");
    await expect(
      copyWorkspaceAddress("https://workspace.example.test/?key=secret"),
    ).rejects.toThrow();
  });

  it("warns that a loopback address cannot be used by a phone", () => {
    expect(connectionAddressHint("http://127.0.0.1:8787")).toContain(
      "reachable only on this device",
    );
  });

  it("accepts only a canonical UUID and the version is checked separately", () => {
    expect(
      parseWorkspacePublicIdentity({
        serverId: "11111111-1111-4111-8111-111111111111",
        protocolVersion: 2,
      }),
    ).toEqual({
      serverId: "11111111-1111-4111-8111-111111111111",
      protocolVersion: 2,
    });
    expect(
      parseWorkspacePublicIdentity({
        serverId: "../database",
        protocolVersion: 1,
      }),
    ).toBeNull();
  });
});
