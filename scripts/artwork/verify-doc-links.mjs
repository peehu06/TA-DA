import { access, readdir, readFile } from "node:fs/promises";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const markdownFiles = [];
const missing = [];
let checked = 0;

async function walk(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (
      entry.name === "node_modules" ||
      entry.name === "target" ||
      entry.name === ".git"
    )
      continue;
    const fullPath = join(directory, entry.name);
    if (entry.isDirectory()) await walk(fullPath);
    else if (entry.isFile() && extname(entry.name).toLowerCase() === ".md")
      markdownFiles.push(fullPath);
  }
}

async function fileExists(target) {
  try {
    await access(target);
    return true;
  } catch {
    return false;
  }
}

function targetsFromMarkdown(text) {
  const targets = [];
  for (const match of text.matchAll(/!?\[[^\]]*\]\(([^)\s]+)(?:\s+[^)]*)?\)/g))
    targets.push(match[1]);
  for (const match of text.matchAll(
    /<(?:a|img)\b[^>]*\b(?:href|src)=["']([^"']+)["'][^>]*>/gi,
  ))
    targets.push(match[1]);
  return targets;
}

async function main() {
  await walk(root);
  for (const markdown of markdownFiles) {
    const content = await readFile(markdown, "utf8");
    for (const rawTarget of targetsFromMarkdown(content)) {
      const target = rawTarget.replace(/^<|>$/g, "").split("#", 1)[0];
      if (
        !target ||
        /^[a-z][a-z0-9+.-]*:/i.test(target) ||
        target.startsWith("//")
      )
        continue;
      checked += 1;
      let decoded;
      try {
        decoded = decodeURIComponent(target);
      } catch {
        missing.push(
          `${markdown.slice(root.length + 1)} -> malformed URL escape`,
        );
        continue;
      }
      const destination = resolve(dirname(markdown), decoded);
      if (
        !destination.startsWith(
          `${root}${process.platform === "win32" ? "\\" : "/"}`,
        ) ||
        !(await fileExists(destination))
      ) {
        missing.push(`${markdown.slice(root.length + 1)} -> ${target}`);
      }
    }
  }
  if (missing.length) {
    process.stderr.write(
      `${missing.length} local Markdown links do not resolve:\n${missing.map((item) => `- ${item}`).join("\n")}\n`,
    );
    process.exitCode = 1;
    return;
  }
  process.stdout.write(
    `Documentation link checks passed: ${checked} local references across ${markdownFiles.length} Markdown files. External links were not network-checked.\n`,
  );
}

main().catch((error) => {
  process.stderr.write(`${error.stack || error}\n`);
  process.exitCode = 1;
});
