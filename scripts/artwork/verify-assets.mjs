import { createHash } from "node:crypto";
import { readFile, readdir, stat } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const failures = [];
const expectedWebIcons = [
  "180x180.png",
  "192x192.png",
  "32x32.png",
  "512x512.png",
  "tada-180.png",
  "tada-192.png",
  "tada-32.png",
  "tada-512.png",
  "tada-maskable-192.png",
  "tada-maskable-512.png",
];
const expectedBranding = [
  "tada-app-icon.svg",
  "tada-maskable-icon.svg",
  "tada-monochrome.svg",
  "tada-small.svg",
  "tada-wordmark-light.svg",
  "tada-wordmark.svg",
];
const expect = (condition, message) => {
  if (!condition) failures.push(message);
};

async function walk(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const fullPath = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...(await walk(fullPath)));
    else if (entry.isFile()) files.push(fullPath);
  }
  return files;
}

function pngInfo(bytes, label) {
  expect(
    bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
    `${label}: invalid PNG signature`,
  );
  if (bytes.length < 33) {
    failures.push(`${label}: truncated PNG`);
    return { width: 0, height: 0 };
  }
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  let offset = 8;
  while (offset + 12 <= bytes.length) {
    const length = bytes.readUInt32BE(offset);
    const type = bytes.toString("ascii", offset + 4, offset + 8);
    expect(
      offset + 12 + length <= bytes.length,
      `${label}: invalid PNG chunk bounds`,
    );
    expect(
      !["tEXt", "zTXt", "iTXt", "eXIf"].includes(type),
      `${label}: metadata chunk ${type} is not allowed`,
    );
    offset += 12 + length;
    if (type === "IEND") break;
  }
  expect(offset === bytes.length, `${label}: malformed trailing PNG data`);
  return { width, height };
}

async function main() {
  const component = await readFile(
    join(root, "src/components/Sticker.tsx"),
    "utf8",
  );
  const collectionBlock = component.match(
    /export const stickerCollections = \{([\s\S]*?)\n\} as const;/,
  )?.[1];
  expect(
    Boolean(collectionBlock),
    "could not parse stable sticker identifiers from Sticker.tsx",
  );
  const names = [...(collectionBlock ?? "").matchAll(/"([a-z0-9-]+)"/g)].map(
    (match) => match[1],
  );
  const stickerDirectory = join(root, "src/assets/stickers");
  const stickerFiles = (await readdir(stickerDirectory))
    .filter((name) => name.endsWith(".svg"))
    .sort();
  expect(
    names.length === 43,
    `expected 43 sticker identifiers, found ${names.length}`,
  );
  expect(
    stickerFiles.length === names.length,
    `sticker SVG count ${stickerFiles.length} does not match identifiers ${names.length}`,
  );
  expect(
    JSON.stringify(stickerFiles) ===
      JSON.stringify(names.map((name) => `${name}.svg`).sort()),
    "sticker filenames no longer match stable identifiers",
  );

  for (const name of names) {
    const file = join(stickerDirectory, `${name}.svg`);
    const svg = await readFile(file, "utf8");
    const label = `src/assets/stickers/${name}.svg`;
    expect(Buffer.byteLength(svg) < 2048, `${label}: SVG exceeds 2048 bytes`);
    expect(/^<svg\b[\s\S]*<\/svg>\s*$/.test(svg), `${label}: invalid SVG root`);
    const tags = [...svg.matchAll(/<\/?([a-zA-Z][a-zA-Z0-9:-]*)\b/g)].map(
      (match) => match[1].toLowerCase(),
    );
    expect(
      tags.every((tag) =>
        ["svg", "path", "circle", "ellipse", "rect"].includes(tag),
      ),
      `${label}: unexpected SVG element`,
    );
    expect(
      !/(?:\bon\w+|\bhref|\bstyle)\s*=/i.test(svg),
      `${label}: active or external reference attribute`,
    );
  }

  const assetFiles = await walk(join(root, "src/assets"));
  expect(
    assetFiles.length === 53,
    `expected 53 replacement src/assets files, found ${assetFiles.length}`,
  );
  const brandingFiles = (
    await readdir(join(root, "src/assets/branding"))
  ).sort();
  expect(
    JSON.stringify(brandingFiles) ===
      JSON.stringify([...expectedBranding].sort()),
    "branding SVG inventory differs from expected filenames",
  );
  expect(
    await stat(join(root, "public/brand/tada-mark.svg")).then((info) =>
      info.isFile(),
    ),
    "public brand mark is missing",
  );

  const webFiles = (await readdir(join(root, "web/icons"))).sort();
  expect(
    JSON.stringify(webFiles) === JSON.stringify([...expectedWebIcons].sort()),
    "PWA icon inventory differs from expected filenames",
  );
  for (const name of webFiles) {
    const info = pngInfo(
      await readFile(join(root, "web/icons", name)),
      `web/icons/${name}`,
    );
    const expectedSize =
      name.match(/(\d+)x\d+/)?.[1] ?? name.match(/-(\d+)\.png$/)?.[1];
    if (expectedSize)
      expect(
        info.width === Number(expectedSize) &&
          info.height === Number(expectedSize),
        `web/icons/${name}: expected ${expectedSize}x${expectedSize}, received ${info.width}x${info.height}`,
      );
  }

  const tauriDirectory = join(root, "src-tauri/icons");
  const tauriFiles = await walk(tauriDirectory);
  expect(
    tauriFiles.length === 62,
    `expected 62 Tauri platform icon resources, found ${tauriFiles.length}`,
  );
  for (const relative of [
    "32x32.png",
    "128x128.png",
    "128x128@2x.png",
    "icon.ico",
    "icon.icns",
    "Square30x30Logo.png",
    "Square44x44Logo.png",
    "StoreLogo.png",
    "android/mipmap-anydpi-v26/ic_launcher.xml",
    "android/mipmap-mdpi/ic_launcher_foreground.png",
    "android/mipmap-mdpi/ic_launcher_monochrome.png",
    "android/values/ic_launcher_background.xml",
    "ios/AppIcon-20x20@1x.png",
    "ios/AppIcon-512@2x.png",
  ]) {
    expect(
      tauriFiles.some((file) => file === join(tauriDirectory, relative)),
      `missing Tauri icon resource ${relative}`,
    );
  }
  for (const file of tauriFiles.filter((file) => file.endsWith(".png"))) {
    pngInfo(
      await readFile(file),
      file.slice(root.length + 1).replaceAll("\\", "/"),
    );
  }
  const androidBackground = await readFile(
    join(tauriDirectory, "android/values/ic_launcher_background.xml"),
    "utf8",
  );
  expect(
    /<color name="ic_launcher_background">#29213d<\/color>/i.test(
      androidBackground,
    ),
    "Android launcher color resource must match the generated adaptive icon background",
  );
  const ico = await readFile(join(tauriDirectory, "icon.ico"));
  expect(
    ico.length >= 22 &&
      ico.readUInt16LE(0) === 0 &&
      ico.readUInt16LE(2) === 1 &&
      ico.readUInt16LE(4) > 0,
    "icon.ico header or image directory is invalid",
  );
  const icns = await readFile(join(tauriDirectory, "icon.icns"));
  expect(
    icns.subarray(0, 4).toString("ascii") === "icns" &&
      icns.readUInt32BE(4) === icns.length,
    "icon.icns header or declared length is invalid",
  );

  const sourceRefs = [
    ["src/assets/tada-emblem.svg", "src/assets/tada-emblem.svg"],
    ["web/icons/tada-192.png", "web/icons/tada-192.png"],
    ["public/brand/tada-mark.svg", "public/brand/tada-mark.svg"],
    ["src-tauri/icons/32x32.png", "src-tauri/icons/32x32.png"],
    ["src-tauri/icons/icon.ico", "src-tauri/icons/icon.ico"],
    ["src-tauri/icons/icon.icns", "src-tauri/icons/icon.icns"],
  ];
  for (const [reference, relative] of sourceRefs) {
    expect(
      await stat(join(root, relative)).then((info) => info.isFile()),
      `${reference}: referenced asset is missing`,
    );
  }

  const provenance = await readFile(
    join(root, "docs/ASSET_PROVENANCE.md"),
    "utf8",
  );
  const records = new Map();
  for (const line of provenance.split(/\r?\n/)) {
    const match = line.match(/^\| `([^`]+)` \|.*\| `([0-9A-F]{64})` \|/);
    if (match) records.set(match[1], match[2]);
  }
  const generated = [
    ...assetFiles,
    ...(await walk(join(root, "public/brand"))),
    ...(await walk(join(root, "web/icons"))),
    ...tauriFiles,
  ];
  expect(
    records.size === generated.length,
    `provenance has ${records.size} records for ${generated.length} generated resources`,
  );
  for (const file of generated) {
    const relative = file.slice(root.length + 1).replaceAll("\\", "/");
    const actual = createHash("sha256")
      .update(await readFile(file))
      .digest("hex")
      .toUpperCase();
    expect(
      records.get(relative) === actual,
      `provenance SHA-256 mismatch: ${relative}`,
    );
  }

  if (failures.length) {
    process.stderr.write(
      `${failures.length} asset checks failed:\n${failures.map((failure) => `- ${failure}`).join("\n")}\n`,
    );
    process.exitCode = 1;
    return;
  }
  process.stdout.write(
    `Asset checks passed: ${names.length} stable stickers, ${assetFiles.length} source SVGs, ${webFiles.length} PWA icons, ${tauriFiles.length} native/MSIX resources, ${generated.length} provenance hashes.\n`,
  );
}

main().catch((error) => {
  process.stderr.write(`${error.stack || error}\n`);
  process.exitCode = 1;
});
