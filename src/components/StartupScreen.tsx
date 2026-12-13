import emblem from "../assets/tada-emblem.svg";

export function StartupScreen({
  error,
  retry,
  status = "Opening your saved universe…",
}: {
  error?: string | null;
  retry?: () => void;
  status?: string;
}) {
  return (
    <main className="startup-screen">
      <div className="startup-mark" aria-hidden="true">
        <img src={emblem} width={72} height={72} alt="" />
      </div>
      <p className="startup-wordmark">TA–DA</p>
      <span className="startup-sparkles" aria-hidden="true">
        ✦ · ✧
      </span>
      {error ? (
        <section className="startup-message" role="alert">
          <h1>We couldn’t open your workspace</h1>
          <p>{error}</p>
          {retry && (
            <button className="button secondary" type="button" onClick={retry}>
              Try again
            </button>
          )}
        </section>
      ) : (
        <p className="startup-status" role="status" aria-live="polite">
          {status}
        </p>
      )}
    </main>
  );
}
