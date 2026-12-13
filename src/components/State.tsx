import { TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { Sticker, type StickerName } from "./Sticker";

export function EmptyState({
  title,
  children,
  action,
  art = "observatory",
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
  art?: StickerName;
}) {
  return (
    <div className="empty-state">
      <span className="empty-icon">
        <Sticker name={art} size={34} />
      </span>
      <h3>{title}</h3>
      <p>{children}</p>
      {action}
    </div>
  );
}

export function DataError({
  error,
  retry,
}: {
  error: string;
  retry?: () => void;
}) {
  return (
    <div className="data-error" role="alert">
      <TriangleAlert size={19} />
      <span>{error}</span>
      {retry && (
        <button className="button secondary" onClick={retry}>
          Try again
        </button>
      )}
    </div>
  );
}
