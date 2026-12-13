import { useWorkspaceMode } from "../features/workspace/workspace-mode";
import { webWorkspace } from "../services/web-workspace";
import { useContext, useState } from "react";
import { Award, Bell, Download, Star, Timer } from "lucide-react";
import { Link, useSearchParams } from "react-router";
import { EmptyState } from "../components/State";
import { GenieShortcutMenu } from "../features/starmind/GenieShortcutMenu";
import { geniePrompts } from "../features/starmind/genie-prompts";
import {
  ActivityChart,
  AddRecord,
  CompletionToggle,
  History,
  LearningLayout,
  OpenEditor,
  Panel,
  PracticeTarget,
  Progress,
  RecordButtons,
  Resource,
} from "../features/learning/LearningLayout";
import {
  activityWeek,
  countdown,
  dateLabel,
  duration,
  hours,
  practiceActivity,
  type ActivitySession,
} from "../features/learning/learning-selectors";
import type {
  LearningData,
  Saved,
} from "../features/learning/learning-service";
import { useLearning } from "../features/learning/learning-store";

function SkyMap({
  data,
  active,
  select,
  today,
}: {
  data: LearningData;
  active?: string;
  select: (skill: string, milestone?: string) => void;
  today: Date;
}) {
  const sessions = practiceActivity(data);
  return (
    <Panel title="Learning map">
      {!data.skills.length && (
        <EmptyState art="constellation" title="Your sky is waiting">
          Add a skill and its first milestone to start your constellation.
        </EmptyState>
      )}
      <div className="learning-sky">
        {data.skills.map((skill) => {
          const stars = data.milestones.filter(
            (item) => item.skillId === skill.id,
          );
          return (
            <div
              className={`learning-star-group ${active === skill.id ? "selected" : ""}`}
              key={skill.id}
            >
              <button
                className="button secondary learning-skill-button"
                aria-pressed={active === skill.id}
                onClick={() => select(skill.id)}
              >
                <Star size={17} aria-hidden="true" />
                {skill.title}
                {skill.archived ? " · Archived" : ""}
              </button>
              <div className="learning-skill-summary">
                {skill.category && (
                  <span className="learning-tag">{skill.category}</span>
                )}
                {skill.description && <p>{skill.description}</p>}
                {skill.goal && (
                  <p className="learning-goal-preview">
                    <strong>Personal target:</strong> {skill.goal}
                  </p>
                )}
                <Progress
                  items={stars}
                  label={skill.title + " milestones completed"}
                />
                <p className="muted">
                  {duration(
                    activityWeek(
                      sessions.filter((row) => row.targetId === skill.id),
                      today,
                    ).minutes,
                  )}{" "}
                  practiced in the last 7 days
                  {skill.weeklyMinutes > 0 &&
                    " · " + duration(skill.weeklyMinutes) + " weekly target"}
                </p>
              </div>
              {stars.length ? (
                <ul aria-label={`${skill.title} milestones`}>
                  {stars.map((milestone) => (
                    <li key={milestone.id}>
                      <button
                        className={`learning-star ${milestone.completed ? "is-lit" : ""}`}
                        title={`${milestone.title} · ${milestone.completed ? "Completed" : "In progress"}`}
                        aria-label={`Show ${milestone.title}, ${milestone.completed ? "completed" : "in progress"}`}
                        onClick={() => select(skill.id, milestone.id)}
                      >
                        <svg
                          viewBox="0 0 28 28"
                          width="28"
                          height="28"
                          aria-hidden="true"
                        >
                          <path d="M14 2c1.5 7.4 4.6 10.5 12 12-7.4 1.5-10.5 4.6-12 12-1.5-7.4-4.6-10.5-12-12 7.4-1.5 10.5-4.6 12-12Z" />
                        </svg>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted">No milestones yet</p>
              )}
            </div>
          );
        })}
      </div>
    </Panel>
  );
}

function SkillList({
  data,
  active,
  select,
}: {
  data: LearningData;
  active?: string;
  select: (skill: string, milestone?: string) => void;
}) {
  return (
    <Panel title="Skills and milestones">
      {!data.skills.length && (
        <EmptyState art="constellation" title="Your sky is waiting">
          Add a skill and its first milestone to start your constellation.
        </EmptyState>
      )}
      <ul className="learning-skill-list" aria-label="Skills and milestones">
        {data.skills.map((skill) => {
          const milestones = data.milestones.filter(
            (item) => item.skillId === skill.id,
          );
          return (
            <li key={skill.id}>
              <button
                className="button secondary learning-skill-list-button"
                aria-pressed={active === skill.id}
                onClick={() => select(skill.id)}
              >
                <Star size={16} aria-hidden="true" />
                <span>
                  {skill.title}
                  {skill.archived ? " · Archived" : ""}
                </span>
                <small>
                  {milestones.filter((item) => item.completed).length} of{" "}
                  {milestones.length} milestones
                </small>
              </button>
              {milestones.length > 0 && (
                <ul aria-label={`${skill.title} milestones`}>
                  {milestones.map((milestone) => (
                    <li key={milestone.id}>
                      <button
                        type="button"
                        className="text-link learning-list-milestone"
                        onClick={() => select(skill.id, milestone.id)}
                      >
                        <Star
                          size={14}
                          aria-hidden="true"
                          className={milestone.completed ? "lit-icon" : ""}
                        />
                        <span>{milestone.title}</span>
                        <small>
                          {milestone.completed ? "Completed" : "In progress"}
                        </small>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

function RoadmapItemText({
  item,
}: {
  item: Saved<"milestone"> | Saved<"step">;
}) {
  return (
    <>
      {item.targetOn && <p>Target {dateLabel(item.targetOn)}</p>}
      {item.notes && <p className="learning-notes">{item.notes}</p>}
      <Resource url={item.resource} />
    </>
  );
}

function Roadmap({
  data,
  skill,
  selected,
}: {
  data: LearningData;
  skill: Saved<"skill">;
  selected?: string;
}) {
  const milestones = data.milestones.filter(
    (item) => item.skillId === skill.id,
  );
  return (
    <Panel
      title="Roadmap"
      action={<AddRecord entity="milestone" values={{ skillId: skill.id }} />}
    >
      {!milestones.length ? (
        <EmptyState title="No milestones yet">
          Add a milestone and break it into smaller learning steps.
        </EmptyState>
      ) : (
        <Progress
          items={milestones}
          label={`${skill.title} roadmap progress`}
        />
      )}
      <ol className="learning-list">
        {milestones.map((milestone, index) => {
          const steps = data.steps.filter(
            (item) => item.milestoneId === milestone.id,
          );
          return (
            <li
              className={`learning-milestone ${selected === milestone.id ? "selected" : ""}`}
              key={milestone.id}
              id={`milestone-${milestone.id}`}
              tabIndex={-1}
            >
              <div className="learning-heading">
                <h3>
                  <Star
                    size={16}
                    className={milestone.completed ? "lit-icon" : ""}
                    aria-hidden="true"
                  />
                  {milestone.title}
                </h3>
                <RecordButtons
                  entity="milestone"
                  item={milestone}
                  title={milestone.title}
                  order={{
                    entity: "milestone",
                    first: index === 0,
                    last: index === milestones.length - 1,
                  }}
                />
              </div>
              <RoadmapItemText item={milestone} />
              <div className="learning-heading">
                <CompletionToggle entity="milestone" item={milestone} />
                <AddRecord
                  entity="step"
                  values={{ milestoneId: milestone.id }}
                />
              </div>
              {steps.length > 0 && (
                <>
                  <Progress
                    items={steps}
                    label={`${milestone.title} learning steps completed`}
                  />
                  <ul className="learning-list">
                    {steps.map((step) => (
                      <li className="learning-row" key={step.id}>
                        <div>
                          <strong>{step.title}</strong>
                          <RoadmapItemText item={step} />
                        </div>
                        <div className="learning-row-end">
                          <CompletionToggle entity="step" item={step} />
                          <RecordButtons
                            entity="step"
                            item={step}
                            title={step.title}
                          />
                        </div>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </li>
          );
        })}
      </ol>
    </Panel>
  );
}

function Certificates({
  data,
  skill,
}: {
  data: LearningData;
  skill: Saved<"skill">;
}) {
  const certificates = data.certificates.filter(
    (item) => item.skillId === skill.id,
  );
  const { busy, download } = useLearning();
  const connected = useWorkspaceMode(
    (state) => !webWorkspace && state.mode === "connected",
  );
  return (
    <Panel
      title="Certificates and achievements"
      action={<AddRecord entity="certificate" values={{ skillId: skill.id }} />}
    >
      {!certificates.length && (
        <EmptyState title="No achievements recorded">
          Keep certificates, completion dates, and verification links here.
        </EmptyState>
      )}
      <div className="learning-certificate-shelf">
        {certificates.map((item) => {
          const attachment = data.attachments.find(
            (row) => row.certificateId === item.id,
          );
          return (
            <article className="learning-certificate-card" key={item.id}>
              <div className="learning-certificate-seal" aria-hidden="true">
                <Award size={22} />
              </div>
              <div className="learning-certificate-copy">
                <h3>{item.title}</h3>
                <p>{item.issuer || "Personal achievement"}</p>
                <p>{dateLabel(item.completedOn)}</p>
                <p className="learning-tag">Skill · {skill.title}</p>
                <Resource url={item.verification} label="Verification link" />
                {attachment && !connected ? (
                  <button
                    className="text-link learning-attachment"
                    disabled={busy}
                    onClick={() => void download(item.id)}
                  >
                    <Download size={16} /> {attachment.name}
                  </button>
                ) : (
                  <p className="muted">
                    {connected
                      ? "Attachment access is unavailable in Connected Workspace until Stage 10D."
                      : "No file attached"}
                  </p>
                )}
              </div>
              <RecordButtons
                entity="certificate"
                item={item}
                title={item.title}
              />
            </article>
          );
        })}
      </div>
    </Panel>
  );
}

function SkillDetail({
  data,
  today,
  skill,
  selected,
  sessions,
}: {
  data: LearningData;
  today: Date;
  skill: Saved<"skill">;
  selected?: string;
  sessions: ActivitySession[];
}) {
  const open = useContext(OpenEditor);
  const busy = useLearning((state) => state.busy);
  const history = sessions.filter((item) => item.targetId === skill.id);
  const connected = useWorkspaceMode(
    (state) => !webWorkspace && state.mode === "connected",
  );
  const reminder = data.practiceReminders.find(
    (item) => item.skillId === skill.id,
  );
  return (
    <>
      <Panel
        title={skill.title}
        action={
          <RecordButtons entity="skill" item={skill} title={skill.title} />
        }
      >
        <p className="learning-meta">
          {skill.category && <span>{skill.category}</span>}
          {skill.archived && <span>Archived</span>}
          {skill.deadline && (
            <span>
              Deadline {dateLabel(skill.deadline)} ·{" "}
              {countdown(today, skill.deadline)}
            </span>
          )}
        </p>
        {skill.description && (
          <p className="learning-notes">{skill.description}</p>
        )}
        {skill.goal && (
          <div>
            <h3>Learning goal</h3>
            <p className="learning-notes">{skill.goal}</p>
          </div>
        )}
        <PracticeTarget
          actual={activityWeek(history, today).minutes}
          goal={skill.weeklyMinutes}
        />
        {!skill.archived && (
          <div className="learning-actions">
            <AddRecord
              entity="practiceSession"
              values={{ skillId: skill.id }}
              label="Log practice"
            />
            <Link
              className="button secondary learning-small"
              to={"/focus?skillId=" + encodeURIComponent(skill.id)}
            >
              <Timer size={15} /> Focus in Star Garden
            </Link>
            <button
              className="button secondary learning-small"
              disabled={busy || connected}
              title={
                connected
                  ? "Practice reminders are not connected in Stage 10C.1"
                  : undefined
              }
              onClick={() =>
                open({
                  kind: "practiceReminder",
                  id: skill.id,
                  title: skill.title,
                  reminder,
                })
              }
            >
              <Bell size={15} />{" "}
              {reminder ? "Edit practice reminder" : "Set practice reminder"}
            </button>
            {reminder && (
              <Link className="text-link" to="/reminders">
                Reminder Center
              </Link>
            )}
          </div>
        )}
      </Panel>
      <Roadmap data={data} skill={skill} selected={selected} />
      <div className="learning-columns">
        <Panel title="Practice history">
          <History sessions={history} data={data} kind="practice" limit={5} />
        </Panel>
        <Certificates data={data} skill={skill} />
      </div>
    </>
  );
}

function SkillAnalytics({
  data,
  today,
  sessions,
}: {
  data: LearningData;
  today: Date;
  sessions: ActivitySession[];
}) {
  const completed = data.milestones.filter((item) => item.completed).length;
  const minutes = sessions.reduce((sum, row) => sum + row.minutes, 0);
  return (
    <>
      <div className="learning-columns">
        <ActivityChart sessions={sessions} today={today} kind="Practice" />
        <Panel title="Skill roadmap progress">
          <p>
            {completed} of {data.milestones.length} milestones completed ·{" "}
            {hours(minutes)} total practice hours
          </p>
          <p className="muted">
            Practice hours measure time spent learning. Use milestones to track
            what you’ve achieved.
          </p>
          <ul className="learning-list">
            {data.skills.map((skill) => (
              <li key={skill.id}>
                <strong>{skill.title}</strong>
                <Progress
                  label={`${skill.title} roadmap progress`}
                  items={data.milestones.filter(
                    (item) => item.skillId === skill.id,
                  )}
                />
              </li>
            ))}
          </ul>
        </Panel>
      </div>
      <div className="learning-columns">
        <Panel title="Recent practice sessions">
          <History sessions={sessions} data={data} kind="practice" limit={5} />
        </Panel>
        <Panel title="Recent achievements">
          {!data.certificates.length && (
            <p className="muted">
              Add a certificate or achievement from a skill’s roadmap view.
            </p>
          )}
          <ul className="learning-list">
            {data.certificates.slice(0, 5).map((item) => (
              <li className="learning-row" key={item.id}>
                <div>
                  <strong>{item.title}</strong>
                  <p>
                    {item.issuer} · {dateLabel(item.completedOn)}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </>
  );
}

function SkillContent({ data, today }: { data: LearningData; today: Date }) {
  const [view, setView] = useState("Learning map");
  const [params] = useSearchParams();
  const [selection, setSelection] = useState<{
    skill: string;
    milestone?: string;
  }>(() => ({ skill: params.get("skill") ?? "" }));
  const skill =
    data.skills.find((item) => item.id === selection?.skill) ??
    data.skills.find((item) => !item.archived) ??
    data.skills[0];
  const sessions = practiceActivity(data);
  function select(id: string, milestone?: string) {
    setSelection({ skill: id, milestone });
    if (milestone)
      requestAnimationFrame(() =>
        document.getElementById(`milestone-${milestone}`)?.focus(),
      );
  }
  return (
    <>
      <div
        className="learning-picker"
        role="group"
        aria-label="Skill Constellation views"
      >
        {["Learning map", "List view", "Practice & analytics"].map((name) => (
          <button
            className="button secondary"
            aria-pressed={view === name}
            onClick={() => setView(name)}
            key={name}
          >
            {name}
          </button>
        ))}
      </div>
      {view !== "Practice & analytics" ? (
        <>
          {view === "Learning map" ? (
            <SkyMap
              data={data}
              active={skill?.id}
              select={select}
              today={today}
            />
          ) : (
            <SkillList data={data} active={skill?.id} select={select} />
          )}
          {skill && (
            <SkillDetail
              key={skill.id}
              data={data}
              skill={skill}
              today={today}
              selected={selection?.milestone}
              sessions={sessions}
            />
          )}
        </>
      ) : (
        <SkillAnalytics data={data} today={today} sessions={sessions} />
      )}
    </>
  );
}

export function SkillConstellation({ today }: { today: Date }) {
  return (
    <LearningLayout
      title="Skill Constellation"
      subtitle="Plan what to learn, log your practice, and watch your milestones light up."
      kind="skill"
      actions={
        <GenieShortcutMenu
          area="Skill Constellation"
          shortcuts={geniePrompts.skills}
        />
      }
    >
      {(data) => <SkillContent data={data} today={today} />}
    </LearningLayout>
  );
}
