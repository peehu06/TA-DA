import { useEffect, useMemo, useState } from "react";
import { Heart, Image, Plus, Search } from "lucide-react";
import { DataError, EmptyState } from "../components/State";
import { AssetThumb, BoardSurface } from "../features/dreamscape/BoardSurface";
import { BoardEditor } from "../features/dreamscape/BoardEditor";
import { BoardDetails } from "../features/dreamscape/DreamDialogs";
import { useDream } from "../features/dreamscape/dream-store";
import { FutureLetters } from "../features/dreamscape/FutureLetters";
import { GenieShortcutMenu } from "../features/starmind/GenieShortcutMenu";
import { geniePrompts } from "../features/starmind/genie-prompts";
import { webWorkspace } from "../services/web-workspace";
import { useWorkspaceMode } from "../features/workspace/workspace-mode";
import "../styles/dreamscape.css";

export function Dreamscape() {
  const { data, selected, select, sync, clearError, busy, error } = useDream();
  const connected = useWorkspaceMode((state) => state.mode === "connected");
  const shared = webWorkspace || connected;
  const [view, setView] = useState<"boards" | "letters">("boards");
  const [archive, setArchive] = useState(false);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const board = data?.boards.find((row) => row.id === selected);
  const boards = useMemo(
    () =>
      (data?.boards ?? []).filter((row) => {
        const search = query.trim().toLocaleLowerCase();
        return (
          (row.archivedAt !== null) === archive &&
          (!favoritesOnly || row.favorite) &&
          (!search ||
            `${row.title}\n${row.description}`
              .toLocaleLowerCase()
              .includes(search))
        );
      }),
    [data?.boards, archive, favoritesOnly, query],
  );
  useEffect(() => {
    void sync();
  }, [sync]);

  return (
    <div className="dream-page">
      <header className="surface dream-hero">
        <div>
          <h1>Dreamscape</h1>
          <p>
            A celestial scrapbook for the things you want to imagine, make, and
            remember.
          </p>
        </div>
        <svg
          viewBox="0 0 330 152"
          className="dream-hero-art"
          aria-hidden="true"
        >
          <ellipse
            cx="190"
            cy="77"
            rx="122"
            ry="51"
            transform="rotate(-14 190 77)"
          />
          <ellipse
            cx="190"
            cy="77"
            rx="88"
            ry="39"
            transform="rotate(-14 190 77)"
          />
          <path d="M154 45q19 10 47-4l31 63q-25 18-50 8Zm28 18 28-4m-22 19 22-4m-17 17 32-7m33-48 4 10 10 4-10 3-4 11-3-11-10-3 10-4Zm-145 52 4 11 10 4-10 3-4 11-4-11-10-3 10-4Z" />
        </svg>
        <button
          className="button primary"
          type="button"
          data-dialog-return
          disabled={!data || busy}
          onClick={() => {
            clearError();
            setView("boards");
            setCreating(true);
          }}
        >
          <Plus size={17} /> New board
        </button>
      </header>
      {view === "boards" && !board && !creating && (
        <div className="genie-shortcut-row">
          <GenieShortcutMenu
            area="Dreamscape ideas"
            shortcuts={geniePrompts.dreamscape}
          />
        </div>
      )}
      <div className="dream-row" role="group" aria-label="Dreamscape views">
        <button
          className="button secondary"
          type="button"
          aria-pressed={view === "boards"}
          onClick={() => {
            clearError();
            setView("boards");
          }}
        >
          <Image size={16} /> Vision boards
        </button>
        <button
          className="button secondary"
          type="button"
          aria-pressed={view === "letters"}
          disabled={shared}
          title={
            shared
              ? "Future-self letters remain in Standalone Workspace."
              : undefined
          }
          onClick={() => {
            clearError();
            setView("letters");
          }}
        >
          Future-self letters
        </button>
      </div>
      {shared && (
        <p className="muted" role="note">
          Future-self letters stay in your private Standalone Workspace. Switch
          back to Standalone to read or edit them.
        </p>
      )}
      {error && !creating && (!board || view !== "boards") && (
        <DataError
          error={error}
          retry={!data ? () => void sync() : undefined}
        />
      )}
      {!data && !error && (
        <p className="surface loading" role="status">
          Opening Dreamscape…
        </p>
      )}
      {data && view === "letters" && !shared && (
        <FutureLetters letters={data.letters} />
      )}
      {data &&
        view === "boards" &&
        (board ? (
          <BoardEditor
            key={board.id}
            board={board}
            boards={data.boards}
            targets={data.targets}
          />
        ) : (
          <section
            className="surface dream-panel"
            aria-labelledby="dream-board-list"
          >
            <div className="dream-row dream-between">
              <h2 id="dream-board-list">Your boards</h2>
              <div className="dream-row" role="group" aria-label="Board status">
                <button
                  className="button secondary dream-small"
                  type="button"
                  aria-pressed={!archive}
                  onClick={() => setArchive(false)}
                >
                  Active
                </button>
                <button
                  className="button secondary dream-small"
                  type="button"
                  aria-pressed={archive}
                  onClick={() => setArchive(true)}
                >
                  Archived
                </button>
              </div>
            </div>
            <div className="dream-library-tools">
              <label className="dream-library-search">
                <span>Search boards</span>
                <span className="dream-search-control">
                  <Search size={16} aria-hidden="true" />
                  <input
                    type="search"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Title or description"
                    aria-label="Search boards by title or description"
                  />
                </span>
              </label>
              <button
                className="button secondary dream-small"
                type="button"
                aria-pressed={favoritesOnly}
                onClick={() => setFavoritesOnly((value) => !value)}
              >
                <Heart size={15} aria-hidden="true" />
                {favoritesOnly ? "Favorites" : "Show favorites"}
              </button>
            </div>
            {!boards.length && (
              <EmptyState
                art="polaroid"
                title={
                  query || favoritesOnly
                    ? "No matching boards"
                    : archive
                      ? "No archived boards"
                      : "Your board collection is empty"
                }
              >
                {query || favoritesOnly
                  ? "Try a different search or turn off the favorites filter."
                  : archive
                    ? "Archived boards appear here until you restore or delete them."
                    : "Create a board, then add your own images, words, and stickers."}
              </EmptyState>
            )}
            <ul className="dream-board-grid">
              {boards.map((row) => {
                const cover = row.assets.find(
                  (asset) => asset.id === row.coverAssetId,
                );
                return (
                  <li key={row.id}>
                    <article className="dream-board-card">
                      <div className="dream-card-preview">
                        {cover ? (
                          <div className="dream-card-cover">
                            <AssetThumb
                              asset={cover}
                              className="dream-card-cover-asset"
                            />
                          </div>
                        ) : (
                          <div
                            className="dream-card-cover"
                            style={{
                              background: row.layout.appearance.gradient
                                ? `linear-gradient(145deg,${row.layout.appearance.accent},${row.layout.appearance.background})`
                                : row.layout.appearance.background,
                            }}
                          >
                            <BoardSurface layout={row.layout} thumbnail />
                          </div>
                        )}
                        <button
                          className="dream-card-favorite"
                          type="button"
                          aria-label={`${row.favorite ? "Remove" : "Add"} ${row.title} ${row.favorite ? "from" : "to"} favorites`}
                          aria-pressed={row.favorite}
                          disabled={busy}
                          onClick={() =>
                            void sync({
                              type: "favorite",
                              id: row.id,
                              favorite: !row.favorite,
                            })
                          }
                        >
                          <Heart
                            size={17}
                            fill={row.favorite ? "currentColor" : "none"}
                            aria-hidden="true"
                          />
                        </button>
                      </div>
                      <button
                        type="button"
                        className="dream-board-open"
                        onClick={() => select(row.id)}
                      >
                        <span className="dream-board-card-copy">
                          <strong>{row.title}</strong>
                          {row.description && <small>{row.description}</small>}
                          <small>
                            Edited{" "}
                            {new Date(row.updatedAt).toLocaleDateString(
                              undefined,
                              { dateStyle: "medium" },
                            )}
                          </small>
                        </span>
                      </button>
                    </article>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      {creating && (
        <BoardDetails board={null} close={() => setCreating(false)} />
      )}
    </div>
  );
}
