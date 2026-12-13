import { sourceCrop } from "./board-geometry";
import {
  dreamStorage,
  fonts,
  HEIGHT,
  WIDTH,
  resolutions,
  type Item,
  type Layout,
  dreamMediaScope,
} from "./dream-service";
import { stickers } from "./stickers";

export type BoardImage = HTMLImageElement | HTMLCanvasElement;

const images = new Map<string, Promise<BoardImage>>();
const MAX_CACHED_IMAGES = 24;
const MAX_PARALLEL_IMAGE_REQUESTS = 3;
const MAX_PREVIEW_DIMENSION = 1280;
const MAX_DECODED_PREVIEW_PIXELS = 20_000_000;
let activeImageRequests = 0;
const imageRequestQueue: (() => void)[] = [];
let activeMediaScope: string | null = null;
let fontsReady: Promise<unknown> | undefined;

function withImageRequestSlot<T>(work: () => Promise<T>) {
  return new Promise<T>((resolve, reject) => {
    const start = () => {
      activeImageRequests += 1;
      void work()
        .then(resolve, reject)
        .finally(() => {
          activeImageRequests -= 1;
          imageRequestQueue.shift()?.();
        });
    };
    if (activeImageRequests < MAX_PARALLEL_IMAGE_REQUESTS) start();
    else imageRequestQueue.push(start);
  });
}

function decodeImage(blob: Blob, maxDimension: number): Promise<BoardImage> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      const width = image.naturalWidth;
      const height = image.naturalHeight;
      if (!width || !height) {
        reject("Could not display this local image.");
        return;
      }
      const sourceMax = Math.max(width, height);
      if (maxDimension <= 0 || sourceMax <= maxDimension) {
        resolve(image);
        return;
      }
      const ratio = maxDimension / sourceMax;
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(width * ratio));
      canvas.height = Math.max(1, Math.round(height * ratio));
      const context = canvas.getContext("2d");
      if (!context) {
        reject("Could not prepare this local image preview.");
        return;
      }
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      resolve(canvas);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject("Could not display this local image.");
    };
    image.src = url;
  });
}

/** Pick decode sizes whose conservative square-pixel sum stays bounded. */
export function assetImageSizes(layout: Layout, scale = 1) {
  const desired = new Map<string, number>();
  const maxDimension = scale > 1 ? 4096 : MAX_PREVIEW_DIMENSION;
  for (const item of layout.items) {
    if (item.content.kind !== "image") continue;
    const target = Math.min(
      maxDimension,
      Math.max(1, Math.ceil(Math.max(item.width, item.height) * scale)),
    );
    desired.set(
      item.content.assetId,
      Math.max(desired.get(item.content.assetId) ?? 0, target),
    );
  }
  const pixels = [...desired.values()].reduce(
    (sum, size) => sum + size * size,
    0,
  );
  const reduction =
    pixels > MAX_DECODED_PREVIEW_PIXELS
      ? Math.sqrt(MAX_DECODED_PREVIEW_PIXELS / pixels)
      : 1;
  return new Map(
    [...desired].map(([id, size]) => [
      id,
      Math.max(1, Math.floor(size * reduction)),
    ]),
  );
}

export function boardImageDimensions(image: BoardImage) {
  return image instanceof HTMLImageElement
    ? { width: image.naturalWidth, height: image.naturalHeight }
    : { width: image.width, height: image.height };
}

export function loadBoardFonts() {
  if (!document.fonts) return Promise.resolve();
  return (fontsReady ??= Promise.all(
    Object.values(fonts).map((family) =>
      document.fonts.load(`30px "${family}"`),
    ),
  ));
}

export function loadAssetImage(
  id: string,
  scope = dreamMediaScope(),
  maxDimension = MAX_PREVIEW_DIMENSION,
) {
  if (activeMediaScope !== scope) {
    images.clear();
    activeMediaScope = scope;
  }
  const key = `${scope}\u0000${maxDimension}\u0000${id}`;
  const present = images.get(key);
  if (present) {
    images.delete(key);
    images.set(key, present);
    return present;
  }
  const promise = withImageRequestSlot(async () =>
    decodeImage(await dreamStorage.image(id), maxDimension),
  ).catch((error) => {
    if (images.get(key) === promise) images.delete(key);
    throw error;
  });
  images.set(key, promise);
  if (images.size > MAX_CACHED_IMAGES) {
    const oldest = images.keys().next().value;
    if (oldest) images.delete(oldest);
  }
  return promise;
}

export function assetIds(layout: Layout) {
  return [
    ...new Set(
      layout.items.flatMap((item) =>
        item.content.kind === "image" ? [item.content.assetId] : [],
      ),
    ),
  ];
}

export function wrapLines(
  context: Pick<CanvasRenderingContext2D, "measureText">,
  text: string,
  max: number,
) {
  const lines: string[] = [];
  for (const paragraph of text.split(/\r?\n/)) {
    let line = "";
    for (const word of paragraph.trim().split(/\s+/)) {
      const combined = line ? line + " " + word : word;
      if (context.measureText(combined).width <= max) {
        line = combined;
        continue;
      }
      if (line) lines.push(line);
      line = "";
      for (const glyph of word) {
        if (line && context.measureText(line + glyph).width > max) {
          lines.push(line);
          line = "";
        }
        line += glyph;
      }
    }
    lines.push(line);
  }
  return lines;
}

const decorativeStars = Array.from({ length: 54 }, (_, index) => ({
  x: ((index * 197 + 97) % 1579) + 10,
  y: ((index * 373 + 11) % 977) + 10,
  r: index % 9 === 0 ? 4 : 1.2 + (index % 3) * 0.55,
}));

function paintItem(
  ctx: CanvasRenderingContext2D,
  item: Item,
  assets: ReadonlyMap<string, BoardImage>,
) {
  const { width, height, content } = item;
  ctx.save();
  ctx.translate(item.x + width / 2, item.y + height / 2);
  ctx.rotate((item.rotation * Math.PI) / 180);
  ctx.translate(-width / 2, -height / 2);
  ctx.beginPath();
  ctx.rect(0, 0, width, height);
  ctx.clip();
  if (content.kind === "image") {
    const img = assets.get(content.assetId);
    if (img) {
      const dimensions = boardImageDimensions(img);
      const crop = sourceCrop(
        dimensions.width,
        dimensions.height,
        width,
        height,
        content.zoom,
        content.cropX,
        content.cropY,
      );
      ctx.drawImage(
        img,
        crop.x,
        crop.y,
        crop.width,
        crop.height,
        0,
        0,
        width,
        height,
      );
    } else {
      ctx.fillStyle = "#453556";
      ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = "#ded1ec";
      ctx.font = '24px "DM Sans Variable",sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("Image preview", width / 2, height / 2, width - 8);
    }
  } else if (content.kind === "text") {
    ctx.font = `${content.size}px "${fonts[content.font]}", ${content.font === "fraunces" ? "serif" : content.font === "mono" ? "monospace" : "sans-serif"}`;
    ctx.fillStyle = content.color;
    ctx.textBaseline = "top";
    ctx.textAlign = content.align;
    const padding = 12;
    const x =
      content.align === "center"
        ? width / 2
        : content.align === "left"
          ? padding
          : width - padding;
    const size = content.size * 1.21;
    for (const [index, line] of wrapLines(
      ctx,
      content.text,
      Math.max(1, width - 2 * padding),
    ).entries()) {
      const y = padding + size * index;
      if (y >= height) break;
      ctx.fillText(line, x, y);
    }
  } else {
    ctx.scale(width / 100, height / 100);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const mark of stickers[content.sticker]?.marks ?? []) {
      const path = new Path2D(mark.path);
      if (mark.paint === "line") {
        ctx.lineWidth = mark.width ?? 4;
        ctx.strokeStyle = content.color;
        ctx.stroke(path);
      } else {
        ctx.fillStyle = mark.paint === "ink" ? content.color : "#fff6e5";
        ctx.fill(path);
      }
    }
  }
  ctx.restore();
}

export function paintBoard(
  canvas: HTMLCanvasElement,
  layout: Layout,
  assets: ReadonlyMap<string, BoardImage>,
  editing = false,
  selected: string | null = null,
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw "Could not render this board.";
  ctx.setTransform(canvas.width / WIDTH, 0, 0, canvas.height / HEIGHT, 0, 0);
  ctx.clearRect(0, 0, WIDTH, HEIGHT);
  const { appearance } = layout;
  if (appearance.gradient) {
    const gradient = ctx.createRadialGradient(1090, 265, 35, 835, 500, 1080);
    gradient.addColorStop(0, appearance.accent);
    gradient.addColorStop(1, appearance.background);
    ctx.fillStyle = gradient;
  } else ctx.fillStyle = appearance.background;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  if (appearance.stars) {
    ctx.fillStyle = "rgba(255,235,255,.38)";
    for (const star of decorativeStars) {
      ctx.beginPath();
      ctx.arc(star.x, star.y, star.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  for (const item of layout.items) paintItem(ctx, item, assets);
  if (editing && appearance.guides) {
    ctx.strokeStyle = "rgba(255,255,255,.21)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 50; x < WIDTH; x += 50) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, HEIGHT);
    }
    for (let y = 50; y < HEIGHT; y += 50) {
      ctx.moveTo(0, y);
      ctx.lineTo(WIDTH, y);
    }
    ctx.stroke();
  }
  const item = editing && layout.items.find((row) => row.id === selected);
  if (item) {
    const w = item.width,
      h = item.height;
    ctx.save();
    ctx.translate(item.x + w / 2, item.y + h / 2);
    ctx.rotate((item.rotation * Math.PI) / 180);
    ctx.translate(-w / 2, -h / 2);
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#fff3ff";
    ctx.strokeRect(0, 0, w, h);
    ctx.fillStyle = "#ead0ff";
    ctx.fillRect(w - 12, h - 12, 24, 24);
    ctx.restore();
  }
}

export async function boardPng(layout: Layout, width: number) {
  if (!resolutions.includes(width)) throw "Choose a supported PNG resolution.";
  await loadBoardFonts();
  const sizes = assetImageSizes(layout, width / WIDTH);
  const assets = new Map(
    await Promise.all(
      assetIds(layout).map(
        async (id) =>
          [
            id,
            await loadAssetImage(
              id,
              dreamMediaScope(),
              sizes.get(id) ?? MAX_PREVIEW_DIMENSION,
            ),
          ] as const,
      ),
    ),
  );
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = (width * HEIGHT) / WIDTH;
  paintBoard(canvas, layout, assets);
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject("Could not create the PNG.")),
      "image/png",
    ),
  );
}
