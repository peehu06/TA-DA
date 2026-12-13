import { Dialog as RadixDialog } from "radix-ui";
import { X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

export const DialogClose = RadixDialog.Close;

interface DialogProps {
  title: string;
  description: string;
  onClose: () => void;
  children: ReactNode;
  busy: boolean;
  dirty?: boolean;
}

export function Dialog({
  title,
  description,
  onClose,
  children,
  busy,
  dirty = false,
}: DialogProps) {
  const opener = useRef<HTMLElement | null>(null);
  const keepEditing = useRef<HTMLButtonElement>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  useEffect(() => {
    if (confirmDiscard) keepEditing.current?.focus();
  }, [confirmDiscard]);
  function requestClose() {
    if (busy) return;
    if (dirty) {
      setConfirmDiscard(true);
      return;
    }
    onClose();
  }
  return (
    <RadixDialog.Root
      open
      onOpenChange={(open) => {
        if (!open) requestClose();
      }}
    >
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="dialog-overlay" />
        <RadixDialog.Content
          className="dialog-content"
          onOpenAutoFocus={(event) => {
            if (document.activeElement instanceof HTMLElement)
              opener.current = document.activeElement;
            const field =
              event.currentTarget instanceof HTMLElement
                ? event.currentTarget.querySelector<HTMLElement>(
                    "[data-initial-focus]",
                  )
                : null;
            if (field) {
              event.preventDefault();
              field.focus();
            }
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            requestAnimationFrame(() => {
              if (document.activeElement === document.body) {
                const fallback = document.querySelector<HTMLElement>(
                  "[data-dialog-return]:not(:disabled)",
                );
                (opener.current?.isConnected
                  ? opener.current
                  : fallback
                )?.focus();
              }
            });
          }}
        >
          <RadixDialog.Close
            className="icon-button dialog-close"
            aria-label="Close dialog"
            disabled={busy}
          >
            <X size={19} />
          </RadixDialog.Close>
          <RadixDialog.Title className="dialog-title">
            {title}
          </RadixDialog.Title>
          <RadixDialog.Description className="muted dialog-description">
            {description}
          </RadixDialog.Description>
          {children}
          {confirmDiscard && (
            <div className="dialog-discard" role="alert" aria-live="assertive">
              <p>Some changes are not saved yet.</p>
              <div className="form-actions">
                <button
                  ref={keepEditing}
                  type="button"
                  className="button secondary"
                  onClick={() => setConfirmDiscard(false)}
                >
                  Keep editing
                </button>
                <button
                  type="button"
                  className="button danger"
                  onClick={onClose}
                >
                  Discard changes
                </button>
              </div>
            </div>
          )}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
