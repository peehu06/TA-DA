import { useId, useState } from "react";
import { Sticker } from "../../components/Sticker";

const flowers = [
  [59, 155, "#e9b5da"],
  [123, 145, "#cbb4ed"],
  [180, 169, "#ffcead"],
  [262, 148, "#dfaee9"],
  [316, 159, "#e7c5fa"],
  [370, 136, "#ffd5a8"],
] as const;

export function RitualGarden({ count }: { count: number }) {
  const skyId = useId();
  const [visible, setVisible] = useState(true);
  const [selected, setSelected] = useState<number | null>(null);
  return (
    <section className="surface ritual-garden" aria-label="Habit garden">
      <header>
        <div>
          <h2>Your little garden</h2>
          <p className="muted">
            {count
              ? `${count} ${count === 1 ? "ritual has" : "rituals have"} bloomed here.`
              : "A little space for the routines you grow."}
          </p>
        </div>
        <button
          type="button"
          className="button secondary"
          aria-pressed={!visible}
          onClick={() => {
            setVisible(!visible);
            setSelected(null);
          }}
        >
          {visible ? "Hide garden" : "Show garden"}
        </button>
      </header>
      {visible && (
        <>
          <div className="ritual-garden-art">
            <svg
              className="ritual-scene"
              viewBox="0 0 426 225"
              aria-hidden="true"
            >
              <defs>
                <linearGradient
                  id={skyId}
                  x2="0"
                  y2="1"
                  gradientUnits="objectBoundingBox"
                >
                  <stop stopColor="#291b46" />
                  <stop offset="1" stopColor="#594373" />
                </linearGradient>
              </defs>
              <rect
                x="0"
                y="0"
                width="426"
                height="225"
                rx="17"
                fill={`url(#${skyId})`}
              />
              <path
                d="M0 201Q62 162 140 187T297 180Q372 157 426 192V225H0Z"
                fill="#373455"
              />
              <path
                d="M0 213Q72 189 166 207T326 198Q381 187 426 206V225H0Z"
                fill="#4e466e"
              />
              <path
                d="M184 225q36-23 100-36-48 16-63 36Z"
                fill="#bda2b6"
                opacity=".35"
              />
              <path
                d="M90 35c-24-7-44 16-33 37 8 15 29 19 42 4-17 2-30-9-28-22 1-10 9-16 19-19Z"
                fill="#ffe0bb"
              />
              <path
                d="M151 74c-2-7 7-12 14-9 3-13 23-13 28-2 12-2 20 6 16 12Z M285 73c0-7 9-10 15-7 3-10 14-10 21-3 11-1 17 5 13 11Z"
                fill="#d4bee8"
                opacity=".33"
              />
              <path
                d="M247 35l3 8 8 3-8 2-3 8-2-8-8-2 8-3Z M343 27l2 6 6 2-6 2-2 6-2-6-6-2 6-2Z M111 98l2 6 7 2-7 2-2 7-2-7-6-2 6-2Z"
                fill="#ffe7b2"
              />
              <g fill="#edccfa">
                <circle cx="26" cy="45" r="2" />
                <circle cx="130" cy="39" r="2" />
                <circle cx="222" cy="79" r="2" />
                <circle cx="388" cy="55" r="2" />
                <circle cx="291" cy="34" r="1.5" />
              </g>
              <g
                fill="none"
                stroke="#c6e6d3"
                strokeWidth="2"
                strokeLinecap="round"
              >
                <path d="M25 207q1-24 14-36m-12 29q-3-8-12-9m10 13q5-8 12-6 M215 207q-2-21 9-36m-8 26q-9-10-13-8m14 12q7-7 10-5 M395 202q6-18 17-22m-13 13q5 1 14-2" />
              </g>
              <g transform="translate(303 101)" fill="#fac9e8">
                <path d="M2 9C-15-11-25 8-6 13C-19 22-7 28 2 13 C15 27 25 16 10 12C29 4 17-12 2 9Z" />
                <path
                  d="M2 4v13m0-12 4-5m-4 5-4-4"
                  fill="none"
                  stroke="#705280"
                  strokeWidth="1.4"
                />
              </g>
              <g transform="translate(54 182)">
                <path d="M3 5v19q3 4 9 0V5" fill="#ffe4c8" />
                <path d="M-11 7Q-6-11 8-10Q23-9 28 7Z" fill="#e8aaca" />
                <circle cx="5" cy="-2" r="2" fill="#fff0df" />
                <circle cx="17" cy="2" r="2" fill="#fff0df" />
              </g>
              <g transform="translate(337 194)" fill="#b7a3df">
                <path d="M0 1h32l-4 18H5Z M4 6-10 0l-6 3 17 9Z" />
                <path
                  d="M29 4q15-6 14 2t-12 8"
                  fill="none"
                  stroke="#b7a3df"
                  strokeWidth="3"
                />
                <path d="M12 10l3 3 3-3-3-3Z" fill="#fff2d5" />
              </g>
              {flowers.map(([x, y, color], index) => (
                <g
                  className={
                    count > index
                      ? "ritual-flower is-blooming"
                      : "ritual-flower"
                  }
                  key={x}
                  transform={`translate(${x} ${y})`}
                >
                  <path
                    d="M0 45Q-5 19 1 1M-1 31Q-17 18-22 25Q-18 34-1 35M0 32Q14 18 21 25Q15 34 0 36"
                    fill="#a7cbbd"
                    stroke="#a7cbbd"
                    strokeWidth="2"
                  />
                  {count > index ? (
                    <g
                      className={
                        selected === index
                          ? "ritual-petal selected"
                          : "ritual-petal"
                      }
                      fill={color}
                    >
                      <path d="M0-9C-9-25-22-13-14-5-31 0-19 16-8 10-5 27 13 20 13 9 29 14 27-5 15-7 20-24 2-24 0-9Z" />
                      <circle cx="0" cy="0" r="6" fill="#fff2be" />
                    </g>
                  ) : (
                    <path
                      d="M0 3C-11 0-13-9-7-12Q2-19 8-9Q13 0 0 3Z"
                      fill="#a8a3c9"
                    />
                  )}
                </g>
              ))}
            </svg>
            <Sticker
              name="lavender-sprig"
              className="ritual-landmark ritual-lavender"
              size={50}
            />
            <Sticker
              name="daisy"
              className="ritual-landmark ritual-daisy"
              size={36}
            />
            <Sticker
              name="lilac-butterfly"
              className="ritual-landmark ritual-butterfly"
              size={32}
            />
          </div>
          {count > 0 && (
            <div
              className="ritual-bloom-controls"
              role="group"
              aria-label="Explore blooms"
            >
              {flowers.slice(0, count).map(([x], i) => (
                <button
                  type="button"
                  className="button secondary"
                  key={x}
                  aria-label={`Bloom ${i + 1}`}
                  aria-pressed={selected === i}
                  onClick={() => setSelected(selected === i ? null : i)}
                >
                  ✦
                </button>
              ))}
            </div>
          )}
          {selected !== null && (
            <p className="muted" role="status">
              Bloom {selected + 1} grew from a completed ritual.
            </p>
          )}
        </>
      )}
    </section>
  );
}
