import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LittleStar } from "../pages/LittleStar";
import {
  releaseDuration,
  releaseFrame,
  searchJournal,
} from "../features/comfort/comfort-selectors";
import {
  comfortStorage,
  type ComfortAction,
  type ComfortSnapshot,
  type JournalEntry,
} from "../features/comfort/comfort-service";
import { useComfort } from "../features/comfort/comfort-store";
import { useUniverse } from "../stores/universe";

const initialPreferences = useUniverse.getState().preferences;
const sample = (): ComfortSnapshot => ({
  preferences: {
    scene: "moonlit",
    animation: "soft",
    reducedMotion: false,
    ambience: "none",
    volume: 35,
    breathSeconds: 4,
    breathCues: false,
    comfortMessages: true,
    personalMessage: "",
    retainJournal: true,
    journalPreviews: false,
  },
  journal: [],
  shelf: [],
});

function setup() {
  const user = userEvent.setup();
  const spy = vi
    .spyOn(comfortStorage, "sync")
    .mockImplementation(async (action?: ComfortAction) => {
      const data = useComfort.getState().snapshot!;
      const now = Date.now();
      switch (action?.type) {
        case "saveThought":
          return {
            ...data,
            journal: [
              ...data.journal,
              {
                id: "thought",
                title: "Released thought",
                body: action.body,
                mood: null,
                source: "thought",
                createdAt: now,
                updatedAt: now,
              },
            ],
          };
        case "saveJournal": {
          const old = data.journal.find((row) => row.id === action.id);
          const entry: JournalEntry = {
            id: action.id ?? "journal",
            title: action.title,
            body: action.body,
            mood: action.mood,
            source: old?.source ?? "journal",
            createdAt: old?.createdAt ?? now,
            updatedAt: now,
          };
          return {
            ...data,
            journal: [
              entry,
              ...data.journal.filter((row) => row.id !== entry.id),
            ],
          };
        }
        case "deleteJournal":
          return {
            ...data,
            journal: data.journal.filter((row) => row.id !== action.id),
          };
        case "saveShelf": {
          const old = data.shelf.find((row) => row.id === action.id);
          return {
            ...data,
            shelf: [
              {
                id: action.id ?? "shelf",
                kind: action.kind,
                title: action.title,
                body: action.body,
                attribution: action.attribution,
                favorite: old?.favorite ?? false,
              },
              ...data.shelf.filter((row) => row.id !== old?.id),
            ],
          };
        }
        case "favoriteShelf":
          return {
            ...data,
            shelf: data.shelf.map((row) =>
              row.id === action.id
                ? { ...row, favorite: action.favorite }
                : row,
            ),
          };
        case "deleteShelf":
          return {
            ...data,
            shelf: data.shelf.filter((row) => row.id !== action.id),
          };
        case "preferences":
          return { ...data, preferences: action.input };
        default:
          return data;
      }
    });
  render(<LittleStar />);
  return { user, spy };
}
const section = (name: string) =>
  within(screen.getByRole("group", { name: "Little Star sections" })).getByRole(
    "button",
    { name },
  );

beforeEach(() => {
  useComfort.setState({ snapshot: sample(), busy: false, error: null });
  useUniverse.setState({
    preferences: { displayName: "", theme: "dark", reducedMotion: false },
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useComfort.setState({ snapshot: null, busy: false, error: null });
  useUniverse.setState({ preferences: initialPreferences });
});

describe("thought release", () => {
  it("uses the central star to focus the composer and keeps discarded thoughts out of storage", async () => {
    const { user, spy } = setup();
    await user.click(
      screen.getByRole("button", { name: "Focus the thought composer" }),
    );
    const composer = screen.getByRole("textbox", {
      name: "What would you like to let go of?",
    });
    expect(composer).toHaveFocus();
    const release = screen.getByRole("button", {
      name: "Release into the Stars",
    });
    expect(release).toBeDisabled();
    await user.type(composer, "An unsaved worry");
    await user.click(release);
    expect(screen.getByText("Thought discarded.")).toBeInTheDocument();
    expect(screen.queryByText("An unsaved worry")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Pause" }));
    expect(screen.getByText("Paused")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Resume" }));
    await user.click(screen.getByRole("button", { name: "Skip" }));
    expect(
      screen.getByText("Released into the stars", { exact: true }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Restart" }));
    expect(screen.getByText("Your thought is drifting")).toBeInTheDocument();
    expect(spy).not.toHaveBeenCalled();
  });

  it("keeps a thought once when selected and offers a still view with reduced motion", async () => {
    useUniverse.setState({
      preferences: { displayName: "", theme: "dark", reducedMotion: true },
    });
    const { user, spy } = setup();
    await user.type(
      screen.getByRole("textbox", {
        name: "What would you like to let go of?",
      }),
      "Retain this reflection",
    );
    await user.click(
      screen.getByRole("checkbox", { name: "Keep this thought in my journal" }),
    );
    await user.click(
      screen.getByRole("button", { name: "Release into the Stars" }),
    );
    expect(
      await screen.findByText("Saved to your journal."),
    ).toBeInTheDocument();
    expect(document.querySelector(".little-page")).toHaveAttribute(
      "data-little-motion",
      "still",
    );
    expect(
      screen.getByRole("progressbar", { name: "Thought release progress" }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Restart" }));
    expect(spy).toHaveBeenCalledExactlyOnceWith({
      type: "saveThought",
      body: "Retain this reflection",
    });
    await user.click(section("Journal"));
    expect(
      screen.getByText("Released thought", { selector: "strong" }),
    ).toBeInTheDocument();
  });

  it("uses a fixed closing message or the user’s chosen wording", () => {
    expect(releaseFrame(0, "A personal reminder").progress).toBe(0);
    expect(
      releaseFrame(releaseDuration / 2, "A personal reminder").progress,
    ).toBe(0.5);
    expect(releaseFrame(releaseDuration + 1000, "A personal reminder")).toEqual(
      { progress: 1, message: "A personal reminder" },
    );
  });
});

describe("private records", () => {
  it("creates, searches, edits and confirms deletion of a journal entry", async () => {
    const { user, spy } = setup();
    await user.click(section("Journal"));
    await user.click(screen.getByRole("button", { name: "New reflection" }));
    const dialog = screen.getByRole("dialog");
    await user.type(
      within(dialog).getByLabelText("Title (optional)"),
      "Evening notes",
    );
    await user.type(
      within(dialog).getByLabelText("Reflection"),
      "A quiet walk around the park",
    );
    await user.selectOptions(
      within(dialog).getByLabelText("Mood (optional)"),
      "steady",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Save entry" }),
    );
    const search = screen.getByRole("searchbox", { name: "Search journal" });
    await user.type(search, "PARK steady");
    expect(screen.getByText("Evening notes")).toBeVisible();
    await user.clear(search);
    await user.type(search, "unrelated");
    expect(screen.getByText("No matching reflections")).toBeVisible();
    await user.clear(search);
    await user.click(
      screen.getByRole("button", { name: "Edit Evening notes" }),
    );
    const title = within(screen.getByRole("dialog")).getByLabelText(
      "Title (optional)",
    );
    await user.clear(title);
    await user.type(title, "After a walk");
    await user.click(screen.getByRole("button", { name: "Save entry" }));
    expect(screen.getByText("After a walk")).toBeVisible();
    await user.click(
      screen.getByRole("button", { name: "Delete After a walk" }),
    );
    expect(
      screen.getByRole("dialog", { name: "Delete journal entry?" }),
    ).toBeDefined();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByText("After a walk")).toBeVisible();
    expect(
      spy.mock.calls.some(([action]) => action?.type === "deleteJournal"),
    ).toBe(false);
    await user.click(
      screen.getByRole("button", { name: "Delete After a walk" }),
    );
    await user.click(screen.getByRole("button", { name: "Delete entry" }));
    expect(
      await screen.findByText("Your journal is empty"),
    ).toBeInTheDocument();
  });

  it("discards an unsaved journal draft and keeps shelf favorites editable", async () => {
    const { user, spy } = setup();
    await user.click(section("Journal"));
    await user.click(screen.getByRole("button", { name: "New reflection" }));
    await user.type(screen.getByLabelText("Reflection"), "Discard this draft");
    await user.click(
      screen.getByRole("checkbox", { name: "Keep this entry in my journal" }),
    );
    await user.click(screen.getByRole("button", { name: "Discard draft" }));
    expect(spy).not.toHaveBeenCalled();
    await user.click(section("Comfort shelf"));
    await user.click(screen.getByRole("button", { name: "Add to shelf" }));
    await user.selectOptions(screen.getByLabelText("Type"), "quote");
    await user.type(
      screen.getByLabelText("Title", { exact: true }),
      "Small note",
    );
    await user.type(
      screen.getByLabelText("Text", { exact: true }),
      "Take a pause.",
    );
    await user.type(
      screen.getByLabelText("Attribution (optional)"),
      "Personal notes",
    );
    await user.click(screen.getByRole("button", { name: "Save item" }));
    await user.click(
      screen.getByRole("button", { name: "Favorite Small note" }),
    );
    await user.click(screen.getByRole("button", { name: "Favorites only" }));
    expect(screen.getByRole("heading", { name: "Small note" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Edit Small note" }));
    const text = screen.getByLabelText("Text", { exact: true });
    await user.clear(text);
    await user.type(text, "Room for a pause.");
    await user.click(screen.getByRole("button", { name: "Save item" }));
    expect(screen.getByText("Room for a pause.")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Remove Small note" }));
    await user.click(screen.getByRole("button", { name: "Remove item" }));
    expect(screen.getByText("No favorites yet")).toBeVisible();
  });

  it("matches Unicode search text and excludes records missing a query word", () => {
    const entry: JournalEntry = {
      id: "one",
      title: "Ｃｌｏｕｄ",
      body: "A quiet day",
      mood: "bright",
      source: "journal",
      createdAt: 0,
      updatedAt: 0,
    };
    expect(searchJournal([entry], "cloud BRIGHT")).toEqual([entry]);
    expect(searchJournal([entry], "cloud evening")).toEqual([]);
  });
});

describe("breathing and grounding", () => {
  it("retains accessible inhale and exhale guidance with a still orb and pause/resume", async () => {
    useUniverse.setState({
      preferences: { displayName: "", theme: "dark", reducedMotion: true },
    });
    const { user } = setup();
    await user.click(section("Breathing"));
    await user.click(screen.getByRole("button", { name: "Start breathing" }));
    expect(screen.getByRole("status")).toHaveTextContent("Inhale");
    expect(document.querySelector(".moon-orb")).not.toHaveClass("is-breathing");
    await user.click(screen.getByRole("button", { name: "Pause breathing" }));
    expect(screen.getByRole("status")).toHaveTextContent("Paused");
    await user.click(screen.getByRole("button", { name: "Resume breathing" }));
    await user.click(screen.getByRole("button", { name: "Stop breathing" }));
    expect(screen.getByRole("status")).toHaveTextContent("Ready to breathe");
  });

  it("supports keyboard stars, color choices, and leaving every activity", async () => {
    const { user } = setup();
    await user.click(section("Grounding"));
    await user.click(screen.getByRole("button", { name: /Find the Stars/ }));
    const first = screen.getByRole("button", {
      name: "Star near the left cloud",
    });
    first.focus();
    await user.keyboard("[Space]");
    expect(first).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "Reset scene" }));
    expect(first).toHaveAttribute("aria-pressed", "false");
    await user.click(screen.getByRole("button", { name: "Leave activity" }));
    await user.click(screen.getByRole("button", { name: /Color Garden/ }));
    await user.click(screen.getByRole("button", { name: "Mint" }));
    await user.click(screen.getByRole("button", { name: "Paint Moonflower" }));
    expect(
      screen.getByRole("button", { name: "Paint Moonflower, currently Mint" }),
    ).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Leave activity" }));
    await user.click(screen.getByRole("button", { name: /Five Senses/ }));
    expect(screen.getByRole("heading", { name: "See" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Next prompt" }));
    expect(screen.getByRole("heading", { name: "Feel" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Leave activity" }));
    await waitFor(() =>
      expect(
        screen.getByRole("heading", { name: "Grounding activities" }),
      ).toHaveFocus(),
    );
  });
});
