export function GenieMascot({ className = "" }: { className?: string }) {
  return (
    <svg
      className={`genie-mascot ${className}`.trim()}
      viewBox="0 0 64 64"
      aria-hidden="true"
    >
      <path
        className="genie-mascot-star"
        d="M32 4 39.4 23.1 59.4 24.4 44 37.1 49 56.5 32 45.2 15 56.5 20 37.1 4.6 24.4 24.6 23.1Z"
      />
      <circle className="genie-mascot-eye" cx="26" cy="33" r="1.8" />
      <circle className="genie-mascot-eye" cx="38" cy="33" r="1.8" />
      <path className="genie-mascot-smile" d="M28 39c2.4 2.8 5.6 2.8 8 0" />
      <path className="genie-mascot-glint" d="M50 11v8m-4-4h8" />
    </svg>
  );
}
