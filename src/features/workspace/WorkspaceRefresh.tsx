import { useEffect } from "react";
import { useLocation } from "react-router";
import { useUniverse } from "../../stores/universe";
import { useFocus } from "../focus/focus-store";
import { useMeditation } from "../meditation/meditation-store";
import { useLearning } from "../learning/learning-store";
import { useReminders } from "../reminders/reminder-store";
import { useDream } from "../dreamscape/dream-store";
import { useComfort } from "../comfort/comfort-store";
import { useRituals } from "../rituals/ritual-service";
import { usePlanner } from "../planner/planner-store";
import { initialQuery, useJourney } from "../journey/journey-store";
import {
  useWorkspaceConnection,
  workspaceRetry,
} from "../../services/web-workspace";
import { webWorkspace } from "../../services/web-workspace";
import { useWorkspaceMode } from "./workspace-mode";

const HEALTHY_REFRESH_MS = 15_000;
const RETRY_DELAYS_MS = [30_000, 60_000, 120_000, 300_000];

export function WorkspaceRefresh() {
  const { pathname } = useLocation();
  useEffect(() => {
    let timer = 0;
    let retryIndex = 0;
    let running = false;

    const refreshData = async () => {
      if (document.hidden || running) return;
      running = true;
      const desktopConnected =
        !webWorkspace && useWorkspaceMode.getState().mode === "connected";
      if (desktopConnected) {
        const connection = useWorkspaceMode.getState().connection;
        if (connection === "disconnected" || connection === "serverUnavailable")
          useWorkspaceMode.setState({ connection: "reconnecting" });
      } else if (webWorkspace) {
        const status = useWorkspaceConnection.getState().status;
        if (status === "disconnected" || status === "unavailable")
          useWorkspaceConnection.setState({
            status: "reconnecting",
            serverReachability: "reconnecting",
          });
      }
      const requests: Promise<unknown>[] = [useUniverse.getState().refresh()];
      if (
        pathname === "/" ||
        pathname === "/study" ||
        pathname === "/skills" ||
        pathname === "/focus"
      )
        requests.push(useLearning.getState().refresh());
      if (
        pathname === "/" ||
        pathname === "/reminders" ||
        pathname === "/meditation" ||
        pathname === "/habits" ||
        pathname === "/settings"
      )
        requests.push(useReminders.getState().refresh());
      if (pathname === "/" || pathname === "/focus")
        requests.push(useFocus.getState().sync());
      if (pathname === "/" || pathname === "/meditation")
        requests.push(useMeditation.getState().sync());
      if (!desktopConnected && pathname === "/comfort")
        requests.push(useComfort.getState().sync());
      if (pathname === "/dreamscape") requests.push(useDream.getState().sync());
      if (pathname === "/habits" || pathname === "/")
        requests.push(useRituals.getState().refresh());
      if (pathname === "/plan" || pathname === "/")
        requests.push(usePlanner.getState().refresh());
      if (pathname === "/journey")
        requests.push(useJourney.getState().refresh());
      else if (pathname === "/")
        requests.push(useJourney.getState().refresh(initialQuery));

      await Promise.allSettled(requests);
      running = false;
      if (document.hidden) return;
      const connected = desktopConnected
        ? useWorkspaceMode.getState().connection === "connected"
        : useWorkspaceConnection.getState().status === "connected";
      const delay = connected
        ? HEALTHY_REFRESH_MS
        : RETRY_DELAYS_MS[Math.min(retryIndex, RETRY_DELAYS_MS.length - 1)];
      retryIndex = connected ? 0 : retryIndex + 1;
      timer = window.setTimeout(() => void refreshData(), delay);
    };

    const runNow = () => {
      window.clearTimeout(timer);
      void refreshData();
    };
    const offline = () =>
      useWorkspaceConnection.setState({ status: "disconnected" });
    const online = () => {
      retryIndex = 0;
      runNow();
    };
    const visibilityChanged = () => {
      if (!document.hidden) runNow();
    };

    void refreshData();
    window.addEventListener("focus", runNow);
    window.addEventListener("online", online);
    window.addEventListener("offline", offline);
    window.addEventListener(workspaceRetry, runNow);
    document.addEventListener("visibilitychange", visibilityChanged);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", runNow);
      window.removeEventListener("online", online);
      window.removeEventListener("offline", offline);
      window.removeEventListener(workspaceRetry, runNow);
      document.removeEventListener("visibilitychange", visibilityChanged);
    };
  }, [pathname]);
  return null;
}
