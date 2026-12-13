import { createHash } from "node:crypto";
import {
  copyFile,
  lstat,
  mkdir,
  readdir,
  readFile,
  writeFile,
} from "node:fs/promises";
import { dirname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const sourceRoot = resolve(scriptDirectory, "../..");
const reviewRoot = resolve(sourceRoot, "..");
const outputArgument = process.argv.find((argument) =>
  argument.startsWith("--destination="),
);
const destinationName = outputArgument?.slice("--destination=".length);
if (
  destinationName &&
  (destinationName.includes("/") || destinationName.includes("\\"))
) {
  throw new Error("Destination must be a single sibling-directory name.");
}
const snapshotRoot = resolve(reviewRoot, destinationName || "final-snapshot");
const skippedDirectories = new Set([
  ".git",
  "node_modules",
  "target",
  "dist",
  "dist-web",
  "coverage",
  "playwright-report",
  "test-results",
]);
const excludedFile =
  /(?:^\.env(?:\..*)?$|\.log$|\.tmp$|\.temp$|\.bak$|\.db(?:-shm|-wal)?$|\.sqlite(?:3)?(?:-shm|-wal)?$|\.tada$|\.enc$|\.(?:pem|p12|pfx|key)$|(?:^|[._-])(?:credentials|secrets?|access[-_]?tokens?)(?:[._-]|$))/i;

async function ensureFreshDestination(path) {
  try {
    await lstat(path);
    throw new Error("Refusing to overwrite an existing review snapshot.");
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
  await mkdir(path, { recursive: false });
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

const files = [];
let excludedCount = 0;

async function copyTree(sourceDirectory, destinationDirectory) {
  await mkdir(destinationDirectory, { recursive: true });
  const entries = await readdir(sourceDirectory, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name, "en"));
  for (const entry of entries) {
    const sourcePath = resolve(sourceDirectory, entry.name);
    const destinationPath = resolve(destinationDirectory, entry.name);
    const stats = await lstat(sourcePath);
    if (stats.isSymbolicLink()) {
      throw new Error("Refusing to package a symbolic link.");
    }
    if (stats.isDirectory()) {
      if (skippedDirectories.has(entry.name)) {
        excludedCount += 1;
        continue;
      }
      await copyTree(sourcePath, destinationPath);
      continue;
    }
    if (!stats.isFile())
      throw new Error("Refusing to package a non-regular file.");
    if (excludedFile.test(entry.name)) {
      excludedCount += 1;
      continue;
    }
    await mkdir(dirname(destinationPath), { recursive: true });
    await copyFile(sourcePath, destinationPath);
    files.push(relative(snapshotRoot, destinationPath).split(sep).join("/"));
  }
}

await ensureFreshDestination(snapshotRoot);
await copyTree(sourceRoot, snapshotRoot);
files.sort((a, b) => a.localeCompare(b, "en"));

const allowlist = `${files.join("\n")}\n`;
await writeFile(resolve(snapshotRoot, "ALLOWLIST.txt"), allowlist, {
  flag: "wx",
});
const sums = [];
for (const path of files) {
  sums.push(`${sha256(await readFile(resolve(snapshotRoot, path)))} *${path}`);
}
sums.push(`${sha256(Buffer.from(allowlist))} *ALLOWLIST.txt`);
const sumsText = `${sums.join("\n")}\n`;
await writeFile(resolve(snapshotRoot, "SHA256SUMS.txt"), sumsText, {
  flag: "wx",
});

const verification = [];
for (const line of sums) {
  const match = /^([a-f0-9]{64}) \*(.+)$/.exec(line);
  if (!match) throw new Error("Generated checksum manifest is malformed.");
  const path = resolve(snapshotRoot, match[2]);
  const actual =
    match[2] === "ALLOWLIST.txt"
      ? sha256(await readFile(path))
      : sha256(await readFile(path));
  if (actual !== match[1])
    throw new Error("Snapshot checksum verification failed.");
  verification.push(match[2]);
}

console.log(
  `Review snapshot ready: ${files.length} source files, ${excludedCount} generated/private entries excluded; ${verification.length} SHA-256 entries verified.`,
);
console.log(`Snapshot: ${snapshotRoot}`);
console.log(`SHA256SUMS.txt: ${sha256(Buffer.from(sumsText))}`);
