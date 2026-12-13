export type LittleStarMood =
  "welcoming" | "resting" | "reading" | "celebrating" | "flower" | "sleeping";

export function LittleStarMascot({
  state = "resting",
  size = 56,
  className = "",
}: {
  state?: LittleStarMood;
  size?: number;
  className?: string;
}) {
  return (
    <span
      className={`little-star-mascot ${className}`.trim()}
      data-state={state}
      aria-hidden="true"
    >
      <svg width={size} height={size} viewBox="0 0 120 108" focusable="false">
        <g className="mascot-star">
          <path
            d="M60 5 73 36 107 39 81 61 88 96 60 77 31 96 39 62 12 40 47 36Z"
            fill="var(--starlight, #f6d293)"
          />
          {state === "sleeping" ? (
            <g
              fill="none"
              stroke="#513b60"
              strokeLinecap="round"
              strokeWidth="3"
            >
              <path d="M46 54q5 6 10 0m9 0q5 6 10 0" />
              <path d="M56 65q4 3 8 0" strokeWidth="2" />
            </g>
          ) : (
            <g fill="#513b60">
              <circle cx="49" cy="53" r="3" />
              <circle cx="71" cy="53" r="3" />
              <path
                d="M54 64q6 7 12 0"
                fill="none"
                stroke="#513b60"
                strokeLinecap="round"
                strokeWidth="2.5"
              />
            </g>
          )}
          <circle cx="39" cy="62" r="3" fill="#eaa5b6" opacity=".7" />
          <circle cx="81" cy="62" r="3" fill="#eaa5b6" opacity=".7" />
        </g>
        {state === "welcoming" && (
          <g fill="none" stroke="#bca5e3" strokeLinecap="round" strokeWidth="3">
            <path d="M24 60q-7-4-8-12m80 12q7-4 8-12" />
            <path d="M16 44v-6m88 6v-6" stroke="#f6d293" strokeWidth="2" />
          </g>
        )}
        {state === "resting" && (
          <g fill="#fff9f3">
            <path d="M20 20c1-5 3-7 8-8-5-1-7-3-8-8-1 5-3 7-8 8 5 1 7 3 8 8Z" />
            <circle cx="98" cy="80" r="2" />
          </g>
        )}
        {state === "reading" && (
          <g
            fill="none"
            stroke="#8b699d"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="2.5"
          >
            <path d="M42 83q9-5 18 1 9-6 18-1v16q-9-5-18 1-9-6-18-1Z" />
            <path d="M60 84v16" />
          </g>
        )}
        {state === "celebrating" && (
          <g fill="#fff9f3">
            <path d="M20 32c1-5 3-7 8-8-5-1-7-3-8-8-1 5-3 7-8 8 5 1 7 3 8 8Z" />
            <path d="M101 48c1-4 2-5 6-6-4-1-5-2-6-6-1 4-2 5-6 6 4 1 5 2 6 6Z" />
            <circle cx="25" cy="80" r="2" />
          </g>
        )}
        {state === "flower" && (
          <g strokeLinecap="round" strokeLinejoin="round">
            <path
              d="M88 92V72q8-1 11-8"
              fill="none"
              stroke="#688c69"
              strokeWidth="3"
            />
            <path d="M89 84q-9-5-12-1 3 6 12 5" fill="#a9d2ac" />
            <g fill="#f5b8da">
              <circle cx="100" cy="61" r="4" />
              <circle cx="108" cy="66" r="4" />
              <circle cx="104" cy="74" r="4" />
              <circle cx="95" cy="72" r="4" />
              <circle cx="94" cy="64" r="4" />
              <circle cx="101" cy="68" r="2.5" fill="#f6d293" />
            </g>
          </g>
        )}
        {state === "sleeping" && (
          <g fill="#dbc0f4" fontFamily="Georgia, serif" fontWeight="700">
            <text x="88" y="34" fontSize="15">
              z
            </text>
            <text x="99" y="23" fontSize="11">
              z
            </text>
            <path d="M27 78a10 10 0 1 0 10 13 11 11 0 0 1-10-13Z" />
          </g>
        )}
      </svg>
    </span>
  );
}
