import { connectedDaily } from "../workspace/daily-life";
import { useRef, useState, type FormEvent } from "react";
import { Dialog, DialogClose } from "../../components/ui/dialog";
import { DataError } from "../../components/State";
import { webWorkspace } from "../../services/web-workspace";
import { localInput } from "../tasks/task-dates";
import {
  inputTime,
  parseTime,
  useReminders,
  type Kind,
  type Reminder,
  type Repeat,
} from "./reminder-store";

export const kinds: Record<Kind, string> = {
  custom: "Custom",
  water: "Water",
  reading: "Reading",
  meditation: "Meditation",
  hobby: "Hobby",
};

const starterTitles: Record<Kind, string> = {
  custom: "",
  water: "Take a water break",
  reading: "Make time to read",
  meditation: "Take a quiet moment",
  hobby: "Make time for your hobby",
};

export const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function ReminderEditor({
  item,
  onClose,
}: {
  item: Reminder | null;
  onClose: () => void;
}) {
  const write = useRef({
    revision: useReminders.getState().data?.revision,
    requestId: crypto.randomUUID(),
  });
  const initial = localInput(Date.now() + 5 * 60_000);
  const baseline = useRef({
    title: item?.title ?? "",
    description: item?.description ?? "",
    kind: item?.kind ?? ("custom" as Kind),
    repeat: item?.repeat ?? ("once" as Repeat),
    days: item?.weekdays ?? 0,
    date: item?.localDate ?? initial.slice(0, 10),
    time: item ? inputTime(item.localMinute) : initial.slice(11),
  });
  const [title, setTitle] = useState(baseline.current.title);
  const [description, setDescription] = useState(baseline.current.description);
  const [kind, setKind] = useState<Kind>(baseline.current.kind);
  const [repeat, setRepeat] = useState<Repeat>(baseline.current.repeat);
  const [days, setDays] = useState(baseline.current.days);
  const [date, setDate] = useState(baseline.current.date);
  const [time, setTime] = useState(baseline.current.time);
  const [inputError, setInputError] = useState("");
  const { busy, error, save } = useReminders();
  const dirty =
    title !== baseline.current.title ||
    description !== baseline.current.description ||
    kind !== baseline.current.kind ||
    repeat !== baseline.current.repeat ||
    days !== baseline.current.days ||
    date !== baseline.current.date ||
    time !== baseline.current.time;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!title.trim() || !date || !time || (repeat === "weekly" && !days)) {
      setInputError(
        "Enter a title and time, and select at least one day for weekly reminders.",
      );
      return;
    }
    setInputError("");
    if (
      await save(
        {
          type: "save",
          id: item?.id ?? null,
          input: {
            title,
            description,
            kind,
            repeat,
            weekdays: days,
            localDate: date,
            localMinute: parseTime(time),
          },
        },
        write.current,
      )
    )
      onClose();
  }

  return (
    <Dialog
      title={item ? "Edit reminder" : "New reminder"}
      description="Choose a time and a schedule that works for you."
      onClose={onClose}
      busy={busy}
      dirty={dirty}
    >
      <form className="form-stack" onSubmit={(event) => void submit(event)}>
        <label>
          Category
          <select
            value={kind}
            onChange={(event) => {
              const next = event.target.value as Kind;
              if (!title.trim() || title === starterTitles[kind])
                setTitle(starterTitles[next]);
              setKind(next);
            }}
          >
            {Object.entries(kinds).map(([value, label]) => (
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
            value={title}
            maxLength={120}
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>
        <label>
          Description
          <textarea
            value={description}
            maxLength={800}
            rows={2}
            onChange={(event) => setDescription(event.target.value)}
          />
        </label>
        <label>
          Repeat
          <select
            value={repeat}
            onChange={(event) => setRepeat(event.target.value as Repeat)}
          >
            <option value="once">One time</option>
            <option value="daily">Every day</option>
            <option value="weekly">Selected weekdays</option>
          </select>
        </label>
        {repeat === "weekly" && (
          <fieldset className="weekday-options">
            <legend>Days of the week</legend>
            {weekdays.map((day, index) => (
              <label key={day}>
                <input
                  type="checkbox"
                  checked={Boolean(days & (1 << index))}
                  onChange={() => setDays(days ^ (1 << index))}
                />
                {day}
              </label>
            ))}
          </fieldset>
        )}
        <div className="form-grid">
          <label>
            {repeat === "once" ? "Date" : "Start date"}
            <input
              type="date"
              value={date}
              onChange={(event) => setDate(event.target.value)}
            />
          </label>
          <label>
            {webWorkspace || connectedDaily()
              ? "Server local time"
              : "Local time"}
            <input
              type="time"
              value={time}
              onChange={(event) => setTime(event.target.value)}
            />
          </label>
        </div>
        {inputError && (
          <p className="field-error" role="alert">
            {inputError}
          </p>
        )}
        {error && (
          <DataError
            error={error}
            retry={() => void useReminders.getState().refresh()}
          />
        )}
        <div className="form-actions">
          <DialogClose className="button secondary" disabled={busy}>
            Cancel
          </DialogClose>
          <button className="button primary" type="submit" disabled={busy}>
            Save reminder
          </button>
        </div>
      </form>
    </Dialog>
  );
}
