import { useEffect, useRef, useState } from "react";
import { AudioLines, Play, Square, Volume2, VolumeX } from "lucide-react";
import { createAmbientMixer, type AmbientMixer } from "./ambient-mixer";
import { soundLabels, type MeditationTrack } from "./meditation-service";
import { useMeditation } from "./meditation-store";
import { useUniverse } from "../../stores/universe";
import { Sticker, type StickerName } from "../../components/Sticker";

const soundArt: Record<MeditationTrack["sound"], StickerName> = {
  rain: "rain-cloud",
  forest: "potted-plant",
  ocean: "rose-planet",
  wind: "lullaby-cloud",
  night: "sleepy-moon",
};

export function MeditationAudio({
  initialTracks,
  initialMuted,
}: {
  initialTracks: MeditationTrack[];
  initialMuted: boolean;
}) {
  const [tracks, setTracks] = useState(initialTracks);
  const [muted, setMuted] = useState(initialMuted);
  const [playing, setPlaying] = useState(false);
  const [status, setStatus] = useState("");
  const [problem, setProblem] = useState("");
  const engine = useRef<AmbientMixer | null>(null);
  const busy = useMeditation((state) => state.busy);
  const sync = useMeditation((state) => state.sync);
  const audio = useUniverse((state) => state.preferences?.studio?.audio);
  const savedTimer = useMeditation((state) => state.snapshot?.active);

  useEffect(() => {
    function stopWhenHidden() {
      if (document.hidden) {
        engine.current?.stop();
        setPlaying(false);
      }
    }
    document.addEventListener("visibilitychange", stopWhenHidden);
    return () => {
      document.removeEventListener("visibilitychange", stopWhenHidden);
      engine.current?.stop();
    };
  }, []);
  useEffect(() => {
    if (!playing) return;
    engine.current?.apply(
      tracks,
      audio?.ambience !== false,
      muted || audio?.mute === true,
      (audio?.volume ?? 100) / 100,
    );
  }, [audio, tracks, muted, playing]);
  const liveTimer = savedTimer?.endsAt != null;
  useEffect(() => {
    if (!liveTimer) return;
    return () => {
      engine.current?.stop();
      setPlaying(false);
    };
  }, [liveTimer]);

  function update(next: MeditationTrack[], play: boolean, quiet: boolean) {
    if (!play) {
      engine.current?.stop();
      setPlaying(false);
      return;
    }
    engine.current ??= createAmbientMixer((sound) =>
      setProblem(
        `Could not play ${soundLabels[sound]}. Stop and play the sounds again to retry.`,
      ),
    );
    engine.current.apply(
      next,
      play && audio?.ambience !== false,
      quiet || audio?.mute === true,
      (audio?.volume ?? 100) / 100,
    );
    setPlaying(true);
  }

  function edit(track: MeditationTrack) {
    const next = tracks.map((row) => (row.sound === track.sound ? track : row));
    setTracks(next);
    setStatus("");
    update(next, playing && next.some((row) => row.enabled), muted);
  }

  return (
    <section className="surface moon-card" aria-labelledby="moon-audio-heading">
      <div className="moon-card-header">
        <h2 id="moon-audio-heading">
          <AudioLines size={19} aria-hidden="true" /> Ambient sounds
        </h2>
        <p>Layer the sounds you want to hear.</p>
        <p className="muted" role="status">
          {playing
            ? muted || audio?.mute
              ? "Sounds are muted."
              : audio?.ambience === false
                ? "Ambience is off in Settings."
                : "Ambient sounds playing."
            : "Ambient sounds stopped."}
        </p>
      </div>
      <div className="moon-mixer">
        {tracks.map((track) => (
          <div className="moon-track" key={track.sound}>
            <Sticker name={soundArt[track.sound]} size={36} />
            <label className="moon-check">
              <input
                type="checkbox"
                checked={track.enabled}
                onChange={(event) =>
                  edit({ ...track, enabled: event.target.checked })
                }
              />
              {soundLabels[track.sound]}
            </label>
            <label className="moon-volume">
              <span className="sr-only">{soundLabels[track.sound]} volume</span>
              <input
                type="range"
                min="0"
                max="100"
                value={track.volume}
                aria-valuetext={`${track.volume}%`}
                onChange={(event) =>
                  edit({ ...track, volume: Number(event.target.value) })
                }
              />
              <output aria-hidden="true">{track.volume}%</output>
            </label>
          </div>
        ))}
      </div>
      <div className="moon-actions">
        {!playing ? (
          <button
            type="button"
            className="button secondary"
            disabled={
              audio?.ambience === false ||
              !tracks.some((track) => track.enabled)
            }
            onClick={() => {
              setProblem("");
              update(tracks, true, muted);
            }}
          >
            <Play size={16} aria-hidden="true" /> Play sounds
          </button>
        ) : (
          <button
            type="button"
            className="button secondary"
            onClick={() => update(tracks, false, muted)}
          >
            <Square size={15} aria-hidden="true" /> Stop sounds
          </button>
        )}
        <button
          type="button"
          className="button secondary"
          aria-pressed={muted}
          onClick={() => {
            const next = !muted;
            setMuted(next);
            setStatus("");
            update(tracks, playing, next);
          }}
        >
          {muted ? (
            <VolumeX size={17} aria-hidden="true" />
          ) : (
            <Volume2 size={17} aria-hidden="true" />
          )}{" "}
          Mute sounds
        </button>
      </div>
      {problem && (
        <p className="field-error" role="alert">
          {problem}
        </p>
      )}
      <div className="moon-actions">
        <button
          type="button"
          className="text-link"
          disabled={busy}
          onClick={async () => {
            if (await sync({ type: "sound", tracks, muted }))
              setStatus("Sound preferences saved.");
          }}
        >
          Save sound preferences
        </button>
        <span className="muted" role="status">
          {status}
        </span>
      </div>
    </section>
  );
}
