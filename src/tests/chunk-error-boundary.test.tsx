import type { ReactElement } from "react";
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChunkErrorBoundary } from "../components/ChunkErrorBoundary";

function FailedChunk(): ReactElement {
  throw new Error("Synthetic stale chunk failure");
}

describe("lazy route recovery", () => {
  afterEach(() => vi.restoreAllMocks());

  it("shows a reload action without exposing the error or changing saved data", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    render(
      <ChunkErrorBoundary>
        <FailedChunk />
      </ChunkErrorBoundary>,
    );

    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("This page could not be opened");
    expect(alert.textContent).toContain("Your saved data is unchanged");
    expect(screen.getByRole("button", { name: "Reload TA-DA" })).toBeTruthy();
    expect(screen.queryByText("Synthetic stale chunk failure")).toBeNull();
  });
});
