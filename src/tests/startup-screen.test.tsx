// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { StartupScreen } from "../components/StartupScreen";

afterEach(cleanup);

it("shows a truthful, non-percentage startup status", () => {
  render(<StartupScreen />);
  expect(screen.getByRole("status")).toHaveTextContent(
    "Opening your saved universe",
  );
  expect(screen.queryByText(/\d+%/)).not.toBeInTheDocument();
});

it("keeps initialization failures actionable with a retry", async () => {
  const retry = vi.fn();
  render(
    <StartupScreen
      error="The local workspace could not be opened."
      retry={retry}
    />,
  );
  expect(screen.getByRole("alert")).toHaveTextContent(
    "The local workspace could not be opened.",
  );
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(retry).toHaveBeenCalledOnce();
});
