import { memo } from "react";
import { Sticker, type StickerName } from "../../components/Sticker";
import type { GardenScene } from "../settings/studio";

const ornaments: [StickerName, number, number, number][] = [
  ["sleepy-moon", 78, 7, 68],
  ["lullaby-cloud", 12, 16, 83],
  ["constellation", 72, 23, 76],
  ["lavender-sprig", 10, 69, 62],
  ["rose-mushroom", 20, 75, 42],
  ["lilac-butterfly", 27, 46, 34],
  ["firefly", 76, 52, 28],
  ["starlight-jar", 85, 73, 45],
  ["lantern", 91, 64, 37],
];

export const GardenScenery = memo(function GardenScenery({
  scene = "lavender",
  decorations = true,
  motion = true,
}: {
  scene?: GardenScene;
  decorations?: boolean;
  motion?: boolean;
}) {
  return (
    <div
      className="sanctuary-scene garden-scene"
      data-garden={scene}
      data-motion={motion}
      aria-hidden="true"
    >
      <svg viewBox="0 0 800 320" preserveAspectRatio="none" focusable="false">
        <path
          className="garden-hill-distant"
          d="M0 204q95-70 230-27 92 29 176-8 160-57 394 1v150H0Z"
        />
        <path
          className="garden-hill-near"
          d="M0 258q132-70 262-28 130 35 234 8 148-56 304-12v94H0Z"
        />
        <path
          className="garden-path"
          d="M282 320q83-62 237-82-128 27-155 82Z"
        />
        <path
          className="garden-orbit"
          d="m62 145 44-48 56 12 30-44m404 66 47-49 43 11 46-54"
        />
        <g className="garden-pinpoints">
          <circle cx="62" cy="145" r="2" />
          <circle cx="106" cy="97" r="3" />
          <circle cx="162" cy="109" r="2.5" />
          <circle cx="192" cy="65" r="2" />
          <circle cx="596" cy="131" r="2" />
          <circle cx="643" cy="82" r="3" />
          <circle cx="686" cy="93" r="2.5" />
          <circle cx="732" cy="39" r="2" />
        </g>
      </svg>
      {decorations &&
        ornaments.map(([name, left, top, size]) => (
          <span
            className={
              name === "lullaby-cloud" || name === "firefly"
                ? "garden-drift"
                : undefined
            }
            key={name}
            style={{ left: `${left}%`, top: `${top}%` }}
          >
            <Sticker name={name} size={size} />
          </span>
        ))}
    </div>
  );
});
