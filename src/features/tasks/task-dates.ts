export const shortDay = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
});
export const fullDate = new Intl.DateTimeFormat(undefined, {
  weekday: "long",
  month: "long",
  day: "numeric",
});
export const dueDate = {
  format(timestamp: number) {
    const studio = useUniverse.getState().preferences?.studio;
    return new Intl.DateTimeFormat(undefined, {
      month:
        studio?.dateStyle === "numeric"
          ? "numeric"
          : studio?.dateStyle === "long"
            ? "long"
            : "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      hour12:
        studio?.clock === "twelve"
          ? true
          : studio?.clock === "twentyfour"
            ? false
            : undefined,
    }).format(timestamp);
  },
};

export function dayStart(date: Date, offset = 0) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset);
}

export function localInput(timestamp: number | null) {
  if (timestamp === null) return "";
  const date = new Date(timestamp);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${String(date.getFullYear()).padStart(4, "0")}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
import { useUniverse } from "../../stores/universe";
