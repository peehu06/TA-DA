import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Copy, Trash2 } from "lucide-react";
import { Link } from "react-router";
import { clamp, limit } from "./board-geometry";
import {
  HEIGHT,
  imageTypes,
  targetNames,
  WIDTH,
  type Appearance,
  type Asset,
  type Content,
  type Item,
  type LinkKind,
  type Target,
} from "./dream-service";
import { stickers } from "./stickers";

export function itemName(item: Item, assets: Asset[]) {
  const content = item.content;
  if (content.kind === "image")
    return (
      assets.find((asset) => asset.id === content.assetId)?.name ?? "Image"
    );
  if (content.kind === "sticker")
    return stickers[content.sticker]?.name ?? "Sticker";
  return content.text.trim().split(/\r?\n/)[0]?.slice(0, 46) || "Text box";
}
const pages: Record<LinkKind, string> = {
  task: "/tasks",
  subject: "/study",
  skill: "/skills",
  goal: "/skills",
  monthlyPlan: "/plan",
  monthlyGoal: "/plan",
};

function NumberField({
  label,
  value,
  min,
  max,
  step = 1,
  change,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  change: (n: number) => void;
}) {
  const [draft, setDraft] = useState(String(Math.round(value * 10) / 10));
  useEffect(() => setDraft(String(Math.round(value * 10) / 10)), [value]);
  return (
    <label>
      {label}
      <input
        type="number"
        value={draft}
        min={min}
        max={max}
        step={step}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            event.currentTarget.blur();
          }
        }}
        onBlur={() => {
          const next = Number(draft);
          if (draft.trim() && Number.isFinite(next)) {
            const limited = clamp(next, min, max);
            if (Math.abs(limited - value) > 0.05) change(limited);
            setDraft(String(limited));
          } else setDraft(String(Math.round(value * 10) / 10));
        }}
      />
    </label>
  );
}

interface Props {
  item: Item;
  targets: Target[];
  assets: Asset[];
  index: number;
  total: number;
  edit: (update: (item: Item) => Item, group?: string) => void;
  endGroup: () => void;
  remove: () => void;
  duplicate: () => void;
  busy: boolean;
  layer: (index: number) => void;
  replace: (file: File) => void;
}
export function ElementPanel({
  item,
  targets,
  assets,
  index,
  total,
  edit,
  endGroup,
  remove,
  duplicate,
  busy,
  layer,
  replace,
}: Props) {
  const { content } = item;
  const name = itemName(item, assets);
  const selected = targets.find(
    (row) => row.kind === item.link?.kind && row.id === item.link?.id,
  );
  const updateContent = (next: Content, group?: string) =>
    edit((prior) => ({ ...prior, content: next }), group);
  return (
    <section className="dream-inspector" aria-labelledby="dream-element">
      <div className="dream-row dream-between">
        <div>
          <h3 id="dream-element">Element</h3>
          <p className="muted dream-truncate" title={name}>
            {name}
          </p>
        </div>
        <div className="dream-row">
          <button
            className="icon-button"
            type="button"
            onClick={duplicate}
            title="Duplicate element"
            aria-label="Duplicate element"
          >
            <Copy size={17} />
          </button>
          <button
            className="icon-button"
            type="button"
            onClick={remove}
            title="Remove element"
            aria-label="Remove element"
          >
            <Trash2 size={17} />
          </button>
        </div>
      </div>
      <fieldset className="form-stack">
        <legend>Position and size</legend>
        <div className="dream-number-grid">
          <NumberField
            label="X"
            value={item.x}
            min={-WIDTH}
            max={WIDTH}
            change={(x) => edit((row) => ({ ...row, ...limit({ ...row, x }) }))}
          />
          <NumberField
            label="Y"
            value={item.y}
            min={-HEIGHT}
            max={HEIGHT}
            change={(y) => edit((row) => ({ ...row, ...limit({ ...row, y }) }))}
          />
          <NumberField
            label="Width"
            value={item.width}
            min={24}
            max={3200}
            change={(width) => edit((row) => ({ ...row, width }))}
          />
          <NumberField
            label="Height"
            value={item.height}
            min={24}
            max={2000}
            change={(height) => edit((row) => ({ ...row, height }))}
          />
          <NumberField
            label="Rotation (°)"
            value={item.rotation}
            min={-180}
            max={180}
            change={(rotation) => edit((row) => ({ ...row, rotation }))}
          />
        </div>
        <div className="dream-row">
          <button
            type="button"
            className="button secondary dream-small"
            disabled={index === total - 1}
            onClick={() => layer(index + 1)}
          >
            <ArrowUp size={15} /> Forward
          </button>
          <button
            type="button"
            className="button secondary dream-small"
            disabled={index === 0}
            onClick={() => layer(index - 1)}
          >
            <ArrowDown size={15} /> Backward
          </button>
          <button
            type="button"
            className="text-link"
            disabled={index === total - 1}
            onClick={() => layer(total - 1)}
          >
            To front
          </button>
          <button
            type="button"
            className="text-link"
            disabled={index === 0}
            onClick={() => layer(0)}
          >
            To back
          </button>
        </div>
      </fieldset>
      {content.kind === "text" && (
        <fieldset className="form-stack">
          <legend>Text</legend>
          <label>
            Text box
            <textarea
              rows={4}
              maxLength={1200}
              value={content.text}
              onBlur={endGroup}
              onChange={(event) =>
                updateContent(
                  { ...content, text: event.target.value },
                  `text-${item.id}`,
                )
              }
            />
          </label>
          <label>
            Font
            <select
              value={content.font}
              onChange={(event) =>
                updateContent({
                  ...content,
                  font: event.target.value as typeof content.font,
                })
              }
            >
              <option value="fraunces">Fraunces · Serif</option>
              <option value="sans">DM Sans</option>
              <option value="mono">Consolas · Monospace</option>
            </select>
          </label>
          <div className="dream-number-grid">
            <NumberField
              label="Text size"
              value={content.size}
              min={12}
              max={220}
              change={(size) =>
                updateContent({ ...content, size: Math.round(size) })
              }
            />
            <label>
              Text color
              <input
                type="color"
                value={content.color}
                onBlur={endGroup}
                onChange={(event) =>
                  updateContent(
                    { ...content, color: event.target.value },
                    `ink-${item.id}`,
                  )
                }
              />
            </label>
          </div>
          <label>
            Alignment
            <select
              value={content.align}
              onChange={(event) =>
                updateContent({
                  ...content,
                  align: event.target.value as typeof content.align,
                })
              }
            >
              <option value="left">Left</option>
              <option value="center">Center</option>
              <option value="right">Right</option>
            </select>
          </label>
        </fieldset>
      )}
      {content.kind === "sticker" && (
        <label>
          Sticker color
          <input
            type="color"
            value={content.color}
            onBlur={endGroup}
            onChange={(event) =>
              updateContent(
                { ...content, color: event.target.value },
                `ink-${item.id}`,
              )
            }
          />
        </label>
      )}
      {content.kind === "image" && (
        <fieldset className="form-stack">
          <legend>Image crop</legend>
          <label>
            Crop zoom
            <input
              type="range"
              min="1"
              max="4"
              step=".05"
              value={content.zoom}
              onBlur={endGroup}
              onChange={(event) =>
                updateContent(
                  { ...content, zoom: Number(event.target.value) },
                  `crop-${item.id}`,
                )
              }
            />
          </label>
          <label>
            Crop left / right
            <input
              type="range"
              min="0"
              max="1"
              step=".01"
              value={content.cropX}
              onBlur={endGroup}
              onChange={(event) =>
                updateContent(
                  { ...content, cropX: Number(event.target.value) },
                  `crop-${item.id}`,
                )
              }
            />
          </label>
          <label>
            Crop up / down
            <input
              type="range"
              min="0"
              max="1"
              step=".01"
              value={content.cropY}
              onBlur={endGroup}
              onChange={(event) =>
                updateContent(
                  { ...content, cropY: Number(event.target.value) },
                  `crop-${item.id}`,
                )
              }
            />
          </label>
          <div className="dream-row">
            <button
              type="button"
              className="text-link"
              onClick={() =>
                updateContent({ ...content, zoom: 1, cropX: 0.5, cropY: 0.5 })
              }
            >
              Reset crop
            </button>
            <label
              className={`button secondary dream-file dream-small ${busy ? "is-disabled" : ""}`}
            >
              Replace image
              <input
                type="file"
                accept={imageTypes}
                disabled={busy}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) replace(file);
                  event.target.value = "";
                }}
              />
            </label>
          </div>
        </fieldset>
      )}
      <label>
        Connection
        <select
          value={selected ? `${selected.kind}:${selected.id}` : ""}
          onChange={(event) => {
            const value = event.target.value;
            const target = targets.find(
              (row) => `${row.kind}:${row.id}` === value,
            );
            edit((row) => ({
              ...row,
              link: target ? { kind: target.kind, id: target.id } : null,
            }));
          }}
        >
          <option value="">None</option>
          {(Object.keys(targetNames) as LinkKind[]).map((kind) => (
            <optgroup key={kind} label={targetNames[kind]}>
              {targets
                .filter((target) => target.kind === kind)
                .map((target) => (
                  <option key={target.id} value={`${kind}:${target.id}`}>
                    {target.title}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
      </label>
      {selected && (
        <Link
          className="text-link"
          to={
            selected.kind === "monthlyPlan"
              ? `/plan?plan=${selected.id}`
              : selected.kind === "monthlyGoal"
                ? `/plan?goal=${selected.id}&view=goals`
                : selected.kind === "goal" || selected.kind === "skill"
                  ? `${pages[selected.kind]}?skill=${selected.id}`
                  : selected.kind === "task"
                    ? `${pages.task}?${new URLSearchParams({ q: selected.title })}`
                    : pages.subject
          }
        >
          {selected.kind === "monthlyPlan" || selected.kind === "monthlyGoal"
            ? "Open My 30-Day Plan"
            : selected.kind === "skill" || selected.kind === "goal"
              ? "Open Skill Constellation"
              : selected.kind === "subject"
                ? "Open Study Galaxy"
                : "Open Tasks"}
        </Link>
      )}
    </section>
  );
}

export function BoardAppearance({
  value,
  change,
  finish,
}: {
  value: Appearance;
  change: (appearance: Appearance, group?: string) => void;
  finish: () => void;
}) {
  return (
    <section className="dream-inspector" aria-labelledby="dream-background">
      <h3 id="dream-background">Board background</h3>
      <div className="dream-number-grid">
        <label>
          Base color
          <input
            type="color"
            value={value.background}
            onBlur={finish}
            onChange={(event) =>
              change({ ...value, background: event.target.value }, "base-color")
            }
          />
        </label>
        <label>
          Accent color
          <input
            type="color"
            value={value.accent}
            onBlur={finish}
            onChange={(event) =>
              change({ ...value, accent: event.target.value }, "accent-color")
            }
          />
        </label>
      </div>
      <label className="dream-check">
        <input
          type="checkbox"
          checked={value.gradient}
          onChange={(event) =>
            change({ ...value, gradient: event.target.checked })
          }
        />{" "}
        Gradient
      </label>
      <label className="dream-check">
        <input
          type="checkbox"
          checked={value.stars}
          onChange={(event) =>
            change({ ...value, stars: event.target.checked })
          }
        />{" "}
        Show stars
      </label>
      <label className="dream-check">
        <input
          type="checkbox"
          checked={value.guides}
          onChange={(event) =>
            change({ ...value, guides: event.target.checked })
          }
        />{" "}
        Grid and snapping
      </label>
    </section>
  );
}
