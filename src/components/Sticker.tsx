export const stickerCollections = {
  sky: [
    "sleepy-moon",
    "smiling-star",
    "shooting-star",
    "sparkles",
    "lullaby-cloud",
    "rain-cloud",
    "rose-planet",
    "ringed-planet",
    "constellation",
    "morning-sun",
    "starlight-jar",
    "twin-stars",
  ],
  garden: [
    "lavender-sprig",
    "daisy",
    "blush-blossom",
    "lilac-butterfly",
    "gold-moth",
    "rose-mushroom",
    "lilac-mushroom",
    "firefly",
    "watering-can",
    "potted-plant",
    "moon-terrarium",
  ],
  desk: [
    "moon-book",
    "open-book",
    "ruled-notebook",
    "gold-pencil",
    "letter",
    "love-letter",
    "coffee-cup",
    "tea-cup",
    "reading-lamp",
    "telescope",
    "hourglass",
    "lantern",
    "observatory",
  ],
  keepsakes: [
    "pink-bow",
    "award-ribbon",
    "moon-key",
    "heart",
    "polaroid",
    "washi-tape",
    "garden-tape",
  ],
} as const;

export type StickerName =
  (typeof stickerCollections)[keyof typeof stickerCollections][number];
const assets = import.meta.glob<string>("../assets/stickers/*.svg", {
  eager: true,
  query: "?url&no-inline",
  import: "default",
});

export function Sticker({
  name,
  size = 48,
  className,
}: {
  name: StickerName;
  size?: number;
  className?: string;
}) {
  return (
    <img
      src={assets[`../assets/stickers/${name}.svg`]}
      alt=""
      aria-hidden="true"
      draggable={false}
      width={size}
      height={size}
      decoding="async"
      className={className ? `sticker ${className}` : "sticker"}
    />
  );
}
