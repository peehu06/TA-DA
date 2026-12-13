import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  Copy,
  Download,
  Grid2X2,
  Image,
  Layers3,
  Maximize2,
  Minus,
  Pencil,
  Plus,
  Redo2,
  RotateCcw,
  Sparkles,
  Trash2,
  Type,
  Undo2,
  X,
} from "lucide-react";
import { updateItem, reorder, newItem, limit } from "./board-geometry";
import { boardPng } from "./board-renderer";
import { BoardSurface } from "./BoardSurface";
import {
  BoardDetails,
  ConfirmDream,
  DreamError,
  FileButton,
  InsertPalette,
  MediaLibrary,
} from "./DreamDialogs";
import { BoardAppearance, ElementPanel, itemName } from "./ElementPanel";
import {
  dreamStorage,
  HEIGHT,
  resolutions,
  WIDTH,
  type Asset,
  type Board,
  type Geometry,
  type Item,
  type Target,
} from "./dream-service";
import { useDream } from "./dream-store";
import { message } from "../../services/storage";
import { Dialog } from "../../components/ui/dialog";
import { webWorkspace } from "../../services/web-workspace";
import { useWorkspaceMode } from "../workspace/workspace-mode";
import { stickers } from "./stickers";

type Mode =
  | "details"
  | "delete"
  | "stickers"
  | "text"
  | "media"
  | "export"
  | "discard"
  | null;

const zoomSteps = [0.75, 1, 1.25, 1.5, 2];

function Presentation({
  layout,
  exit,
}: {
  layout: Board["layout"];
  exit: () => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    button.current?.focus();
    function escape(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        exit();
      }
      if (event.key === "Tab") {
        event.preventDefault();
        button.current?.focus();
      }
    }
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("keydown", escape);
    };
  }, [exit]);
  return createPortal(
    <div
      className="dream-presentation"
      role="dialog"
      aria-modal="true"
      aria-label="Board presentation"
    >
      <BoardSurface layout={layout} suppressCursor />
      <button
        className="button secondary"
        type="button"
        ref={button}
        onClick={exit}
      >
        <X size={16} /> Exit presentation
      </button>
    </div>,
    document.body,
  );
}

function ExportBoard({
  board,
  layout,
  close,
  report,
}: {
  board: Board;
  layout: Board["layout"];
  close: () => void;
  report: (status: string) => void;
}) {
  const [width, setWidth] = useState(WIDTH);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Dialog
      title="Export board as PNG"
      description={
        webWorkspace
          ? "Choose a resolution to download your board."
          : "Choose a resolution, then select the save location in Windows."
      }
      busy={busy}
      onClose={close}
    >
      <form
        className="form-stack"
        onSubmit={async (event) => {
          event.preventDefault();
          setBusy(true);
          setError("");
          try {
            const filename = await dreamStorage.export(
              board.title,
              await boardPng(layout, width),
            );
            if (filename) {
              report(`Exported ${filename}.`);
              close();
            }
          } catch (error) {
            setError(message(error));
          } finally {
            setBusy(false);
          }
        }}
      >
        <label>
          Resolution
          <select
            value={width}
            disabled={busy}
            onChange={(event) => setWidth(Number(event.target.value))}
          >
            {resolutions.map((value) => (
              <option key={value} value={value}>
                {value} × {(value * HEIGHT) / WIDTH}
              </option>
            ))}
          </select>
        </label>
        <p className="muted">
          PNG files are not encrypted. Your board may include private words or
          images, so choose a trusted save location before sharing it.
        </p>
        {error && (
          <p className="field-error" role="alert">
            {error}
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
            {busy
              ? "Preparing PNG…"
              : webWorkspace
                ? "Download PNG"
                : "Choose save location"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export function BoardEditor({
  board,
  boards,
  targets,
}: {
  board: Board;
  boards: Board[];
  targets: Target[];
}) {
  const connected = useWorkspaceMode((state) => state.mode === "connected");
  const shared = webWorkspace || connected;
  const {
    work,
    change,
    undo,
    redo,
    flush,
    discardDraft,
    endGroup,
    select,
    busy,
    sync,
    importImages,
    cancelImport,
    busyMessage,
    clearError,
  } = useDream();
  const [selected, setSelected] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [moveMode, setMoveMode] = useState(false);
  const [mode, setMode] = useState<Mode>(null);
  const [removeImage, setRemoveImage] = useState<Asset | null>(null);
  const [present, setPresent] = useState(false);
  const [problem, setProblem] = useState("");
  const [notice, setNotice] = useState("");
  const [inspector, setInspector] = useState<"element" | "background">(
    "element",
  );
  const presentButton = useRef<HTMLButtonElement>(null);
  const stageRef = useRef<HTMLElement>(null);
  const toolsRef = useRef<HTMLElement>(null);
  const styleRef = useRef<HTMLDivElement>(null);
  const presenting = useRef(false);
  useEffect(
    () => () => {
      if (presenting.current) void dreamStorage.present(false).catch(() => {});
    },
    [],
  );
  const id = board.id;
  const current = work[id];
  const layout = current?.current ?? board.layout;
  const archived = board.archivedAt !== null;
  const item = layout.items.find((row) => row.id === selected);
  const activeIndex = layout.items.findIndex((row) => row.id === selected);
  const usedAssets = new Set(
    layout.items.flatMap((row) =>
      row.content.kind === "image" ? [row.content.assetId] : [],
    ),
  );

  function open(next: Mode) {
    clearError();
    setMode(next);
  }
  function openInspector(next: "element" | "background", style = false) {
    setInspector(next);
    requestAnimationFrame(() => {
      const target = style ? styleRef.current : toolsRef.current;
      const reduced = window.matchMedia?.(
        "(prefers-reduced-motion: reduce)",
      ).matches;
      target?.scrollIntoView?.({
        block: style ? "center" : "start",
        behavior: reduced ? "auto" : "smooth",
      });
    });
  }
  function adjustZoom(direction: -1 | 1) {
    const current = zoomSteps.indexOf(zoom);
    const index = Math.max(
      0,
      Math.min(zoomSteps.length - 1, current + direction),
    );
    setZoom(zoomSteps[index]);
  }
  function fitBoard() {
    setZoom(1);
    stageRef.current
      ?.querySelector<HTMLElement>(".dream-board-scroll")
      ?.scrollTo({ left: 0, top: 0, behavior: "auto" });
  }
  function choose(key: string | null) {
    setSelected(key);
    setInspector("element");
  }
  function commit(key: string, geometry: Geometry) {
    if (!archived)
      change(id, (prior) =>
        updateItem(prior, key, (row) => ({ ...row, ...geometry })),
      );
  }

  function add(content: Item["content"], width?: number, height?: number) {
    if (layout.items.length >= 400) {
      setProblem("This board already has 400 elements.");
      return;
    }
    setProblem("");
    const row = newItem(content, layout.items.length, width, height);
    change(id, (prior) => ({ ...prior, items: [...prior.items, row] }));
    choose(row.id);
  }
  function addAffirmation(value: string) {
    if (layout.items.length > 398) {
      setProblem("A framed affirmation needs two open spaces on the board.");
      return;
    }
    setProblem("");
    const frame = newItem(
      { kind: "sticker", sticker: "label", color: "#cfa7e7" },
      layout.items.length,
      620,
      280,
    );
    frame.x = (WIDTH - frame.width) / 2;
    frame.y = (HEIGHT - frame.height) / 2;
    const text = newItem(
      {
        kind: "text",
        text: value,
        font: "fraunces",
        size: 42,
        color: "#513b62",
        align: "center",
      },
      layout.items.length + 1,
      490,
      150,
    );
    text.x = (WIDTH - text.width) / 2;
    text.y = (HEIGHT - text.height) / 2 - 10;
    change(id, (prior) => ({ ...prior, items: [...prior.items, frame, text] }));
    choose(text.id);
  }
  function imageItem(asset: Asset, index: number) {
    const scale = Math.min(1, 465 / asset.width, 420 / asset.height);
    return newItem(
      { kind: "image", assetId: asset.id, zoom: 1, cropX: 0.5, cropY: 0.5 },
      index,
      Math.max(24, asset.width * scale),
      Math.max(24, asset.height * scale),
    );
  }
  function addAsset(asset: Asset) {
    const row = imageItem(asset, layout.items.length);
    add(row.content, row.width, row.height);
  }
  async function upload(files: File[], place = true) {
    if (!files.length || archived) return;
    setProblem("");
    const assets = await importImages(id, files);
    if (!place || !assets.length) return;
    const live = useDream.getState().work[id]?.current ?? layout;
    const rows = assets
      .slice(0, Math.max(0, 400 - live.items.length))
      .map((asset, index) => imageItem(asset, live.items.length + index));
    if (rows.length < assets.length)
      setProblem(
        "Extra images are in the library. The canvas holds up to 400 elements.",
      );
    if (!rows.length) return;
    change(id, (prior) => ({ ...prior, items: [...prior.items, ...rows] }));
    choose(rows[rows.length - 1].id);
  }
  function removeElement() {
    if (!item || archived) return;
    change(id, (prior) => ({
      ...prior,
      items: prior.items.filter((row) => row.id !== item.id),
    }));
    setSelected(null);
  }
  function duplicateElement() {
    if (!item || archived) return;
    if (layout.items.length >= 400) {
      setProblem("This board already has 400 elements.");
      return;
    }
    setProblem("");
    const copy = {
      ...item,
      ...limit({ ...item, x: item.x + 28, y: item.y + 28 }),
      id: crypto.randomUUID(),
    };
    change(id, (prior) => ({ ...prior, items: [...prior.items, copy] }));
    choose(copy.id);
  }
  function keyboard(event: KeyboardEvent<HTMLElement>) {
    if (
      archived ||
      (event.target instanceof HTMLElement &&
        event.target.closest("input,textarea,select,[contenteditable]"))
    )
      return;
    if (
      (event.ctrlKey || event.metaKey) &&
      (event.key.toLowerCase() === "z" || event.key.toLowerCase() === "y")
    ) {
      event.preventDefault();
      if (event.shiftKey || event.key.toLowerCase() === "y") redo(id);
      else undo(id);
    } else if (
      event.key === "Delete" &&
      event.target instanceof HTMLCanvasElement
    ) {
      event.preventDefault();
      removeElement();
    }
  }
  function showPresentation() {
    presenting.current = true;
    setPresent(true);
    void dreamStorage
      .present(true)
      .catch((error) => setProblem(message(error)));
  }
  function exitPresentation() {
    presenting.current = false;
    setPresent(false);
    void dreamStorage
      .present(false)
      .catch((error) => setProblem(message(error)));
    requestAnimationFrame(() => presentButton.current?.focus());
  }

  return (
    <section
      className="dream-workspace"
      aria-label="Vision board editor"
      onKeyDown={keyboard}
    >
      <div className="surface dream-panel dream-editor-top">
        <div className="dream-row dream-between">
          <button
            type="button"
            className="text-link"
            disabled={busy}
            onClick={() => select(null)}
          >
            <ArrowLeft size={16} /> All boards
          </button>
          <label className="dream-switch">
            Switch board
            <select
              value={id}
              disabled={busy}
              onChange={(event) => select(event.target.value)}
            >
              {boards.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.title}
                  {entry.archivedAt !== null ? " · Archived" : ""}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="dream-row dream-between">
          <div className="dream-board-title">
            <h2>{board.title}</h2>
            {board.description && <p className="muted">{board.description}</p>}
            {archived && <p className="muted">Archived board</p>}
          </div>
          <div className="dream-row">
            {!archived && (
              <button
                className="button secondary dream-small"
                type="button"
                data-dialog-return
                onClick={() => open("details")}
              >
                <Pencil size={15} /> Edit details
              </button>
            )}
            <button
              className="button secondary dream-small"
              type="button"
              disabled={busy}
              onClick={() => void sync({ type: "duplicate", id })}
            >
              <Copy size={15} /> Duplicate
            </button>
            <button
              className="button secondary dream-small"
              type="button"
              disabled={busy}
              onClick={() =>
                void sync({ type: "archive", id, archived: !archived })
              }
            >
              {archived ? "Restore board" : "Archive board"}
            </button>
            <button
              className="icon-button"
              type="button"
              aria-label="Delete board"
              title="Delete board"
              disabled={busy}
              onClick={() => open("delete")}
            >
              <Trash2 size={17} />
            </button>
          </div>
        </div>
      </div>
      {!archived && (
        <div
          className="dream-mobile-tools"
          role="group"
          aria-label="Board tools"
        >
          <FileButton
            label="Photos"
            receive={(files) => void upload(files)}
            disabled={busy}
          />
          <button
            type="button"
            className="button secondary"
            onClick={() => open("text")}
          >
            <Type size={16} aria-hidden="true" /> Text
          </button>
          <button
            type="button"
            className="button secondary"
            onClick={() => open("stickers")}
          >
            <Sparkles size={16} aria-hidden="true" /> Stickers
          </button>
          <button
            type="button"
            className="button secondary"
            onClick={() => openInspector("element")}
          >
            <Layers3 size={16} aria-hidden="true" /> Layers
          </button>
          <button
            type="button"
            className="button secondary"
            onClick={() => openInspector("background")}
          >
            <Grid2X2 size={16} aria-hidden="true" /> Background
          </button>
          <button
            type="button"
            className="button secondary"
            disabled={!item}
            onClick={() => openInspector("element", true)}
          >
            <Pencil size={16} aria-hidden="true" /> Style
          </button>
        </div>
      )}
      <div className="dream-editor-grid">
        <section
          ref={stageRef}
          className="surface dream-stage"
          aria-label="Board workspace"
        >
          <div className="dream-toolbar">
            {!archived && (
              <div className="dream-row dream-desktop-tools">
                <FileButton
                  label="Add images"
                  receive={(files) => void upload(files)}
                  disabled={busy}
                />
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => open("text")}
                >
                  <Type size={16} /> Text
                </button>
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => open("stickers")}
                >
                  <Sparkles size={16} /> Stickers
                </button>
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => open("media")}
                >
                  <Image size={16} /> Media
                </button>
              </div>
            )}
            <div className="dream-row">
              {!archived && (
                <>
                  <button
                    className="icon-button"
                    type="button"
                    aria-label="Undo"
                    title="Undo (Ctrl+Z)"
                    disabled={!current?.past.length}
                    onClick={() => undo(id)}
                  >
                    <Undo2 size={18} />
                  </button>
                  <button
                    className="icon-button"
                    type="button"
                    aria-label="Redo"
                    title="Redo (Ctrl+Shift+Z)"
                    disabled={!current?.future.length}
                    onClick={() => redo(id)}
                  >
                    <Redo2 size={18} />
                  </button>
                </>
              )}
              <label className="dream-zoom">
                Zoom
                <select
                  value={zoom}
                  onChange={(event) => setZoom(Number(event.target.value))}
                >
                  <option value=".75">75%</option>
                  <option value="1">Fit</option>
                  <option value="1.25">125%</option>
                  <option value="1.5">150%</option>
                  <option value="2">200%</option>
                </select>
              </label>
              <div
                className="dream-mobile-zoom"
                role="group"
                aria-label="Canvas zoom and movement"
              >
                <button
                  className="icon-button"
                  type="button"
                  aria-label="Zoom out"
                  disabled={zoom === zoomSteps[0]}
                  onClick={() => adjustZoom(-1)}
                >
                  <Minus size={18} aria-hidden="true" />
                </button>
                <output aria-live="polite">{Math.round(zoom * 100)}%</output>
                <button
                  className="icon-button"
                  type="button"
                  aria-label="Zoom in"
                  disabled={zoom === zoomSteps[zoomSteps.length - 1]}
                  onClick={() => adjustZoom(1)}
                >
                  <Plus size={18} aria-hidden="true" />
                </button>
                <button
                  className="button secondary"
                  type="button"
                  aria-label="Fit board and reset zoom"
                  onClick={fitBoard}
                >
                  <RotateCcw size={16} aria-hidden="true" /> Fit
                </button>
                {!archived && (
                  <button
                    className="button secondary dream-touch-mode"
                    type="button"
                    aria-pressed={moveMode}
                    onClick={() => setMoveMode((value) => !value)}
                  >
                    {moveMode ? "Move & pan on" : "Move & pan"}
                  </button>
                )}
              </div>
              <button
                className="button secondary dream-small"
                type="button"
                ref={presentButton}
                onClick={showPresentation}
              >
                <Maximize2 size={16} /> Present
              </button>
              <button
                className="button secondary dream-small"
                type="button"
                onClick={() => open("export")}
              >
                <Download size={16} /> Export PNG
              </button>
            </div>
          </div>
          <BoardSurface
            layout={layout}
            zoom={zoom}
            editable={!archived}
            moveMode={moveMode}
            selected={item?.id ?? null}
            select={choose}
            move={commit}
            upload={archived ? undefined : (files) => void upload(files)}
            onError={setProblem}
          />
          {moveMode && !archived && (
            <p className="muted dream-move-hint" role="status">
              Drag an element to move it or empty canvas to pan. Turn Move &amp;
              pan off to scroll the page from the canvas.
            </p>
          )}
          {!layout.items.length && !archived && (
            <p className="muted">
              Drop an image onto the canvas or add text or a sticker.
            </p>
          )}
          <div className="dream-row dream-between">
            <p className="muted" role="status">
              {notice ||
                busyMessage ||
                (busy
                  ? "Processing board changes…"
                  : current?.saving
                    ? "Saving layout…"
                    : current?.error
                      ? "Layout has unsaved changes"
                      : "Layout saved")}
            </p>
            {shared &&
              busyMessage &&
              /upload|preparing image/i.test(busyMessage) && (
                <button
                  className="button secondary dream-small"
                  type="button"
                  onClick={() => void cancelImport()}
                >
                  Cancel upload
                </button>
              )}
            {current?.error && (
              <div className="dream-row">
                <button
                  className="text-link"
                  type="button"
                  onClick={() => void flush(id)}
                >
                  Retry layout save
                </button>
                <button
                  className="text-link"
                  type="button"
                  onClick={() => open("discard")}
                >
                  Reload saved layout
                </button>
              </div>
            )}
          </div>
          {current?.error && (
            <p className="field-error" role="alert">
              {current.error}
            </p>
          )}
          {problem && (
            <p className="field-error" role="alert">
              {problem}
            </p>
          )}
          {!mode && !removeImage && <DreamError />}
        </section>
        {!archived && (
          <aside
            ref={toolsRef}
            className="surface dream-tools"
            aria-label="Board controls"
          >
            <div
              className="dream-tool-tabs"
              role="group"
              aria-label="Inspector view"
            >
              <button
                className="button secondary dream-small"
                type="button"
                aria-pressed={inspector === "element"}
                onClick={() => setInspector("element")}
              >
                <Layers3 size={15} /> Layers
              </button>
              <button
                className="button secondary dream-small"
                type="button"
                aria-pressed={inspector === "background"}
                onClick={() => setInspector("background")}
              >
                <Grid2X2 size={15} /> Background
              </button>
            </div>
            {inspector === "background" ? (
              <BoardAppearance
                value={layout.appearance}
                change={(appearance, group) =>
                  change(id, (prior) => ({ ...prior, appearance }), group)
                }
                finish={() => endGroup(id)}
              />
            ) : (
              <>
                <ul
                  className="dream-layers"
                  aria-label="Board layers, front to back"
                >
                  {[...layout.items].reverse().map((row) => (
                    <li key={row.id}>
                      <button
                        type="button"
                        className="button secondary"
                        aria-pressed={item?.id === row.id}
                        onClick={() => choose(row.id)}
                      >
                        <span className="dream-truncate">
                          {itemName(row, board.assets)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
                {!layout.items.length && (
                  <p className="muted">
                    Layers appear here when you add an element.
                  </p>
                )}
                {item && (
                  <div ref={styleRef} data-dream-style>
                    <ElementPanel
                      key={item.id}
                      item={item}
                      targets={targets}
                      assets={board.assets}
                      index={activeIndex}
                      total={layout.items.length}
                      edit={(update, group) =>
                        change(
                          id,
                          (prior) => updateItem(prior, item.id, update),
                          group,
                        )
                      }
                      endGroup={() => endGroup(id)}
                      remove={removeElement}
                      duplicate={duplicateElement}
                      busy={busy}
                      layer={(index) =>
                        change(id, (prior) => reorder(prior, item.id, index))
                      }
                      replace={async (file) => {
                        const [asset] = await importImages(id, [file]);
                        if (asset)
                          change(id, (prior) =>
                            updateItem(prior, item.id, (row) => ({
                              ...row,
                              content: {
                                kind: "image",
                                assetId: asset.id,
                                zoom: 1,
                                cropX: 0.5,
                                cropY: 0.5,
                              },
                            })),
                          );
                      }}
                    />
                  </div>
                )}
              </>
            )}
          </aside>
        )}
      </div>
      {mode === "details" && (
        <BoardDetails board={board} close={() => setMode(null)} />
      )}
      {mode === "delete" && (
        <ConfirmDream
          title="Delete this vision board?"
          description="This permanently removes its layout. Images used by other boards remain available there."
          accept="Delete board"
          close={() => setMode(null)}
          busy={busy}
          submit={() => sync({ type: "deleteBoard", id })}
        />
      )}
      {mode === "discard" && (
        <ConfirmDream
          title="Reload the saved layout?"
          description="This discards unsaved layout changes and reloads the board from SQLite."
          accept="Discard draft and reload"
          close={() => setMode(null)}
          busy={busy}
          submit={() => discardDraft(id)}
        />
      )}
      {(mode === "stickers" || mode === "text") && (
        <InsertPalette
          kind={mode}
          close={() => setMode(null)}
          choose={(value, framed = false) => {
            if (mode === "stickers")
              add(
                { kind: "sticker", sticker: value, color: "#dfc6ff" },
                stickers[value]?.illustration ? 340 : undefined,
                stickers[value]?.illustration ? 340 : undefined,
              );
            else if (framed) addAffirmation(value);
            else
              add({
                kind: "text",
                text: value,
                font: "fraunces",
                size: 55,
                color: "#fff2ed",
                align: "left",
              });
          }}
        />
      )}
      {mode === "media" && !removeImage && (
        <MediaLibrary
          board={board}
          used={usedAssets}
          add={addAsset}
          upload={(files) => void upload(files, false)}
          remove={(asset) => {
            clearError();
            setRemoveImage(asset);
          }}
          close={() => setMode(null)}
        />
      )}
      {removeImage && (
        <ConfirmDream
          title="Remove this image from the library?"
          description="Layouts that use this file will keep their copy on other boards. This board’s undo history can no longer restore the image."
          accept="Remove image"
          close={() => setRemoveImage(null)}
          busy={busy}
          submit={() =>
            sync({ type: "removeAsset", id, assetId: removeImage.id })
          }
        />
      )}
      {mode === "export" && (
        <ExportBoard
          board={board}
          layout={layout}
          close={() => setMode(null)}
          report={setNotice}
        />
      )}
      {present && <Presentation layout={layout} exit={exitPresentation} />}
    </section>
  );
}
