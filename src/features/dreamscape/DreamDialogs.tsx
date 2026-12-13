import { useState } from "react";
import { ImagePlus, Sparkles } from "lucide-react";
import { Dialog } from "../../components/ui/dialog";
import { EmptyState } from "../../components/State";
import { AssetThumb } from "./BoardSurface";
import {
  imageTypes,
  templateDescriptions,
  templates,
  type Asset,
  type Board,
} from "./dream-service";
import { useDream } from "./dream-store";
import { StickerGlyph, stickers } from "./stickers";

export function DreamError() {
  const error = useDream((state) => state.error);
  return error ? (
    <p className="field-error" role="alert">
      {error}
    </p>
  ) : null;
}

export function ConfirmDream({
  title,
  description,
  accept,
  close,
  submit,
  busy,
}: {
  title: string;
  description: string;
  accept: string;
  close: () => void;
  submit: () => Promise<boolean>;
  busy: boolean;
}) {
  return (
    <Dialog title={title} description={description} onClose={close} busy={busy}>
      <form
        className="form-stack"
        onSubmit={async (event) => {
          event.preventDefault();
          if (await submit()) close();
        }}
      >
        <DreamError />
        <div className="dialog-actions">
          <button
            type="button"
            className="button secondary"
            data-initial-focus
            disabled={busy}
            onClick={close}
          >
            Cancel
          </button>
          <button type="submit" className="button danger" disabled={busy}>
            {accept}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export function BoardDetails({
  board,
  close,
}: {
  board: Board | null;
  close: () => void;
}) {
  const [title, setTitle] = useState(board?.title ?? "");
  const [description, setDescription] = useState(board?.description ?? "");
  const [template, setTemplate] = useState<keyof typeof templates>("blank");
  const { sync, busy } = useDream();
  return (
    <Dialog
      title={board ? "Edit board details" : "New vision board"}
      description={
        board
          ? "Change the name or description."
          : "Start from a blank canvas or an editable layout."
      }
      busy={busy}
      onClose={close}
    >
      <form
        className="form-stack"
        onSubmit={async (event) => {
          event.preventDefault();
          if (
            await sync(
              board
                ? { type: "editBoard", id: board.id, title, description }
                : { type: "createBoard", title, description, template },
            )
          )
            close();
        }}
      >
        <fieldset className="form-stack" disabled={busy}>
          <label>
            Board name
            <input
              data-initial-focus
              required
              maxLength={120}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
          <label>
            Description (optional)
            <textarea
              rows={4}
              maxLength={1600}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </label>
          {!board && (
            <div className="form-stack dream-template-choice">
              <label>
                Template
                <select
                  value={template}
                  onChange={(event) =>
                    setTemplate(event.target.value as keyof typeof templates)
                  }
                >
                  {Object.entries(templates).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <p className="muted" aria-live="polite">
                {templateDescriptions[template]}
              </p>
            </div>
          )}
        </fieldset>
        <DreamError />
        <div className="dialog-actions">
          <button
            type="button"
            className="button secondary"
            disabled={busy}
            onClick={close}
          >
            Cancel
          </button>
          <button
            type="submit"
            className="button primary"
            disabled={busy || !title.trim()}
          >
            {board ? "Save details" : "Create board"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export function FileButton({
  label,
  receive,
  disabled = false,
  multiple = true,
}: {
  label: string;
  receive: (files: File[]) => void;
  disabled?: boolean;
  multiple?: boolean;
}) {
  return (
    <label
      className={`button secondary dream-file ${disabled ? "is-disabled" : ""}`}
    >
      <ImagePlus size={17} aria-hidden="true" />
      {label}
      <input
        type="file"
        accept={imageTypes}
        multiple={multiple}
        disabled={disabled}
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = "";
          if (files.length) receive(files);
        }}
      />
    </label>
  );
}

export function MediaLibrary({
  board,
  used,
  add,
  upload,
  remove,
  close,
}: {
  board: Board;
  used: Set<string>;
  add: (asset: Asset) => void;
  upload: (files: File[]) => void;
  remove: (asset: Asset) => void;
  close: () => void;
}) {
  const { sync, busy, busyMessage } = useDream();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const assets = board.assets.filter((asset) => {
    const attached = used.has(asset.id) || board.coverAssetId === asset.id;
    return (
      asset.name.toLowerCase().includes(search.trim().toLowerCase()) &&
      (filter === "all" || (filter === "used" ? attached : !attached))
    );
  });
  return (
    <Dialog
      title="Board media"
      description="Choose a cover or reuse an image from this board’s library. PNG, JPEG and WebP files can be up to 12 MiB and 4,096 pixels on either side."
      busy={busy}
      onClose={close}
    >
      <div className="form-stack">
        <FileButton
          label="Import to library"
          receive={upload}
          disabled={busy}
        />
        {busy && (
          <p role="status" className="muted">
            {busyMessage ?? "Importing or saving media…"}
          </p>
        )}
        <DreamError />
        {!board.assets.length && (
          <EmptyState art="polaroid" title="No imported images">
            Import PNG, JPEG, or WebP images to use on this board.
          </EmptyState>
        )}
        {board.assets.length > 0 && (
          <div className="dream-media-filters">
            <label>
              Search images
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
            <label>
              Show
              <select
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
              >
                <option value="all">All images</option>
                <option value="used">On the board or cover</option>
                <option value="unused">Unused images</option>
              </select>
            </label>
          </div>
        )}
        {board.assets.length > 0 && assets.length === 0 && (
          <p className="muted" role="status">
            No images match.
          </p>
        )}
        <ul className="dream-media-list">
          {assets.map((asset) => (
            <li key={asset.id}>
              <AssetThumb asset={asset} />
              <div className="dream-media-copy">
                <strong className="dream-truncate" title={asset.name}>
                  {asset.name}
                </strong>
                <p className="muted">
                  {asset.width} × {asset.height}
                  {board.coverAssetId === asset.id && " · Board cover"}
                </p>
                <div className="dream-row">
                  <button
                    type="button"
                    className="text-link"
                    disabled={busy}
                    onClick={() => {
                      add(asset);
                      close();
                    }}
                  >
                    Add to board
                  </button>
                  <button
                    type="button"
                    className="text-link"
                    disabled={busy}
                    onClick={() =>
                      void sync({
                        type: "cover",
                        id: board.id,
                        assetId:
                          board.coverAssetId === asset.id ? null : asset.id,
                      })
                    }
                  >
                    {board.coverAssetId === asset.id
                      ? "Clear cover"
                      : "Set as cover"}
                  </button>
                  {!used.has(asset.id) && board.coverAssetId !== asset.id && (
                    <button
                      type="button"
                      className="text-link"
                      disabled={busy}
                      onClick={() => remove(asset)}
                    >
                      Remove from library
                    </button>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </Dialog>
  );
}

export function InsertPalette({
  kind,
  choose,
  close,
}: {
  kind: "stickers" | "text";
  choose: (value: string, framed?: boolean) => void;
  close: () => void;
}) {
  const affirmations = [
    "I can begin with one small step.",
    "I can make room for what matters to me.",
    "My plans can change as I learn more.",
    "A page at a time is still a story.",
    "I can leave room for an idea to grow.",
    "My next step can be smaller than I imagined.",
  ];
  const [collection, setCollection] = useState("decorations");
  const [search, setSearch] = useState("");
  const visibleStickers = Object.entries(stickers).filter(([name, spec]) => {
    const inCollection =
      collection === "illustrations"
        ? spec.illustration || name === "book" || name === "flower"
        : !spec.illustration;
    const query = search.trim().toLocaleLowerCase();
    return (
      inCollection &&
      (!query ||
        spec.name.toLocaleLowerCase().includes(query) ||
        name.toLocaleLowerCase().includes(query))
    );
  });
  return (
    <Dialog
      title={kind === "stickers" ? "Scrapbook art" : "Text and affirmations"}
      description={
        kind === "stickers"
          ? "Choose an illustration or decoration to place on the board."
          : "Start with your own words or choose an original prompt."
      }
      busy={false}
      onClose={close}
    >
      {kind === "stickers" ? (
        <div className="form-stack">
          <div className="dream-row" role="group" aria-label="Art collection">
            <button
              className="button secondary"
              type="button"
              aria-pressed={collection === "decorations"}
              onClick={() => setCollection("decorations")}
            >
              Decorations
            </button>
            <button
              className="button secondary"
              type="button"
              aria-pressed={collection === "illustrations"}
              onClick={() => setCollection("illustrations")}
            >
              Illustrations
            </button>
          </div>
          <label className="field-label dream-sticker-search">
            Search stickers
            <input
              className="dream-sticker-search-input"
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Try star, flower, or book"
            />
          </label>
          <div className="dream-sticker-grid">
            {visibleStickers.map(([name, spec]) => (
              <button
                type="button"
                key={name}
                className="button secondary dream-sticker-choice"
                onClick={() => {
                  choose(name);
                  close();
                }}
              >
                <StickerGlyph name={name} />
                {spec.name}
              </button>
            ))}
          </div>
          {!visibleStickers.length && (
            <p className="muted" role="status">
              No stickers match “{search}” in this collection.
            </p>
          )}
        </div>
      ) : (
        <div className="form-stack">
          <button
            type="button"
            className="button primary"
            data-initial-focus
            onClick={() => {
              choose("");
              close();
            }}
          >
            Add blank text box
          </button>
          {affirmations.map((line) => (
            <button
              type="button"
              className="button secondary dream-affirmation"
              key={line}
              onClick={() => {
                choose(line, true);
                close();
              }}
            >
              <Sparkles size={16} aria-hidden="true" />
              {line}
            </button>
          ))}
        </div>
      )}
    </Dialog>
  );
}
