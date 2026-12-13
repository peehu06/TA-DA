import type { ReactNode } from "react";
import { Sticker, type StickerName } from "./Sticker";

export function IllustratedHeading({
  title,
  description,
  art,
  tone,
  children,
}: {
  title: string;
  description: string;
  art: [StickerName, StickerName];
  tone: "stationery" | "post" | "studio";
  children?: ReactNode;
}) {
  return (
    <header className="surface illustrated-heading" data-tone={tone}>
      <div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      <div className="heading-art" aria-hidden="true">
        <Sticker name={art[0]} size={88} />
        <Sticker name={art[1]} size={58} />
        <Sticker name="sparkles" size={34} />
      </div>
      {children}
    </header>
  );
}
