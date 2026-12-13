import { Link } from "react-router";
import { ArrowLeft } from "lucide-react";
import appIcon from "../../web/icons/tada-192.png";

export function About() {
  return (
    <>
      <header className="surface studio-header">
        <div>
          <h1>About TA-DA</h1>
          <p>Version {__APP_VERSION__} · Your little universe of progress.</p>
        </div>
        <img className="studio-app-icon" alt="" src={appIcon} />
      </header>
      <section className="surface form-stack">
        <h2>Your workspace</h2>
        <p>
          TA-DA brings tasks, focus, learning, habits, reflection, and planning
          into a personal celestial workspace.
        </p>
        <p className="muted">
          Built with React, TypeScript, Vite, Rust, SQLite, and Tauri 2 for
          Windows.
        </p>
      </section>
      <section className="surface form-stack">
        <h2>Artwork and third-party licenses</h2>
        <p>
          TA-DA includes third-party software, fonts, icons, and audio. License
          texts for the components listed below are available here.
        </p>
        <ul className="form-stack">
          {[
            "DM-Sans",
            "Fraunces",
            "Lucide",
            "Meditation-Audio",
            "SQLCipher",
            "OpenSSL",
          ].map((name) => (
            <li key={name}>
              <a
                className="text-link"
                href={`${import.meta.env.BASE_URL}licenses/${name}.txt`}
                target="_blank"
                rel="noreferrer"
              >
                {name.replace(/-/g, " ")} license and notice
              </a>
            </li>
          ))}
        </ul>
      </section>
      <section className="surface form-stack">
        <h2>Changelog</h2>
        <ul>
          <li>Stage 6 adds the Settings studio and privacy controls.</li>
          <li>Stage 5 adds opt-in Windows PC Activity.</li>
          <li>
            Earlier releases add Tiny Rituals, My 30-Day Plan, My Journey, and
            the shared workspace.
          </li>
        </ul>
      </section>
      <section className="surface form-stack">
        <h2>Help and troubleshooting</h2>
        <p>
          Use Connected Workspace in Settings to check access if the browser
          shows an offline message. Use Windows notification settings and
          Reminder Center history to check desktop reminder delivery.
        </p>
        <Link className="text-link" to="/privacy">
          Privacy notes
        </Link>
        <Link className="text-link" to="/settings">
          <ArrowLeft size={16} /> Back to Settings
        </Link>
      </section>
    </>
  );
}

export function PrivacyNotes() {
  return (
    <>
      <header className="surface studio-header">
        <div>
          <h1>Privacy notes</h1>
          <p>Where TA-DA keeps your data.</p>
        </div>
      </header>
      <section className="surface form-stack">
        <h2>Desktop and shared storage</h2>
        <p>
          Windows stores data under its app-local folder. The browser’s shared
          workspace saves data on your configured server. Anyone with the
          personal workspace key can open all of that workspace. Use HTTPS when
          accessing the workspace remotely.
        </p>
        <h2>Private information</h2>
        <p>
          Journal entries, moods, reflections, and letters live in the workspace
          database. Settings shows its encryption status and recovery options.
        </p>
        <h2>Activity tracking</h2>
        <p>
          On Windows, tracking starts off each launch. When you enable it,
          recorded data uses executable names and active and idle times. The
          separate local history stays outside shared workspace imports and
          APIs.
        </p>
        <Link className="text-link" to="/settings">
          <ArrowLeft size={16} /> Back to Settings
        </Link>
      </section>
    </>
  );
}
