import { connectedDaily } from "../workspace/daily-life";
import { useEffect, useState } from "react";
import { BookOpen, Flower2, Star } from "lucide-react";
import { Sticker } from "../../components/Sticker";
import { hobbyArt, hobbyIllustration } from "./ritual-art";
import { imageTypes } from "../dreamscape/dream-service";
import { labelDay, weekdayNames } from "./calendar";
import {
  BookForm,
  ConfirmRitual,
  HobbyForm,
  MilestoneForm,
  ScheduleForm,
  SessionForm,
} from "./RitualForms";
import {
  bookStatuses,
  ritualStorage,
  useRituals,
  type Action,
  type Book,
  type Hobby,
  type MediaKind,
  type Milestone,
  type Rituals,
} from "./ritual-service";

function Cover({
  id,
  book,
  icon,
}: {
  id: string | null;
  book: boolean;
  icon?: string;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!id) return;
    let live = true;
    let objectUrl: string | undefined;
    void ritualStorage
      .image(id)
      .then((blob) => {
        if (live) {
          objectUrl = URL.createObjectURL(blob);
          setUrl(objectUrl);
        }
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [id]);
  return (
    <div className={`ritual-cover ${book ? "book-cover" : ""}`}>
      {url ? (
        <img src={url} alt="" />
      ) : failed ? (
        <small>Image unavailable</small>
      ) : book ? (
        <Sticker name="moon-book" size={59} />
      ) : (
        <Sticker name={hobbyIllustration(icon)} size={53} />
      )}
    </div>
  );
}

type Confirm = { title: string; hint: string; action: Action };
export function RitualLibrary({
  kind,
  data,
}: {
  kind: MediaKind;
  data: Rituals;
}) {
  const books = kind === "book";
  const [compact, setCompact] = useState(false);
  const { act, busy, clearError, upload } = useRituals();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("any");
  const [archived, setArchived] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [form, setForm] = useState<
    "new" | "edit" | "session" | "schedule" | null
  >(null);
  const [milestone, setMilestone] = useState<Milestone | "new" | null>(null);
  const [confirmation, setConfirmation] = useState<Confirm | null>(null);
  const book = data.books.find((item) => item.id === selected);
  const hobby = data.hobbies.find((item) => item.id === selected);
  const entry = books ? book : hobby;
  const list: (Book | Hobby)[] = (books ? data.books : data.hobbies).filter(
    (item) => {
      const content =
        "title" in item
          ? `${item.title} ${item.author} ${item.genre}`
          : item.name;
      return (
        (item.archivedAt !== null) === archived &&
        content
          .toLocaleLowerCase()
          .includes(query.trim().toLocaleLowerCase()) &&
        (filter === "any" ||
          ("status" in item &&
            (filter === "favorite" ? item.favorite : filter === item.status)))
      );
    },
  );
  const title = entry && ("title" in entry ? entry.title : entry.name);
  const noun = books ? "book" : "hobby";
  const sessions = data.sessions.filter(
    (session) => (books ? session.bookId : session.hobbyId) === selected,
  );
  const milestones = data.milestones.filter(
    (entry) => entry.hobbyId === selected,
  );
  const schedule = data.reminders.find(
    (schedule) => (books ? schedule.bookId : schedule.hobbyId) === selected,
  );
  const open = (value: typeof form) => {
    clearError();
    setForm(value);
  };
  const ask = (title: string, hint: string, action: Action) => {
    clearError();
    setConfirmation({ title, hint, action });
  };
  return (
    <section
      className="surface ritual-panel"
      aria-label={books ? "Reading shelf" : "Hobby haven"}
    >
      <header>
        <div>
          <h2>{books ? "My reading shelf" : "Hobby Haven"}</h2>
          <p className="muted">
            {books
              ? "A place for books you want to spend time with."
              : "A little room for the things you do for fun."}
          </p>
        </div>
        <button
          type="button"
          className="button primary"
          onClick={() => open("new")}
        >
          {books ? "Add book" : "New hobby"}
        </button>
      </header>
      {books && (
        <div
          className="ritual-actions"
          role="group"
          aria-label="Reading shelf layout"
        >
          <button
            type="button"
            className="button secondary"
            aria-pressed={!compact}
            onClick={() => setCompact(false)}
          >
            Illustrated shelf
          </button>
          <button
            type="button"
            className="button secondary"
            aria-pressed={compact}
            onClick={() => setCompact(true)}
          >
            Compact list
          </button>
        </div>
      )}
      <div className="ritual-fields ritual-search">
        <label>
          {books ? "Search books" : "Search hobbies"}
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        {books && (
          <label>
            Reading filter
            <select
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
            >
              <option value="any">All statuses</option>
              <option value="favorite">Favorites</option>
              {Object.entries(bookStatuses).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        )}
        <button
          type="button"
          className="button secondary"
          aria-pressed={archived}
          onClick={() => {
            setArchived(!archived);
            setSelected(null);
          }}
        >
          {archived ? "View active" : "View archived"}
        </button>
      </div>
      {!list.length && (
        <div className="ritual-empty">
          {books ? <BookOpen size={35} /> : <Flower2 size={35} />}
          <p>
            {query || filter !== "any"
              ? "No entries match your search."
              : archived
                ? `Archived ${books ? "books" : "hobbies"} will appear here.`
                : books
                  ? "Your shelf has room for a first book."
                  : "Start with an activity you already enjoy, or explore a new one."}
          </p>
        </div>
      )}
      <ul
        className="ritual-library-grid"
        data-shelf-layout={
          books ? (compact ? "compact" : "illustrated") : "hobbies"
        }
      >
        {list.map((item) => (
          <li key={item.id}>
            <button
              className="ritual-library-card"
              type="button"
              aria-pressed={selected === item.id}
              onClick={() => {
                clearError();
                setSelected(item.id);
              }}
            >
              <Cover
                key={item.imageId ?? "empty"}
                id={item.imageId}
                book={books}
                icon={"icon" in item ? item.icon : undefined}
              />
              <span>
                <strong>{"title" in item ? item.title : item.name}</strong>
                {"title" in item ? (
                  <>
                    {item.author && <small>{item.author}</small>}
                    <small>
                      {bookStatuses[item.status]}
                      {item.favorite ? " · Favorite" : ""}
                    </small>
                    <small>
                      {item.totalPages
                        ? `Page ${item.currentPage} of ${item.totalPages}`
                        : `Page ${item.currentPage}`}
                    </small>
                  </>
                ) : (
                  <small>
                    {hobbyArt.find(([name]) => name === item.icon)?.[1] ??
                      (item.icon || "✦")}
                  </small>
                )}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {entry && (
        <article className="ritual-detail" aria-label={title}>
          <div className="ritual-detail-top">
            <Cover
              key={entry.imageId ?? "empty"}
              id={entry.imageId}
              book={books}
              icon={hobby?.icon}
            />
            <div className="ritual-grow">
              <h3>{title}</h3>
              {book && (
                <>
                  <p className="muted">
                    {[book.author, book.genre, bookStatuses[book.status]]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  <p>
                    Page {book.currentPage}
                    {book.totalPages ? ` of ${book.totalPages}` : ""}
                    {book.favorite && <Star size={14} aria-label="Favorite" />}
                  </p>
                  {book.totalPages && (
                    <progress
                      aria-label="Reading progress"
                      value={book.currentPage}
                      max={book.totalPages}
                    />
                  )}
                  {book.goalPages && (
                    <p className="muted">
                      Reading goal · {book.currentPage} / {book.goalPages} pages
                    </p>
                  )}
                  {(book.startsOn || book.finishedOn) && (
                    <p className="muted">
                      {book.startsOn && `Started ${labelDay(book.startsOn)}`}
                      {book.startsOn && book.finishedOn && " · "}
                      {book.finishedOn &&
                        `Finished ${labelDay(book.finishedOn)}`}
                    </p>
                  )}
                </>
              )}
              {hobby && (
                <>
                  <p>{hobby.description}</p>
                  {hobby.weekdays > 0 && (
                    <p className="muted">
                      Practice days ·{" "}
                      {weekdayNames
                        .filter((_, i) => hobby.weekdays & (1 << i))
                        .map((name) => name.slice(0, 3))
                        .join(", ")}
                    </p>
                  )}
                  {hobby.goals && (
                    <p className="ritual-preserve">{hobby.goals}</p>
                  )}
                </>
              )}
              {entry.notes && (
                <p className="muted ritual-preserve">{entry.notes}</p>
              )}
            </div>
          </div>
          {entry.archivedAt === null && (
            <div className="ritual-actions">
              <button
                className="button primary"
                type="button"
                onClick={() => open("session")}
              >
                {books ? "Log reading" : "Log practice"}
              </button>
              <button
                className="button secondary"
                type="button"
                onClick={() => open("edit")}
              >
                {books ? "Edit book" : "Edit hobby"}
              </button>
              <button
                className="button secondary"
                type="button"
                onClick={() => open("schedule")}
              >
                Reminder
              </button>
              {!books && (
                <button
                  className="button secondary"
                  type="button"
                  onClick={() => {
                    clearError();
                    setMilestone("new");
                  }}
                >
                  Add milestone
                </button>
              )}
              <label
                className={`button secondary ritual-upload ${busy ? "is-disabled" : ""}`}
              >
                {connectedDaily() && !books
                  ? "Hobby images stay in the private workspace"
                  : entry.imageId
                    ? "Replace image"
                    : books
                      ? "Upload cover"
                      : "Upload image"}
                <input
                  type="file"
                  accept={imageTypes}
                  disabled={busy || (connectedDaily() && !books)}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (file) void upload(kind, entry.id, file);
                  }}
                />
              </label>
              {entry.imageId && (!connectedDaily() || books) && (
                <button
                  className="text-link"
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void act({ type: "removeImage", kind, id: entry.id })
                  }
                >
                  Remove image
                </button>
              )}
            </div>
          )}
          {sessions.length > 0 && (
            <details className="ritual-history" open>
              <summary>
                {books ? "Reading history" : "Practice history"} (
                {sessions.length})
              </summary>
              <ul className="ritual-list">
                {sessions.map((session) => (
                  <li key={session.id} className="ritual-list-row">
                    <div className="ritual-grow">
                      <strong>{labelDay(session.day)}</strong>
                      <p className="muted">
                        {[
                          session.minutes ? `${session.minutes} min` : "",
                          session.pages ? `${session.pages} pages` : "",
                          session.focusId ? "Star Garden" : "",
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                      {session.notes && (
                        <p className="ritual-preserve">{session.notes}</p>
                      )}
                    </div>
                    {entry.archivedAt === null && (
                      <button
                        className="text-link"
                        type="button"
                        onClick={() =>
                          ask(
                            "Remove this session?",
                            books
                              ? "This removes the session from history. You can adjust your bookmark in Edit book."
                              : "This removes the session from your practice history.",
                            { type: "deleteSession", id: session.id },
                          )
                        }
                      >
                        Remove
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </details>
          )}
          {!books && milestones.length > 0 && (
            <details className="ritual-history" open>
              <summary>Milestones ({milestones.length})</summary>
              <ul className="ritual-list">
                {milestones.map((row) => (
                  <li key={row.id} className="ritual-list-row">
                    <div className="ritual-grow">
                      <strong>{row.title}</strong>
                      <p className="muted">{labelDay(row.day)}</p>
                      {row.notes && (
                        <p className="ritual-preserve">{row.notes}</p>
                      )}
                    </div>
                    {entry.archivedAt === null && (
                      <div className="ritual-actions">
                        <button
                          className="text-link"
                          type="button"
                          onClick={() => {
                            clearError();
                            setMilestone(row);
                          }}
                        >
                          Edit
                        </button>
                        <button
                          className="text-link"
                          type="button"
                          onClick={() =>
                            ask(
                              "Remove this milestone?",
                              "This removes the milestone from your hobby.",
                              { type: "deleteMilestone", id: row.id },
                            )
                          }
                        >
                          Remove
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </details>
          )}
          <div className="ritual-actions">
            <button
              type="button"
              className="button secondary"
              disabled={busy}
              onClick={async () => {
                if (
                  await act({
                    type: "archive",
                    kind,
                    id: entry.id,
                    archived: entry.archivedAt === null,
                  })
                )
                  setSelected(null);
              }}
            >
              {entry.archivedAt === null ? "Archive" : "Restore"}
            </button>
            <button
              className="text-link"
              type="button"
              onClick={() =>
                ask(
                  `Delete ${title}?`,
                  `This removes the ${noun}, its image, and its saved history.`,
                  { type: "delete", kind, id: entry.id },
                )
              }
            >
              Delete {noun}
            </button>
          </div>
        </article>
      )}
      {(form === "new" || (form === "edit" && entry)) &&
        (books ? (
          <BookForm
            book={form === "edit" ? book : undefined}
            close={() => setForm(null)}
          />
        ) : (
          <HobbyForm
            hobby={form === "edit" ? hobby : undefined}
            close={() => setForm(null)}
          />
        ))}
      {form === "session" && entry && (
        <SessionForm
          kind={kind}
          id={entry.id}
          data={data}
          close={() => setForm(null)}
        />
      )}
      {form === "schedule" && entry && (
        <ScheduleForm
          kind={kind}
          id={entry.id}
          schedule={schedule}
          close={() => setForm(null)}
        />
      )}
      {milestone && hobby && (
        <MilestoneForm
          id={hobby.id}
          milestone={milestone === "new" ? undefined : milestone}
          today={data.today}
          close={() => setMilestone(null)}
        />
      )}
      {confirmation && (
        <ConfirmRitual {...confirmation} close={() => setConfirmation(null)} />
      )}
    </section>
  );
}
