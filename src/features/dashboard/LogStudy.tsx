import { useState } from "react";
import { Link } from "react-router";
import { Dialog } from "../../components/ui/dialog";
import { LearningEditor, recordEditor } from "../learning/LearningEditor";
import { useLearning } from "../learning/learning-store";

export function LogStudy({ close }: { close: () => void }) {
  const data = useLearning((state) => state.data);
  const [subject, setSubject] = useState("");
  if (subject && data)
    return (
      <LearningEditor
        editor={recordEditor("studySession", { subjectId: subject })}
        data={data}
        close={close}
      />
    );
  const choices = data?.subjects.filter(({ courseId }) =>
    data.courses.some(({ id, archived }) => id === courseId && !archived),
  );
  return (
    <Dialog
      title="Log study"
      description="Choose a subject for your study session."
      busy={false}
      onClose={close}
    >
      {choices?.length ? (
        <ul className="universe-study-list">
          {choices.map(({ id, title }) => (
            <li key={id}>
              <button
                type="button"
                className="button secondary"
                onClick={() => setSubject(id)}
              >
                {title}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <Link className="button secondary" to="/study">
          Open Study Galaxy
        </Link>
      )}
    </Dialog>
  );
}
