import { useState } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { DataError } from "../../components/State";
import { Dialog } from "../../components/ui/dialog";
import { message } from "../../services/storage";
import {
  dashboardLayout,
  dashboardWidgets,
  type DashboardLayout as Layout,
  type DashboardWidget,
} from "../settings/studio";

export function DashboardLayout({
  initial,
  close,
  save,
}: {
  initial: Layout;
  close: () => void;
  save: (layout: Layout) => Promise<void>;
}) {
  const [draft, setDraft] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  function move(id: DashboardWidget, index: number, direction: number) {
    const order = [...draft.order];
    order.splice(index, 1);
    order.splice(index + direction, 0, id);
    setDraft({ ...draft, order });
    setStatus(
      `${dashboardWidgets[id]} moved to position ${index + direction + 1}.`,
    );
  }
  return (
    <Dialog
      title="Arrange your universe"
      description="Choose which widgets to show and the order they appear in."
      busy={busy}
      dirty={dirty}
      onClose={close}
    >
      <ol className="universe-layout-list">
        {draft.order.map((id, index) => (
          <li key={id}>
            <label className="checkbox-label">
              <input
                type="checkbox"
                disabled={busy}
                checked={!draft.hidden.includes(id)}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    hidden: event.target.checked
                      ? draft.hidden.filter((item) => item !== id)
                      : [...draft.hidden, id],
                  })
                }
              />
              {dashboardWidgets[id]}
            </label>
            <button
              type="button"
              className="icon-button"
              aria-label={`Move ${dashboardWidgets[id]} up`}
              disabled={busy || index === 0}
              onClick={() => move(id, index, -1)}
            >
              <ArrowUp size={16} />
            </button>
            <button
              type="button"
              className="icon-button"
              aria-label={`Move ${dashboardWidgets[id]} down`}
              disabled={busy || index === draft.order.length - 1}
              onClick={() => move(id, index, 1)}
            >
              <ArrowDown size={16} />
            </button>
          </li>
        ))}
      </ol>
      <span className="sr-only" role="status">
        {status}
      </span>
      {error && <DataError error={error} />}
      <div className="form-actions">
        <button
          type="button"
          className="button secondary"
          disabled={busy}
          onClick={() => {
            setDraft(dashboardLayout());
            setStatus("Default layout selected.");
          }}
        >
          Restore default layout
        </button>
        <button
          type="button"
          className="button primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError("");
            try {
              await save(draft);
              close();
            } catch (error) {
              setError(message(error));
            } finally {
              setBusy(false);
            }
          }}
        >
          Save layout
        </button>
      </div>
    </Dialog>
  );
}
