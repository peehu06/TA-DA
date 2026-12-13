import { useEffect, useRef } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useNavigate } from "react-router";
import { useReminders } from "./reminder-store";

export function ReminderRuntime() {
  const navigate = useNavigate();
  const request = useReminders((state) => state.desktop?.openRequest);
  const handled = useRef(0);
  const refresh = useReminders((state) => state.refresh);

  useEffect(() => {
    if (request && request > handled.current) {
      handled.current = request;
      void navigate("/reminders");
    }
  }, [navigate, request]);

  useEffect(() => {
    if (!isTauri()) return;
    let live = true;
    const stop = Promise.allSettled([
      listen("reminders-changed", () => {
        if (live) void refresh();
      }),
    ]);
    void stop.then(() => {
      if (live) void refresh();
    });
    const onFocus = () => {
      void refresh();
    };
    window.addEventListener("focus", onFocus);
    return () => {
      live = false;
      window.removeEventListener("focus", onFocus);
      void stop.then((results) =>
        results.forEach((result) => {
          if (result.status === "fulfilled") result.value();
        }),
      );
    };
  }, [refresh]);
  return null;
}
