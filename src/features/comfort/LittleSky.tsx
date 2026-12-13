import { useId, type ReactNode } from "react";

const sparkles = [
  [82, 71, 1],
  [178, 27, 0.85],
  [279, 102, 0.65],
  [427, 43, 1],
  [597, 27, 0.7],
  [728, 81, 1],
  [844, 43, 0.75],
  [909, 112, 0.6],
];
export const starPath =
  "M0-24C3-9 9-3 24 0C9 3 3 9 0 24C-3 9-9 3-24 0C-9-3-3-9 0-24Z";

export function SkyArt() {
  const id = useId();
  return (
    <svg
      className="little-scenery"
      viewBox="0 0 960 360"
      preserveAspectRatio="xMidYMax slice"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`${id}-cloud`} x2="0" y2="1">
          <stop stopColor="#d2b8f3" stopOpacity=".3" />
          <stop offset="1" stopColor="#9470ba" stopOpacity=".04" />
        </linearGradient>
        <linearGradient id={`${id}-hill`} x2="0" y2="1">
          <stop stopColor="#513768" />
          <stop offset="1" stopColor="#242039" />
        </linearGradient>
      </defs>
      <g className="little-sparkles" fill="#f5e6ff">
        {sparkles.map(([x, y, s], i) => (
          <path
            key={x}
            d={starPath}
            transform={`translate(${x} ${y}) scale(${s * 0.21})`}
            opacity={0.32 + (i % 3) * 0.2}
          />
        ))}
        <circle cx="105" cy="126" r="1.5" />
        <circle cx="339" cy="41" r="2" />
        <circle cx="533" cy="87" r="1.5" />
        <circle cx="679" cy="116" r="1.7" />
        <circle cx="799" cy="148" r="1.6" />
      </g>
      <g className="little-clouds" fill={`url(#${id}-cloud)`}>
        <path d="M-30 175c56-40 109-41 160-29 37-29 98-35 148 10 50-4 90 4 116 40H-30Z" />
        <path d="M565 215c35-33 83-39 121-31 36-50 104-59 158-22 52-6 87 7 136 42v36H565Z" />
        <path d="M-30 252c71-48 125-18 182-28 36-27 77-20 114 1 36-8 80 6 117 31v45H-30Z" />
      </g>
      <path
        d="M0 293q112-37 230-16t241 8q150-44 270-21t219-6v102H0Z"
        fill={`url(#${id}-hill)`}
      />
      <path
        d="M0 321q75-30 160-12 63 17 124-3 87-27 165 3 98 25 167-6 88-30 174 1 70 14 170-22v78H0Z"
        fill="#211b36"
      />
      <path
        d="M47 342q113-22 198 0m467-3q76-19 182-6"
        stroke="#a384bb"
        strokeOpacity=".32"
        fill="none"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function LittleSky({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`little-sky ${className}`}>
      <SkyArt />
      {children}
    </div>
  );
}
