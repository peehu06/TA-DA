import { createHash } from "node:crypto";
import {
  access,
  copyFile,
  mkdir,
  readFile,
  readdir,
  writeFile,
} from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const root = resolve(scriptDir, "../..");
const temp = join(root, "target", "stage11d-artwork-build");
const tauriCli = join(root, "node_modules", "@tauri-apps", "cli", "tauri.js");
const palette = {
  ink: "#51406f",
  purple: "#9b7bd0",
  lilac: "#c6a9ed",
  pink: "#edaec7",
  gold: "#f0c56f",
  cream: "#fff2df",
  mint: "#9bcdb5",
  sky: "#9dbce3",
  dark: "#29213d",
};

const path = (d, fill, stroke = "none", width = 3) =>
  `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
const circle = (x, y, r, fill, stroke = "none", width = 3) =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" stroke="${stroke}" stroke-width="${width}"/>`;
const ellipse = (x, y, rx, ry, fill, stroke = "none", width = 3) =>
  `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${fill}" stroke="${stroke}" stroke-width="${width}"/>`;
const rect = (x, y, w, h, rx, fill, stroke = "none", width = 3) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}" stroke="${stroke}" stroke-width="${width}"/>`;
const star = (x, y, r, fill) => {
  const inner = r * 0.46;
  const points = Array.from({ length: 10 }, (_, i) => {
    const radius = i % 2 ? inner : r;
    const angle = -Math.PI / 2 + (Math.PI * i) / 5;
    return `${(x + Math.cos(angle) * radius).toFixed(1)},${(y + Math.sin(angle) * radius).toFixed(1)}`;
  }).join(" ");
  return `<path d="M${points.replaceAll(" ", "L")}Z" fill="${fill}"/>`;
};
const line = (d, stroke, width = 4) => path(d, "none", stroke, width);
const wrapper = (content) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">${content}</svg>\n`;

function flower(petalCount, petalColor, center = palette.gold) {
  const petals = Array.from({ length: petalCount }, (_, i) => {
    const angle = (Math.PI * 2 * i) / petalCount;
    const x = 64 + Math.cos(angle) * 22;
    const y = 52 + Math.sin(angle) * 22;
    return ellipse(
      x.toFixed(1),
      y.toFixed(1),
      12,
      19,
      petalColor,
      palette.cream,
      2,
    );
  }).join("");
  return `${line("M64 69Q63 91 55 111M60 91Q48 80 37 86M60 99Q72 82 88 86", palette.mint, 6)}${petals}${circle(64, 52, 11, center, palette.cream, 2)}`;
}

function cloud(color, detail) {
  return `${path("M27 85C13 85 10 65 24 59C27 42 45 36 57 47C66 26 96 36 96 58C111 61 110 84 94 86Z", color, palette.cream, 3)}${detail}`;
}

function makeMotif(type, colors) {
  const [main, light, accent] = colors;
  switch (type) {
    case "moon":
      return `${path("M78 18A45 45 0 1 0 104 89A36 36 0 0 1 78 18Z", main)}${star(42, 37, 8, accent)}${circle(32, 82, 3, light)}`;
    case "star-face":
      return `${star(64, 62, 42, main)}${circle(51, 58, 3, palette.ink)}${circle(75, 58, 3, palette.ink)}${path("M53 70Q63 81 75 70", "none", palette.ink, 3)}${star(99, 27, 8, accent)}`;
    case "shooting-star":
      return `${path("M17 92Q34 72 55 56", "none", light, 7)}${path("M30 104Q44 83 63 70", "none", main, 5)}${star(78, 45, 31, accent)}${star(81, 45, 15, light)}`;
    case "sparkle":
      return `${path("M43 16Q48 39 72 45Q48 51 43 75Q38 51 14 45Q38 39 43 16Z", main)}${path("M88 55Q92 72 110 77Q92 82 88 101Q84 82 66 77Q84 72 88 55Z", accent)}${circle(21, 94, 4, light)}`;
    case "sleep-cloud":
      return `${cloud(main, `${line("M43 67Q48 73 53 67M73 67Q78 73 83 67M56 79Q63 84 70 79", palette.ink, 2)}${star(91, 32, 7, accent)}`)}`;
    case "rain-cloud":
      return `${cloud(main, `${path("M37 91L31 104M64 93L58 108M88 91L82 104", "none", accent, 5)}${circle(45, 65, 2, palette.ink)}${circle(73, 65, 2, palette.ink)}`)}`;
    case "rose-planet":
      return `${ellipse(64, 66, 40, 13, "none", accent, 6)}${circle(64, 60, 27, main, palette.cream, 3)}${path("M64 35Q54 52 69 59Q81 66 69 84", "none", light, 5)}${circle(53, 55, 3, palette.cream)}`;
    case "ringed-planet":
      return `${ellipse(64, 67, 46, 15, "none", accent, 6)}${circle(64, 61, 29, main, palette.cream, 3)}${path("M49 51Q57 42 68 43M50 68Q60 77 75 70", "none", light, 4)}${star(97, 32, 8, accent)}`;
    case "constellation":
      return `${line("M24 84L43 39L72 63L98 29M43 39L95 96", accent, 2)}${star(24, 84, 8, main)}${star(43, 39, 8, light)}${star(72, 63, 9, main)}${star(98, 29, 8, accent)}${circle(95, 96, 5, light)}`;
    case "sunrise":
      return `${path("M25 76A39 39 0 0 1 103 76Z", accent)}${path("M15 78H113M24 91Q63 82 104 91M34 102Q64 96 94 102", "none", main, 5)}${line("M64 20V31M34 31L40 40M94 31L88 40", accent, 4)}`;
    case "jar":
      return `${rect(36, 32, 56, 75, 13, "#e6d8f5", palette.cream, 3)}${rect(33, 25, 62, 14, 5, accent, palette.cream, 3)}${star(51, 62, 9, main)}${star(75, 79, 7, accent)}${circle(63, 94, 3, light)}`;
    case "twin-stars":
      return `${star(45, 63, 35, main)}${star(83, 43, 22, accent)}${circle(99, 86, 4, light)}`;
    case "sprig":
      return `${line("M61 111Q62 78 52 43M59 83Q43 63 28 67M58 71Q77 53 95 57M54 57Q40 39 27 42", palette.mint, 5)}${ellipse(31, 63, 8, 17, main, palette.cream, 2)}${ellipse(91, 53, 8, 17, light, palette.cream, 2)}${ellipse(29, 39, 7, 14, accent, palette.cream, 2)}${circle(52, 34, 7, palette.purple)}`;
    case "daisy":
      return flower(8, palette.cream, accent);
    case "blossom":
      return flower(6, main, accent);
    case "butterfly":
      return `${path("M62 62C37 22 12 28 24 56C33 74 48 72 62 64C76 72 95 74 104 56C116 28 87 22 62 62Z", main, palette.cream, 3)}${path("M62 66C42 76 39 98 58 91L64 69M65 66C86 76 88 98 69 91", light, palette.cream, 3)}${line("M61 44Q49 23 42 31M66 44Q79 22 86 30", palette.ink, 2)}`;
    case "moth":
      return `${path("M62 60C44 26 20 30 26 60C30 80 49 78 62 66C75 78 96 80 101 60C107 30 81 26 62 60Z", accent, palette.cream, 3)}${ellipse(64, 71, 8, 24, main, palette.cream, 2)}${circle(45, 57, 5, light)}${circle(84, 57, 5, light)}${line("M61 48Q52 31 47 35M67 48Q77 31 82 35", palette.ink, 2)}`;
    case "mushroom":
      return `${path("M25 64Q28 27 64 25Q100 28 103 64Z", main, palette.cream, 3)}${path("M49 64H80L75 103Q64 111 53 103Z", light, palette.cream, 3)}${circle(46, 48, 5, palette.cream)}${circle(73, 39, 4, accent)}${circle(85, 53, 4, palette.cream)}`;
    case "firefly":
      return `${ellipse(64, 71, 20, 27, accent, palette.cream, 3)}${ellipse(45, 57, 12, 8, light, palette.cream, 2)}${ellipse(83, 57, 12, 8, light, palette.cream, 2)}${line("M54 48L47 38M74 48L81 38", palette.ink, 3)}${star(96, 30, 10, accent)}${circle(31, 91, 4, main)}`;
    case "watering-can":
      return `${path("M31 57H83Q93 57 93 67V99H33Z", main, palette.cream, 3)}${path("M42 57Q43 32 61 32Q80 32 81 57", "none", palette.ink, 5)}${path("M82 66L109 50L111 62L93 78", light, palette.cream, 3)}${path("M101 48L108 41M109 54L118 53M102 61L108 68", "none", accent, 3)}${circle(49, 77, 4, palette.cream)}`;
    case "plant-pot":
      return `${path("M38 70H90L82 108H46Z", main, palette.cream, 3)}${line("M64 70V34M64 53Q43 30 36 45Q42 62 64 60M64 49Q82 25 94 40Q88 57 64 59", palette.mint, 6)}${circle(64, 29, 7, accent)}`;
    case "terrarium":
      return `${path("M30 43H98L90 105H38Z", "#dcd1ef", palette.cream, 3)}${rect(26, 35, 77, 10, 4, accent, palette.cream, 2)}${path("M64 89Q64 69 64 56M63 76Q48 61 43 68M65 69Q79 51 87 59", "none", palette.mint, 4)}${path("M47 89Q49 80 58 83Q63 88 59 96H45ZM74 91Q76 80 85 84Q90 89 86 97H72Z", main)}`;
    case "moon-book":
      return `${path("M17 42Q40 31 63 49Q86 31 111 42V101Q84 91 64 107Q40 91 17 101Z", light, palette.cream, 3)}${line("M64 50V100M27 53Q42 50 54 59M73 59Q88 50 102 53", palette.ink, 3)}${path("M91 16A15 15 0 1 0 108 37A12 12 0 0 1 91 16Z", accent)}`;
    case "book":
      return `${path("M15 40Q39 31 63 48Q87 31 112 40V101Q84 92 64 106Q41 92 15 101Z", main, palette.cream, 3)}${line("M64 49V100M25 53Q43 50 54 59M73 59Q87 50 102 53", palette.cream, 3)}${star(97, 23, 8, accent)}`;
    case "notebook":
      return `${rect(33, 17, 70, 94, 9, light, palette.cream, 3)}${path("M48 17V111", "none", main, 4)}${line("M58 43H88M58 59H88M58 75H88M58 91H82", accent, 3)}${circle(40, 34, 2, palette.cream)}${circle(40, 55, 2, palette.cream)}${circle(40, 76, 2, palette.cream)}${circle(40, 97, 2, palette.cream)}`;
    case "pencil":
      return `${path("M34 94L42 112L58 100L98 40L74 24Z", accent, palette.cream, 3)}${path("M74 24L88 13Q94 10 99 16L106 22Q111 27 106 34L98 40Z", main, palette.cream, 3)}${path("M34 94L42 112L49 101Z", light)}${line("M47 82L85 29", palette.cream, 3)}`;
    case "letter":
      return `${rect(22, 33, 84, 63, 8, light, palette.cream, 3)}${path("M24 39L64 71L104 39", "none", main, 4)}${line("M38 82H88", accent, 3)}${star(94, 22, 8, accent)}`;
    case "love-letter":
      return `${rect(22, 33, 84, 63, 8, light, palette.cream, 3)}${path("M24 39L64 71L104 39", "none", main, 4)}${path("M64 58C49 44 37 58 64 79C91 58 79 44 64 58Z", accent)}`;
    case "coffee":
      return `${rect(31, 49, 59, 51, 11, main, palette.cream, 3)}${path("M90 61H98Q113 62 108 78Q105 88 90 86", "none", palette.cream, 5)}${ellipse(60, 49, 29, 8, light, palette.cream, 2)}${line("M48 37Q42 29 49 22M65 36Q59 28 66 21", accent, 3)}${star(88, 29, 7, accent)}`;
    case "tea":
      return `${path("M27 57H91L84 99Q59 108 34 99Z", light, palette.cream, 3)}${ellipse(59, 57, 33, 9, palette.cream, palette.cream, 2)}${path("M91 65H100Q111 66 107 81Q104 89 88 86", "none", main, 5)}${path("M59 54Q49 44 60 37Q69 30 61 22", "none", accent, 4)}${circle(53, 67, 6, main)}`;
    case "lamp":
      return `${path("M40 52L52 23H84L98 52Z", accent, palette.cream, 3)}${path("M49 52Q64 64 89 52L80 61L75 97H59L55 61Z", light, palette.cream, 3)}${line("M49 100H88M62 79H75", palette.ink, 4)}${star(31, 31, 8, main)}`;
    case "telescope":
      return `${path("M27 40L82 25L96 61L42 76Z", main, palette.cream, 3)}${path("M82 25L99 19L111 52L96 61Z", accent, palette.cream, 3)}${line("M56 72L45 105M70 68L79 105M41 105H85", palette.ink, 5)}${circle(31, 43, 5, light)}`;
    case "hourglass":
      return `${path("M34 20H94M34 108H94M41 22Q43 43 63 62Q84 43 87 22M41 106Q43 83 63 64Q84 84 87 106", "none", main, 6)}${path("M52 49H76L64 64Z M52 94Q63 79 76 94Z", accent)}${circle(64, 78, 3, light)}`;
    case "lantern":
      return `${rect(35, 42, 58, 62, 9, main, palette.cream, 3)}${path("M43 43Q44 21 64 21Q84 21 85 43", "none", accent, 5)}${path("M50 85L64 56L78 85Z", light)}${line("M48 96H80", palette.cream, 3)}`;
    case "observatory":
      return `${path("M24 64A40 40 0 0 1 104 64Z", main, palette.cream, 3)}${rect(32, 64, 64, 42, 4, light, palette.cream, 3)}${path("M56 63V41A10 10 0 0 1 76 41V63", accent, palette.cream, 3)}${rect(59, 79, 15, 27, 3, palette.cream)}${star(25, 34, 8, accent)}`;
    case "bow":
      return `${path("M62 61Q23 19 16 45Q10 70 59 69Q12 91 35 105Q56 109 67 68Q102 96 111 70Q120 45 69 56Z", main, palette.cream, 3)}${ellipse(64, 61, 12, 16, accent, palette.cream, 2)}`;
    case "ribbon":
      return `${path("M27 25H101V75H27Z M27 62L12 53V95L45 76 M101 62L117 53V95L84 76", main, palette.cream, 3)}${path("M39 40H89V60H39Z", light)}${star(64, 50, 8, accent)}`;
    case "key":
      return `${circle(42, 49, 24, "none", accent, 7)}${circle(42, 49, 8, "none", main, 4)}${path("M62 64L103 105M80 81L94 67M91 92L104 79", "none", main, 8)}${star(90, 26, 7, accent)}`;
    case "heart":
      return `${path("M64 103C52 92 20 70 20 47C20 21 50 15 64 39C80 15 108 22 108 47C108 70 77 93 64 103Z", main, palette.cream, 3)}${path("M34 46Q39 31 51 39", "none", light, 4)}${star(92, 29, 7, accent)}`;
    case "polaroid":
      return `${rect(26, 13, 76, 101, 5, palette.cream, main, 3)}${rect(34, 22, 60, 60, 2, light)}${path("M38 73L51 53L61 65L73 45L91 73Z", main)}${star(63, 41, 8, accent)}${line("M47 98H81", main, 3)}`;
    case "washi":
      return `${path("M18 38L27 29L101 33L109 41L102 50L109 57L101 67L27 63L19 56L25 47Z", light, palette.cream, 3)}${star(40, 48, 7, main)}${circle(65, 49, 4, accent)}${star(88, 49, 6, main)}`;
    case "garden-tape":
      return `${path("M18 38L27 29L101 33L109 41L102 50L109 57L101 67L27 63L19 56L25 47Z", main, palette.cream, 3)}${circle(40, 48, 5, accent)}${path("M65 42Q57 33 52 42Q54 51 65 55Q76 51 78 42Q73 33 65 42Z", light)}${circle(89, 48, 5, accent)}`;
    default:
      throw new Error(`Unknown motif ${type}`);
  }
}

const stickerList = [
  ["sleepy-moon", "moon", [palette.lilac, palette.cream, palette.gold]],
  ["smiling-star", "star-face", [palette.gold, palette.cream, palette.pink]],
  [
    "shooting-star",
    "shooting-star",
    [palette.lilac, palette.pink, palette.gold],
  ],
  ["sparkles", "sparkle", [palette.gold, palette.cream, palette.pink]],
  [
    "lullaby-cloud",
    "sleep-cloud",
    [palette.lilac, palette.cream, palette.gold],
  ],
  ["rain-cloud", "rain-cloud", [palette.sky, palette.cream, palette.gold]],
  ["rose-planet", "rose-planet", [palette.pink, palette.lilac, palette.gold]],
  [
    "ringed-planet",
    "ringed-planet",
    [palette.lilac, palette.cream, palette.gold],
  ],
  [
    "constellation",
    "constellation",
    [palette.purple, palette.cream, palette.gold],
  ],
  ["morning-sun", "sunrise", [palette.gold, palette.cream, palette.pink]],
  ["starlight-jar", "jar", [palette.lilac, palette.cream, palette.gold]],
  ["twin-stars", "twin-stars", [palette.gold, palette.cream, palette.pink]],
  ["lavender-sprig", "sprig", [palette.lilac, palette.mint, palette.gold]],
  ["daisy", "daisy", [palette.cream, palette.cream, palette.gold]],
  ["blush-blossom", "blossom", [palette.pink, palette.cream, palette.gold]],
  ["lilac-butterfly", "butterfly", [palette.lilac, palette.pink, palette.gold]],
  ["gold-moth", "moth", [palette.gold, palette.cream, palette.pink]],
  ["rose-mushroom", "mushroom", [palette.pink, palette.cream, palette.gold]],
  ["lilac-mushroom", "mushroom", [palette.lilac, palette.cream, palette.mint]],
  ["firefly", "firefly", [palette.lilac, palette.cream, palette.gold]],
  [
    "watering-can",
    "watering-can",
    [palette.lilac, palette.cream, palette.mint],
  ],
  ["potted-plant", "plant-pot", [palette.pink, palette.mint, palette.gold]],
  ["moon-terrarium", "terrarium", [palette.mint, palette.cream, palette.gold]],
  ["moon-book", "moon-book", [palette.lilac, palette.cream, palette.gold]],
  ["open-book", "book", [palette.purple, palette.cream, palette.gold]],
  ["ruled-notebook", "notebook", [palette.pink, palette.cream, palette.lilac]],
  ["gold-pencil", "pencil", [palette.gold, palette.cream, palette.pink]],
  ["letter", "letter", [palette.lilac, palette.cream, palette.gold]],
  ["love-letter", "love-letter", [palette.pink, palette.cream, palette.gold]],
  ["coffee-cup", "coffee", [palette.purple, palette.cream, palette.gold]],
  ["tea-cup", "tea", [palette.pink, palette.cream, palette.gold]],
  ["reading-lamp", "lamp", [palette.gold, palette.cream, palette.lilac]],
  ["telescope", "telescope", [palette.purple, palette.cream, palette.gold]],
  ["hourglass", "hourglass", [palette.lilac, palette.cream, palette.gold]],
  ["lantern", "lantern", [palette.purple, palette.cream, palette.gold]],
  ["observatory", "observatory", [palette.lilac, palette.cream, palette.gold]],
  ["pink-bow", "bow", [palette.pink, palette.cream, palette.gold]],
  ["award-ribbon", "ribbon", [palette.purple, palette.cream, palette.gold]],
  ["moon-key", "key", [palette.gold, palette.cream, palette.lilac]],
  ["heart", "heart", [palette.pink, palette.cream, palette.gold]],
  ["polaroid", "polaroid", [palette.pink, palette.cream, palette.gold]],
  ["washi-tape", "washi", [palette.lilac, palette.cream, palette.gold]],
  ["garden-tape", "garden-tape", [palette.mint, palette.cream, palette.gold]],
];

function crescent(fill = palette.gold) {
  return `<path fill="${fill}" d="M64 12A51 51 0 1 0 112 91A41 41 0 0 1 64 12Z"/>`;
}
function sparkle(x, y, r, fill) {
  return `<path fill="${fill}" d="M${x} ${y - r}Q${x + r * 0.16} ${y - r * 0.16} ${x + r} ${y}Q${x + r * 0.16} ${y + r * 0.16} ${x} ${y + r}Q${x - r * 0.16} ${y + r * 0.16} ${x - r} ${y}Q${x - r * 0.16} ${y - r * 0.16} ${x} ${y - r}Z"/>`;
}

function wordmark(lightMode = false) {
  const foreground = lightMode ? "#fff5e8" : "#51406f";
  const accent = lightMode ? "#f0c56f" : "#c9954e";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="520" height="128" viewBox="0 0 520 128"><g transform="translate(8 8) scale(0.86)">${crescent(accent)}${sparkle(93, 24, 7, foreground)}${sparkle(110, 70, 5, accent)}</g><text x="116" y="83" font-family="Fraunces, Georgia, serif" font-size="66" font-weight="600" letter-spacing="-3" fill="${foreground}">TA–DA</text><circle cx="420" cy="45" r="4" fill="${accent}"/></svg>\n`;
}

function branding(name) {
  const logo = `${crescent(palette.gold)}${sparkle(91, 24, 7, palette.cream)}${sparkle(111, 72, 5, palette.pink)}${circle(29, 96, 3, palette.cream)}`;
  if (name === "tada-app-icon.svg") {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 128 128"><defs><linearGradient id="sky" x1="0" x2="1" y1="0" y2="1"><stop stop-color="#493961"/><stop offset="1" stop-color="#211b35"/></linearGradient></defs>${rect(0, 0, 128, 128, 28, "url(#sky)")}${circle(99, 24, 11, "#695582")}${crescent()}${sparkle(96, 26, 7, palette.cream)}${sparkle(113, 76, 4, palette.pink)}${circle(25, 96, 3, palette.cream)}</svg>\n`;
  }
  if (name === "tada-maskable-icon.svg") {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 128 128"><defs><linearGradient id="sky" x1="0" x2="1" y1="0" y2="1"><stop stop-color="#493961"/><stop offset="1" stop-color="#211b35"/></linearGradient></defs>${rect(0, 0, 128, 128, 0, "url(#sky)")}<g transform="translate(8 8) scale(0.85)">${logo}</g></svg>\n`;
  }
  if (name === "tada-monochrome.svg") {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">${crescent("#ffffff")}${sparkle(95, 25, 7, "#ffffff")}${sparkle(111, 74, 4, "#ffffff")}</svg>\n`;
  }
  if (name === "tada-small.svg") {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">${crescent(palette.lilac)}${sparkle(95, 25, 7, palette.gold)}${circle(111, 75, 4, palette.pink)}</svg>\n`;
  }
  if (name === "tada-wordmark-light.svg") return wordmark(true);
  if (name === "tada-wordmark.svg") return wordmark(false);
  throw new Error(`Unknown branding file ${name}`);
}

async function writeText(file, contents) {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, contents, { encoding: "utf8", flag: "wx" });
}

async function ensureNotExists(file) {
  try {
    await access(file);
    throw new Error(`Refusing to replace an existing candidate file: ${file}`);
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
}

async function writeArtwork() {
  for (const [name, motif, colors] of stickerList) {
    await writeText(
      join(root, "src/assets/stickers", `${name}.svg`),
      wrapper(makeMotif(motif, colors)),
    );
  }

  const emblem = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">${crescent(palette.lilac)}${sparkle(95, 26, 8, palette.gold)}${sparkle(111, 73, 5, palette.pink)}${circle(28, 96, 3, palette.cream)}</svg>\n`;
  await writeText(join(root, "src/assets/tada-emblem.svg"), emblem);
  await writeText(join(root, "public/brand/tada-mark.svg"), emblem);

  for (const name of [
    "tada-app-icon.svg",
    "tada-maskable-icon.svg",
    "tada-monochrome.svg",
    "tada-small.svg",
    "tada-wordmark-light.svg",
    "tada-wordmark.svg",
  ]) {
    await writeText(join(root, "src/assets/branding", name), branding(name));
  }

  // These three unused Vite starter-template files are retained only as neutral,
  // locally authored tool illustrations. They are not official third-party marks.
  await writeText(
    join(root, "src/assets/tauri.svg"),
    wrapper(
      `${rect(20, 26, 88, 72, 10, palette.lilac, palette.cream, 3)}${rect(20, 26, 88, 17, 10, palette.purple)}${circle(33, 34, 3, palette.cream)}${circle(43, 34, 3, palette.gold)}${rect(39, 54, 50, 33, 5, palette.cream)}${line("M49 70L59 78L76 61", palette.pink, 4)}`,
    ),
  );
  await writeText(
    join(root, "src/assets/typescript.svg"),
    wrapper(
      `${rect(20, 20, 88, 88, 16, palette.purple, palette.cream, 3)}${path("M35 48H75M55 48V89M88 60Q74 51 73 65Q72 72 87 76Q101 80 95 90Q89 98 74 90", "none", palette.cream, 7)}`,
    ),
  );
  await writeText(
    join(root, "src/assets/vite.svg"),
    wrapper(
      `${path("M64 12L104 38L77 109L43 72L25 41Z", palette.gold, palette.cream, 3)}${path("M71 29L49 65L67 63L57 91L84 54L65 56Z", palette.pink)}`,
    ),
  );

  const manifest = {
    default: "../../src/assets/branding/tada-app-icon.svg",
    bg_color: "#29213d",
    android_bg: "../../src/assets/branding/tada-app-icon.svg",
    android_fg: "../../src/assets/branding/tada-small.svg",
    android_fg_scale: 78,
    android_monochrome: "../../src/assets/branding/tada-monochrome.svg",
  };
  await writeText(
    join(scriptDir, "tauri-icons.json"),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );
}

function runTauriIcon(args) {
  const result = spawnSync(process.execPath, [tauriCli, "icon", ...args], {
    cwd: root,
    encoding: "utf8",
    windowsHide: true,
  });
  if (result.status !== 0) {
    throw new Error(
      `Tauri icon generation failed: ${result.stderr || result.stdout || result.error}`,
    );
  }
  process.stdout.write(result.stdout);
}

async function generateIcons() {
  await mkdir(temp, { recursive: true });
  runTauriIcon([
    "scripts/artwork/tauri-icons.json",
    "--output",
    "src-tauri/icons",
  ]);

  // Keep Android's named launcher color resource beside the generated
  // adaptive icon layers so the native project retains the existing resource.
  await writeText(
    join(root, "src-tauri/icons/android/values/ic_launcher_background.xml"),
    `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n  <color name="ic_launcher_background">${palette.dark}</color>\n</resources>\n`,
  );

  const regularOut = join(temp, "web-regular");
  runTauriIcon([
    "src/assets/branding/tada-app-icon.svg",
    "--png",
    "32,180,192,512",
    "--output",
    regularOut,
  ]);
  for (const [size, aliases] of [
    [32, ["32x32.png", "tada-32.png"]],
    [180, ["180x180.png", "tada-180.png"]],
    [192, ["192x192.png", "tada-192.png"]],
    [512, ["512x512.png", "tada-512.png"]],
  ]) {
    const outputName = `${size}x${size}.png`;
    const source = join(regularOut, outputName);
    const bytes = await readFile(source);
    for (const alias of aliases) {
      const destination = join(root, "web/icons", alias);
      await mkdir(dirname(destination), { recursive: true });
      await writeFile(destination, bytes, { flag: "wx" });
    }
  }

  const maskableOut = join(temp, "web-maskable");
  runTauriIcon([
    "src/assets/branding/tada-maskable-icon.svg",
    "--png",
    "192,512",
    "--output",
    maskableOut,
  ]);
  for (const size of [192, 512]) {
    await copyFile(
      join(maskableOut, `${size}x${size}.png`),
      join(root, "web/icons", `tada-maskable-${size}.png`),
    );
  }
}

async function collectFiles(directory) {
  const result = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const fullPath = join(directory, entry.name);
    if (entry.isDirectory()) result.push(...(await collectFiles(fullPath)));
    else if (entry.isFile()) result.push(fullPath);
  }
  return result;
}

function assetPurpose(relativePath) {
  if (relativePath.startsWith("src/assets/stickers/")) {
    return `Dreamy Celestial Dreamscape sticker: ${relativePath
      .split("/")
      .at(-1)
      .replace(
        /\.svg$/,
        "",
      )}; the filename and collection identifiers remain stable.`;
  }
  if (relativePath.startsWith("src-tauri/icons/android/"))
    return "Android launcher/adaptive icon resource generated from the new TA-DA mark.";
  if (relativePath.startsWith("src-tauri/icons/ios/"))
    return "iOS application icon resource generated from the new TA-DA mark.";
  if (
    relativePath.startsWith("src-tauri/icons/Square") ||
    relativePath.endsWith("/StoreLogo.png")
  )
    return "Windows/MSIX visual resource generated from the new TA-DA mark.";
  if (relativePath.startsWith("src-tauri/icons/"))
    return "Tauri native desktop icon resource generated from the new TA-DA mark.";
  if (relativePath.startsWith("web/icons/"))
    return "PWA install, manifest, browser, or touch icon generated from the new TA-DA mark.";
  if (relativePath === "public/brand/tada-mark.svg")
    return "Web application startup and favicon brand mark.";
  if (relativePath === "src/assets/tada-emblem.svg")
    return "Application shell emblem imported by the startup, navigation, and workspace screens.";
  if (relativePath === "src/assets/tauri.svg")
    return "Neutral desktop-window illustration replacing an unused starter-template mark; not an official Tauri logo.";
  if (relativePath === "src/assets/typescript.svg")
    return "Neutral code illustration replacing an unused starter-template mark; not an official TypeScript logo.";
  if (relativePath === "src/assets/vite.svg")
    return "Neutral lightning illustration replacing an unused starter-template mark; not an official Vite logo.";
  if (relativePath.includes("wordmark"))
    return "TA-DA brand wordmark in a theme-compatible color treatment.";
  return "TA-DA Moonrise Spark brand/icon source artwork.";
}

async function writeProvenance(refresh = false) {
  const directories = [
    "src/assets",
    "public/brand",
    "web/icons",
    "src-tauri/icons",
  ];
  const files = (
    await Promise.all(
      directories.map((directory) => collectFiles(join(root, directory))),
    )
  )
    .flat()
    .sort();
  const generatorHash = createHash("sha256")
    .update(await readFile(join(scriptDir, "generate-assets.mjs")))
    .digest("hex")
    .toUpperCase();
  const rows = [];
  for (const file of files) {
    const relative = file.slice(root.length + 1).replaceAll("\\", "/");
    const bytes = await readFile(file);
    const hash = createHash("sha256").update(bytes).digest("hex").toUpperCase();
    const method = relative.endsWith(".svg")
      ? "Generated as original SVG vector markup by the included project script."
      : relative.endsWith(".xml")
        ? "Generated as the Android launcher background-color resource matching the locally rendered adaptive icon."
        : "Rendered locally by the locked Tauri icon tool from the new vector source.";
    rows.push(
      `| \`${relative}\` | ${assetPurpose(relative)} | ${method} | Newly authored generic vector artwork and local derivatives included with original project materials under the repository MIT license; no third-party visual source was used. | No external visual source used; no third-party attribution currently identified. | \`${hash}\` | Local legal/trademark review remains the owner's responsibility; no non-infringement warranty is claimed. |`,
    );
  }
  const contents = [
    "# TA-DA replacement asset provenance",
    "",
    "This register is generated by `scripts/artwork/generate-assets.mjs` for the exact source candidate. Every listed path is a replacement authored or derived inside this candidate; the prior artwork was not copied, inspected, edited, or moved into it.",
    "",
    `- Artwork generator SHA-256: \`${generatorHash}\`.`,
    "- Creation method: hand-authored generic vector geometry and a procedural SVG generator; platform rasters were rendered locally with the lockfile-installed Tauri icon command. No network image, stock image, emoji font, third-party logo, or original private artwork was used as an input.",
    "- Redistribution basis: these replacement assets are newly authored generic vector geometry and local derivatives created by the included generator, not copies of third-party art or historical private artwork. They accompany the original project materials under the repository MIT license; separately licensed third-party resources remain governed by their own notices. Current [OpenAI Terms of Use](https://openai.com/policies/terms-of-use/) state that, as between the user and OpenAI and to the extent permitted by applicable law, the user owns Output and OpenAI assigns its interest, if any. This is not legal advice, a jurisdiction-wide copyright determination, or trademark clearance.",
    "- Copyright and license: the approved copyright notice and MIT grant are included in the root `LICENSE`. The license permits use, modification, redistribution, sublicensing, and commercial use subject to its terms and disclaimer. No trademark rights or non-infringement warranty are claimed.",
    "- External attribution: none identified for this newly authored set. Existing third-party component notices remain separate in `public/licenses/` and `THIRD_PARTY_NOTICES.md`.",
    "- Limitations: icon rasters are generated derivatives of the new SVG sources; their hashes are recorded separately. The set has not been reviewed by counsel, tested on every operating system, or visually checked on every application page/theme. No claim is made about rights in the historical artwork that remains private.",
    "",
    `| File | Purpose | Creation method | Redistribution basis | Attribution | SHA-256 | Limitations |`,
    `| --- | --- | --- | --- | --- | --- | --- |`,
    ...rows,
    "",
  ].join("\n");
  const provenancePath = join(root, "docs/ASSET_PROVENANCE.md");
  if (refresh) await writeFile(provenancePath, contents, "utf8");
  else await writeText(provenancePath, contents);
  process.stdout.write(
    `Asset provenance recorded for ${files.length} generated asset/icon resources.\n`,
  );
}

async function main() {
  if (!(await readFile(join(root, "package-lock.json"))).length) {
    throw new Error(
      "Run npm ci from the candidate root before icon generation.",
    );
  }
  if (process.argv.includes("--provenance-only")) {
    await writeProvenance(process.argv.includes("--refresh-provenance"));
    return;
  }
  for (const relative of [
    "src/assets",
    "public/brand",
    "web/icons",
    "src-tauri/icons",
    "scripts/artwork/tauri-icons.json",
  ]) {
    await ensureNotExists(join(root, relative));
  }
  await writeArtwork();
  await generateIcons();
  await writeProvenance();
  const expectedStickers = stickerList.length;
  if (expectedStickers !== 43)
    throw new Error(`Expected 43 sticker identifiers, got ${expectedStickers}`);
  process.stdout.write(
    `Generated ${expectedStickers} sticker SVGs and TA-DA brand/icon resources in the candidate.\n`,
  );
}

main().catch((error) => {
  process.stderr.write(`${error.stack || error}\n`);
  process.exitCode = 1;
});
