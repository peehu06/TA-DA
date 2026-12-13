import { connectedDaily } from "../workspace/daily-life";
import {
  connectedTimer,
  type ConnectedSessionStatus,
} from "../workspace/session-runtime";
import { call } from "../../services/storage";

export type Phase = "focus" | "break";

export interface FocusTimer {
  phase: Phase;
  focusMinutes: number;
  breakMinutes: number;
  soundEnabled: boolean;
  taskId: string | null;
  subjectId?: string | null;
  topicId?: string | null;
  skillId?: string | null;
  timerId: string | null;
  endsAt: number | null;
  pausedMs: number | null;
}

export interface FocusSession {
  id: string;
  taskId: string | null;
  taskTitle: string | null;
  learningTitle?: string | null;
  durationMinutes: number;
  completedAt: number;
}

export interface FocusSnapshot extends ConnectedSessionStatus {
  timer: FocusTimer;
  history: FocusSession[];
  historyPage: number;
  stars: number;
  dailyMinutes: number[];
  completion: { timerId: string; phase: Phase } | null;
}

export type FocusAction =
  | { type: "retryPending" | "discardPending" }
  | {
      type: "start";
      phase: Phase;
      focusMinutes: number;
      breakMinutes: number;
      taskId: string | null;
      subjectId?: string;
      topicId?: string;
      skillId?: string;
    }
  | { type: "pause" | "resume" | "skip" | "reset"; timerId: string }
  | { type: "skipBreak" }
  | { type: "sound"; enabled: boolean };

export function updateFocus(
  action: FocusAction | null,
  days: number[],
  historyPage: number,
) {
  if (connectedDaily())
    return connectedTimer<FocusSnapshot>("focus", action, days, historyPage);
  return call<FocusSnapshot>("update_focus", { action, days, historyPage });
}
