import { useId } from "react";
import { Sticker } from "../../components/Sticker";

export function UniverseSky({ daylight }: { daylight: boolean }) {
  const id = useId();
  return (
    <div aria-hidden="true" className="universe-illustration">
      <svg viewBox="0 0 520 300" fill="none" focusable="false">
        <defs>
          <radialGradient id={`${id}-halo`}>
            <stop
              stopColor={daylight ? "#f9cc9d" : "#bb92ed"}
              stopOpacity=".56"
            />
            <stop
              offset="1"
              stopColor={daylight ? "#f9cc9d" : "#bb92ed"}
              stopOpacity="0"
            />
          </radialGradient>
          <linearGradient
            id={`${id}-hill`}
            x2="0"
            y2="1"
            gradientUnits="objectBoundingBox"
          >
            <stop stopColor={daylight ? "#bd879f" : "#645087"} />
            <stop offset="1" stopColor={daylight ? "#775476" : "#2b254b"} />
          </linearGradient>
          <mask id={`${id}-moon`}>
            <circle cx="342" cy="106" r="53" fill="white" />
            <circle cx="366" cy="87" r="49" fill="black" />
          </mask>
        </defs>
        <ellipse
          cx="330"
          cy="121"
          rx="180"
          ry="119"
          fill={`url(#${id}-halo)`}
        />
        <g stroke="#f9e7eb" strokeOpacity=".43">
          <ellipse cx="337" cy="112" rx="105" ry="81" strokeDasharray="2 7" />
          <path
            d="m108 97 43 14 28-42 42 15m186-33 29-18 33 30"
            strokeDasharray="2 5"
          />
        </g>
        {daylight ? (
          <g stroke="#fae0ac" strokeWidth="1.5">
            <circle cx="342" cy="106" r="46" fill="#f9d5a0" />
            <circle cx="342" cy="106" r="59" strokeOpacity=".55" />
            <path d="M342 32V21m75 85h10m-85 75v10m-75-85h-10m32-53-8-8m114 8 8-8" />
          </g>
        ) : (
          <circle
            cx="342"
            cy="106"
            r="53"
            fill="#ffedcf"
            mask={`url(#${id}-moon)`}
          />
        )}
        <g fill="#fbe4b9">
          {[
            [151, 111],
            [179, 69],
            [221, 84],
            [436, 33],
            [469, 63],
            [405, 131],
            [248, 119],
            [124, 158],
          ].map(([x, y]) => (
            <circle key={x} cx={x} cy={y} r={x % 2 ? 2.3 : 1.5} />
          ))}
          <path
            className="twinkle"
            d="M412 68q1 9 10 10-9 1-10 10-1-9-10-10 9-1 10-10Z"
          />
          <path
            className="twinkle"
            d="M248 36q1 6 7 7-6 1-7 7-1-6-7-7 6-1 7-7Z"
          />
        </g>
        <path
          d="M0 242q103-55 189-34 52 25 119 7 83-46 212-26v111H0Z"
          fill={`url(#${id}-hill)`}
          opacity=".8"
        />
        <path
          d="M0 278q99-70 181-34 95 37 181 1 54-21 158 5v50H0Z"
          fill={daylight ? "#54415e" : "#272341"}
        />
        <path
          d="M72 274q46-33 84-24m198 31q69-37 120-30"
          stroke="#eac2df"
          strokeOpacity=".45"
          strokeLinecap="round"
        />
        <g stroke="#e9c7e0" strokeWidth="1.3" strokeLinecap="round">
          <path d="M124 268q-1-21-13-27m13 27q6-14 14-17m260 19q-1-30 12-36m-12 36q-9-15-20-16m48 11q2-11 12-17" />
        </g>
        <g fill="#ecd0e5">
          <circle cx="112" cy="240" r="4" />
          <circle cx="139" cy="250" r="3" />
          <circle cx="411" cy="232" r="4" />
          <circle cx="378" cy="254" r="3" />
          <circle cx="439" cy="247" r="3" />
        </g>
      </svg>
      <Sticker name="twin-stars" className="universe-sky-sticker" size={44} />
    </div>
  );
}
