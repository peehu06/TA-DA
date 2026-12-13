import {
  Atom,
  BookOpen,
  Code,
  Globe,
  Moon,
  Music,
  Palette,
  Sparkles,
  type LucideIcon,
} from "lucide-react";
import { Sticker, type StickerName } from "../../components/Sticker";

export const courseAccents = [
  { value: "lavender", label: "Lavender" },
  { value: "pink", label: "Pink" },
  { value: "sage", label: "Sage" },
  { value: "peach", label: "Peach" },
  { value: "gold", label: "Gold" },
  { value: "blue", label: "Blue" },
] as const;

export const courseIcons = [
  { value: "lucide:book", label: "Open book", Icon: BookOpen },
  { value: "lucide:moon", label: "Moon", Icon: Moon },
  { value: "lucide:sparkles", label: "Sparkles", Icon: Sparkles },
  { value: "lucide:atom", label: "Atom", Icon: Atom },
  { value: "lucide:code", label: "Code", Icon: Code },
  { value: "lucide:globe", label: "Globe", Icon: Globe },
  { value: "lucide:music", label: "Music", Icon: Music },
  { value: "lucide:palette", label: "Palette", Icon: Palette },
  { value: "sticker:open-book", label: "Book sticker", sticker: "open-book" },
  {
    value: "sticker:shooting-star",
    label: "Shooting star sticker",
    sticker: "shooting-star",
  },
  {
    value: "sticker:constellation",
    label: "Constellation sticker",
    sticker: "constellation",
  },
  {
    value: "sticker:rose-planet",
    label: "Rose planet sticker",
    sticker: "rose-planet",
  },
  {
    value: "sticker:observatory",
    label: "Observatory sticker",
    sticker: "observatory",
  },
] as const satisfies readonly {
  value: string;
  label: string;
  Icon?: LucideIcon;
  sticker?: StickerName;
}[];

export const courseEmblems = [
  { value: "none", label: "No sticker" },
  { value: "sleepy-moon", label: "Sleepy moon" },
  { value: "smiling-star", label: "Smiling star" },
  { value: "lavender-sprig", label: "Lavender sprig" },
  { value: "daisy", label: "Daisy" },
  { value: "lilac-butterfly", label: "Lilac butterfly" },
  { value: "gold-moth", label: "Golden moth" },
  { value: "moon-book", label: "Moon book" },
  { value: "open-book", label: "Open book" },
  { value: "telescope", label: "Telescope" },
  { value: "observatory", label: "Observatory" },
  { value: "constellation", label: "Constellation" },
  { value: "rose-planet", label: "Rose planet" },
  { value: "shooting-star", label: "Shooting star" },
] as const satisfies readonly { value: string; label: string }[];

export type CourseAppearance = {
  accent: string;
  icon: string;
  emblem: string;
};

export function CourseMark({
  course,
  size = 24,
}: {
  course: CourseAppearance;
  size?: number;
}) {
  const selected = courseIcons.find((item) => item.value === course.icon);
  const Icon = selected && "Icon" in selected ? selected.Icon : null;
  const sticker = selected && "sticker" in selected ? selected.sticker : null;
  return (
    <span
      className="learning-course-art"
      data-course-accent={course.accent}
      aria-hidden="true"
    >
      {Icon ? (
        <Icon size={size} />
      ) : (
        <Sticker name={sticker ?? "open-book"} size={size + 8} />
      )}
      {course.emblem !== "none" && (
        <Sticker
          name={course.emblem as StickerName}
          size={21}
          className="learning-course-emblem"
        />
      )}
    </span>
  );
}

export function CourseAppearancePreview({
  accent,
  icon,
  emblem,
}: {
  accent: string;
  icon: string;
  emblem: string;
}) {
  return <CourseMark course={{ accent, icon, emblem }} size={21} />;
}
