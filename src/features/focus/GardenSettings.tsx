import { useState, type FormEvent } from "react";
import { Dialog } from "../../components/ui/dialog";
import { DataError } from "../../components/State";
import { message } from "../../services/storage";
import { gardenDefaults, type GardenPreferences } from "../settings/studio";

export function GardenSettings({
  initial,
  stars,
  close,
  save,
}: {
  initial: GardenPreferences;
  stars: number;
  close: () => void;
  save: (value: GardenPreferences) => Promise<void>;
}) {
  const [draft, setDraft] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault();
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
  }
  return (
    <Dialog
      title="Garden appearance"
      description={`Your garden has ${stars} earned focus ${stars === 1 ? "star" : "stars"}.`}
      busy={busy}
      onClose={close}
    >
      <form className="form-stack" onSubmit={(event) => void submit(event)}>
        <label>
          Garden background
          <select
            value={draft.scene}
            onChange={(event) =>
              setDraft({
                ...draft,
                scene: event.target.value as GardenPreferences["scene"],
              })
            }
          >
            <option value="lavender">Lavender hills</option>
            <option value="woodland">Woodland dusk</option>
            <option value="twilight">Rose twilight</option>
          </select>
        </label>
        <label>
          Decorative flower
          <select
            value={draft.flower}
            onChange={(event) =>
              setDraft({
                ...draft,
                flower: event.target.value as GardenPreferences["flower"],
              })
            }
          >
            <option value="starlight">Starlight flower</option>
            <option value="daisy" disabled={stars < 1}>
              Daisy · 1 earned star
            </option>
            <option value="blossom" disabled={stars < 7}>
              Blush blossom · 7 earned stars
            </option>
          </select>
        </label>
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={draft.decorations}
            onChange={(event) =>
              setDraft({ ...draft, decorations: event.target.checked })
            }
          />{" "}
          Show garden decorations
        </label>
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={draft.motion}
            onChange={(event) =>
              setDraft({ ...draft, motion: event.target.checked })
            }
          />{" "}
          Animate the garden
        </label>
        {error && <DataError error={error} />}
        <div className="form-actions">
          <button
            type="button"
            className="button secondary"
            disabled={busy}
            onClick={() => setDraft(gardenDefaults)}
          >
            Restore garden defaults
          </button>
          <button type="submit" className="button primary" disabled={busy}>
            Save garden
          </button>
        </div>
      </form>
    </Dialog>
  );
}
