import { connectedDaily } from "../workspace/daily-life";
import { useRitualAction } from "./ritual-service";
import { useState, type ReactNode } from "react";
import { Dialog } from "../../components/ui/dialog";
import { Sticker } from "../../components/Sticker";
import { hobbyArt } from "./ritual-art";
import { webWorkspace } from "../../services/web-workspace";
import { weekdayNames, labelDay, shiftDay } from "./calendar";
import {
  bookStatuses,
  colors,
  useRituals,
  type Action,
  type Book,
  type Habit,
  type HabitLog,
  type Hobby,
  type LogStatus,
  type MediaKind,
  type Milestone,
  type ReminderKind,
  type RitualReminder,
  type Rituals,
} from "./ritual-service";

const text = (data: FormData, key: string) => String(data.get(key) ?? "");
const maybe = (data: FormData, key: string) => text(data, key) || null;
const number = (data: FormData, key: string) => Number(text(data, key));
const optionalNumber = (data: FormData, key: string) =>
  maybe(data, key) === null ? null : number(data, key);
const mask = (data: FormData, key: string) =>
  data.getAll(key).reduce((value, bit) => value | Number(bit), 0);
const minute = (value: string) =>
  Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
const clock = (value: number) =>
  `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;

const habitTemplates = [
  ["Drink water", "💧", "Wellbeing"],
  ["Read a book", "📖", "Reading"],
  ["Meditation", "🌙", "Wellbeing"],
  ["Journaling", "✍️", "Reflection"],
  ["English speaking", "💬", "Language"],
  ["Coding practice", "💻", "Learning"],
  ["Creative hobbies", "🎨", "Creative"],
  ["Learn a language", "🌱", "Language"],
  ["Take a screen break", "☁️", "Rest"],
];
const hobbyTemplates = [
  ["Drawing", "✏️"],
  ["Painting", "🎨"],
  ["Photography", "📷"],
  ["Music", "🎵"],
  ["Creative writing", "✍️"],
  ["Gardening", "🪴"],
  ["Crafts", "🧶"],
  ["Learn a language", "🌱"],
];

export function FormDialog({
  title,
  hint,
  close,
  submit,
  children,
  label = "Save",
}: {
  title: string;
  hint: string;
  close: () => void;
  submit: (data: FormData) => Promise<unknown>;
  children: ReactNode;
  label?: string;
}) {
  const { busy, error, refresh } = useRituals();
  const [dirty, setDirty] = useState(false);
  return (
    <Dialog
      title={title}
      description={hint}
      onClose={close}
      busy={busy}
      dirty={dirty}
    >
      <form
        className="form-stack"
        onChangeCapture={() => setDirty(true)}
        onSubmit={async (event) => {
          event.preventDefault();
          if (await submit(new FormData(event.currentTarget))) close();
        }}
      >
        <fieldset className="form-stack" disabled={busy}>
          {children}
        </fieldset>
        {connectedDaily() && (
          <p className="muted">
            Connected ordinary records only. Private notes remain on the server
            and cannot be edited here.
          </p>
        )}
        {error && (
          <p className="field-error" role="alert">
            {error}
            <button
              type="button"
              className="text-link"
              onClick={() => void refresh()}
            >
              Retrieve latest records (keep draft)
            </button>
          </p>
        )}
        <div className="dialog-actions">
          <button
            className="button secondary"
            type="button"
            disabled={busy}
            onClick={close}
          >
            Cancel
          </button>
          <button className="button primary" type="submit" disabled={busy}>
            {busy ? "Saving…" : label}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function Weekdays({
  name,
  title,
  value,
}: {
  name: string;
  title: string;
  value: number;
}) {
  return (
    <fieldset className="ritual-days-field">
      <legend>{title}</legend>
      <div className="ritual-weekdays">
        {weekdayNames.map((day, index) => (
          <label key={day} title={day}>
            <input
              type="checkbox"
              name={name}
              value={1 << index}
              aria-label={`${title} ${day}`}
              defaultChecked={Boolean(value & (1 << index))}
            />
            <span>{day.slice(0, 3)}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function HabitForm({
  habit,
  today,
  close,
}: {
  habit?: Habit;
  today: string;
  close: () => void;
}) {
  const act = useRitualAction();
  const [template, setTemplate] = useState("");
  const preset = habitTemplates.find((row) => row[0] === template);
  return (
    <FormDialog
      title={habit ? "Edit habit" : "New habit"}
      hint="Choose a routine and the days that work for you."
      close={close}
      label="Save habit"
      submit={(form) =>
        act({
          type: "saveHabit",
          id: habit?.id ?? null,
          input: {
            name: text(form, "name"),
            description: text(form, "description"),
            category: text(form, "category"),
            icon: text(form, "icon"),
            color: text(form, "color") as Habit["color"],
            startsOn: text(form, "startsOn"),
            endsOn: maybe(form, "endsOn"),
            weekdays: mask(form, "weekdays"),
            restDays: mask(form, "restDays"),
            target: optionalNumber(form, "target"),
            unit: text(form, "unit"),
          },
        })
      }
    >
      {!habit && (
        <label>
          Starter idea
          <select
            value={template}
            onChange={(event) => setTemplate(event.target.value)}
          >
            <option value="">Custom routine</option>
            {habitTemplates.map(([name]) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
      )}
      <div className="form-stack" key={template}>
        <label>
          Habit name
          <input
            name="name"
            required
            maxLength={100}
            defaultValue={habit?.name ?? preset?.[0]}
          />
        </label>
        <label>
          Description
          <textarea
            name="description"
            rows={2}
            maxLength={1200}
            defaultValue={habit?.description}
          />
        </label>
        <div className="ritual-fields">
          <label>
            Category
            <input
              name="category"
              maxLength={60}
              defaultValue={habit?.category ?? preset?.[2]}
            />
          </label>
          <label>
            Icon (emoji or short label)
            <input
              name="icon"
              maxLength={24}
              defaultValue={habit?.icon ?? preset?.[1] ?? "✦"}
            />
          </label>
          <label>
            Color
            <select name="color" defaultValue={habit?.color ?? "lavender"}>
              {colors.map((color) => (
                <option key={color} value={color}>
                  {color}
                </option>
              ))}
            </select>
          </label>
          <label>
            Start date
            <input
              type="date"
              name="startsOn"
              defaultValue={habit?.startsOn ?? today}
              required
            />
          </label>
          <label>
            End date (optional)
            <input
              type="date"
              name="endsOn"
              defaultValue={habit?.endsOn ?? ""}
            />
          </label>
        </div>
        <Weekdays
          name="weekdays"
          title="Scheduled days"
          value={habit?.weekdays ?? 127}
        />
        <Weekdays
          name="restDays"
          title="Regular rest days"
          value={habit?.restDays ?? 0}
        />
        <div className="ritual-fields">
          <label>
            Completion target (optional)
            <input
              name="target"
              type="number"
              min={0.01}
              max={1_000_000}
              step="any"
              defaultValue={habit?.target ?? ""}
            />
          </label>
          <label>
            Unit
            <input
              name="unit"
              maxLength={32}
              placeholder="Minutes, pages, or your own"
              defaultValue={habit?.unit}
            />
          </label>
        </div>
      </div>
    </FormDialog>
  );
}

export function LogForm({
  habit,
  log,
  day,
  data,
  close,
}: {
  habit: Habit;
  log?: HabitLog;
  day: string;
  data: Rituals;
  close: () => void;
}) {
  const act = useRitualAction();
  const [status, setStatus] = useState<LogStatus>(
    log?.status ?? (day > data.today ? "rest" : "complete"),
  );
  const used = new Set(
    data.logs
      .filter((entry) => entry.habitId !== habit.id || entry.day !== day)
      .flatMap((entry) => (entry.meditationId ? [entry.meditationId] : [])),
  );
  const sources = data.meditationSources.filter(
    (source) => source.day === day && !used.has(source.id),
  );
  return (
    <FormDialog
      title={`Log ${habit.name}`}
      hint={labelDay(day)}
      close={close}
      label="Save entry"
      submit={(form) =>
        act({
          type: "logHabit",
          id: habit.id,
          day,
          status,
          amount: optionalNumber(form, "amount"),
          movedTo: maybe(form, "movedTo"),
          meditationId: maybe(form, "meditationId"),
        })
      }
    >
      <label>
        Status
        <select
          value={status}
          onChange={(event) => setStatus(event.target.value as LogStatus)}
        >
          {day <= data.today && (
            <>
              <option value="complete">Complete</option>
              <option value="partial">Partial progress</option>
              <option value="skipped">Skipped</option>
            </>
          )}
          <option value="rest">Rest day</option>
          <option value="rescheduled">Rescheduled</option>
        </select>
      </label>
      {(status === "complete" || status === "partial") && (
        <label>
          Amount {habit.unit && `(${habit.unit})`}
          <input
            name="amount"
            type="number"
            min={0}
            max={1_000_000}
            step="any"
            defaultValue={
              log?.amount ?? (status === "complete" ? (habit.target ?? "") : "")
            }
          />
        </label>
      )}
      {status === "rescheduled" && (
        <label>
          Move to
          <input
            type="date"
            name="movedTo"
            required
            min={day >= data.today ? shiftDay(day, 1) : data.today}
            max={habit.endsOn ?? undefined}
            defaultValue={log?.movedTo ?? ""}
          />
        </label>
      )}
      {status === "complete" && sources.length > 0 && (
        <label>
          Link a Moonlight Meditation session
          <select name="meditationId" defaultValue={log?.meditationId ?? ""}>
            <option value="">None</option>
            {sources.map((source) => (
              <option value={source.id} key={source.id}>
                {source.minutes} min ·{" "}
                {new Date(source.at).toLocaleTimeString(undefined, {
                  hour: "numeric",
                  minute: "2-digit",
                })}
              </option>
            ))}
          </select>
        </label>
      )}
    </FormDialog>
  );
}

export function ScheduleForm({
  kind,
  id,
  schedule,
  close,
}: {
  kind: ReminderKind;
  id?: string;
  schedule?: RitualReminder;
  close: () => void;
}) {
  const act = useRitualAction();
  const water = kind === "water";
  return (
    <FormDialog
      title={water ? "Water break reminders" : "Reminder schedule"}
      hint={
        webWorkspace || connectedDaily()
          ? "Due reminders appear in Reminder Center while the workspace is reachable."
          : "Windows can deliver these notifications while TA-DA is running, including in the tray."
      }
      close={close}
      submit={(form) => {
        const startMinute = minute(text(form, "start"));
        return act({
          type: "saveReminder",
          kind,
          id: id ?? null,
          input: {
            enabled: form.has("enabled"),
            weekdays: mask(form, "days"),
            startMinute,
            endMinute: water ? minute(text(form, "end")) : startMinute,
            intervalMinutes: water ? number(form, "interval") : 0,
            logCompletion: water && form.has("logCompletion"),
          },
        });
      }}
    >
      <label className="ritual-check">
        <input
          type="checkbox"
          name="enabled"
          defaultChecked={schedule?.enabled ?? true}
        />{" "}
        Enable this schedule
      </label>
      <Weekdays
        name="days"
        title="Reminder days"
        value={schedule?.weekdays ?? 127}
      />
      <div className="ritual-fields">
        <label>
          {water ? "Active from" : "Reminder time"}
          <input
            name="start"
            type="time"
            required
            defaultValue={clock(schedule?.startMinute ?? 540)}
          />
        </label>
        {water && (
          <>
            <label>
              Active until
              <input
                name="end"
                type="time"
                required
                defaultValue={clock(schedule?.endMinute ?? 1020)}
              />
            </label>
            <label>
              Interval in minutes
              <input
                name="interval"
                type="number"
                min={15}
                max={720}
                required
                defaultValue={schedule?.intervalMinutes ?? 60}
              />
            </label>
          </>
        )}
      </div>
      {water && (
        <label className="ritual-check">
          <input
            type="checkbox"
            name="logCompletion"
            defaultChecked={schedule?.logCompletion ?? false}
          />{" "}
          Log a water break when I complete a reminder
        </label>
      )}
      <p className="muted">
        Quiet hours and notification preferences are shared with Reminder
        Center.
      </p>
    </FormDialog>
  );
}

export function BookForm({ book, close }: { book?: Book; close: () => void }) {
  const act = useRitualAction();
  return (
    <FormDialog
      title={book ? "Edit book" : "Add book"}
      hint="Keep a place for this book on your shelf."
      close={close}
      label="Save book"
      submit={(form) =>
        act({
          type: "saveBook",
          id: book?.id ?? null,
          input: {
            title: text(form, "title"),
            author: text(form, "author"),
            genre: text(form, "genre"),
            totalPages: optionalNumber(form, "totalPages"),
            currentPage: number(form, "currentPage"),
            status: text(form, "status") as Book["status"],
            startsOn: maybe(form, "startsOn"),
            finishedOn: maybe(form, "finishedOn"),
            notes: text(form, "notes"),
            favorite: form.has("favorite"),
            goalPages: optionalNumber(form, "goalPages"),
          },
        })
      }
    >
      <label>
        Book title
        <input
          name="title"
          required
          maxLength={160}
          defaultValue={book?.title}
        />
      </label>
      <div className="ritual-fields">
        <label>
          Author
          <input name="author" maxLength={120} defaultValue={book?.author} />
        </label>
        <label>
          Genre
          <input name="genre" maxLength={60} defaultValue={book?.genre} />
        </label>
        <label>
          Reading status
          <select name="status" defaultValue={book?.status ?? "want"}>
            {Object.entries(bookStatuses).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Total pages (optional)
          <input
            name="totalPages"
            type="number"
            min={1}
            max={1_000_000}
            defaultValue={book?.totalPages ?? ""}
          />
        </label>
        <label>
          Current page
          <input
            name="currentPage"
            type="number"
            min={0}
            max={1_000_000}
            defaultValue={book?.currentPage ?? 0}
          />
        </label>
        <label>
          Reading goal (pages)
          <input
            name="goalPages"
            type="number"
            min={1}
            max={1_000_000}
            defaultValue={book?.goalPages ?? ""}
          />
        </label>
        <label>
          Start date
          <input
            name="startsOn"
            type="date"
            defaultValue={book?.startsOn ?? ""}
          />
        </label>
        <label>
          Finish date
          <input
            name="finishedOn"
            type="date"
            defaultValue={book?.finishedOn ?? ""}
          />
        </label>
      </div>
      {!connectedDaily() && (
        <label>
          Personal notes
          <textarea
            name="notes"
            rows={3}
            maxLength={6000}
            defaultValue={book?.notes}
          />
        </label>
      )}
      <label className="ritual-check">
        <input
          type="checkbox"
          name="favorite"
          defaultChecked={book?.favorite}
        />{" "}
        Favorite
      </label>
    </FormDialog>
  );
}

function HobbyIconField({ initial }: { initial: string }) {
  const [icon, setIcon] = useState(initial);
  return (
    <div className="form-stack">
      <label>
        Icon (emoji or short label)
        <input
          name="icon"
          maxLength={24}
          value={icon}
          onChange={(event) => setIcon(event.target.value)}
        />
      </label>
      <div
        className="ritual-icon-choices"
        role="group"
        aria-label="Hobby illustrations"
      >
        {hobbyArt.map(([name, label]) => (
          <button
            type="button"
            className="icon-button"
            key={name}
            aria-label={label}
            aria-pressed={icon === name}
            title={label}
            onClick={() => setIcon(name)}
          >
            <Sticker name={name} size={29} />
          </button>
        ))}
      </div>
    </div>
  );
}

export function HobbyForm({
  hobby,
  close,
}: {
  hobby?: Hobby;
  close: () => void;
}) {
  const act = useRitualAction();
  const [template, setTemplate] = useState("");
  const preset = hobbyTemplates.find((row) => row[0] === template);
  return (
    <FormDialog
      title={hobby ? "Edit hobby" : "New hobby"}
      hint="Make space for something you enjoy."
      close={close}
      label="Save hobby"
      submit={(form) =>
        act({
          type: "saveHobby",
          id: hobby?.id ?? null,
          input: {
            name: text(form, "name"),
            description: text(form, "description"),
            icon: text(form, "icon"),
            goals: text(form, "goals"),
            notes: text(form, "notes"),
            weekdays: mask(form, "weekdays"),
          },
        })
      }
    >
      {!hobby && (
        <label>
          Starter idea
          <select
            value={template}
            onChange={(event) => setTemplate(event.target.value)}
          >
            <option value="">Custom hobby</option>
            {hobbyTemplates.map(([name]) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
      )}
      <div className="form-stack" key={template}>
        <div className="ritual-fields">
          <label>
            Hobby name
            <input
              name="name"
              required
              maxLength={100}
              defaultValue={hobby?.name ?? preset?.[0]}
            />
          </label>
          <HobbyIconField initial={hobby?.icon ?? preset?.[1] ?? "✦"} />
        </div>
        <label>
          Description
          <textarea
            name="description"
            maxLength={1200}
            rows={2}
            defaultValue={hobby?.description}
          />
        </label>
        <label>
          Personal goals
          <textarea
            name="goals"
            maxLength={2400}
            rows={2}
            defaultValue={hobby?.goals}
          />
        </label>
        {!connectedDaily() && (
          <label>
            Notes
            <textarea
              name="notes"
              maxLength={6000}
              rows={3}
              defaultValue={hobby?.notes}
            />
          </label>
        )}
        <Weekdays
          name="weekdays"
          title="Practice days (optional)"
          value={hobby?.weekdays ?? 0}
        />
      </div>
    </FormDialog>
  );
}

export function SessionForm({
  kind,
  id,
  data,
  close,
}: {
  kind: MediaKind;
  id: string;
  data: Rituals;
  close: () => void;
}) {
  const act = useRitualAction();
  const [day, setDay] = useState(data.today);
  const [focus, setFocus] = useState("");
  const [sessionId] = useState(() => crypto.randomUUID());
  const used = new Set(data.sessions.map((session) => session.focusId));
  const sources = data.focusSources.filter(
    (source) => source.day === day && !used.has(source.id),
  );
  return (
    <FormDialog
      title={kind === "book" ? "Log reading" : "Log practice"}
      hint="Record what you spent time with today, or choose another date."
      close={close}
      label="Save session"
      submit={(form) =>
        act({
          type: "logSession",
          kind,
          ownerId: id,
          id: sessionId,
          day,
          minutes: number(form, "minutes"),
          pages: number(form, "pages"),
          notes: text(form, "notes"),
          focusId: focus || null,
        })
      }
    >
      <label>
        Session date
        <input
          type="date"
          value={day}
          max={data.today}
          required
          onChange={(event) => {
            setDay(event.target.value);
            setFocus("");
          }}
        />
      </label>
      {sources.length > 0 && (
        <label>
          Link a Star Garden focus session
          <select
            value={focus}
            onChange={(event) => setFocus(event.target.value)}
          >
            <option value="">None</option>
            {sources.map((source) => (
              <option key={source.id} value={source.id}>
                {source.minutes} min ·{" "}
                {new Date(source.at).toLocaleTimeString(undefined, {
                  hour: "numeric",
                  minute: "2-digit",
                })}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="ritual-fields">
        <label>
          Minutes
          <input
            name="minutes"
            type="number"
            min={0}
            max={1440}
            disabled={!!focus}
            defaultValue={kind === "book" ? 0 : 15}
          />
        </label>
        {kind === "book" && (
          <label>
            Pages read
            <input
              name="pages"
              type="number"
              min={0}
              max={1_000_000}
              defaultValue={0}
            />
          </label>
        )}
      </div>
      {!connectedDaily() && (
        <label>
          Session notes
          <textarea name="notes" rows={3} maxLength={2400} />
        </label>
      )}
    </FormDialog>
  );
}

export function MilestoneForm({
  id,
  milestone,
  today,
  close,
}: {
  id: string;
  milestone?: Milestone;
  today: string;
  close: () => void;
}) {
  const act = useRitualAction();
  return (
    <FormDialog
      title={milestone ? "Edit milestone" : "Add milestone"}
      hint="Save a moment you’d like to remember."
      close={close}
      label="Save milestone"
      submit={(form) =>
        act({
          type: "saveMilestone",
          id: milestone?.id ?? null,
          hobbyId: id,
          title: text(form, "title"),
          day: text(form, "day"),
          notes: text(form, "notes"),
        })
      }
    >
      <label>
        Milestone title
        <input
          name="title"
          maxLength={120}
          required
          defaultValue={milestone?.title}
        />
      </label>
      <label>
        Date
        <input
          name="day"
          type="date"
          max={today}
          required
          defaultValue={milestone?.day ?? today}
        />
      </label>
      {!connectedDaily() && (
        <label>
          Notes
          <textarea
            name="notes"
            maxLength={2400}
            rows={3}
            defaultValue={milestone?.notes}
          />
        </label>
      )}
    </FormDialog>
  );
}

export function ConfirmRitual({
  title,
  hint,
  action,
  close,
}: {
  title: string;
  hint: string;
  action: Action;
  close: () => void;
}) {
  const act = useRitualAction();
  return (
    <FormDialog
      title={title}
      hint={hint}
      close={close}
      label="Confirm removal"
      submit={() => act(action)}
    >
      {null}
    </FormDialog>
  );
}
