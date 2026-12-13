import { useId, type ReactNode } from "react";
import "../../styles/learning.css";

export function Panel({
  title,
  children,
  action,
  id,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
  id?: string;
}) {
  const heading = useId();
  return (
    <section
      className="surface learning-panel"
      id={id}
      aria-labelledby={heading}
    >
      <div className="learning-heading">
        <h2 id={heading}>{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}
