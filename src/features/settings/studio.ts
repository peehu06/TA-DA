export type CursorPreset = "off" | "glitter" | "stardust" | "galaxy";

export interface CursorPreferences {
  preset: CursorPreset;
  size: number;
  intensity: number;
  length: number;
  clickSparkle: boolean;
  glow: number;
  themeColors: boolean;
  color: string;
}

export const cursorDefaults: CursorPreferences = {
  preset: "stardust",
  size: 55,
  intensity: 55,
  length: 60,
  glow: 45,
  clickSparkle: true,
  themeColors: true,
  color: "#dec0f8",
};
const legacyCursorOff: CursorPreferences = { ...cursorDefaults, preset: "off" };

export function cursorPreferences(
  value?: Effects["cursor"],
): CursorPreferences {
  if (typeof value === "object") return value;
  return value === false ? legacyCursorOff : cursorDefaults;
}

export interface Effects {
  intensity: "off" | "subtle" | "enhanced";
  starfield: boolean;
  twinkle: boolean;
  shooting: boolean;
  stickers: boolean;
  artwork: boolean;
  cursor: CursorPreferences | boolean;
  hover: boolean;
  celebration: boolean;
  transitions: boolean;
}

export interface Sound {
  volume: number;
  mute: boolean;
  notifications: boolean;
  focus: boolean;
  ambience: boolean;
  breathing: boolean;
  tasks: boolean;
}

export interface FocusDefaults {
  focus: number;
  shortBreak: number;
  longBreak: number;
}

export const dashboardWidgets = {
  priorities: "Today's priorities",
  reminders: "Next reminder",
  habits: "Today's habits",
  focus: "Focus and constellation",
  reading: "Reading today",
  meditation: "Meditation today",
  learning: "Study and exams",
  plans: "Active plans",
  achievements: "Recent achievements",
  weekly: "This week",
  activity: "PC Activity",
} as const;

export type DashboardWidget = keyof typeof dashboardWidgets;
export type GardenScene = "lavender" | "woodland" | "twilight";
export type MeditationScene = "lake" | "cloudscape" | "forest";
export type GardenFlower = "starlight" | "daisy" | "blossom";
export type GardenPreferences = {
  scene: GardenScene;
  flower: GardenFlower;
  decorations: boolean;
  motion: boolean;
};

export const gardenDefaults: GardenPreferences = {
  scene: "lavender",
  flower: "starlight",
  decorations: true,
  motion: true,
};
export type DashboardLayout = {
  order: DashboardWidget[];
  hidden: DashboardWidget[];
};

export function dashboardLayout(saved?: DashboardLayout): DashboardLayout {
  const defaults = Object.keys(dashboardWidgets) as DashboardWidget[];
  return {
    order: [...new Set([...(saved?.order ?? []), ...defaults])],
    hidden: saved?.hidden ?? [],
  };
}

export const presets = {
  midnight: {
    name: "Midnight Universe",
    background: "#242039",
    text: "#faf1e6",
    accent: "#e9d8fd",
  },
  lavender: {
    name: "Lavender Daydream",
    background: "#fffbff",
    text: "#322444",
    accent: "#633983",
  },
  forest: {
    name: "Enchanted Forest",
    background: "#192d27",
    text: "#effbe9",
    accent: "#abebbd",
  },
  peach: {
    name: "Peach Sunset",
    background: "#fff8f2",
    text: "#4d2928",
    accent: "#8b4351",
  },
};

export interface Studio {
  preset: keyof typeof presets;
  followSystem: boolean;
  accent: string | null;
  profileColor: string;
  greeting: string;
  showGreeting?: boolean;
  dashboard?: DashboardLayout;
  garden?: GardenPreferences;
  meditationScene?: MeditationScene;
  welcomeComplete?: boolean;
  mascotVisible?: boolean;
  genieLauncherVisible?: boolean;
  weekStart: "monday" | "sunday";
  dateStyle: "long" | "short" | "numeric";
  clock: "system" | "twelve" | "twentyfour";
  textSize: "standard" | "large" | "larger";
  contrast: boolean;
  background: "celestial" | "plain" | "image";
  effects: Effects;
  audio: Sound;
  focusDefaults: FocusDefaults | null;
}

export function needsWelcomeGuide(studio?: Pick<Studio, "welcomeComplete">) {
  return studio?.welcomeComplete === false;
}

const initialEffects: Effects = {
  intensity: "subtle",
  starfield: true,
  twinkle: true,
  shooting: false,
  stickers: true,
  artwork: true,
  cursor: cursorDefaults,
  hover: true,
  celebration: true,
  transitions: true,
};
const initialAudio: Sound = {
  volume: 100,
  mute: false,
  notifications: true,
  focus: true,
  ambience: true,
  breathing: false,
  tasks: false,
};

export function initialStudio(theme: "dark" | "light" = "dark"): Studio {
  return {
    preset: theme === "light" ? "lavender" : "midnight",
    followSystem: false,
    accent: null,
    profileColor: "#9670b8",
    greeting: "",
    weekStart: "monday",
    dateStyle: "long",
    clock: "system",
    welcomeComplete: true,
    mascotVisible: true,
    genieLauncherVisible: true,
    textSize: "standard",
    contrast: false,
    background: "celestial",
    effects: initialEffects,
    audio: initialAudio,
    focusDefaults: null,
  };
}

function channels(hex: string) {
  return [1, 3, 5].map((index) =>
    Number.parseInt(hex.slice(index, index + 2), 16),
  );
}
function luminance(hex: string) {
  const [r, g, b] = channels(hex).map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrastRatio(a: string, b: string) {
  const first = luminance(a);
  const second = luminance(b);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}
export function accessibleAccent(value: string, preset: Studio["preset"]) {
  const { background, accent } = presets[preset];
  if (contrastRatio(value, background) >= 5.5) return value;
  const origin = channels(value);
  const target = channels(accent);
  for (let step = 1; step <= 10; step++) {
    const mixed =
      "#" +
      origin
        .map((channel, index) =>
          Math.round(channel + ((target[index] - channel) * step) / 10)
            .toString(16)
            .padStart(2, "0"),
        )
        .join("");
    if (contrastRatio(mixed, background) >= 5.5) return mixed;
  }
  return accent;
}
