import { useId } from "react";

const stars = [
  [32, 45, 1.5],
  [53, 130, 2],
  [78, 80, 1],
  [92, 196, 1.2],
  [113, 36, 2],
  [126, 112, 1],
  [148, 161, 1],
  [171, 20, 1.2],
  [170, 218, 1.5],
  [191, 53, 1.6],
  [216, 28, 1],
  [246, 210, 2],
  [267, 29, 1.2],
  [282, 187, 1],
  [305, 47, 2],
  [321, 129, 1.2],
  [328, 218, 1.6],
  [358, 68, 1],
  [378, 154, 2],
  [397, 46, 1.7],
  [412, 103, 1],
  [434, 189, 2],
  [465, 47, 1],
  [475, 135, 1.4],
];

export function Celestial() {
  const id = useId();
  return (
    <svg
      className="celestial-art"
      viewBox="0 0 500 246"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient
          id={`moon-${id}`}
          x1="191"
          y1="40"
          x2="310"
          y2="199"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#FFF1CF" />
          <stop offset=".5" stopColor="#F6C8D9" />
          <stop offset="1" stopColor="#B589D8" />
        </linearGradient>
        <radialGradient id={`halo-${id}`}>
          <stop stopColor="#B78FE8" stopOpacity=".43" />
          <stop offset="1" stopColor="#B78FE8" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`cloud-${id}`}>
          <stop stopColor="#C1A1EA" stopOpacity=".08" />
          <stop offset=".56" stopColor="#E5BDE5" stopOpacity=".42" />
          <stop offset="1" stopColor="#E5BDE5" stopOpacity=".08" />
        </linearGradient>
      </defs>
      <ellipse cx="260" cy="122" rx="172" ry="122" fill={`url(#halo-${id})`} />
      <g stroke="#DDBDEA" strokeOpacity=".39" strokeWidth=".8">
        <circle cx="258" cy="119" r="93" strokeDasharray="3 6" />
        <circle cx="258" cy="119" r="106" strokeOpacity=".23" />
        <ellipse
          cx="258"
          cy="119"
          rx="154"
          ry="46"
          transform="rotate(-19 258 119)"
        />
        <ellipse
          cx="258"
          cy="119"
          rx="153"
          ry="52"
          transform="rotate(20 258 119)"
          strokeOpacity=".19"
        />
        <path d="M342 43l27 31 32-12 28 35" strokeDasharray="2 3" />
        <path d="M91 145l25 28 36-12 20 29" strokeDasharray="2 3" />
      </g>
      <g fill="#F8DDED">
        {stars.map(([cx, cy, r], index) => (
          <circle
            key={cx}
            className={index % 4 === 0 ? "twinkle" : undefined}
            cx={cx}
            cy={cy}
            r={r}
            opacity={index % 2 ? ".82" : ".48"}
          />
        ))}
        {[
          [342, 43],
          [369, 74],
          [401, 62],
          [429, 97],
          [91, 145],
          [116, 173],
          [152, 161],
          [172, 190],
        ].map(([cx, cy]) => (
          <circle key={cx} cx={cx} cy={cy} r="2.6" />
        ))}
      </g>
      <g className="moon-sticker">
        <path
          d="M291 52c-30 4-52 28-52 58 0 34 28 60 62 60 9 0 17-2 25-6-16 22-42 30-68 26-41-6-70-43-65-83 5-39 40-67 80-63 7 1 13 3 18 8Z"
          fill={`url(#moon-${id})`}
          stroke="#FFDEEB"
          strokeOpacity=".76"
        />
        <path
          d="M213 107c1-15 8-27 18-36m-20 58c3 10 8 21 16 29"
          stroke="#FFF2D9"
          strokeOpacity=".61"
          strokeLinecap="round"
        />
        <circle cx="223" cy="113" r="5" fill="#C796CB" opacity=".31" />
        <circle cx="242" cy="154" r="7" fill="#C796CB" opacity=".34" />
        <circle cx="258" cy="173" r="3" fill="#FFF0CC" opacity=".65" />
      </g>
      <g fill="#FFF0D2">
        <path d="M296 79c0 13 5 18 17 19-12 2-17 7-17 20-1-13-6-18-18-20 12-1 17-6 18-19Z" />
        <path d="M154 60c0 7 3 10 10 10-7 1-10 4-10 11-1-7-4-10-11-11 7 0 10-3 11-10Z" />
        <path
          className="twinkle"
          d="M401 109c0 9 4 13 13 13-9 1-13 5-13 14-1-9-5-13-14-14 9 0 13-4 14-13Z"
        />
        <path
          d="M347 173c0 7 3 10 10 11-7 0-10 3-10 10-1-7-4-10-11-10 7-1 10-4 11-11Z"
          opacity=".8"
        />
      </g>
      <g fill={`url(#cloud-${id})`} stroke="#E6C3EC" strokeOpacity=".19">
        <path d="M52 199h134c-4-7-14-10-24-10-2-7-12-12-23-10-4-11-18-16-30-11-5 2-8 6-10 10-9-2-20 1-22 8-11-1-21 4-25 13Z" />
        <path d="M321 206h132c-3-7-13-11-23-10-5-11-18-16-28-11-7-13-31-14-39 1-8-4-18 0-20 7-10-1-18 4-22 13Z" />
      </g>
    </svg>
  );
}
