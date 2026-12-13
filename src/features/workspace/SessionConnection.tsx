import { useState } from "react";
import type { ConnectedSessionStatus } from "./session-runtime";

export function SessionConnection({
  status,
  busy,
  act,
}: {
  status: ConnectedSessionStatus;
  busy: boolean;
  act: (type: "retryPending" | "discardPending") => void;
}) {
  const [discard, setDiscard] = useState(false);
  return (
    <section
      className="surface form-stack"
      aria-label="Connected session status"
    >
      <p>
        Timer and audio run on this device. Only completed session metadata is
        shared; starting here does not start a timer on another device.
      </p>
      {status.syncError && (
        <p role="status">
          {status.syncError} Shared history may be out of date. Local timer
          controls remain available.
        </p>
      )}
      {status.historyUnavailable && (
        <p role="status">
          Shared history is unavailable. Totals and rewards are hidden until the
          server confirms them.
        </p>
      )}
      {status.pendingCompletion && (
        <>
          <p role="status">
            Your {status.pendingCompletion.durationMinutes}-minute completion is
            pending. A star or shared completion is confirmed only after a
            successful save. Recovery is protected for this Windows account and
            workspace.
          </p>
          <button
            type="button"
            className="button primary"
            disabled={busy}
            onClick={() => act("retryPending")}
          >
            Retry saving completion
          </button>
          <button
            type="button"
            className="text-link"
            onClick={() => setDiscard(!discard)}
          >
            Discard pending completion…
          </button>
          {discard && (
            <div>
              <p>
                Discarding removes this device’s recovery record. A server save
                that already committed remains in shared history.
              </p>
              <button
                type="button"
                className="button danger"
                disabled={busy}
                onClick={() => {
                  act("discardPending");
                  setDiscard(false);
                }}
              >
                Confirm discard
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
