import { useEffect, useRef, useState, type CSSProperties } from "react";
import { LittleSky, starPath } from "./LittleSky";
import { Sticker } from "../../components/Sticker";

const activities = [
  {
    id: "stars",
    name: "Find the Stars",
    description: "Find stars along a quiet horizon.",
    art: "constellation",
  },
  {
    id: "garden",
    name: "Color Garden",
    description: "Give a tiny celestial garden your own colors.",
    art: "blush-blossom",
  },
  {
    id: "senses",
    name: "Five Senses",
    description: "Notice what is around you, one sense at a time.",
    art: "lantern",
  },
] as const;
type Activity = (typeof activities)[number]["id"];

const hiddenStars = [
  { name: "near the left cloud", x: 16, y: 62 },
  { name: "over the ridge", x: 32, y: 41 },
  { name: "high in the center", x: 49, y: 25 },
  { name: "beside the right cloud", x: 68, y: 63 },
  { name: "near the right edge", x: 85, y: 36 },
];
function FindStars() {
  const [found, setFound] = useState<string[]>([]);
  return (
    <>
      <p className="muted">
        Select any of the softly outlined stars, in any order.
      </p>
      <LittleSky className="little-game-sky">
        {hiddenStars.map(({ name, x, y }) => (
          <button
            key={name}
            className="little-find-star"
            type="button"
            style={
              { "--star-x": `${x}%`, "--star-y": `${y}%` } as CSSProperties
            }
            aria-pressed={found.includes(name)}
            aria-label={`Star ${name}`}
            onClick={() =>
              setFound((previous) =>
                previous.includes(name) ? previous : [...previous, name],
              )
            }
          >
            <svg viewBox="-29 -29 58 58" aria-hidden="true">
              <path d={starPath} />
            </svg>
          </button>
        ))}
      </LittleSky>
      <div className="little-actions">
        <p className="muted" role="status" aria-live="polite">
          {found.length === hiddenStars.length
            ? "You found the stars in this scene."
            : found.length
              ? "A star is lit."
              : "Explore the sky when you’re ready."}
        </p>
        <button
          className="text-link"
          type="button"
          disabled={!found.length}
          onClick={() => setFound([])}
        >
          Reset scene
        </button>
      </div>
    </>
  );
}

const palette = [
  ["Lavender", "#c2a7f3"],
  ["Rose", "#f2adc5"],
  ["Moon gold", "#f7d38f"],
  ["Mint", "#a8dfcb"],
  ["Sky", "#add8fa"],
] as const;
const plants = [
  "Moonflower",
  "Little comet",
  "Cloud blossom",
  "Starflower",
  "Evening bell",
  "Crescent fern",
];
function ColorGarden() {
  const [color, setColor] = useState<(typeof palette)[number]>(palette[0]);
  const [painted, setPainted] = useState<
    Record<string, (typeof palette)[number]>
  >({});
  return (
    <>
      <p className="muted">Choose a color, then select a plant to paint it.</p>
      <div
        className="little-actions little-palette"
        role="group"
        aria-label="Garden colors"
      >
        {palette.map((swatch) => (
          <button
            className="button secondary"
            type="button"
            key={swatch[0]}
            aria-pressed={color === swatch}
            onClick={() => setColor(swatch)}
          >
            <span style={{ backgroundColor: swatch[1] }} aria-hidden="true" />
            {swatch[0]}
          </button>
        ))}
      </div>
      <LittleSky className="little-garden">
        <div className="little-garden-ornaments" aria-hidden="true">
          <Sticker name="watering-can" size={49} />
          <Sticker name="lilac-butterfly" size={34} />
          <Sticker name="rose-mushroom" size={43} />
        </div>
        <div className="little-plants">
          {plants.map((plant, index) => (
            <button
              type="button"
              key={plant}
              className="little-plant"
              aria-label={`Paint ${plant}${painted[plant] ? `, currently ${painted[plant][0]}` : ""}`}
              style={
                {
                  "--petal": painted[plant]?.[1] ?? "transparent",
                } as CSSProperties
              }
              onClick={() =>
                setPainted((prior) => ({ ...prior, [plant]: color }))
              }
            >
              <svg viewBox="0 0 78 102" aria-hidden="true">
                <path
                  d="M39 41v52m0-17Q24 66 16 71q5 14 23 15m0-17Q52 54 62 60q-4 16-23 19"
                  fill="none"
                  stroke="#b7ddcb"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                />
                {index % 3 === 0 ? (
                  <path
                    className="little-petal"
                    d="M39 17c4-19 21-9 16 2 14-6 22 11 9 17 2 14-18 17-25 9-9 9-26 4-25-9-14-6-5-22 9-17-5-12 12-21 16-2Z"
                  />
                ) : index % 3 === 1 ? (
                  <path
                    className="little-petal"
                    d={starPath}
                    transform="translate(39 28) scale(.94)"
                  />
                ) : (
                  <path
                    className="little-petal"
                    d="M41 6a23 23 0 0 0 17 38A24 24 0 1 1 41 6Z"
                  />
                )}
              </svg>
              <span>{plant}</span>
            </button>
          ))}
        </div>
      </LittleSky>
      <button
        className="text-link"
        type="button"
        disabled={!Object.keys(painted).length}
        onClick={() => setPainted({})}
      >
        Clear colors
      </button>
    </>
  );
}

const senses = [
  ["See", "Notice up to five things you can see. You can pick just one."],
  [
    "Feel",
    "Notice up to four textures or points of contact, such as the chair under you.",
  ],
  ["Hear", "Notice up to three sounds, nearby or farther away."],
  ["Smell", "Notice up to two scents, if any are available to you."],
  ["Taste", "Notice a taste, or recall a familiar one."],
];
function FiveSenses() {
  const [step, setStep] = useState(0);
  const finished = step === senses.length;
  return (
    <div className="little-senses">
      <Sticker name={finished ? "sleepy-moon" : "lantern"} size={55} />
      <div aria-live="polite" aria-atomic="true">
        {finished ? (
          <>
            <h3>You can stop here.</h3>
            <p className="muted">
              Take your time returning to whatever you were doing.
            </p>
          </>
        ) : (
          <>
            <h3>{senses[step][0]}</h3>
            <p>{senses[step][1]}</p>
          </>
        )}
      </div>
      <div className="little-actions">
        {step > 0 && (
          <button
            type="button"
            className="button secondary"
            onClick={() => setStep(step - 1)}
          >
            Previous prompt
          </button>
        )}
        {finished ? (
          <button
            className="button secondary"
            type="button"
            onClick={() => setStep(0)}
          >
            Start again
          </button>
        ) : (
          <button
            type="button"
            className="button primary"
            onClick={() => setStep(step + 1)}
          >
            {step === senses.length - 1 ? "Finish prompts" : "Next prompt"}
          </button>
        )}
      </div>
      {!finished && (
        <button
          type="button"
          className="text-link"
          onClick={() => setStep(step + 1)}
        >
          Skip this prompt
        </button>
      )}
    </div>
  );
}

export function GroundingActivities() {
  const [selected, setSelected] = useState<Activity | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const target = activities.find((item) => item.id === selected);
  useEffect(() => {
    if (selected) heading.current?.focus();
  }, [selected]);
  return (
    <section
      className="surface little-card"
      aria-labelledby="little-grounding-title"
      data-stardust-quiet={selected ? "" : undefined}
    >
      <div className="little-title">
        <h2 id="little-grounding-title" ref={heading} tabIndex={-1}>
          {target?.name ?? "Grounding activities"}
        </h2>
        {!target && <p>Choose an activity, or leave whenever you want.</p>}
      </div>
      {!target ? (
        <div className="little-activity-options">
          {activities.map(({ id, name, description, art }) => (
            <button
              key={id}
              className="button secondary little-activity-option"
              type="button"
              onClick={() => setSelected(id)}
            >
              <Sticker name={art} size={45} />
              <strong>{name}</strong>
              <span>{description}</span>
            </button>
          ))}
        </div>
      ) : (
        <>
          {selected === "stars" && <FindStars />}
          {selected === "garden" && <ColorGarden />}
          {selected === "senses" && <FiveSenses />}
          <button
            className="text-link"
            type="button"
            onClick={() => {
              setSelected(null);
              requestAnimationFrame(() => heading.current?.focus());
            }}
          >
            Leave activity
          </button>
        </>
      )}
    </section>
  );
}
