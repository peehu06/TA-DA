import "@testing-library/jest-dom/vitest";
import { cleanup, render, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { initialQuery, useJourney } from "../features/journey/journey-store";
import { WorkspaceRefresh } from "../features/workspace/WorkspaceRefresh";
import { useWorkspaceMode } from "../features/workspace/workspace-mode";
import { useUniverse } from "../stores/universe";

const originalJourneyRefresh = useJourney.getState().refresh;
const originalUniverseRefresh = useUniverse.getState().refresh;

afterEach(() => {
  cleanup();
  useJourney.setState({
    data: null,
    query: initialQuery,
    applied: null,
    refresh: originalJourneyRefresh,
  });
  useUniverse.setState({ refresh: originalUniverseRefresh });
  useWorkspaceMode.setState({
    mode: "standalone",
    connection: "standalone",
  });
});

it("shows reconnecting during the existing bounded Connected retry", async () => {
  const refresh = vi.fn().mockImplementation(() => {
    expect(useWorkspaceMode.getState().connection).toBe("reconnecting");
    return Promise.resolve();
  });
  useUniverse.setState({ refresh });
  useWorkspaceMode.setState({
    mode: "connected",
    connection: "serverUnavailable",
  });

  render(
    <MemoryRouter initialEntries={["/about"]}>
      <WorkspaceRefresh />
    </MemoryRouter>,
  );

  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
});

it("refreshes dashboard awards through the shared coordinator in Connected mode", async () => {
  const refresh = vi.fn().mockResolvedValue(undefined);
  useJourney.setState({ refresh });
  useWorkspaceMode.setState({ mode: "connected", connection: "connected" });
  render(
    <MemoryRouter initialEntries={["/"]}>
      <WorkspaceRefresh />
    </MemoryRouter>,
  );
  await waitFor(() => expect(refresh).toHaveBeenCalledWith(initialQuery));
});

it("refreshes the selected Journey query through the same coordinator", async () => {
  const refresh = vi.fn().mockResolvedValue(undefined);
  useJourney.setState({ refresh });
  const query = { ...initialQuery, period: "month" as const };
  useJourney.setState({ query });
  render(
    <MemoryRouter initialEntries={["/journey"]}>
      <WorkspaceRefresh />
    </MemoryRouter>,
  );
  await waitFor(() => expect(refresh).toHaveBeenCalledWith());
});
