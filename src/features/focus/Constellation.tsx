import { Stars } from "lucide-react";

const points = [
  [40, 109],
  [85, 64],
  [135, 92],
  [181, 41],
  [229, 65],
  [268, 29],
  [307, 61],
] as const;
const links = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 4],
  [4, 5],
  [5, 6],
  [4, 6],
] as const;
const sky = [
  [20, 44],
  [56, 26],
  [62, 123],
  [89, 15],
  [112, 119],
  [137, 48],
  [161, 18],
  [174, 111],
  [205, 92],
  [241, 113],
  [269, 94],
  [292, 120],
  [324, 100],
  [329, 23],
];

export function Constellation({
  stars,
  celebrate,
}: {
  stars: number;
  celebrate: boolean;
}) {
  const hasNewGarden = stars > points.length;
  const filled = stars === 0 ? 0 : ((stars - 1) % points.length) + 1;
  const garden = Math.max(1, Math.ceil(stars / points.length));
  return (
    <section
      className="surface constellation-card"
      aria-labelledby="constellation-heading"
    >
      <div className="card-heading">
        <div>
          <h2 id="constellation-heading">
            <Stars size={20} /> Your constellation
          </h2>
          <p>One star for every completed focus session.</p>
        </div>
        <span className="focus-pill">
          {stars} {stars === 1 ? "star" : "stars"}
        </span>
      </div>
      <div className="constellation-sky">
        <svg viewBox="0 0 344 145" aria-hidden="true">
          <path
            className="constellation-horizon"
            d="M0 131q40-37 80-21t75 1q42-24 86-3t103-9v46H0Z"
          />
          <path
            className="constellation-horizon far"
            d="M0 139q48-19 87-8t87-6q34-17 76 2t94-10v28H0Z"
          />
          {sky.map(([cx, cy]) => (
            <circle
              key={cx}
              cx={cx}
              cy={cy}
              r="1.15"
              className="background-star"
            />
          ))}
          {links.map(([a, b]) => (
            <line
              key={`${a}-${b}`}
              x1={points[a][0]}
              y1={points[a][1]}
              x2={points[b][0]}
              y2={points[b][1]}
              className={`constellation-line ${b < filled ? "lit" : ""}`}
            />
          ))}
          {points.map(([x, y], index) => (
            <g key={x} transform={`translate(${x} ${y})`}>
              <path
                key={index === filled - 1 && celebrate ? stars : "star"}
                className={`constellation-star ${index < filled ? "lit" : ""} ${index === filled - 1 && celebrate ? "new-star" : ""}`}
                d="M0-8 Q1-1 8 0 Q1 1 0 8 Q-1 1-8 0 Q-1-1 0-8Z"
              />
            </g>
          ))}
        </svg>
      </div>
      <p className="muted constellation-caption">
        {hasNewGarden && `Constellation ${garden} · `}
        {filled === points.length
          ? "Constellation complete"
          : `${filled} of ${points.length} stars lit`}
      </p>
    </section>
  );
}
