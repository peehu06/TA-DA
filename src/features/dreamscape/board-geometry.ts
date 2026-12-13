import {
  HEIGHT,
  WIDTH,
  type Content,
  type Geometry,
  type Item,
  type Layout,
} from "./dream-service";

export function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export function limit(geometry: Geometry): Geometry {
  return {
    x: clamp(geometry.x, -WIDTH, WIDTH),
    y: clamp(geometry.y, -HEIGHT, HEIGHT),
    width: clamp(geometry.width, 24, WIDTH * 2),
    height: clamp(geometry.height, 24, HEIGHT * 2),
    rotation: clamp(geometry.rotation, -180, 180),
  };
}

export function newItem(
  content: Content,
  index: number,
  width?: number,
  height?: number,
): Item {
  const w = width ?? (content.kind === "text" ? 530 : 210);
  const h = height ?? (content.kind === "text" ? 220 : 210);
  const offset = (index % 7) * 34 - 102;
  return {
    id: crypto.randomUUID(),
    x: (WIDTH - w) / 2 + offset,
    y: (HEIGHT - h) / 2 + offset,
    width: w,
    height: h,
    rotation: 0,
    content,
    link: null,
  };
}

export function updateItem(
  layout: Layout,
  id: string,
  change: (item: Item) => Item,
): Layout {
  return {
    ...layout,
    items: layout.items.map((item) => (item.id === id ? change(item) : item)),
  };
}

export function reorder(
  layout: Layout,
  id: string,
  destination: number,
): Layout {
  const current = layout.items.findIndex((item) => item.id === id);
  const next = clamp(destination, 0, layout.items.length - 1);
  if (current < 0 || current === next) return layout;
  const items = [...layout.items];
  const [item] = items.splice(current, 1);
  items.splice(next, 0, item);
  return { ...layout, items };
}

export function toItemSpace(item: Geometry, x: number, y: number) {
  const radians = (item.rotation * Math.PI) / 180;
  const horizontal = x - item.x - item.width / 2;
  const vertical = y - item.y - item.height / 2;
  return {
    x:
      horizontal * Math.cos(radians) +
      vertical * Math.sin(radians) +
      item.width / 2,
    y:
      -horizontal * Math.sin(radians) +
      vertical * Math.cos(radians) +
      item.height / 2,
  };
}

export function hitItem(items: Item[], x: number, y: number) {
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i];
    const local = toItemSpace(item, x, y);
    if (
      local.x >= 0 &&
      local.x <= item.width &&
      local.y >= 0 &&
      local.y <= item.height
    )
      return item;
  }
  return undefined;
}

export function resizeItem(
  item: Geometry,
  width: number,
  height: number,
): Geometry {
  const radians = (item.rotation * Math.PI) / 180;
  const w = clamp(width, 24, WIDTH * 2);
  const h = clamp(height, 24, HEIGHT * 2);
  const dw = (w - item.width) / 2;
  const dh = (h - item.height) / 2;
  return limit({
    ...item,
    width: w,
    height: h,
    x: item.x + dw * Math.cos(radians) - dh * Math.sin(radians) - dw,
    y: item.y + dw * Math.sin(radians) + dh * Math.cos(radians) - dh,
  });
}

export function sourceCrop(
  sourceWidth: number,
  sourceHeight: number,
  width: number,
  height: number,
  zoom: number,
  x: number,
  y: number,
) {
  const ratio = width / height;
  const availableWidth = Math.min(sourceWidth, sourceHeight * ratio);
  const availableHeight = availableWidth / ratio;
  const cropWidth = availableWidth / zoom;
  const cropHeight = availableHeight / zoom;
  return {
    x: (sourceWidth - cropWidth) * x,
    y: (sourceHeight - cropHeight) * y,
    width: cropWidth,
    height: cropHeight,
  };
}
