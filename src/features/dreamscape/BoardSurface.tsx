import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import {
  hitItem,
  limit,
  resizeItem,
  toItemSpace,
  updateItem,
} from "./board-geometry";
import {
  assetIds,
  assetImageSizes,
  loadAssetImage,
  loadBoardFonts,
  paintBoard,
  boardImageDimensions,
  type BoardImage,
} from "./board-renderer";
import {
  HEIGHT,
  WIDTH,
  type Asset,
  type Geometry,
  type Item,
  type Layout,
  dreamMediaScope,
} from "./dream-service";
import { useWorkspaceMode } from "../workspace/workspace-mode";

interface Interaction {
  pointer: number;
  item: Item | null;
  resize: boolean;
  pan: boolean;
  x: number;
  y: number;
  clientX: number;
  clientY: number;
  scrollLeft: number;
  scrollTop: number;
  latest: Geometry | null;
}
interface SurfaceProps {
  layout: Layout;
  selected?: string | null;
  zoom?: number;
  moveMode?: boolean;
  editable?: boolean;
  select?: (id: string | null) => void;
  move?: (id: string, geometry: Geometry) => void;
  upload?: (files: File[]) => void;
  onError?: (message: string) => void;
  thumbnail?: boolean;
  suppressCursor?: boolean;
}

export function BoardSurface({
  layout,
  selected = null,
  zoom = 1,
  moveMode = false,
  editable = false,
  select,
  move,
  upload,
  onError,
  thumbnail = false,
  suppressCursor = false,
}: SurfaceProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const workspaceIdentity = useWorkspaceMode(
    (state) => `${state.mode}:${state.origin ?? ""}:${state.serverId ?? ""}`,
  );
  const mediaScope = dreamMediaScope();
  const interaction = useRef<Interaction | null>(null);
  const previewFrame = useRef<number | null>(null);
  const [preview, setPreview] = useState<{
    id: string;
    geometry: Geometry;
  } | null>(null);
  const [pictures, setPictures] = useState<ReadonlyMap<string, BoardImage>>(
    new Map(),
  );
  const [pictureScope, setPictureScope] = useState(mediaScope);
  const [fontVersion, setFontVersion] = useState(0);
  const [dropping, setDropping] = useState(false);
  const assetsKey = assetIds(layout).sort().join(",");
  const imageSizes = assetImageSizes(layout);
  const imageSizesKey = [...imageSizes]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([id, size]) => `${id}:${size}`)
    .join(",");
  const imageKey = `${workspaceIdentity}\u0000${mediaScope}\u0000${assetsKey}`;
  const visiblePictures =
    pictureScope === mediaScope ? pictures : new Map<string, BoardImage>();
  const active = layout.items.find((item) => item.id === selected);

  useEffect(
    () => () => {
      if (previewFrame.current !== null)
        cancelAnimationFrame(previewFrame.current);
    },
    [],
  );

  useEffect(() => {
    let live = true;
    void loadBoardFonts()
      .then(() => {
        if (live) setFontVersion(1);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => {
    let live = true;
    const ids = assetsKey ? assetsKey.split(",") : [];
    setPictures((prior) =>
      pictureScope === mediaScope
        ? new Map([...prior].filter(([id]) => ids.includes(id)))
        : new Map(),
    );
    setPictureScope(mediaScope);
    for (const id of ids) {
      void loadAssetImage(id, mediaScope, imageSizes.get(id) ?? 320)
        .then((image) => {
          if (live) setPictures((prior) => new Map(prior).set(id, image));
        })
        .catch(() => {
          if (live)
            onError?.(
              "An image preview could not load. Reopen the board to try again.",
            );
        });
    }
    return () => {
      live = false;
    };
  }, [imageKey, assetsKey, imageSizesKey, mediaScope, pictureScope, onError]);

  useEffect(() => {
    const request = requestAnimationFrame(() => {
      if (!canvas.current) return;
      const view = preview
        ? updateItem(layout, preview.id, (item) => ({
            ...item,
            ...preview.geometry,
          }))
        : layout;
      try {
        paintBoard(canvas.current, view, visiblePictures, editable, selected);
      } catch {
        onError?.("Could not display the board canvas.");
      }
    });
    return () => cancelAnimationFrame(request);
  }, [
    layout,
    preview,
    visiblePictures,
    editable,
    selected,
    fontVersion,
    onError,
  ]);

  function point(event: PointerEvent<HTMLCanvasElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) * WIDTH) / rect.width,
      y: ((event.clientY - rect.top) * HEIGHT) / rect.height,
    };
  }

  function begin(event: PointerEvent<HTMLCanvasElement>) {
    if (!editable || !event.isPrimary || event.button !== 0) return;
    const { x, y } = point(event);
    const hit = hitItem(layout.items, x, y);
    if (event.pointerType === "touch" && !moveMode) {
      select?.(hit?.id ?? null);
      return;
    }
    const local = active && toItemSpace(active, x, y);
    const threshold = 20;
    const resize = Boolean(
      active &&
      hit?.id === active.id &&
      local &&
      Math.abs(local.x - active.width) <= threshold &&
      Math.abs(local.y - active.height) <= threshold,
    );
    const item = resize ? (active ?? null) : (hit ?? null);
    select?.(item?.id ?? null);
    event.currentTarget.focus({ preventScroll: true });
    const viewport = event.currentTarget.parentElement;
    const pan = !item && moveMode;
    if (!item && !pan) return;
    interaction.current = {
      pointer: event.pointerId,
      item,
      x,
      y,
      resize,
      pan,
      clientX: event.clientX,
      clientY: event.clientY,
      scrollLeft: viewport?.scrollLeft ?? 0,
      scrollTop: viewport?.scrollTop ?? 0,
      latest: null,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  }

  function reposition(event: PointerEvent<HTMLCanvasElement>) {
    const drag = interaction.current;
    if (!drag || drag.pointer !== event.pointerId) return;
    if (drag.pan) {
      const viewport = event.currentTarget.parentElement;
      if (viewport) {
        viewport.scrollLeft = drag.scrollLeft - (event.clientX - drag.clientX);
        viewport.scrollTop = drag.scrollTop - (event.clientY - drag.clientY);
      }
      return;
    }
    if (!drag.item) return;
    const { x, y } = point(event);
    const dx = x - drag.x,
      dy = y - drag.y;
    if (!drag.latest && Math.hypot(dx, dy) < 3) return;
    const item = drag.item;
    let geometry: Geometry;
    if (drag.resize) {
      const start = toItemSpace(item, drag.x, drag.y);
      const cursor = toItemSpace(item, x, y);
      geometry = resizeItem(
        item,
        item.width + cursor.x - start.x,
        item.height + cursor.y - start.y,
      );
    } else {
      const snap = layout.appearance.guides && !event.altKey;
      const snapTo = (n: number) => (snap ? Math.round(n / 50) * 50 : n);
      geometry = limit({
        ...item,
        x: snapTo(item.x + dx),
        y: snapTo(item.y + dy),
      });
    }
    drag.latest = geometry;
    if (previewFrame.current === null) {
      previewFrame.current = requestAnimationFrame(() => {
        previewFrame.current = null;
        const latest = interaction.current;
        if (latest?.item && latest.latest)
          setPreview({ id: latest.item.id, geometry: latest.latest });
      });
    }
  }

  function finish(event: PointerEvent<HTMLCanvasElement>, commit: boolean) {
    const drag = interaction.current;
    if (!drag || drag.pointer !== event.pointerId) return;
    if (previewFrame.current !== null) {
      cancelAnimationFrame(previewFrame.current);
      previewFrame.current = null;
    }
    if (commit && drag.item && drag.latest) move?.(drag.item.id, drag.latest);
    interaction.current = null;
    setPreview(null);
  }

  function keyboard(event: KeyboardEvent<HTMLCanvasElement>) {
    const arrows: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    const direction = arrows[event.key];
    if (!editable || !active || !direction) return;
    event.preventDefault();
    const step = event.shiftKey ? 25 : 5;
    move?.(
      active.id,
      limit({
        ...active,
        x: active.x + step * direction[0],
        y: active.y + step * direction[1],
      }),
    );
  }

  return (
    <div
      className={`dream-board-scroll ${thumbnail ? "dream-board-thumbnail" : ""} ${dropping ? "is-dropping" : ""}`}
      onDragOver={(event) => {
        if (upload && event.dataTransfer.types.includes("Files")) {
          event.preventDefault();
          event.dataTransfer.dropEffect = "copy";
          setDropping(true);
        }
      }}
      onDragLeave={(event) => {
        if (
          !(event.relatedTarget instanceof Node) ||
          !event.currentTarget.contains(event.relatedTarget)
        )
          setDropping(false);
      }}
      onDrop={(event) => {
        if (!upload) return;
        event.preventDefault();
        setDropping(false);
        upload(Array.from(event.dataTransfer.files));
      }}
    >
      <canvas
        ref={canvas}
        className={`dream-canvas ${editable ? "is-editable" : ""} ${moveMode ? "is-moving" : ""}`}
        data-stardust-ignore={editable || suppressCursor ? "" : undefined}
        width={WIDTH}
        height={HEIGHT}
        style={{ width: thumbnail ? "100%" : `${zoom * 100}%` }}
        tabIndex={editable ? 0 : undefined}
        role="img"
        aria-label={
          editable
            ? "Board canvas. Select an element with the pointer or in Layers. Use arrow keys to move the selected element."
            : "Dreamscape vision board"
        }
        onPointerDown={begin}
        onPointerMove={reposition}
        onPointerUp={(event) => finish(event, true)}
        onPointerCancel={(event) => finish(event, false)}
        onLostPointerCapture={(event) => finish(event, false)}
        onKeyDown={keyboard}
      >
        The board can be edited using the Layers list and element controls.
      </canvas>
      {dropping && (
        <div className="dream-drop-message">
          Drop images to add them to this board
        </div>
      )}
    </div>
  );
}

export function AssetThumb({
  asset,
  className,
}: {
  asset: Asset;
  className?: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const workspaceIdentity = useWorkspaceMode(
    (state) => `${state.mode}:${state.origin ?? ""}:${state.serverId ?? ""}`,
  );
  const mediaScope = dreamMediaScope();
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    let live = true;
    setUnavailable(false);
    void loadAssetImage(asset.id, mediaScope, 320)
      .then((image) => {
        const ctx = canvas.current?.getContext("2d");
        if (!live || !ctx) return;
        const { width, height } = boardImageDimensions(image);
        const ratio = Math.min(160 / width, 100 / height);
        const w = width * ratio,
          h = height * ratio;
        ctx.clearRect(0, 0, 160, 100);
        ctx.drawImage(image, (160 - w) / 2, (100 - h) / 2, w, h);
      })
      .catch(() => {
        if (live) setUnavailable(true);
      });
    return () => {
      live = false;
    };
  }, [asset.id, workspaceIdentity, mediaScope]);
  if (unavailable)
    return (
      <span
        className="dream-thumb dream-thumb-unavailable"
        role="img"
        aria-label={`${asset.name}: preview unavailable`}
      >
        Preview unavailable
      </span>
    );
  return (
    <canvas
      key={mediaScope}
      width="160"
      height="100"
      className={className ?? "dream-thumb"}
      role="img"
      aria-label={asset.name}
    />
  );
}
