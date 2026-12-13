import type { StickerName } from "../../components/Sticker";

export const hobbyArt = [
  ["gold-pencil", "Drawing or writing"],
  ["polaroid", "Photography"],
  ["twin-stars", "Music"],
  ["washi-tape", "Crafts"],
  ["blush-blossom", "Gardening"],
  ["moon-book", "Books"],
  ["starlight-jar", "Something else"],
] as const satisfies readonly (readonly [StickerName, string])[];

export function hobbyIllustration(icon?: string): StickerName {
  return hobbyArt.find(([name]) => name === icon)?.[0] ?? "starlight-jar";
}
