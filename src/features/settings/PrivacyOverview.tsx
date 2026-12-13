import { useEffect, useState } from "react";
import { Link } from "react-router";
import { ShieldCheck } from "lucide-react";
import { webWorkspace } from "../../services/web-workspace";
import { ActivityPrivacy } from "../activity/ActivityControls";
import {
  dateInput,
  dateRange,
  useActivity,
  windowsActivity,
  type Report,
} from "../activity/activity-store";
import { DataError } from "../../components/State";
import { message } from "../../services/storage";

function ActivityPrivacyControls() {
  const { report, revision } = useActivity();
  const [data, setData] = useState<Report | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    const today = dateInput(new Date());
    const range = dateRange(today, today);
    if (range)
      void report({
        ...range,
        application: null,
        category: null,
        kind: null,
      }).then(
        (result) => {
          if (active) {
            setData(result);
            setError("");
          }
        },
        (error: unknown) => {
          if (active) setError(message(error));
        },
      );
    return () => {
      active = false;
    };
  }, [report, revision]);
  return (
    <>
      {error && <DataError error={error} />}
      <ActivityPrivacy report={data} />
    </>
  );
}

function ActivityPrivacySection() {
  const [open, setOpen] = useState(false);
  return (
    <details
      className="surface form-stack"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>PC Activity controls</summary>
      {open && <ActivityPrivacyControls />}
    </details>
  );
}

export function PrivacyOverview() {
  return (
    <>
      <section id="settings-privacy" className="surface form-stack">
        <h2>
          <ShieldCheck size={20} aria-hidden="true" /> Privacy dashboard
        </h2>
        <p>
          {webWorkspace
            ? "This browser reads and saves records on your shared workspace server."
            : "The Windows app stores records in its app-local folder."}{" "}
          Your desktop and web editions use separate databases.
        </p>
        <dl className="studio-shortcuts privacy-items">
          <div>
            <dt>Tasks, learning, and activity</dt>
            <dd>
              Tasks, courses, skills, habits, reading, plans, focus sessions,
              and meditation history are kept in the edition where you save
              them.
            </dd>
          </div>
          <div>
            <dt>Personal writing</dt>
            <dd>
              Journal entries, saved thoughts, moods, planner reflections, and
              future-self letters are saved in that edition’s SQLite database.
            </dd>
          </div>
          <div>
            <dt>Images and attachments</dt>
            <dd>
              Profile images, backgrounds, certificates, and other attachments
              are app-managed. Dreamscape media uses its own private folder.
            </dd>
          </div>
          <div>
            <dt>PC Activity</dt>
            <dd>
              Optional on Windows. Usage and its preferences stay in a separate
              local database and are excluded from desktop-to-web import.
            </dd>
          </div>
        </dl>
        <p className="muted">
          See Data Protection below for this database’s encryption status. A
          workspace access key opens the whole personal workspace, including
          private writing and images.
        </p>
        <div>
          <Link to="/privacy" className="text-link">
            Read the privacy notes
          </Link>
        </div>
      </section>
      {windowsActivity && <ActivityPrivacySection />}
    </>
  );
}
