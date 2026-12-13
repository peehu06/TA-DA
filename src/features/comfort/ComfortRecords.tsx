import { useMemo, useState } from "react";
import { Bookmark, Pencil, Plus, Search, Star, Trash2 } from "lucide-react";
import { EmptyState } from "../../components/State";
import { Dialog } from "../../components/ui/dialog";
import { webWorkspace } from "../../services/web-workspace";
import { moodLabels, type Mood } from "../meditation/meditation-service";
import {
  shelfKinds,
  type JournalEntry,
  type ShelfEntry,
  type ShelfKind,
} from "./comfort-service";
import { searchJournal } from "./comfort-selectors";
import { Sticker, type StickerName } from "../../components/Sticker";
import { useComfort } from "./comfort-store";

function FormError() {
  const error = useComfort((state) => state.error);
  return error ? (
    <p className="field-error" role="alert">
      {error}
    </p>
  ) : null;
}

function RemoveDialog({
  journal,
  id,
  close,
}: {
  journal: boolean;
  id: string;
  close: () => void;
}) {
  const { sync, busy } = useComfort();
  return (
    <Dialog
      title={journal ? "Delete journal entry?" : "Remove shelf item?"}
      description={
        journal
          ? "This permanently removes the entry from your journal."
          : "This permanently removes the item from your comfort shelf."
      }
      busy={busy}
      onClose={close}
    >
      <form
        className="form-stack"
        onSubmit={async (event) => {
          event.preventDefault();
          if (
            await sync({ type: journal ? "deleteJournal" : "deleteShelf", id })
          )
            close();
        }}
      >
        <FormError />
        <div className="dialog-actions">
          <button
            data-initial-focus
            className="button secondary"
            type="button"
            onClick={close}
            disabled={busy}
          >
            Cancel
          </button>
          <button className="button danger" type="submit" disabled={busy}>
            {journal ? "Delete entry" : "Remove item"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function JournalEditor({
  item,
  defaultRetain,
  close,
}: {
  item: JournalEntry | null;
  defaultRetain: boolean;
  close: () => void;
}) {
  const [title, setTitle] = useState(item?.title ?? "");
  const [body, setBody] = useState(item?.body ?? "");
  const [mood, setMood] = useState<Mood | null>(item?.mood ?? null);
  const [retain, setRetain] = useState(item !== null || defaultRetain);
  const { sync, busy } = useComfort();
  return (
    <Dialog
      title={item ? "Edit reflection" : "New reflection"}
      description={
        webWorkspace
          ? "Choose what to save in your shared workspace journal."
          : "Choose what to keep in this device’s journal."
      }
      onClose={close}
      busy={busy}
    >
      <form
        className="form-stack"
        onSubmit={async (event) => {
          event.preventDefault();
          if (
            !retain ||
            (await sync({
              type: "saveJournal",
              id: item?.id ?? null,
              title,
              body,
              mood,
            }))
          )
            close();
        }}
      >
        <fieldset className="form-stack" disabled={busy}>
          <label>
            Title (optional)
            <input
              data-initial-focus
              autoComplete="off"
              spellCheck={false}
              value={title}
              maxLength={120}
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
          <label>
            Reflection
            <textarea
              required
              spellCheck={false}
              value={body}
              maxLength={4000}
              rows={7}
              onChange={(event) => setBody(event.target.value)}
            />
          </label>
          <label>
            Mood (optional)
            <select
              value={mood ?? ""}
              onChange={(event) =>
                setMood(
                  event.target.value ? (event.target.value as Mood) : null,
                )
              }
            >
              <option value="">Leave blank</option>
              {Object.entries(moodLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {!item && (
            <label className="little-check">
              <input
                type="checkbox"
                checked={retain}
                onChange={(event) => setRetain(event.target.checked)}
              />{" "}
              Keep this entry in my journal
            </label>
          )}
        </fieldset>
        <FormError />
        <div className="dialog-actions">
          <button
            className="button secondary"
            type="button"
            disabled={busy}
            onClick={close}
          >
            Cancel
          </button>
          <button
            className="button primary"
            type="submit"
            disabled={busy || !body.trim()}
          >
            {retain ? "Save entry" : "Discard draft"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

type JournalMode =
  | { type: "edit"; item: JournalEntry | null }
  | { type: "remove"; id: string }
  | null;

export function PrivateJournal({
  journal,
  retain,
  previews,
}: {
  journal: JournalEntry[];
  retain: boolean;
  previews: boolean;
}) {
  const [query, setQuery] = useState("");
  const [source, setSource] = useState<"all" | JournalEntry["source"]>("all");
  const [mood, setMood] = useState("all");
  const [mode, setMode] = useState<JournalMode>(null);
  const clearError = useComfort((state) => state.clearError);
  const busy = useComfort((state) => state.busy);
  const items = useMemo(
    () =>
      searchJournal(journal, query).filter(
        (item) =>
          (source === "all" || item.source === source) &&
          (mood === "all" || (item.mood ?? "none") === mood),
      ),
    [journal, query, source, mood],
  );
  const filtered = Boolean(query.trim()) || source !== "all" || mood !== "all";
  function open(next: JournalMode) {
    clearError();
    setMode(next);
  }
  return (
    <section
      className="surface little-card"
      aria-labelledby="little-journal-title"
    >
      <div className="little-heading">
        <div className="little-title">
          <h2 id="little-journal-title">Private journal</h2>
          <p>
            {webWorkspace
              ? "Saved reflections are stored on your shared workspace server."
              : "Saved reflections stay in this device’s local database."}
          </p>
        </div>
        <button
          type="button"
          className="button primary"
          data-dialog-return
          disabled={busy}
          onClick={() => open({ type: "edit", item: null })}
        >
          <Plus size={17} aria-hidden="true" /> New reflection
        </button>
      </div>
      <div className="little-journal-filters">
        <label className="little-search">
          <Search size={17} aria-hidden="true" />
          <span className="sr-only">Search journal</span>
          <input
            type="search"
            autoComplete="off"
            spellCheck={false}
            placeholder="Search journal"
            maxLength={240}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <label>
          Entry type
          <select
            value={source}
            onChange={(event) => setSource(event.target.value as typeof source)}
          >
            <option value="all">All entries</option>
            <option value="journal">Reflections</option>
            <option value="thought">Released thoughts</option>
          </select>
        </label>
        <label>
          Mood filter
          <select
            value={mood}
            onChange={(event) => setMood(event.target.value)}
          >
            <option value="all">Any mood</option>
            <option value="none">No check-in</option>
            {Object.entries(moodLabels).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {!items.length && (
        <EmptyState
          title={filtered ? "No matching reflections" : "Your journal is empty"}
          art="ruled-notebook"
        >
          {filtered
            ? "Try a different search or clear a filter."
            : "Write a reflection whenever you want to keep one."}
        </EmptyState>
      )}
      <ul className="little-records">
        {items.map((item) => {
          const title = item.title || "Untitled reflection";
          const date = new Date(item.updatedAt).toLocaleDateString(undefined, {
            dateStyle: "medium",
          });
          return (
            <li className="little-record" key={item.id}>
              <Sticker
                name={item.source === "thought" ? "letter" : "ruled-notebook"}
                size={34}
              />
              <div className="little-record-main">
                <details>
                  <summary>
                    <strong>{title}</strong>
                    <time
                      className="muted"
                      dateTime={new Date(item.updatedAt).toISOString()}
                    >
                      {date}
                    </time>
                  </summary>
                  <p className="little-record-copy">{item.body}</p>
                  <p className="little-tags">
                    {item.source === "thought" && <span>Released thought</span>}
                    {item.mood && <span>{moodLabels[item.mood]}</span>}
                  </p>
                </details>
                {previews && (
                  <p className="little-preview muted">
                    {item.mood && `${moodLabels[item.mood]} · `}
                    {item.body}
                  </p>
                )}
              </div>
              <div className="little-actions">
                <button
                  type="button"
                  className="icon-button"
                  title="Edit reflection"
                  aria-label={`Edit ${title}`}
                  onClick={() => open({ type: "edit", item })}
                >
                  <Pencil size={17} />
                </button>
                <button
                  type="button"
                  className="icon-button"
                  title="Delete reflection"
                  aria-label={`Delete ${title}`}
                  onClick={() => open({ type: "remove", id: item.id })}
                >
                  <Trash2 size={17} />
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      {mode?.type === "edit" && (
        <JournalEditor
          item={mode.item}
          defaultRetain={retain}
          close={() => setMode(null)}
        />
      )}
      {mode?.type === "remove" && (
        <RemoveDialog journal id={mode.id} close={() => setMode(null)} />
      )}
    </section>
  );
}

function ShelfEditor({
  item,
  close,
}: {
  item: ShelfEntry | null;
  close: () => void;
}) {
  const [title, setTitle] = useState(item?.title ?? "");
  const [body, setBody] = useState(item?.body ?? "");
  const [kind, setKind] = useState<ShelfKind>(item?.kind ?? "note");
  const [attribution, setAttribution] = useState(item?.attribution ?? "");
  const { sync, busy } = useComfort();
  return (
    <Dialog
      title={item ? "Edit shelf item" : "New shelf item"}
      description="Keep a few words or an activity you want to return to."
      busy={busy}
      onClose={close}
    >
      <form
        className="form-stack"
        onSubmit={async (event) => {
          event.preventDefault();
          if (
            await sync({
              type: "saveShelf",
              id: item?.id ?? null,
              kind,
              title,
              body,
              attribution: kind === "quote" ? attribution : "",
            })
          )
            close();
        }}
      >
        <fieldset className="form-stack" disabled={busy}>
          <label>
            Type
            <select
              value={kind}
              onChange={(event) => setKind(event.target.value as ShelfKind)}
            >
              {Object.entries(shelfKinds).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Title
            <input
              data-initial-focus
              required
              value={title}
              maxLength={120}
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
          <label>
            Text
            <textarea
              required
              value={body}
              maxLength={2000}
              rows={5}
              onChange={(event) => setBody(event.target.value)}
            />
          </label>
          {kind === "quote" && (
            <label>
              Attribution (optional)
              <input
                value={attribution}
                maxLength={120}
                onChange={(event) => setAttribution(event.target.value)}
              />
            </label>
          )}
        </fieldset>
        <FormError />
        <div className="dialog-actions">
          <button
            type="button"
            className="button secondary"
            disabled={busy}
            onClick={close}
          >
            Cancel
          </button>
          <button
            className="button primary"
            type="submit"
            disabled={busy || !title.trim() || !body.trim()}
          >
            Save item
          </button>
        </div>
      </form>
    </Dialog>
  );
}

type ShelfMode =
  | { type: "edit"; item: ShelfEntry | null }
  | { type: "remove"; id: string }
  | null;

const shelfArt: Record<ShelfKind, StickerName> = {
  affirmation: "smiling-star",
  message: "love-letter",
  note: "ruled-notebook",
  quote: "moon-book",
  activity: "blush-blossom",
};

export function ComfortShelf({ shelf }: { shelf: ShelfEntry[] }) {
  const [favorites, setFavorites] = useState(false);
  const [mode, setMode] = useState<ShelfMode>(null);
  const { sync, busy, clearError } = useComfort();
  const items = favorites ? shelf.filter((item) => item.favorite) : shelf;
  function open(next: ShelfMode) {
    clearError();
    setMode(next);
  }
  return (
    <section
      className="surface little-card"
      aria-labelledby="little-shelf-title"
    >
      <div className="little-heading">
        <div className="little-title">
          <h2 id="little-shelf-title">Comfort shelf</h2>
          <p>Keep messages, quotes, and activities you want to revisit.</p>
        </div>
        <button
          type="button"
          className="button primary"
          data-dialog-return
          disabled={busy}
          onClick={() => open({ type: "edit", item: null })}
        >
          <Plus size={17} aria-hidden="true" /> Add to shelf
        </button>
      </div>
      <div className="little-actions">
        <button
          type="button"
          className="button secondary"
          aria-pressed={favorites}
          onClick={() => setFavorites(!favorites)}
        >
          <Bookmark size={16} aria-hidden="true" /> Favorites only
        </button>
      </div>
      {!items.length && (
        <EmptyState
          art="love-letter"
          title={favorites ? "No favorites yet" : "Your shelf is empty"}
        >
          {favorites
            ? "Mark an item as a favorite to see it here."
            : "Add a message, quote, or activity."}
        </EmptyState>
      )}
      <ul className="little-shelf">
        {items.map((item) => (
          <li key={item.id} className="little-shelf-item">
            <Sticker name={shelfArt[item.kind]} size={42} />
            <p className="little-kind">{shelfKinds[item.kind]}</p>
            <h3>{item.title}</h3>
            <p className="little-record-copy">{item.body}</p>
            {item.attribution && <p className="muted">{item.attribution}</p>}
            <div className="little-actions">
              <button
                type="button"
                className="icon-button"
                aria-pressed={item.favorite}
                title="Favorite"
                aria-label={`Favorite ${item.title}`}
                disabled={busy}
                onClick={() =>
                  void sync({
                    type: "favoriteShelf",
                    id: item.id,
                    favorite: !item.favorite,
                  })
                }
              >
                <Star
                  size={17}
                  fill={item.favorite ? "currentColor" : "none"}
                />
              </button>
              <button
                type="button"
                className="icon-button"
                title="Edit item"
                aria-label={`Edit ${item.title}`}
                onClick={() => open({ type: "edit", item })}
              >
                <Pencil size={17} />
              </button>
              <button
                type="button"
                className="icon-button"
                title="Remove item"
                aria-label={`Remove ${item.title}`}
                onClick={() => open({ type: "remove", id: item.id })}
              >
                <Trash2 size={17} />
              </button>
            </div>
          </li>
        ))}
      </ul>
      {mode?.type === "edit" && (
        <ShelfEditor item={mode.item} close={() => setMode(null)} />
      )}
      {mode?.type === "remove" && (
        <RemoveDialog
          journal={false}
          id={mode.id}
          close={() => setMode(null)}
        />
      )}
    </section>
  );
}
