import { moodLabels } from "../meditation/meditation-service";
import type { JournalEntry } from "./comfort-service";

function fold(text: string) {
  return text.normalize("NFKC").toLocaleLowerCase();
}

export function searchJournal(entries: JournalEntry[], query: string) {
  const words = fold(query.trim()).split(/\s+/).filter(Boolean);
  if (words.length === 0) return entries;
  return entries.filter((entry) => {
    const text = fold(
      [entry.title, entry.body, entry.mood && moodLabels[entry.mood]].join(" "),
    );
    return words.every((word) => text.includes(word));
  });
}

const releaseMessages = [
  "You can take this at your own pace.",
  "For now, there is room to pause.",
  "You can leave this thought here for a moment.",
];
export const releaseDuration = 24_000;

export function releaseFrame(elapsed: number, personal: string) {
  const progress = Math.max(0, Math.min(1, elapsed / releaseDuration));
  return {
    progress,
    message:
      progress >= 2 / 3 && personal
        ? personal
        : releaseMessages[Math.min(2, Math.floor(progress * 3))],
  };
}
