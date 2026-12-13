import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Dialog, DialogClose } from "../../components/ui/dialog";
import { DataError } from "../../components/State";
import { Sticker } from "../../components/Sticker";
import { message, type Task } from "../../services/storage";
import { useUniverse } from "../../stores/universe";
import { localInput } from "./task-dates";

const taskSchema = z.object({
  title: z.string().trim().min(1, "Enter a task name.").max(120),
  description: z.string().trim().max(2000),
  category: z.string().trim().max(40),
  priority: z.enum(["low", "normal", "high"]),
  due: z
    .string()
    .refine(
      (value) =>
        !value ||
        (Number.isFinite(Date.parse(value)) &&
          localInput(Date.parse(value)) === value),
      "Enter a valid local date and time.",
    ),
});

type TaskForm = z.infer<typeof taskSchema>;

export function TaskDialog({
  task,
  onClose,
}: {
  task: Task | null;
  onClose: () => void;
}) {
  const save = useUniverse((state) => state.save);
  const [error, setError] = useState("");
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<TaskForm>({
    resolver: zodResolver(taskSchema),
    defaultValues: {
      title: task?.title ?? "",
      description: task?.description ?? "",
      category: task?.category ?? "",
      priority: task?.priority ?? "normal",
      due: localInput(task?.dueAt ?? null),
    },
  });
  const submit = handleSubmit(async ({ due, ...values }) => {
    setError("");
    try {
      const savedDue = task?.dueAt ?? null;
      const dueAt =
        due === localInput(savedDue) ? savedDue : due ? Date.parse(due) : null;
      await save(
        { ...values, dueAt },
        task?.id ?? null,
        task?.updatedAt ?? null,
      );
      onClose();
    } catch (error) {
      setError(message(error));
    }
  });
  return (
    <Dialog
      title={task ? "Edit task" : "A new task"}
      description="Give your next step a name. The other details are optional."
      onClose={onClose}
      busy={isSubmitting}
      dirty={isDirty}
    >
      <form onSubmit={submit} className="form-stack stationery-form">
        <Sticker className="task-dialog-art" name="gold-pencil" size={46} />
        <label>
          Task name
          <input
            data-initial-focus
            placeholder="What would you like to do?"
            maxLength={120}
            aria-invalid={Boolean(errors.title)}
            aria-describedby={errors.title ? "task-title-error" : undefined}
            {...register("title")}
          />
          {errors.title && (
            <span id="task-title-error" className="field-error" role="alert">
              {errors.title.message}
            </span>
          )}
        </label>
        <label>
          Notes
          <textarea
            placeholder="Add a little context"
            rows={3}
            maxLength={2000}
            {...register("description")}
          />
        </label>
        <div className="form-grid">
          <label>
            Category
            <input
              placeholder="e.g. Study"
              maxLength={40}
              {...register("category")}
            />
          </label>
          <label>
            Priority
            <select {...register("priority")}>
              <option value="low">Low</option>
              <option value="normal">Normal</option>
              <option value="high">High</option>
            </select>
          </label>
        </div>
        <label>
          Due date and time
          <input
            type="datetime-local"
            aria-invalid={Boolean(errors.due)}
            aria-describedby={errors.due ? "task-date-error" : undefined}
            {...register("due")}
          />
          {errors.due && (
            <span id="task-date-error" className="field-error" role="alert">
              {errors.due.message}
            </span>
          )}
        </label>
        {error && <DataError error={error} />}
        <div className="form-actions">
          <DialogClose className="button secondary" disabled={isSubmitting}>
            Cancel
          </DialogClose>
          <button
            type="submit"
            className="button primary"
            disabled={isSubmitting}
          >
            {isSubmitting ? "Saving…" : task ? "Save changes" : "Add task"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export function DeleteTaskDialog({
  task,
  onClose,
}: {
  task: Task;
  onClose: () => void;
}) {
  const remove = useUniverse((state) => state.remove);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function confirm() {
    setBusy(true);
    setError("");
    try {
      await remove(task.id, task.updatedAt);
      onClose();
    } catch (error) {
      setError(message(error));
      setBusy(false);
    }
  }
  return (
    <Dialog
      title="Delete this task?"
      description={`“${task.title}” will be permanently removed.`}
      onClose={onClose}
      busy={busy}
    >
      {error && <DataError error={error} />}
      <div className="form-actions">
        <button
          className="button secondary"
          data-initial-focus
          onClick={onClose}
          disabled={busy}
        >
          Cancel
        </button>
        <button
          className="button danger"
          onClick={() => void confirm()}
          disabled={busy}
        >
          {busy ? "Deleting…" : "Delete task"}
        </button>
      </div>
    </Dialog>
  );
}
