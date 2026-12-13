type Mark = { path: string; paint: "ink" | "light" | "line"; width?: number };
const ink = (path: string): Mark => ({ path, paint: "ink" });
const light = (path: string): Mark => ({ path, paint: "light" });
const line = (path: string, width = 4): Mark => ({
  path,
  paint: "line",
  width,
});
const sparkle = "M50 8Q55 43 91 50Q55 57 50 92Q44 57 9 50Q44 43 50 8Z";

export const stickers: Record<
  string,
  { name: string; marks: Mark[]; illustration?: boolean }
> = {
  star: {
    name: "Glowing star",
    marks: [
      ink(sparkle),
      light("M50 29Q54 46 70 50Q54 54 50 72Q46 54 29 50Q46 46 50 29Z"),
    ],
  },
  moon: {
    name: "Crescent moon",
    marks: [
      ink(
        "M67 12C31 7 10 29 15 59C21 93 65 101 86 72C58 79 38 58 43 36C47 22 57 15 67 12Z",
      ),
      light("M61 24L65 33L75 37L65 40L61 50L58 40L48 37L58 33Z"),
    ],
  },
  comet: {
    name: "Shooting star",
    marks: [
      line("M13 68Q34 61 50 43M22 83Q40 74 54 56", 5),
      ink("M71 9L77 26L95 26L81 38L86 56L71 46L55 56L60 38L46 26L64 26Z"),
      light("M72 24L75 32L83 33L76 38L79 45L71 41L64 45L66 37L60 33L68 32Z"),
    ],
  },
  cloud: {
    name: "Cloud",
    marks: [
      ink(
        "M19 75C3 75 5 51 22 50C24 36 35 32 47 37C48 19 80 20 83 45C101 47 102 73 85 76Z",
      ),
      light("M18 62Q28 51 39 59Q32 64 19 69Z"),
    ],
  },
  planet: {
    name: "Ringed planet",
    marks: [
      ink("M51 14A33 33 0 1 1 51 80A33 33 0 1 1 51 14Z"),
      light("M40 23A25 25 0 0 0 26 48Q34 39 52 35Z"),
      line("M28 40C3 56 4 71 20 73C42 76 77 59 90 43C103 26 83 27 72 30", 5),
    ],
  },
  flower: {
    name: "Moonflower",
    marks: [
      line("M52 55Q46 76 49 93M49 83Q40 71 29 75M49 77Q59 65 71 70", 4),
      ink(
        "M50 28C42 10 24 23 32 35C12 40 25 60 39 53C43 72 63 65 64 51C83 56 85 37 68 34C78 15 57 10 50 28Z",
      ),
      light("M52 33A10 10 0 1 1 52 53A10 10 0 0 1 52 33Z"),
    ],
  },
  sparkles: {
    name: "Sparkles",
    marks: [
      ink(
        "M31 16Q35 30 49 34Q35 37 31 52Q27 37 13 34Q27 30 31 16Z M66 38Q72 55 90 61Q72 67 66 85Q60 67 42 61Q60 55 66 38Z",
      ),
      light("M25 68L29 77L38 81L29 84L25 94L22 84L12 81L22 77Z"),
    ],
  },
  book: {
    name: "Open book",
    marks: [
      ink("M10 24Q31 16 50 33Q69 16 90 24V72Q65 67 50 82Q35 67 10 72Z"),
      light(
        "M18 30Q34 27 45 37V68Q32 58 18 62Z M55 37Q69 27 82 30V62Q67 58 55 68Z",
      ),
      line("M50 34V76", 3),
    ],
  },
  heart: {
    name: "Heart",
    marks: [
      ink(
        "M51 83C44 76 12 57 12 37C12 20 34 14 51 34C66 13 89 22 89 38C89 58 61 76 51 83Z",
      ),
      light("M20 36Q24 22 38 31Q25 29 24 43Z"),
    ],
  },
  ribbon: {
    name: "Ribbon",
    marks: [
      ink("M14 36H85V65H14Z M14 38L4 31V69L14 61Z M85 38L96 31V69L85 61Z"),
      light("M17 40H82V62H17Z"),
      line("M30 50H69", 3),
    ],
  },
  border: {
    name: "Celestial border",
    marks: [
      line(
        "M9 28V14Q9 9 14 9H30 M71 9H86Q91 9 91 14V28 M91 72V86Q91 91 86 91H71 M30 91H14Q9 91 9 86V72 M9 38V62 M91 38V62 M39 9H62 M39 91H62",
        1.5,
      ),
      light(
        "M49 2L52 7L57 9L52 11L49 16L47 11L42 9L47 7Z M49 84L52 89L57 91L52 93L49 98L47 93L42 91L47 89Z",
      ),
    ],
  },
  polaroid: {
    name: "Polaroid frame",
    marks: [ink("M9 6H91V95H9Z M17 14V73H83V14Z"), line("M31 84h38", 2)],
  },
  tape: {
    name: "Patterned tape",
    marks: [
      ink("M4 37L11 31L94 26L90 32L97 40L91 48L96 54L11 63L5 58L11 51L4 45Z"),
      light(
        "M22 42l5-3 4 4-5 4Z M40 40l5-3 4 4-5 4Z M58 38l5-3 4 4-5 4Z M76 36l5-3 4 4-5 4Z",
      ),
    ],
  },
  sketchStar: {
    name: "Hand-drawn star",
    marks: [
      line(
        "M45 9L61 36L90 35L71 56L76 86L50 72L23 89L27 59L7 41L35 36L45 9ZM53 15l11 16M14 48l9 8M62 78l9 5",
        3,
      ),
    ],
  },
  bow: {
    name: "Ribbon bow",
    marks: [
      ink(
        "M45 47C31 23 12 22 10 38C2 59 20 67 43 53L28 84L45 80L52 57L64 83L78 88L59 52C80 66 94 58 91 41C88 24 71 26 56 46Z",
      ),
      light("M46 45Q53 42 58 47L56 55Q49 57 45 53Z"),
      line("M16 39Q30 36 42 47M81 39Q71 39 60 48", 2),
    ],
  },
  label: {
    name: "Hand-lettered note",
    marks: [
      light("M7 20L94 17L91 82L10 84Z"),
      line(
        "M15 30L86 26M15 73Q50 76 85 70 M20 58q4-19 8-19t-1 19q6-8 9-5t3 6q6 1 11-10q-6 15 3 12l7-8q10-6 7 1t-7 4q8 8 18-5",
        2.4,
      ),
    ],
  },
  desk: {
    name: "Quiet study desk",
    illustration: true,
    marks: [
      light("M9 11H91V72H9Z"),
      line(
        "M13 16H87V67H13Z M50 16V67 M14 43H86 M15 91H88 M22 76V93 M79 76V93",
        3,
      ),
      ink(
        "M10 72H91V79H10Z M66 58H79V70H66Z M21 67H50V72H21Z M23 63H49V67H23Z M20 58H46V63H20Z",
      ),
      line("M69 60Q65 48 60 52 M73 60Q76 48 82 51", 2),
    ],
  },
  graduation: {
    name: "Graduation day",
    illustration: true,
    marks: [
      light("M47 8A41 41 0 1 1 47 90A41 41 0 1 1 47 8Z"),
      ink("M7 39L50 23L94 39L50 55Z M26 49L50 58L75 49V65Q53 81 26 65Z"),
      line("M83 42V70 M79 74L83 66L87 74", 3),
    ],
  },
  career: {
    name: "A new direction",
    illustration: true,
    marks: [
      light("M50 8A42 42 0 1 1 50 92A42 42 0 1 1 50 8Z"),
      line(
        "M50 16A34 34 0 1 1 50 84A34 34 0 1 1 50 16Z M50 19V27 M50 73V81 M19 50H27 M73 50H81",
        3,
      ),
      ink("M70 29L59 59L29 70L41 40Z"),
      light("M66 34L56 55L47 45Z"),
    ],
  },
  woodland: {
    name: "Woodland morning",
    illustration: true,
    marks: [
      light("M7 14H93V86H7Z"),
      ink("M8 66L32 35L49 56L66 29L92 66V86H8Z"),
      light("M27 41L32 35L40 45L34 44L31 48Z M60 38L66 29L75 42L68 39L64 43Z"),
      line("M16 74H40 M56 79H84 M16 29Q22 25 28 29 M44 27Q49 23 55 27", 2),
    ],
  },
  moonscape: {
    name: "Moon over the hills",
    illustration: true,
    marks: [
      ink("M7 13H93V87H7Z"),
      light(
        "M62 20C46 25 44 47 61 54C69 57 78 52 83 46C68 49 57 35 62 20Z M8 67L34 50L56 69L71 61L92 74V85H8Z M29 21L31 26L37 28L31 30L29 36L27 30L21 28L27 26Z M78 23L80 26L84 28L80 30L78 34L76 30L72 28L76 26Z",
      ),
      line("M21 81L36 70L54 80", 2),
    ],
  },
  studio: {
    name: "Creative studio",
    illustration: true,
    marks: [
      light("M8 21L83 10L93 76L18 90Z"),
      line(
        "M18 34l57-9M24 72l28-5M33 64l-2-14 11-2 3 14ZM58 53l-4-19 10-2 4 19Z",
        2,
      ),
      ink("M60 74L67 61L88 36L94 41L73 67Z M66 70L71 66L68 63Z"),
      line("M14 9l7 7 M92 16l-4 8 M12 90l-6 4", 2),
    ],
  },
};

export function StickerGlyph({ name }: { name: string }) {
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true">
      {stickers[name]?.marks.map((mark, index) => (
        <path
          key={index}
          d={mark.path}
          fill={
            mark.paint === "line"
              ? "none"
              : mark.paint === "light"
                ? "#fff6e5"
                : "currentColor"
          }
          stroke={mark.paint === "line" ? "currentColor" : undefined}
          strokeWidth={mark.width}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
    </svg>
  );
}
