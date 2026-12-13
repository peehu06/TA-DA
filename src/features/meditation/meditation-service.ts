import { connectedDaily } from "../workspace/daily-life";
import {
  connectedTimer,
  type ConnectedSessionStatus,
} from "../workspace/session-runtime";
import { call } from "../../services/storage";

export const moodLabels = {
  calm: "Calm",
  steady: "Steady",
  restless: "Restless",
  tired: "Tired",
  low: "Low",
  bright: "Bright",
} as const;
export type Mood = keyof typeof moodLabels;

export const soundLabels = {
  rain: "Rain",
  forest: "Forest",
  ocean: "Ocean",
  wind: "Soft wind",
  night: "Night ambience",
} as const;

export interface MeditationTrack {
  sound: keyof typeof soundLabels;
  enabled: boolean;
  volume: number;
}

export interface ActiveMeditation {
  id: string;
  durationMinutes: number;
  startedAt: number;
  endsAt: number | null;
  pausedMs: number | null;
  moodBefore: Mood | null;
}

export interface MeditationSession {
  id: string;
  durationMinutes: number;
  startedAt: number;
  completedAt: number;
  moodBefore?: Mood | null;
  moodAfter?: Mood | null;
}

export interface MeditationPreferences {
  defaultMinutes: number;
  breathSeconds: number;
  animate: boolean;
  celebrate: boolean;
}

export interface MeditationSnapshot extends ConnectedSessionStatus {
  active: ActiveMeditation | null;
  sessions: MeditationSession[];
  preferences: MeditationPreferences;
  tracks: MeditationTrack[];
  muted: boolean;
  reminder: { id: string | null; minute: number; nextAt: number | null };
}

export type MeditationAction =
  | { type: "retryPending" | "discardPending" }
  | { type: "start"; durationMinutes: number; moodBefore: Mood | null }
  | { type: "pause" | "resume" | "stop"; id: string }
  | { type: "moodAfter"; id: string; mood: Mood | null }
  | { type: "preferences"; input: MeditationPreferences }
  | { type: "sound"; tracks: MeditationTrack[]; muted: boolean }
  | { type: "reminder"; enabled: boolean; minute: number };

export function updateMeditation(action?: MeditationAction) {
  if (connectedDaily())
    return connectedTimer<MeditationSnapshot>("meditation", action);
  return call<MeditationSnapshot>("update_meditation", {
    action: action ?? null,
  });
}
