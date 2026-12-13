import type { ReactNode } from "react";

function inline(text: string): ReactNode[] {
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  return text
    .split(pattern)
    .filter(Boolean)
    .map((part, index) => {
      if (part.startsWith("**") && part.endsWith("**"))
        return <strong key={index}>{part.slice(2, -2)}</strong>;
      if (part.startsWith("`") && part.endsWith("`"))
        return <code key={index}>{part.slice(1, -1)}</code>;
      return <span key={index}>{part}</span>;
    });
}

export function Markdown({ content }: { content: string }) {
  const lines = content.replace(/\r/g, "").split("\n");
  const blocks: { type: "text" | "code"; lines: string[] }[] = [];
  for (let index = 0; index < lines.length;) {
    if (!lines[index].trim()) {
      index++;
      continue;
    }
    if (/^\s*```/.test(lines[index])) {
      index++;
      const code: string[] = [];
      while (index < lines.length && !/^\s*```\s*$/.test(lines[index])) {
        code.push(lines[index]);
        index++;
      }
      if (index < lines.length) index++;
      blocks.push({ type: "code", lines: code });
      continue;
    }
    const paragraph: string[] = [];
    while (index < lines.length && lines[index].trim()) {
      if (/^\s*```/.test(lines[index])) break;
      paragraph.push(lines[index]);
      index++;
    }
    if (paragraph.length) blocks.push({ type: "text", lines: paragraph });
  }
  return (
    <div className="starmind-markdown">
      {blocks.map((block, index) => {
        if (block.type === "code")
          return (
            <pre className="starmind-code" key={index}>
              <code>{block.lines.join("\n")}</code>
            </pre>
          );
        const textLines = block.lines;
        const heading =
          textLines.length === 1 && /^(#{1,3})\s+/.exec(textLines[0]);
        if (heading) {
          const text = textLines[0].slice(heading[0].length);
          const level = heading[1].length;
          if (level === 1) return <h3 key={index}>{inline(text)}</h3>;
          if (level === 2) return <h4 key={index}>{inline(text)}</h4>;
          return <h5 key={index}>{inline(text)}</h5>;
        }
        if (textLines.every((line) => /^\s*[-*]\s+/.test(line)))
          return (
            <ul key={index}>
              {textLines.map((line, lineIndex) => (
                <li key={lineIndex}>
                  {inline(line.replace(/^\s*[-*]\s+/, ""))}
                </li>
              ))}
            </ul>
          );
        if (textLines.every((line) => /^\s*\d+\.\s+/.test(line)))
          return (
            <ol key={index}>
              {textLines.map((line, lineIndex) => (
                <li key={lineIndex}>
                  {inline(line.replace(/^\s*\d+\.\s+/, ""))}
                </li>
              ))}
            </ol>
          );
        return (
          <p key={index}>
            {textLines.map((line, lineIndex) => (
              <span key={lineIndex}>
                {lineIndex > 0 && <br />}
                {inline(line)}
              </span>
            ))}
          </p>
        );
      })}
    </div>
  );
}
