let audio: AudioContext | undefined;

export async function unlockFocusAudio() {
  try {
    if (typeof AudioContext !== "function") return false;
    audio ??= new AudioContext();
    if (audio.state !== "running") await audio.resume();
    return audio.state === "running";
  } catch {
    return false;
  }
}

export function playFocusChime(
  kind: "focus" | "tasks" | "breathing" = "focus",
  previewVolume?: number,
) {
  const settings = useUniverse.getState().preferences?.studio?.audio;
  const scale =
    previewVolume ??
    (settings
      ? !settings.mute && settings[kind]
        ? settings.volume / 100
        : 0
      : kind === "focus"
        ? 1
        : 0);
  if (audio?.state !== "running" || scale <= 0 || document.hidden) return;
  const context = audio;
  const notes =
    kind === "breathing"
      ? [392]
      : kind === "tasks"
        ? [659.25, 783.99]
        : [523.25, 659.25, 783.99];
  notes.forEach((frequency, index) => {
    const start = context.currentTime + index * 0.14;
    const note = context.createOscillator();
    const volume = context.createGain();
    note.type = "sine";
    note.frequency.value = frequency;
    volume.gain.setValueAtTime(0.001 * scale, start);
    volume.gain.exponentialRampToValueAtTime(0.06 * scale, start + 0.04);
    volume.gain.exponentialRampToValueAtTime(0.001 * scale, start + 0.29);
    note.connect(volume).connect(context.destination);
    note.start(start);
    note.stop(start + 0.3);
  });
}
import { useUniverse } from "../../stores/universe";
