import { useRef, useState } from "react";
import {
  BookOpen,
  Bold,
  Italic,
  List,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { Link } from "react-router";
import { Dialog } from "../../components/ui/dialog";
import { EmptyState } from "../../components/State";
import { localDate } from "../learning/learning-selectors";
import { inputTime, parseTime } from "../reminders/reminder-store";
import { ConfirmDream, DreamError } from "./DreamDialogs";
import type { Letter } from "./dream-service";
import { useDream } from "./dream-store";

function dayLabel(value: string) {
  return new Date(value + "T12:00:00").toLocaleDateString(undefined, {
    dateStyle: "medium",
  });
}
function LetterText({ body }: { body: string }) {
  return (
    <div className="dream-letter-text">
      {body.split(/\r?\n/).map((line, index) => {
        const inline = [];
        const bullet = line.startsWith("- ");
        const content = bullet ? line.slice(2) : line;
        let placed = 0;
        for (const mark of content.matchAll(/\*\*([^*]+)\*\*|\*([^*]+)\*/g)) {
          const start = mark.index ?? 0;
          inline.push(content.slice(placed, start));
          inline.push(
            mark[1] ? (
              <strong key={start}>{mark[1]}</strong>
            ) : (
              <em key={start}>{mark[2]}</em>
            ),
          );
          placed = start + mark[0].length;
        }
        inline.push(content.slice(placed));
        return (
          <p className={bullet ? "dream-letter-bullet" : undefined} key={index}>
            {bullet ? "• " : ""}
            {content ? inline : <br />}
          </p>
        );
      })}
    </div>
  );
}

function LetterEditor({
  letter,
  close,
}: {
  letter: Letter | null;
  close: () => void;
}) {
  const [title, setTitle] = useState(letter?.title ?? "");
  const [body, setBody] = useState(letter?.body ?? "");
  const [writtenOn, setWritten] = useState(
    letter?.writtenOn ?? localDate(new Date()),
  );
  const [readOn, setRead] = useState(letter?.readOn ?? "");
  const [remind, setRemind] = useState(letter?.reminderId != null);
  const [time, setTime] = useState(inputTime(letter?.reminderMinute ?? 1140));
  const area = useRef<HTMLTextAreaElement>(null);
  const { sync, busy } = useDream();

  function format(mark: string) {
    const input = area.current;
    if (!input) return;
    const { selectionStart: start, selectionEnd: end } = input;
    const next =
      mark === "- "
        ? body.slice(0, start) + "- " + body.slice(start)
        : body.slice(0, start) +
          mark +
          body.slice(start, end) +
          mark +
          body.slice(end);
    if (next.length > 20000) return;
    setBody(next);
    requestAnimationFrame(() => {
      input.focus();
      input.setSelectionRange(start + mark.length, end + mark.length);
    });
  }

  return (
    <Dialog
      title={letter ? "Edit letter" : "Write to your future self"}
      description="Saved letters stay in TA-DA’s local database."
      busy={busy}
      onClose={close}
    >
      <form
        className="form-stack"
        onSubmit={async (event) => {
          event.preventDefault();
          if (
            await sync({
              type: "saveLetter",
              id: letter?.id ?? null,
              title,
              body,
              writtenOn,
              readOn: readOn || null,
              reminderMinute: remind ? parseTime(time) : null,
            })
          )
            close();
        }}
      >
        <fieldset className="form-stack" disabled={busy}>
          <label>
            Title
            <input
              data-initial-focus
              required
              maxLength={120}
              value={title}
              spellCheck={false}
              autoComplete="off"
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
          <div
            className="dream-row"
            role="group"
            aria-label="Letter formatting"
          >
            <button
              className="button secondary dream-small"
              type="button"
              onClick={() => format("**")}
            >
              <Bold size={15} /> Bold
            </button>
            <button
              className="button secondary dream-small"
              type="button"
              onClick={() => format("*")}
            >
              <Italic size={15} /> Italic
            </button>
            <button
              className="button secondary dream-small"
              type="button"
              onClick={() => format("- ")}
            >
              <List size={15} /> Bullet
            </button>
          </div>
          <label>
            Letter
            <textarea
              ref={area}
              required
              maxLength={20000}
              rows={7}
              value={body}
              spellCheck={false}
              onChange={(event) => setBody(event.target.value)}
            />
          </label>
          <div className="dream-number-grid">
            <label>
              Written date
              <input
                type="date"
                required
                min="1970-01-01"
                max="9998-12-31"
                value={writtenOn}
                onChange={(event) => setWritten(event.target.value)}
              />
            </label>
            <label>
              Reading date (optional)
              <input
                type="date"
                min={writtenOn}
                max="9998-12-31"
                value={readOn}
                required={remind}
                onChange={(event) => setRead(event.target.value)}
              />
            </label>
          </div>
          <label className="dream-check">
            <input
              type="checkbox"
              checked={remind}
              onChange={(event) => setRemind(event.target.checked)}
            />{" "}
            Remind me on the reading date
          </label>
          {remind && (
            <label>
              Reminder time
              <input
                type="time"
                required
                value={time}
                onChange={(event) => setTime(event.target.value)}
              />
            </label>
          )}
        </fieldset>
        <DreamError />
        <div className="dialog-actions">
          <button
            className="button secondary"
            type="button"
            onClick={close}
            disabled={busy}
          >
            Cancel
          </button>
          <button
            className="button primary"
            type="submit"
            disabled={busy || !title.trim() || !body.trim()}
          >
            Save letter
          </button>
        </div>
      </form>
    </Dialog>
  );
}

type Mode =
  | { type: "edit"; letter: Letter | null }
  | { type: "read" | "delete"; letter: Letter }
  | null;
export function FutureLetters({ letters }: { letters: Letter[] }) {
  const { sync, busy, clearError } = useDream();
  const [mode, setMode] = useState<Mode>(null);
  const close = () => setMode(null);
  function open(next: Mode) {
    clearError();
    setMode(next);
  }
  return (
    <section
      className="surface dream-panel"
      aria-labelledby="dream-letters-heading"
    >
      <div className="dream-row dream-between">
        <div>
          <h2 id="dream-letters-heading">Future-self letters</h2>
          <p className="muted">
            Write now and choose a date to revisit your words.
          </p>
        </div>
        <button
          className="button primary"
          type="button"
          data-dialog-return
          onClick={() => open({ type: "edit", letter: null })}
          disabled={busy}
        >
          <Plus size={17} /> New letter
        </button>
      </div>
      {!letters.length && (
        <EmptyState art="love-letter" title="No letters yet">
          You can start with a question, a hope, or something you want to
          remember.
        </EmptyState>
      )}
      <ul className="dream-letter-list">
        {letters.map((letter) => (
          <li key={letter.id}>
            <div>
              <button
                className="text-link dream-letter-name"
                type="button"
                onClick={() => open({ type: "read", letter })}
              >
                <BookOpen size={16} />
                {letter.title}
              </button>
              <p className="muted">
                Written {dayLabel(letter.writtenOn)}{" "}
                {letter.readOn && `· Read on ${dayLabel(letter.readOn)}`}
              </p>
              {letter.reminderId && (
                <Link className="text-link" to="/reminders">
                  Reminder Center
                </Link>
              )}
            </div>
            <div className="dream-row">
              <button
                className="icon-button"
                type="button"
                aria-label={`Edit ${letter.title}`}
                onClick={() => open({ type: "edit", letter })}
              >
                <Pencil size={17} />
              </button>
              <button
                className="icon-button"
                type="button"
                aria-label={`Delete ${letter.title}`}
                onClick={() => open({ type: "delete", letter })}
              >
                <Trash2 size={17} />
              </button>
            </div>
          </li>
        ))}
      </ul>
      {mode?.type === "edit" && (
        <LetterEditor letter={mode.letter} close={close} />
      )}
      {mode?.type === "read" && (
        <Dialog
          title={mode.letter.title}
          description={`Written ${dayLabel(mode.letter.writtenOn)}`}
          onClose={close}
          busy={false}
        >
          <LetterText body={mode.letter.body} />
          <div className="dialog-actions">
            <button className="button secondary" type="button" onClick={close}>
              Close
            </button>
          </div>
        </Dialog>
      )}
      {mode?.type === "delete" && (
        <ConfirmDream
          title="Delete this letter?"
          description="This permanently removes the letter and cancels its pending reminder."
          accept="Delete letter"
          close={close}
          busy={busy}
          submit={() => sync({ type: "deleteLetter", id: mode.letter!.id })}
        />
      )}
    </section>
  );
}
