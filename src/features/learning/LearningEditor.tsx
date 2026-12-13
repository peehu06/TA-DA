import { useRef, useState, type FormEvent } from "react";
import { Dialog, DialogClose } from "../../components/ui/dialog";
import { Sticker, type StickerName } from "../../components/Sticker";
import { inputTime, parseTime } from "../reminders/reminder-store";
import {
  CourseAppearancePreview,
  courseAccents,
  courseEmblems,
  courseIcons,
} from "./course-appearance";
import type {
  Entity,
  Inputs,
  LearningAction,
  LearningData,
  LearningRecord,
  PracticeReminder,
} from "./learning-service";
import { localDate } from "./learning-selectors";
import { useLearning } from "./learning-store";
import { useWorkspaceMode } from "../workspace/workspace-mode";
import { webWorkspace } from "../../services/web-workspace";

function useEditorLearning() {
  const store = useLearning();
  const [revision] = useState(store.data?.revision);
  const [requestId] = useState(() => crypto.randomUUID());
  return {
    ...store,
    save: (action: LearningAction, signal?: AbortSignal) =>
      store.save(action, revision, requestId, signal),
  };
}

type Choice = { value: string; label: string };
type Field = {
  name: string;
  label: string;
  type?:
    | "notes"
    | "date"
    | "number"
    | "select"
    | "checkbox"
    | "datetime"
    | "time"
    | "url"
    | "choice-grid";
  required?: boolean;
  max?: number;
  options?: readonly Choice[];
  nullable?: boolean;
};
type FieldValues = Record<string, string | number | boolean | null>;

export const entityNames: Record<Entity, string> = {
  course: "course",
  semester: "semester",
  subject: "subject",
  unit: "unit",
  chapter: "chapter",
  topic: "topic",
  exam: "exam",
  studySession: "study session",
  skill: "skill",
  milestone: "milestone",
  step: "learning step",
  practiceSession: "practice session",
  certificate: "certificate",
};

export type Editor =
  | { kind: "record"; entity: Entity; id: string | null; values: FieldValues }
  | { kind: "delete"; entity: Entity; id: string; title: string }
  | { kind: "revise"; id: string; title: string }
  | {
      kind: "practiceReminder";
      id: string;
      title: string;
      reminder?: PracticeReminder;
    };

export function recordEditor<K extends Entity>(
  entity: K,
  values: Partial<Inputs[K]> & { id?: string } = {},
): Editor {
  const { id, ...rest } = values;
  return {
    kind: "record",
    entity,
    id: id ?? null,
    values: rest as FieldValues,
  };
}

const title: Field = { name: "title", label: "Name", required: true, max: 100 };
const notes: Field = {
  name: "notes",
  label: "Notes",
  type: "notes",
  max: 4000,
};
const description: Field = {
  ...notes,
  name: "description",
  label: "Description",
};
const resource: Field = {
  name: "resource",
  label: "Resource link",
  type: "url",
  max: 2048,
};
const archived: Field = {
  name: "archived",
  label: "Archived",
  type: "checkbox",
};
const completed: Field = {
  name: "completed",
  label: "Completed",
  type: "checkbox",
};
const options = (values: string[]): Choice[] =>
  values.map((value) => ({
    value,
    label: value[0].toUpperCase() + value.slice(1),
  }));
const optionsFor = (items: { id: string; title: string }[]): Choice[] =>
  items.map((item) => ({ value: item.id, label: item.title }));
const pick = (
  name: string,
  label: string,
  choices: Choice[],
  nullable = false,
  required = false,
): Field => ({
  name,
  label,
  type: "select",
  options: choices,
  nullable,
  required,
});
const date = (name: string, label: string, required = false): Field => ({
  name,
  label,
  type: "date",
  nullable: !required,
  required,
});
const number = (name: string, label: string, max: number): Field => ({
  name,
  label,
  type: "number",
  max,
  required: true,
});
const difficulty = pick(
  "difficulty",
  "Difficulty",
  options(["easy", "moderate", "hard"]),
);
const weekly = number("weeklyMinutes", "Weekly target (minutes)", 10080);
const roadmap = [
  title,
  date("targetOn", "Target date"),
  completed,
  resource,
  notes,
];
const session: Field[] = [
  { name: "startedAt", label: "Started at", type: "datetime", required: true },
  { name: "endedAt", label: "Ended at", type: "datetime", required: true },
  notes,
];

function fields(
  entity: Entity,
  values: FieldValues,
  data: LearningData,
): Field[] {
  switch (entity) {
    case "course":
      return [
        title,
        { name: "period", label: "Academic year or study period", max: 120 },
        description,
        {
          name: "accent",
          label: "Course accent",
          type: "choice-grid",
          options: courseAccents,
        },
        {
          name: "icon",
          label: "Course icon",
          type: "choice-grid",
          options: courseIcons,
        },
        {
          name: "emblem",
          label: "Decorative sticker",
          type: "choice-grid",
          options: courseEmblems,
        },
        archived,
      ];
    case "semester":
      return [
        title,
        date("startsOn", "Start date"),
        date("endsOn", "End date"),
      ];
    case "subject":
      return [
        title,
        pick(
          "semesterId",
          "Semester",
          optionsFor(
            data.semesters.filter((item) => item.courseId === values.courseId),
          ),
          true,
        ),
        pick(
          "color",
          "Color",
          options(["lavender", "rose", "sky", "mint", "gold"]),
        ),
        pick(
          "icon",
          "Icon",
          options(["book", "atom", "code", "globe", "music", "star"]),
        ),
        date("examOn", "Exam date"),
        weekly,
        difficulty,
        notes,
        resource,
      ];
    case "unit":
    case "chapter":
      return [title];
    case "topic":
      return [
        title,
        difficulty,
        number("estimatedMinutes", "Estimated study time (minutes)", 1440),
        completed,
        number(
          "revisionInterval",
          "Revision interval in days (0 disables the schedule)",
          365,
        ),
        {
          name: "reminderMinute",
          label: "Revision reminder time (optional)",
          type: "time",
          nullable: true,
        },
        notes,
      ];
    case "exam":
      return [
        title,
        date("examOn", "Exam date", true),
        pick(
          "status",
          "Preparation status",
          options(["planned", "preparing", "ready", "completed"]),
        ),
        { ...notes, name: "scope", label: "Syllabus scope" },
      ];
    case "studySession": {
      const units = new Set(
        data.units
          .filter((item) => item.subjectId === values.subjectId)
          .map((item) => item.id),
      );
      const chapters = new Set(
        data.chapters
          .filter((item) => units.has(item.unitId))
          .map((item) => item.id),
      );
      return [
        pick(
          "topicId",
          "Topic",
          optionsFor(
            data.topics
              .filter((item) => chapters.has(item.chapterId))
              .map((item) => ({
                ...item,
                title: `${item.title} · ${data.chapters.find((chapter) => chapter.id === item.chapterId)?.title}`,
              })),
          ),
          true,
        ),
        ...session,
      ];
    }
    case "skill":
      return [
        title,
        { name: "category", label: "Category", max: 100 },
        description,
        { ...notes, name: "goal", label: "Learning goal" },
        date("deadline", "Deadline"),
        weekly,
        archived,
      ];
    case "milestone":
    case "step":
      return roadmap;
    case "practiceSession":
      return session;
    case "certificate":
      return [
        title,
        { ...title, name: "issuer", label: "Issuing organization" },
        date("completedOn", "Completion date", true),
        { ...resource, name: "verification", label: "Verification link" },
      ];
  }
}

function dateTime(value: number) {
  const instant = new Date(value);
  return `${localDate(instant)}T${String(instant.getHours()).padStart(2, "0")}:${String(instant.getMinutes()).padStart(2, "0")}`;
}

function defaultValues(
  entity: Entity,
  values: FieldValues,
  data: LearningData,
) {
  const result = { ...values };
  if (entity === "course") {
    result.accent ??= "lavender";
    result.icon ??= "lucide:book";
    result.emblem ??= "shooting-star";
  }
  const now = Math.floor(Date.now() / 60_000) * 60_000;
  for (const field of fields(entity, values, data)) {
    if (result[field.name] !== undefined) continue;
    result[field.name] = field.nullable
      ? null
      : field.type === "checkbox"
        ? false
        : field.type === "datetime"
          ? field.name === "startedAt"
            ? now - 30 * 60_000
            : now
          : field.type === "number"
            ? field.name === "revisionInterval"
              ? 7
              : 0
            : field.name === "difficulty"
              ? "moderate"
              : (field.options?.[0]?.value ?? "");
  }
  return result;
}

function FormField({
  field,
  value,
  update,
  values,
}: {
  field: Field;
  value: FieldValues[string];
  update: (value: FieldValues[string]) => void;
  values: FieldValues;
}) {
  const raw = String(value ?? "");
  const common = {
    required: field.required,
    "data-initial-focus": field.name === "title" ? true : undefined,
  };
  if (field.type === "checkbox") {
    return (
      <label className="learning-check">
        <input
          type="checkbox"
          checked={Boolean(value)}
          onChange={(event) => update(event.target.checked)}
        />
        {field.label}
      </label>
    );
  }
  if (field.type === "choice-grid") {
    return (
      <fieldset className="learning-choice-picker">
        <legend>{field.label}</legend>
        <div className="learning-choice-options">
          {field.options?.map((option) => (
            <label className="learning-choice-option" key={option.value}>
              <input
                type="radio"
                name={`course-${field.name}`}
                value={option.value}
                checked={raw === option.value}
                onChange={() => update(option.value)}
              />
              <span className="learning-choice-graphic" aria-hidden="true">
                {field.name === "accent" ? (
                  <span
                    className="learning-accent-swatch"
                    data-course-accent={option.value}
                  />
                ) : field.name === "icon" ? (
                  <CourseAppearancePreview
                    accent={String(values.accent ?? "lavender")}
                    icon={option.value}
                    emblem="none"
                  />
                ) : option.value === "none" ? (
                  <span className="learning-no-emblem">×</span>
                ) : (
                  <Sticker name={option.value as StickerName} size={30} />
                )}
              </span>
              <span>{option.label}</span>
            </label>
          ))}
        </div>
      </fieldset>
    );
  }
  return (
    <label>
      {field.label}
      {field.type === "select" ? (
        <select
          {...common}
          value={raw}
          onChange={(event) =>
            update(event.target.value || (field.nullable ? null : ""))
          }
        >
          {field.nullable && <option value="">None</option>}
          {field.options?.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      ) : field.type === "notes" ? (
        <textarea
          {...common}
          maxLength={field.max}
          rows={3}
          value={raw}
          onChange={(event) => update(event.target.value)}
        />
      ) : (
        <input
          {...common}
          type={
            field.type === "datetime"
              ? "datetime-local"
              : (field.type ?? "text")
          }
          min={
            field.type === "date"
              ? "1970-01-01"
              : field.type === "number"
                ? 0
                : undefined
          }
          max={
            field.type === "date"
              ? "9998-12-31"
              : field.type === "number"
                ? field.max
                : undefined
          }
          maxLength={
            field.type === "url" || !field.type ? field.max : undefined
          }
          value={
            field.type === "datetime" && typeof value === "number"
              ? dateTime(value)
              : field.type === "time" && typeof value === "number"
                ? inputTime(value)
                : raw
          }
          onChange={(event) => {
            const next = event.target.value;
            update(
              next === ""
                ? field.nullable
                  ? null
                  : ""
                : field.type === "number"
                  ? Number(next)
                  : field.type === "time"
                    ? parseTime(next)
                    : next,
            );
          }}
        />
      )}
    </label>
  );
}

function Actions({
  busy,
  label = "Save",
  destructive = false,
}: {
  busy: boolean;
  label?: string;
  destructive?: boolean;
}) {
  return (
    <div className="dialog-actions">
      <DialogClose className="button secondary" disabled={busy}>
        Cancel
      </DialogClose>
      <button
        className={`button ${destructive ? "danger" : "primary"}`}
        disabled={busy}
        type="submit"
      >
        {label}
      </button>
    </div>
  );
}

function ErrorText({ error }: { error: string | null }) {
  const refresh = useLearning((state) => state.refresh);
  return error ? (
    <div>
      <p className="field-error" role="alert">
        {error}
      </p>
      <button
        type="button"
        className="text-link"
        onClick={() => void refresh()}
      >
        Retrieve latest records (keep draft)
      </button>
    </div>
  ) : null;
}

function RecordForm({
  editor,
  data,
  close,
}: {
  editor: Extract<Editor, { kind: "record" }>;
  data: LearningData;
  close: () => void;
}) {
  const { busy, save, error } = useEditorLearning();
  const connected = useWorkspaceMode(
    (state) => !webWorkspace && state.mode === "connected",
  );
  const [initialValues] = useState(() =>
    defaultValues(editor.entity, editor.values, data),
  );
  const [values, setValues] = useState(initialValues);
  const [file, setFile] = useState<File | null>(null);
  const [remove, setRemove] = useState(false);
  const [reading, setReading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [cancelingUpload, setCancelingUpload] = useState(false);
  const uploadAbort = useRef<AbortController | null>(null);
  const [problem, setProblem] = useState("");
  const savedAttachment = data.attachments.find(
    (item) => item.certificateId === editor.id,
  );
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || reading || uploading) return;
    setProblem("");
    const input = { ...values };
    for (const field of fields(editor.entity, values, data)) {
      const value = input[field.name];
      if (field.type === "datetime" && typeof value === "string") {
        const instant = new Date(value).getTime();
        if (!Number.isFinite(instant) || dateTime(instant) !== value) {
          setProblem("Choose a valid date and time on your local clock.");
          return;
        }
        input[field.name] = instant;
      } else if (typeof value === "string") {
        input[field.name] = value.trim();
      }
    }
    const record = { entity: editor.entity, input } as LearningRecord;
    const action: Extract<LearningAction, { type: "save" }> = {
      type: "save",
      id: editor.id,
      record,
    };
    if (file && !remove) {
      if (file.size > 5 * 1024 * 1024 || file.size === 0) {
        setProblem("Attach a PDF, PNG, or JPEG file up to 5 MB.");
        return;
      }
      setReading(true);
      try {
        action.attachment = {
          name: file.name,
          data: [...new Uint8Array(await file.arrayBuffer())],
        };
      } catch {
        setProblem("The selected attachment could not be read.");
        return;
      } finally {
        setReading(false);
      }
    }
    if (remove) action.removeAttachment = true;
    const controller = file && !remove ? new AbortController() : null;
    if (controller) {
      uploadAbort.current = controller;
      setUploading(true);
      setCancelingUpload(false);
    }
    try {
      if (await save(action, controller?.signal)) close();
    } finally {
      if (uploadAbort.current === controller) uploadAbort.current = null;
      setUploading(false);
      setCancelingUpload(false);
    }
  }
  return (
    <Dialog
      title={`${editor.id ? "Edit" : "Add"} ${entityNames[editor.entity]}`}
      description={
        editor.entity === "topic"
          ? "Revision scheduling begins when the topic is completed."
          : editor.entity === "course"
            ? "Choose a palette accent, a Lucide or TA-DA sticker icon, and an optional local decorative sticker."
            : connected
              ? "Changes are saved to the connected academic workspace."
              : "Changes are saved to the active workspace."
      }
      onClose={close}
      busy={busy || reading || uploading}
      dirty={
        JSON.stringify(values) !== JSON.stringify(initialValues) ||
        file !== null ||
        remove
      }
    >
      <form
        className="form-stack learning-form"
        onSubmit={(event) => void submit(event)}
      >
        <fieldset
          className="form-stack"
          disabled={busy || reading || uploading}
        >
          {fields(editor.entity, values, data).map((field) => (
            <FormField
              key={field.name}
              field={field}
              value={values[field.name]}
              values={values}
              update={(value) =>
                setValues((prior) => ({ ...prior, [field.name]: value }))
              }
            />
          ))}
          {editor.entity === "certificate" && (
            <>
              <label>
                Attachment (PDF, PNG, or JPEG, up to 5 MB)
                <input
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg"
                  disabled={remove}
                  onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                />
              </label>
              {savedAttachment && (
                <label className="learning-check">
                  <input
                    type="checkbox"
                    checked={remove}
                    onChange={(event) => setRemove(event.target.checked)}
                  />
                  Remove {savedAttachment.name}
                </label>
              )}
            </>
          )}
        </fieldset>
        <ErrorText error={problem || error} />
        {uploading && (
          <div className="surface form-stack" role="status">
            <span>
              {cancelingUpload
                ? "Canceling upload. The shared workspace may already have saved the attachment."
                : "Uploading and saving the certificate attachment…"}
            </span>
            <button
              className="button secondary"
              type="button"
              disabled={cancelingUpload}
              onClick={() => {
                setCancelingUpload(true);
                uploadAbort.current?.abort();
              }}
            >
              Cancel upload
            </button>
          </div>
        )}
        <Actions busy={busy || reading || uploading} />
      </form>
    </Dialog>
  );
}

const days = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

function PracticeReminderForm({
  editor,
  close,
}: {
  editor: Extract<Editor, { kind: "practiceReminder" }>;
  close: () => void;
}) {
  const { busy, save, error } = useLearning();
  const [initial] = useState(() => ({
    localDay: editor.reminder?.localDate ?? localDate(new Date()),
    time: inputTime(editor.reminder?.localMinute ?? 1080),
    repeat: editor.reminder?.repeat ?? ("daily" as const),
    mask: editor.reminder?.weekdays ?? 0,
  }));
  const [localDay, setLocalDay] = useState(initial.localDay);
  const [time, setTime] = useState(initial.time);
  const [repeat, setRepeat] = useState<PracticeReminder["repeat"]>(
    initial.repeat,
  );
  const [mask, setMask] = useState(initial.mask);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (
      await save({
        type: "practiceReminder",
        id: editor.id,
        localDate: localDay,
        localMinute: parseTime(time),
        repeat,
        weekdays: mask,
      })
    )
      close();
  }
  return (
    <Dialog
      title={`Practice reminder for ${editor.title}`}
      description="This schedule uses the same local clock and notification settings as Reminder Center."
      onClose={close}
      busy={busy}
      dirty={
        localDay !== initial.localDay ||
        time !== initial.time ||
        repeat !== initial.repeat ||
        mask !== initial.mask
      }
    >
      <form className="form-stack" onSubmit={(event) => void submit(event)}>
        <fieldset className="form-stack" disabled={busy}>
          <label>
            Start date
            <input
              type="date"
              required
              value={localDay}
              onChange={(event) => setLocalDay(event.target.value)}
            />
          </label>
          <label>
            Time
            <input
              type="time"
              required
              value={time}
              onChange={(event) => setTime(event.target.value)}
            />
          </label>
          <label>
            Repeat
            <select
              value={repeat}
              onChange={(event) => {
                const choice = event.target.value;
                if (
                  choice === "once" ||
                  choice === "daily" ||
                  choice === "weekly"
                )
                  setRepeat(choice);
              }}
            >
              <option value="once">One time</option>
              <option value="daily">Daily</option>
              <option value="weekly">Selected weekdays</option>
            </select>
          </label>
          {repeat === "weekly" && (
            <fieldset className="learning-weekdays">
              <legend>Weekdays</legend>
              {days.map((day, index) => (
                <label key={day} className="learning-check">
                  <input
                    type="checkbox"
                    checked={Boolean(mask & (1 << index))}
                    onChange={() =>
                      setMask((previous) => previous ^ (1 << index))
                    }
                  />
                  {day}
                </label>
              ))}
            </fieldset>
          )}
        </fieldset>
        <ErrorText error={error} />
        {editor.reminder && (
          <button
            className="text-link"
            type="button"
            disabled={busy}
            onClick={async () => {
              if (await save({ type: "clearPracticeReminder", id: editor.id }))
                close();
            }}
          >
            Cancel this reminder schedule
          </button>
        )}
        <Actions busy={busy} />
      </form>
    </Dialog>
  );
}

export function LearningEditor({
  editor,
  data,
  close,
}: {
  editor: Editor;
  data: LearningData;
  close: () => void;
}) {
  const { busy, error, save } = useEditorLearning();
  const [revisionNotes, setRevisionNotes] = useState("");
  if (editor.kind === "record")
    return <RecordForm editor={editor} data={data} close={close} />;
  if (editor.kind === "practiceReminder")
    return <PracticeReminderForm editor={editor} close={close} />;
  const destructive = editor.kind === "delete";
  const label = destructive ? "Delete" : "Record revision";
  return (
    <Dialog
      title={destructive ? `Delete ${editor.title}?` : `Revise ${editor.title}`}
      description={
        destructive
          ? "This permanently removes the selected record and any nested learning records. Session history is kept if its learning target is deleted."
          : "Record this revision and calculate the next date using the topic’s current interval."
      }
      busy={busy}
      dirty={!destructive && revisionNotes.length > 0}
      onClose={close}
    >
      <form
        className="form-stack"
        onSubmit={async (event) => {
          event.preventDefault();
          if (
            await save(
              destructive
                ? { type: "delete", entity: editor.entity, id: editor.id }
                : {
                    type: "revise",
                    id: editor.id,
                    notes: revisionNotes.trim(),
                  },
            )
          )
            close();
        }}
      >
        {!destructive && (
          <label>
            Revision notes
            <textarea
              data-initial-focus
              maxLength={4000}
              rows={4}
              value={revisionNotes}
              onChange={(event) => setRevisionNotes(event.target.value)}
              disabled={busy}
            />
          </label>
        )}
        <ErrorText error={error} />
        <Actions busy={busy} label={label} destructive={destructive} />
      </form>
    </Dialog>
  );
}
