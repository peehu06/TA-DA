import { useRef } from "react";
import { Sparkles } from "lucide-react";
import { useLittleGenieIntent } from "./GenieIntent";
import type { GenieShortcut } from "./genie-prompts";
import "../../styles/genie-shortcuts.css";

export function GenieShortcutMenu({
  area,
  shortcuts,
}: {
  area: string;
  shortcuts: readonly GenieShortcut[];
}) {
  const { available, prepare } = useLittleGenieIntent();
  const detailsRef = useRef<HTMLDetailsElement>(null);
  if (!available || !shortcuts.length) return null;

  return (
    <details
      ref={detailsRef}
      className="genie-shortcuts"
      aria-label={`Little Genie suggestions for ${area}`}
    >
      <summary className="button secondary genie-shortcuts-trigger">
        <Sparkles size={16} aria-hidden="true" /> Ask Little Genie
      </summary>
      <div className="genie-shortcuts-popover">
        <p>
          Choose a starting point to open a fresh Little Genie chat with an
          editable draft. Nothing is sent until you send it.
        </p>
        <div className="genie-shortcuts-list">
          {shortcuts.map((shortcut) => (
            <button
              className="genie-shortcut-option"
              type="button"
              key={shortcut.label}
              onClick={() => {
                const prepared = prepare({ prompt: shortcut.prompt });
                if (prepared && detailsRef.current)
                  detailsRef.current.open = false;
              }}
            >
              {shortcut.label}
            </button>
          ))}
        </div>
      </div>
    </details>
  );
}
