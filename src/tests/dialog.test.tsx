import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { Dialog, DialogClose } from "../components/ui/dialog";

afterEach(cleanup);

describe("responsive dialog close protection", () => {
  test("prompts before discarding edits and lets the user keep editing", async () => {
    const onClose = vi.fn();
    const user = userEvent.setup();
    render(
      <Dialog
        title="Edit a task"
        description="Update the task details."
        busy={false}
        dirty
        onClose={onClose}
      >
        <input aria-label="Task title" defaultValue="A draft" />
        <DialogClose className="button secondary">Cancel</DialogClose>
      </Dialog>,
    );

    await user.click(screen.getByRole("button", { name: "Close dialog" }));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Some changes are not saved yet.",
    );
    expect(screen.getByRole("button", { name: "Keep editing" })).toHaveFocus();
    expect(onClose).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Keep editing" }));
    expect(screen.getByRole("dialog", { name: "Edit a task" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(
      screen.getByRole("button", { name: "Discard changes" }),
    ).toBeVisible();
    expect(onClose).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Discard changes" }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  test("closes clean dialogs and ignores escape while a save is busy", async () => {
    const onClose = vi.fn();
    const user = userEvent.setup();
    const { rerender } = render(
      <Dialog
        title="New reminder"
        description="Choose a time."
        busy={false}
        onClose={onClose}
      >
        <p>Form</p>
      </Dialog>,
    );
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledOnce();

    onClose.mockClear();
    rerender(
      <Dialog
        title="New reminder"
        description="Choose a time."
        busy
        dirty
        onClose={onClose}
      >
        <p>Form</p>
      </Dialog>,
    );
    await user.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
