import { useState, type CSSProperties, type FormEvent } from "react";
import {
  Coffee,
  Pause,
  Play,
  RotateCcw,
  SkipForward,
  Sparkles,
  Volume2,
  VolumeX,
} from "lucide-react";
import { playFocusChime, unlockFocusAudio } from "./focus-audio";
import type { FocusAction, FocusTimer } from "./focus-service";
import {
  clockLabel,
  intervalMinutes,
  MINUTE_MS,
  useRemainingTime,
} from "./focus-time";
import type { Task } from "../../services/storage";
import { useLearning } from "../learning/learning-store";
import { studyTree } from "../learning/learning-selectors";
import {
  gardenDefaults,
  type FocusDefaults,
  type GardenPreferences,
} from "../settings/studio";
import { GardenScenery } from "../sanctuary/GardenScenery";
import { Sticker } from "../../components/Sticker";
import { connectedDaily } from "../workspace/daily-life";

export function FocusControls({
  timer,
  defaults,
  initialTargetId,
  initialTopicId,
  tasks,
  busy,
  pendingCompletion = false,
  sync,
  garden = gardenDefaults,
  bloom = false,
}: {
  timer: FocusTimer;
  defaults?: FocusDefaults | null;
  initialTargetId?: string | null;
  initialTopicId?: string | null;
  tasks: Task[];
  busy: boolean;
  pendingCompletion?: boolean;
  sync: (action: FocusAction) => Promise<void>;
  garden?: GardenPreferences;
  bloom?: boolean;
}) {
  const customDefaults =
    timer.timerId === null && timer.phase === "focus" ? defaults : null;
  const [focus, setFocus] = useState(
    String(customDefaults?.focus ?? timer.focusMinutes),
  );
  const [rest, setRest] = useState(
    String(customDefaults?.shortBreak ?? timer.breakMinutes),
  );
  const [taskId, setTaskId] = useState(timer.taskId ?? "");
  const [targetId, setTargetId] = useState(
    timer.subjectId ?? timer.skillId ?? initialTargetId ?? "",
  );
  const [topicId, setTopicId] = useState(timer.topicId ?? initialTopicId ?? "");
  const learning = useLearning((state) => state.data);
  const tree = learning && studyTree(learning);
  const subjects = tree?.activeSubjects ?? [];
  const skills = learning?.skills.filter((skill) => !skill.archived) ?? [];
  const subject = subjects.find((row) => row.id === targetId);
  const skill = skills.find((row) => row.id === targetId);
  const topics = subject
    ? (learning?.topics.filter(
        (topic) => tree?.subjectForTopic(topic.chapterId)?.id === subject.id,
      ) ?? [])
    : [];
  const topic = topics.find((item) => item.id === topicId);
  const linkedTitle =
    learning?.topics.find((row) => row.id === timer.topicId)?.title ??
    learning?.subjects.find((row) => row.id === timer.subjectId)?.title ??
    learning?.skills.find((row) => row.id === timer.skillId)?.title;
  const [showCustom, setShowCustom] = useState(
    Boolean(customDefaults) ||
      !(
        [25, 50].includes(timer.focusMinutes) &&
        timer.breakMinutes === timer.focusMinutes / 5
      ),
  );
  const [inputError, setInputError] = useState("");
  const [audioError, setAudioError] = useState(false);
  const selectedTask = tasks.find((task) => task.id === taskId);
  const live = timer.timerId !== null;
  const running = timer.endsAt !== null;
  const onBreak = timer.phase === "break";
  const remaining = useRemainingTime(timer);
  const valid =
    /^[0-9]+$/.test(focus) &&
    /^[0-9]+$/.test(rest) &&
    +focus >= 1 &&
    +focus <= 180 &&
    +rest >= 1 &&
    +rest <= 60;
  const preview = onBreak ? +rest : +focus;
  const visibleTime = live
    ? remaining
    : valid
      ? preview * MINUTE_MS
      : intervalMinutes(timer) * MINUTE_MS;
  const progress = live
    ? (1 - remaining / (intervalMinutes(timer) * MINUTE_MS)) * 100
    : 0;

  function preset(focusMinutes: number, breakMinutes: number) {
    setShowCustom(false);
    setFocus(String(focusMinutes));
    setRest(String(breakMinutes));
    setInputError("");
  }

  function start(event: FormEvent) {
    event.preventDefault();
    if (!valid) {
      setInputError("Enter 1–180 focus minutes and 1–60 break minutes.");
      return;
    }
    setInputError("");
    if (timer.soundEnabled) void unlockFocusAudio();
    void sync({
      type: "start",
      phase: timer.phase,
      focusMinutes: +focus,
      breakMinutes: +rest,
      taskId: selectedTask?.id ?? null,
      ...(!onBreak && subject && { subjectId: subject.id }),
      ...(!onBreak && topic && { topicId: topic.id }),
      ...(!onBreak && skill && { skillId: skill.id }),
    });
  }

  async function toggleSound() {
    setAudioError(false);
    if (!timer.soundEnabled) void unlockFocusAudio();
    await sync({ type: "sound", enabled: !timer.soundEnabled });
  }

  async function previewSound() {
    const ready = await unlockFocusAudio();
    setAudioError(!ready);
    if (ready) playFocusChime();
  }

  return (
    <section
      className="surface focus-panel"
      aria-labelledby="focus-timer-heading"
    >
      <div
        className="focus-face garden-face"
        data-garden-motion={garden.motion}
        data-garden-paused={live && !running}
      >
        <GardenScenery
          scene={garden.scene}
          decorations={garden.decorations}
          motion={garden.motion && running}
        />
        <div className="focus-phase" id="focus-timer-heading">
          {onBreak ? <Coffee size={16} /> : <Sparkles size={16} />}{" "}
          {onBreak ? "Break interval" : "Focus interval"}
        </div>
        <div className="focus-dial">
          <svg viewBox="0 0 200 200" aria-hidden="true">
            <circle className="focus-ring-outer" cx="100" cy="100" r="96" />
            <circle className="focus-ring-track" cx="100" cy="100" r="87" />
            <circle
              className="focus-ring-progress"
              cx="100"
              cy="100"
              r="87"
              pathLength="100"
              strokeDasharray={`${progress} 100`}
              transform="rotate(-90 100 100)"
            />
            <path
              className="focus-dial-star"
              d="M100 0q1 4 5 5-4 1-5 5-1-4-5-5 4-1 5-5Z"
            />
          </svg>
          <span
            className="focus-clock"
            role="timer"
            aria-label={
              onBreak ? "Break time remaining" : "Focus time remaining"
            }
          >
            {clockLabel(visibleTime)}
          </span>
          <span className="focus-clock-state">
            {running ? "In progress" : live ? "Paused" : "Ready to start"}
          </span>
        </div>
        <div
          className="focus-seed"
          data-bloom={bloom || undefined}
          style={
            {
              "--seed-size": bloom
                ? 1
                : onBreak
                  ? 0.38
                  : 0.38 + progress * 0.0062,
            } as CSSProperties
          }
          aria-hidden="true"
        >
          <Sticker
            name={
              garden.flower === "blossom"
                ? "blush-blossom"
                : garden.flower === "daisy"
                  ? "daisy"
                  : "smiling-star"
            }
            size={46}
          />
        </div>
        {live && !onBreak && timer.taskId && (
          <span className="focus-current-task">
            {tasks.find((task) => task.id === timer.taskId)?.title}
          </span>
        )}
        {live && !onBreak && linkedTitle && (
          <span className="focus-current-task">{linkedTitle}</span>
        )}
      </div>
      <form className="form-stack focus-form" noValidate onSubmit={start}>
        {!live && (
          <fieldset className="form-stack" disabled={busy}>
            <legend className="sr-only">Timer settings</legend>
            <div
              className="focus-presets"
              role="group"
              aria-label="Duration presets"
            >
              <button
                className="button secondary"
                type="button"
                aria-pressed={!showCustom && +focus === 25}
                onClick={() => preset(25, 5)}
              >
                25 / 5
              </button>
              <button
                className="button secondary"
                type="button"
                aria-pressed={!showCustom && +focus === 50}
                onClick={() => preset(50, 10)}
              >
                50 / 10
              </button>
              <button
                className="button secondary"
                type="button"
                aria-pressed={showCustom}
                onClick={() => setShowCustom(true)}
              >
                Custom
              </button>
            </div>
            {defaults && (
              <div className="focus-presets">
                <button
                  className="button secondary"
                  type="button"
                  onClick={() => {
                    preset(defaults.focus, defaults.shortBreak);
                    setShowCustom(true);
                  }}
                >
                  My short break
                </button>
                <button
                  className="button secondary"
                  type="button"
                  onClick={() => {
                    preset(defaults.focus, defaults.longBreak);
                    setShowCustom(true);
                  }}
                >
                  My long break
                </button>
              </div>
            )}
            {showCustom && (
              <div className="form-grid">
                <label>
                  Focus minutes
                  <input
                    type="number"
                    min={1}
                    max={180}
                    step={1}
                    value={focus}
                    onChange={(event) => setFocus(event.target.value)}
                  />
                </label>
                <label>
                  Break minutes
                  <input
                    type="number"
                    min={1}
                    max={60}
                    step={1}
                    value={rest}
                    onChange={(event) => setRest(event.target.value)}
                  />
                </label>
              </div>
            )}
            {!onBreak && (
              <label>
                Task{" "}
                <select
                  value={selectedTask?.id ?? ""}
                  onChange={(event) => setTaskId(event.target.value)}
                >
                  <option value="">No task</option>
                  {tasks.map((task) => (
                    <option key={task.id} value={task.id}>
                      {task.title}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {!onBreak && learning && (
              <label>
                Learning target
                <select
                  value={subject?.id ?? skill?.id ?? ""}
                  onChange={(event) => {
                    setTargetId(event.target.value);
                    setTopicId("");
                  }}
                >
                  <option value="">No learning target</option>
                  <optgroup label="Subjects">
                    {subjects.map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.title} ·{" "}
                        {
                          learning.courses.find(
                            (course) => course.id === row.courseId,
                          )?.title
                        }
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Skills">
                    {skills.map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.title}
                      </option>
                    ))}
                  </optgroup>
                </select>
              </label>
            )}
            {!onBreak && subject && topics.length > 0 && (
              <label>
                Topic
                <select
                  value={topic?.id ?? ""}
                  onChange={(event) => setTopicId(event.target.value)}
                >
                  <option value="">Whole subject</option>
                  {topics.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.title} ·{" "}
                      {
                        learning?.chapters.find(
                          (chapter) => chapter.id === row.chapterId,
                        )?.title
                      }
                    </option>
                  ))}
                </select>
              </label>
            )}
            {inputError && (
              <span className="field-error" role="alert">
                {inputError}
              </span>
            )}
          </fieldset>
        )}
        <div className="focus-controls">
          {timer.timerId === null ? (
            <>
              <button
                className="button primary"
                type="submit"
                disabled={busy || (pendingCompletion && !onBreak)}
              >
                <Play size={17} /> {onBreak ? "Start break" : "Start focus"}
              </button>
              {onBreak && (
                <button
                  className="button secondary"
                  type="button"
                  disabled={busy}
                  onClick={() => void sync({ type: "skipBreak" })}
                >
                  <SkipForward size={16} /> Skip break
                </button>
              )}
            </>
          ) : (
            <>
              <button
                className="button primary"
                type="button"
                disabled={busy}
                onClick={() => {
                  if (timer.soundEnabled) void unlockFocusAudio();
                  if (timer.timerId)
                    void sync({
                      type: running ? "pause" : "resume",
                      timerId: timer.timerId,
                    });
                }}
              >
                {running ? <Pause size={17} /> : <Play size={17} />}
                {running ? "Pause" : "Resume"}
              </button>
              <button
                className="button secondary"
                type="button"
                disabled={busy}
                onClick={() => {
                  if (timer.timerId)
                    void sync({ type: "skip", timerId: timer.timerId });
                }}
              >
                <SkipForward size={16} /> Skip
              </button>
              <button
                className="button secondary"
                type="button"
                disabled={busy && !connectedDaily()}
                onClick={() => {
                  if (timer.timerId)
                    void sync({ type: "reset", timerId: timer.timerId });
                }}
              >
                <RotateCcw size={15} /> Reset
              </button>
            </>
          )}
        </div>
      </form>
      <div className="focus-sound">
        <button
          type="button"
          className="button secondary"
          aria-pressed={timer.soundEnabled}
          disabled={busy}
          onClick={() => void toggleSound()}
        >
          {timer.soundEnabled ? <Volume2 size={17} /> : <VolumeX size={17} />}{" "}
          Completion sound
        </button>
        {timer.soundEnabled && (
          <button
            type="button"
            className="text-link"
            onClick={() => void previewSound()}
          >
            Preview sound
          </button>
        )}
        {audioError && (
          <span className="field-error" role="status">
            Audio could not start.
          </span>
        )}
      </div>
    </section>
  );
}
