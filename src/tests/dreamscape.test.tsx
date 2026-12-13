import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Dreamscape } from "../pages/Dreamscape";
import {
  hitItem,
  reorder,
  resizeItem,
  sourceCrop,
  updateItem,
} from "../features/dreamscape/board-geometry";
import {
  boardPng,
  assetImageSizes,
  loadAssetImage,
  wrapLines,
} from "../features/dreamscape/board-renderer";
import { AssetThumb } from "../features/dreamscape/BoardSurface";
import {
  dreamStorage,
  dreamMediaScope,
  type Board,
  type DreamAction,
  type DreamData,
  type Item,
  type Layout,
} from "../features/dreamscape/dream-service";
import { useDream } from "../features/dreamscape/dream-store";
import { useWorkspaceMode } from "../features/workspace/workspace-mode";

const initialLayout = (): Layout => ({
  appearance: {
    background: "#221939",
    accent: "#65478a",
    gradient: true,
    stars: true,
    guides: false,
  },
  items: [],
});
const draftBoard = (): Board => ({
  id: "draft",
  title: "Moon journal",
  description: "Things to make",
  archivedAt: null,
  coverAssetId: null,
  revision: 0,
  favorite: false,
  updatedAt: Date.UTC(2026, 11, 5),
  layout: initialLayout(),
  assets: [],
});
const shape = (id = "sticker"): Item => ({
  id,
  x: 100,
  y: 100,
  width: 200,
  height: 100,
  rotation: 90,
  content: { kind: "sticker", sticker: "star", color: "#fff1ed" },
  link: null,
});
let renderContext: CanvasRenderingContext2D;
beforeEach(() => {
  useDream.setState({
    data: null,
    selected: null,
    work: {},
    error: null,
    busy: false,
  });
  const basic = {
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    beginPath: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    fillRect: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    rect: vi.fn(),
    clip: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn(),
    rotate: vi.fn(),
    drawImage: vi.fn(),
    stroke: vi.fn(),
    strokeRect: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    fillText: vi.fn(),
    measureText: (text: string) => ({ width: text.length * 12 }),
    createRadialGradient: () => ({ addColorStop: vi.fn() }),
  };
  renderContext = basic as unknown as CanvasRenderingContext2D;
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    renderContext,
  );
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (
    this: HTMLCanvasElement,
    callback,
  ) {
    callback(
      new Blob([`PNG ${this.width} × ${this.height}`], { type: "image/png" }),
    );
  });
  vi.stubGlobal("Path2D", class {});
  vi.spyOn(dreamStorage, "present").mockResolvedValue(undefined);
});
afterEach(async () => {
  cleanup();
  await Promise.all(
    Object.keys(useDream.getState().work).map((id) =>
      useDream.getState().flush(id),
    ),
  );
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  useWorkspaceMode.setState({
    mode: "standalone",
    origin: null,
    serverId: null,
    connection: "standalone",
    credentialSaved: false,
  });
  delete document.documentElement.dataset.motion;
});

function backend(boards: Board[] = [draftBoard()]) {
  const data: DreamData = {
    boards,
    letters: [],
    targets: [{ kind: "goal", id: "goal", title: "Complete my song" }],
  };
  const storage = vi
    .spyOn(dreamStorage, "data")
    .mockImplementation(async (action?: DreamAction) => {
      let selected: string | null = null;
      if (action?.type === "createBoard") {
        const board = {
          ...draftBoard(),
          id: "new-board",
          title: action.title,
          description: action.description,
        };
        data.boards = [...data.boards, board];
        selected = board.id;
      }
      if (action?.type === "editBoard")
        data.boards = data.boards.map((board) =>
          board.id === action.id
            ? { ...board, title: action.title, description: action.description }
            : board,
        );
      if (action?.type === "favorite")
        data.boards = data.boards.map((board) =>
          board.id === action.id
            ? { ...board, favorite: action.favorite }
            : board,
        );
      if (action?.type === "deleteBoard")
        data.boards = data.boards.filter((board) => board.id !== action.id);
      if (action?.type === "saveLetter") {
        data.letters = [
          {
            ...action,
            id: action.id ?? "letter",
            reminderId: action.reminderMinute !== null ? "alarm" : null,
          },
        ];
      }
      if (action?.type === "deleteLetter")
        data.letters = data.letters.filter((letter) => letter.id !== action.id);
      return { data: { ...data }, selected };
    });
  const layout = vi
    .spyOn(dreamStorage, "layout")
    .mockImplementation(async (id, revision, layout) => {
      data.boards = data.boards.map((board) =>
        board.id === id ? { ...board, layout, revision: revision + 1 } : board,
      );
      return { layout, revision: revision + 1 };
    });
  const exportFile = vi
    .spyOn(dreamStorage, "export")
    .mockResolvedValue("Moon journal.png");
  return { storage, layout, exportFile };
}
function renderWorkspace() {
  render(
    <MemoryRouter>
      <Dreamscape />
    </MemoryRouter>,
  );
  return userEvent.setup();
}

describe("Dreamscape geometry and export", () => {
  it("hit-tests rotated layers, clamps resizing, and crops within image bounds", () => {
    const top = shape("top");
    expect(hitItem([shape("bottom"), top], 200, 60)?.id).toBe("top");
    expect(hitItem([top], 105, 105)).toBeUndefined();
    const resized = resizeItem(top, 290, 140);
    expect(resized.width).toBe(290);
    expect(resized.height).toBe(140);
    expect(resized.x).not.toBe(top.x);
    const crop = sourceCrop(500, 300, 100, 100, 2, 1, 0);
    expect(crop).toEqual({ x: 350, y: 0, width: 150, height: 150 });
    expect(
      reorder({ ...initialLayout(), items: [shape(), top] }, "top", 0).items[0],
    ).toBe(top);
  });

  it("wraps words and exports exact logical resolutions without guides or selection", async () => {
    const meter = {
      measureText: (text: string) =>
        ({ width: text.length * 10 }) as TextMetrics,
    };
    expect(wrapLines(meter, "A long word\nmoonlight", 40)).toEqual([
      "A",
      "long",
      "word",
      "moon",
      "ligh",
      "t",
    ]);
    const layout = {
      appearance: { ...initialLayout().appearance, guides: true },
      items: [shape()],
    };
    const blob = await boardPng(layout, 1920);
    expect(blob.type).toBe("image/png");
    expect(blob.size).toBeGreaterThan(0);
    expect(renderContext.moveTo).not.toHaveBeenCalled();
    expect(renderContext.strokeRect).not.toHaveBeenCalled();
    await expect(boardPng(layout, 1601)).rejects.toBe(
      "Choose a supported PNG resolution.",
    );
  });

  it("keeps dense board image decode sizes within a fixed pixel budget", () => {
    const layout = {
      ...initialLayout(),
      items: Array.from({ length: 100 }, (_, index) => ({
        ...shape(),
        id: `synthetic-image-layer-${index}`,
        width: 1600,
        height: 1000,
        content: {
          kind: "image" as const,
          assetId: `synthetic-asset-${index}`,
          zoom: 1,
          cropX: 0,
          cropY: 0,
        },
      })),
    };
    const sizes = assetImageSizes(layout, 2);
    expect(sizes.size).toBe(100);
    expect(
      [...sizes.values()].reduce((pixels, size) => pixels + size * size, 0),
    ).toBeLessThanOrEqual(20_000_000);
  });
});

describe("Dreamscape persistence and controls", () => {
  it("does not reuse protected image previews after switching workspace identity", async () => {
    const image = vi
      .spyOn(dreamStorage, "image")
      .mockRejectedValue("Synthetic missing media");
    useWorkspaceMode.setState({
      mode: "connected",
      origin: "https://first.example.test",
      serverId: "synthetic-server-one",
    });
    const firstScope = dreamMediaScope();
    await expect(loadAssetImage("same-synthetic-id", firstScope)).rejects.toBe(
      "Synthetic missing media",
    );

    useWorkspaceMode.setState({
      mode: "connected",
      origin: "https://second.example.test",
      serverId: "synthetic-server-two",
    });
    const secondScope = dreamMediaScope();
    expect(secondScope).not.toBe(firstScope);
    await expect(loadAssetImage("same-synthetic-id", secondScope)).rejects.toBe(
      "Synthetic missing media",
    );
    expect(image).toHaveBeenCalledTimes(2);
  });

  it("labels a missing protected media preview accessibly", async () => {
    vi.spyOn(dreamStorage, "image").mockRejectedValue(
      "Synthetic missing media",
    );
    render(
      <AssetThumb
        asset={{ id: "missing-cover", name: "cover.png", width: 12, height: 8 }}
      />,
    );
    expect(
      await screen.findByRole("img", {
        name: "cover.png: preview unavailable",
      }),
    ).toBeVisible();
  });

  it("adds good images from a mixed selection and names the failed file", async () => {
    backend();
    vi.spyOn(dreamStorage, "image").mockRejectedValue("Missing preview");
    vi.spyOn(dreamStorage, "importImage").mockImplementation(
      async (_, file) => {
        if (file.name === "damaged.webp")
          throw "This image could not be decoded.";
        return { id: "image-id", name: file.name, width: 100, height: 80 };
      },
    );
    const user = renderWorkspace();
    await user.click(
      await screen.findByRole("button", { name: /^Moon journal/ }),
    );
    fireEvent.change(screen.getByLabelText("Add images"), {
      target: {
        files: [
          new File(["first"], "damaged.webp"),
          new File(["second"], "Photo from camera"),
        ],
      },
    });
    expect(
      await screen.findByText("damaged.webp: This image could not be decoded."),
    ).toBeVisible();
    await waitFor(() =>
      expect(useDream.getState().work.draft.saved.items).toHaveLength(1),
    );
    await user.click(screen.getByRole("button", { name: "Duplicate element" }));
    await waitFor(() => {
      const items = useDream.getState().work.draft.saved.items;
      expect(items).toHaveLength(2);
      expect(items[1].id).not.toBe(items[0].id);
      expect(items[1].content).toEqual(items[0].content);
    });
    await user.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() =>
      expect(useDream.getState().work.draft.saved.items).toHaveLength(1),
    );
  });

  it("queues revisions, retains dirty drafts after a failed save, and supports undo and redo", async () => {
    backend();
    await useDream.getState().sync();
    const save = vi.mocked(dreamStorage.layout);
    save.mockRejectedValueOnce("Disk unavailable");
    useDream
      .getState()
      .change("draft", (layout) => ({ ...layout, items: [shape()] }));
    expect(await useDream.getState().flush("draft")).toBe(false);
    expect(useDream.getState().work.draft.error).toBe("Disk unavailable");
    expect(useDream.getState().work.draft.current.items).toHaveLength(1);
    expect(await useDream.getState().flush("draft")).toBe(true);
    useDream
      .getState()
      .change("draft", (layout) =>
        updateItem(layout, "sticker", (item) => ({ ...item, x: 250 })),
      );
    useDream.getState().undo("draft");
    await useDream.getState().flush("draft");
    expect(useDream.getState().work.draft.current.items[0].x).toBe(100);
    useDream.getState().redo("draft");
    await useDream.getState().flush("draft");
    expect(useDream.getState().work.draft.saved.items[0].x).toBe(250);
  });

  it("creates, edits, and confirms removal of a board", async () => {
    const { storage } = backend([]);
    const user = renderWorkspace();
    await user.click(await screen.findByRole("button", { name: "New board" }));
    const dialog = screen.getByRole("dialog");
    await user.type(within(dialog).getByLabelText("Board name"), "My plan");
    await user.selectOptions(
      within(dialog).getByLabelText("Template"),
      "futureEra",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Create board" }),
    );
    expect(storage).toHaveBeenCalledWith({
      type: "createBoard",
      title: "My plan",
      description: "",
      template: "futureEra",
    });
    await user.click(screen.getByRole("button", { name: "Edit details" }));
    const field = screen.getByLabelText("Board name");
    await user.clear(field);
    await user.type(field, "New plan");
    await user.click(screen.getByRole("button", { name: "Save details" }));
    expect(
      await screen.findByRole("heading", { name: "New plan" }),
    ).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Delete board" }));
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Cancel",
      }),
    );
    expect(screen.getByRole("heading", { name: "New plan" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Delete board" }));
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Delete board",
      }),
    );
    expect(
      await screen.findByText("Your board collection is empty"),
    ).toBeInTheDocument();
  });

  it("searches the scrapbook and persists favorite boards", async () => {
    const { storage } = backend();
    const user = renderWorkspace();
    await screen.findByRole("button", { name: /^Moon journal/ });
    await user.type(
      screen.getByRole("searchbox", {
        name: "Search boards by title or description",
      }),
      "make",
    );
    expect(screen.getByRole("button", { name: /^Moon journal/ })).toBeVisible();
    await user.clear(
      screen.getByRole("searchbox", {
        name: "Search boards by title or description",
      }),
    );
    await user.click(
      screen.getByRole("button", { name: "Add Moon journal to favorites" }),
    );
    await waitFor(() =>
      expect(
        screen.getByRole("button", {
          name: "Remove Moon journal from favorites",
        }),
      ).toHaveAttribute("aria-pressed", "true"),
    );
    expect(storage).toHaveBeenCalledWith({
      type: "favorite",
      id: "draft",
      favorite: true,
    });
    await user.click(screen.getByRole("button", { name: "Show favorites" }));
    expect(screen.getByRole("button", { name: /^Moon journal/ })).toBeVisible();
  });

  it("adds an editable affirmation with its own scrapbook frame", async () => {
    backend();
    const user = renderWorkspace();
    await user.click(
      await screen.findByRole("button", { name: /^Moon journal/ }),
    );
    await user.click(
      within(screen.getByRole("group", { name: "Board tools" })).getByRole(
        "button",
        { name: "Text" },
      ),
    );
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "I can begin with one small step.",
      }),
    );
    await waitFor(() =>
      expect(useDream.getState().work.draft.saved.items).toHaveLength(2),
    );
    expect(useDream.getState().work.draft.saved.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          content: expect.objectContaining({
            kind: "sticker",
            sticker: "label",
          }),
        }),
        expect.objectContaining({
          content: expect.objectContaining({
            kind: "text",
            text: "I can begin with one small step.",
            align: "center",
          }),
        }),
      ]),
    );
  });

  it("places a sticker, moves it with the keyboard, edits text, and connects a learning goal", async () => {
    backend();
    const user = renderWorkspace();
    await user.click(
      await screen.findByRole("button", { name: /^Moon journal/ }),
    );
    expect(screen.getByRole("group", { name: "Board tools" })).toBeVisible();
    expect(
      within(screen.getByRole("group", { name: "Board tools" })).getByText(
        "Photos",
      ),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Move & pan" }));
    expect(
      screen.getByRole("button", { name: "Move & pan on" }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(
      screen.getByText(/Drag an element to move it or empty canvas to pan/),
    ).toBeVisible();
    await user.click(
      within(screen.getByRole("group", { name: "Board tools" })).getByRole(
        "button",
        { name: "Stickers" },
      ),
    );
    const stickerDialog = screen.getByRole("dialog");
    await user.type(
      within(stickerDialog).getByRole("searchbox", {
        name: "Search stickers",
      }),
      "moon",
    );
    expect(
      within(stickerDialog).getByRole("button", { name: "Crescent moon" }),
    ).toBeVisible();
    expect(
      within(stickerDialog).queryByRole("button", { name: "Glowing star" }),
    ).not.toBeInTheDocument();
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Crescent moon",
      }),
    );
    await waitFor(() =>
      expect(useDream.getState().work.draft.saved.items).toHaveLength(1),
    );
    const mobileTools = screen.getByRole("group", { name: "Board tools" });
    await user.click(
      within(mobileTools).getByRole("button", { name: "Background" }),
    );
    expect(
      within(screen.getByRole("group", { name: "Inspector view" })).getByRole(
        "button",
        { name: "Background" },
      ),
    ).toHaveAttribute("aria-pressed", "true");
    await user.click(
      within(mobileTools).getByRole("button", { name: "Layers" }),
    );
    await user.click(
      within(mobileTools).getByRole("button", { name: "Style" }),
    );
    expect(screen.getByLabelText("Rotation (°)")).toBeVisible();
    const x = useDream.getState().work.draft.saved.items[0].x;
    screen.getByRole("img", { name: /Board canvas/ }).focus();
    await user.keyboard("{ArrowRight}");
    await waitFor(() =>
      expect(useDream.getState().work.draft.saved.items[0].x).toBe(x + 5),
    );
    await user.click(
      within(screen.getByRole("group", { name: "Board tools" })).getByRole(
        "button",
        { name: "Text" },
      ),
    );
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Add blank text box",
      }),
    );
    await user.type(screen.getByLabelText("Text box"), "One small step");
    await user.selectOptions(screen.getByLabelText("Alignment"), "center");
    await user.selectOptions(screen.getByLabelText("Connection"), "goal:goal");
    await waitFor(() =>
      expect(useDream.getState().work.draft.saved.items[1]).toMatchObject({
        content: { text: "One small step", align: "center" },
        link: { kind: "goal", id: "goal" },
      }),
    );
  });

  it("presents clean artwork with reduced motion and exports on request", async () => {
    const { exportFile } = backend();
    document.documentElement.dataset.motion = "reduced";
    const user = renderWorkspace();
    await user.click(
      await screen.findByRole("button", { name: /^Moon journal/ }),
    );
    await user.click(screen.getByRole("button", { name: "Present" }));
    const presentation = screen.getByRole("dialog", {
      name: "Board presentation",
    });
    expect(
      within(presentation).getByRole("img", {
        name: "Dreamscape vision board",
      }),
    ).toBeVisible();
    expect(
      within(presentation).queryByRole("button", { name: "Stickers" }),
    ).not.toBeInTheDocument();
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Export PNG" }));
    await user.selectOptions(screen.getByLabelText("Resolution"), "2560");
    await user.click(
      screen.getByRole("button", { name: "Choose save location" }),
    );
    await waitFor(() =>
      expect(exportFile).toHaveBeenCalledWith("Moon journal", expect.any(Blob)),
    );
    expect(
      await screen.findByText("Exported Moon journal.png."),
    ).toBeInTheDocument();
  });

  it("stores and edits letters, showing formatted text and a shared reminder link", async () => {
    const { storage } = backend();
    const user = renderWorkspace();
    await user.click(
      await screen.findByRole("button", { name: "Future-self letters" }),
    );
    await user.click(await screen.findByRole("button", { name: "New letter" }));
    const dialog = screen.getByRole("dialog");
    await user.type(within(dialog).getByLabelText("Title"), "Future me");
    await user.type(
      within(dialog).getByLabelText("Letter"),
      "Keep **remembering** this.",
    );
    fireEvent.change(within(dialog).getByLabelText("Reading date (optional)"), {
      target: { value: "2099-12-01" },
    });
    await user.click(
      within(dialog).getByRole("checkbox", {
        name: "Remind me on the reading date",
      }),
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Save letter" }),
    );
    expect(storage).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "saveLetter",
        readOn: "2099-12-01",
        reminderMinute: 1140,
      }),
    );
    await user.click(await screen.findByRole("button", { name: "Future me" }));
    expect(
      within(screen.getByRole("dialog")).getByText("remembering", {
        selector: "strong",
      }),
    ).toBeVisible();
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Close" }),
    );
    await user.click(screen.getByRole("button", { name: "Edit Future me" }));
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Save letter",
      }),
    );
    expect(storage).toHaveBeenCalledWith(
      expect.objectContaining({ type: "saveLetter", id: "letter" }),
    );
  });
});
