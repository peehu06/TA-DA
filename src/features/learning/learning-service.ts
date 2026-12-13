import { invoke, isTauri } from "@tauri-apps/api/core";
import { call } from "../../services/storage";
import { webWorkspace } from "../../services/web-workspace";
import { useWorkspaceMode } from "../workspace/workspace-mode";

export const sharedAcademics = () =>
  webWorkspace || useWorkspaceMode.getState().mode === "connected";

function base64(bytes: number[]) {
  let binary = "";
  const chunk = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunk)
    binary += String.fromCharCode(...bytes.slice(offset, offset + chunk));
  return btoa(binary);
}

type Difficulty = "easy" | "moderate" | "hard";
type ExamStatus = "planned" | "preparing" | "ready" | "completed";
type Title = { title: string };
type Roadmap = Title & {
  targetOn: string | null;
  completed: boolean;
  resource: string;
  notes: string;
};
type Session = {
  startedAt: number;
  endedAt: number;
  notes: string;
};

export interface Inputs {
  course: Title & {
    description: string;
    period: string;
    archived: boolean;
    accent: string;
    icon: string;
    emblem: string;
  };
  semester: Title & {
    courseId: string;
    startsOn: string | null;
    endsOn: string | null;
  };
  subject: Title & {
    courseId: string;
    semesterId: string | null;
    color: string;
    icon: string;
    examOn: string | null;
    weeklyMinutes: number;
    difficulty: Difficulty;
    notes: string;
    resource: string;
  };
  unit: Title & { subjectId: string };
  chapter: Title & { unitId: string };
  topic: Title & {
    chapterId: string;
    difficulty: Difficulty;
    notes: string;
    estimatedMinutes: number;
    revisionInterval: number;
    reminderMinute: number | null;
    completed: boolean;
  };
  exam: Title & {
    subjectId: string;
    examOn: string;
    scope: string;
    status: ExamStatus;
  };
  studySession: Session & { subjectId: string | null; topicId: string | null };
  skill: Title & {
    category: string;
    description: string;
    goal: string;
    deadline: string | null;
    weeklyMinutes: number;
    archived: boolean;
  };
  milestone: Roadmap & { skillId: string };
  step: Roadmap & { milestoneId: string };
  practiceSession: Session & { skillId: string | null };
  certificate: Title & {
    skillId: string;
    issuer: string;
    completedOn: string;
    verification: string;
  };
}

export type Entity = keyof Inputs;
export type Saved<K extends Entity> = Inputs[K] & { id: string };
export type LearningRecord = {
  [K in Entity]: { entity: K; input: Inputs[K] };
}[Entity];

export interface PracticeReminder {
  skillId: string;
  reminderId: string;
  localDate: string;
  localMinute: number;
  repeat: "once" | "daily" | "weekly";
  weekdays: number;
}
interface Attachment {
  name: string;
  data: number[];
}

export interface LearningData {
  revision?: string;
  courses: Saved<"course">[];
  semesters: Saved<"semester">[];
  subjects: Saved<"subject">[];
  units: Saved<"unit">[];
  chapters: Saved<"chapter">[];
  topics: Saved<"topic">[];
  exams: Saved<"exam">[];
  studySessions: Saved<"studySession">[];
  skills: Saved<"skill">[];
  milestones: Saved<"milestone">[];
  steps: Saved<"step">[];
  practiceSessions: Saved<"practiceSession">[];
  certificates: Saved<"certificate">[];
  topicSchedules: {
    topicId: string;
    dueOn: string | null;
    reminderId: string | null;
  }[];
  revisions: {
    id: string;
    topicId: string;
    completedAt: number;
    scheduledOn: string | null;
    notes: string;
  }[];
  focusSessions: {
    id: string;
    subjectId: string | null;
    topicId: string | null;
    skillId: string | null;
    durationMinutes: number;
    endedAt: number;
    startedAt: number | null;
  }[];
  practiceReminders: PracticeReminder[];
  attachments: { certificateId: string; name: string }[];
}

export type LearningAction =
  | {
      type: "save";
      id: string | null;
      record: LearningRecord;
      attachment?: Attachment;
      removeAttachment?: boolean;
    }
  | { type: "delete"; entity: Entity; id: string }
  | {
      type: "move";
      entity: "topic" | "milestone";
      id: string;
      direction: "up" | "down";
    }
  | { type: "revise"; id: string; notes: string }
  | ({ type: "practiceReminder"; id: string } & Pick<
      PracticeReminder,
      "localDate" | "localMinute" | "repeat" | "weekdays"
    >)
  | { type: "clearPracticeReminder"; id: string };

export const learningStorage = {
  read: () =>
    call<LearningData>(sharedAcademics() ? "academic_data" : "learning_data"),
  update: async (
    action: LearningAction,
    expectedRevision?: string,
    requestId?: string,
    signal?: AbortSignal,
  ) => {
    if (sharedAcademics() && action.type === "save" && action.attachment) {
      if (!expectedRevision || !requestId)
        throw "Refresh academic records before uploading this attachment.";
      const file = action.attachment;
      const stableAction = { ...action, id: action.id ?? requestId };
      const recordAction = { ...stableAction };
      delete recordAction.attachment;
      const cancel = () => {
        if (!webWorkspace && isTauri())
          void invoke<boolean>("workspace_cancel_request", { requestId });
      };
      signal?.addEventListener("abort", cancel, { once: true });
      try {
        return await call<LearningData>(
          "connected_learning_attachment_upload",
          {
            action: recordAction,
            name: file.name,
            payload: base64(file.data),
            expectedRevision,
            requestId,
          },
          signal,
        );
      } finally {
        signal?.removeEventListener("abort", cancel);
      }
    }
    return sharedAcademics()
      ? call<LearningData>(
          "academic_update",
          {
            action,
            expectedRevision,
            requestId,
          },
          signal,
        )
      : call<LearningData>("update_learning", { action });
  },
  async attachment(id: string) {
    if (sharedAcademics()) {
      const encoded = await call<{ name: string; payload: string }>(
        "connected_learning_attachment",
        { id },
      );
      return {
        name: encoded.name,
        data: [
          ...Uint8Array.from(atob(encoded.payload), (value) =>
            value.charCodeAt(0),
          ),
        ],
      };
    }
    return call<Attachment>("learning_attachment", { id });
  },
};
