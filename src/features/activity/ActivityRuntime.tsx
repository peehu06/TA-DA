import { listen } from "@tauri-apps/api/event";
import { useEffect } from "react";
import { Link } from "react-router";
import { Monitor } from "lucide-react";
import { modeLabel, useActivity, windowsActivity } from "./activity-store";

export function ActivityRuntime() {
  const refresh = useActivity((state) => state.refresh);
  useEffect(() => {
    if (!windowsActivity) return;
    const sync = () => {
      void refresh();
    };
    sync();
    const subscription = listen("pc-activity-status", sync);
    const interval = window.setInterval(() => {
      if (
        !document.hidden &&
        useActivity.getState().status?.mode === "tracking"
      )
        sync();
    }, 2_000);
    window.addEventListener("focus", sync);
    return () => {
      void subscription.then((unlisten) => unlisten()).catch(() => {});
      window.clearInterval(interval);
      window.removeEventListener("focus", sync);
    };
  }, [refresh]);
  return null;
}

export function ActivityIndicator() {
  const mode = useActivity((state) => state.status?.mode);
  if (!windowsActivity || !mode || mode === "off") return null;
  return (
    <Link
      to="/activity"
      className="activity-indicator"
      aria-label={modeLabel[mode]}
    >
      <Monitor size={16} aria-hidden="true" />
      <span>{modeLabel[mode]}</span>
    </Link>
  );
}
