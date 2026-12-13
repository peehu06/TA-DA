import type { Mood, MeditationTrack } from "../meditation/meditation-service";
import { call } from "../../services/storage";

export const sceneLabels = {
  moonlit: "Moonlit clouds",
  dusk: "Lavender dusk",
  midnight: "Starry midnight",
} as const;
export const animationLabels = {
  soft: "Soft drift",
  subtle: "Subtle drift",
  still: "Still",
} as const;
export const shelfKinds = {
  affirmation: "Affirmation",
  message: "Encouraging message",
  note: "Comforting note",
  quote: "Favorite quote",
  activity: "Calming activity",
} as const;
export type ShelfKind = keyof typeof shelfKinds;
export type Ambience = "none" | MeditationTrack["sound"];

export interface ComfortPreferences {
  scene: keyof typeof sceneLabels;
  animation: keyof typeof animationLabels;
  reducedMotion: boolean;
  ambience: Ambience;
  volume: number;
  breathSeconds: number;
  breathCues: boolean;
  comfortMessages: boolean;
  personalMessage: string;
  retainJournal: boolean;
  journalPreviews: boolean;
}
export interface JournalEntry {
  id: string;
  title: string;
  body: string;
  mood: Mood | null;
  source: "journal" | "thought";
  createdAt: number;
  updatedAt: number;
}
export interface ShelfEntry {
  id: string;
  kind: ShelfKind;
  title: string;
  body: string;
  attribution: string;
  favorite: boolean;
}
export interface ComfortSnapshot {
  preferences: ComfortPreferences;
  journal: JournalEntry[];
  shelf: ShelfEntry[];
}
export type ComfortAction =
  | { type: "saveThought"; body: string }
  | {
      type: "saveJournal";
      id: string | null;
      title: string;
      body: string;
      mood: Mood | null;
    }
  | { type: "deleteJournal"; id: string }
  | {
      type: "saveShelf";
      id: string | null;
      kind: ShelfKind;
      title: string;
      body: string;
      attribution: string;
    }
  | { type: "favoriteShelf"; id: string; favorite: boolean }
  | { type: "deleteShelf"; id: string }
  | { type: "preferences"; input: ComfortPreferences };

export const comfortStorage = {
  sync: (action?: ComfortAction) =>
    call<ComfortSnapshot>("update_comfort", { action: action ?? null }),
};
