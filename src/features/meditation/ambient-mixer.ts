import type { MeditationTrack, soundLabels } from "./meditation-service";

export type AmbientSound = keyof typeof soundLabels;

export interface AmbientPlayer {
  loop: boolean;
  muted: boolean;
  volume: number;
  currentTime: number;
  paused: boolean;
  play(): Promise<void>;
  pause(): void;
}

export class AmbientMixer {
  private readonly players = new Map<AmbientSound, AmbientPlayer>();

  constructor(
    private readonly createPlayer: (sound: AmbientSound) => AmbientPlayer,
    private readonly unavailable: (sound: AmbientSound) => void,
  ) {}

  apply(
    tracks: MeditationTrack[],
    playing: boolean,
    muted: boolean,
    master = 1,
  ) {
    for (const track of tracks) {
      const { sound } = track;
      let player = this.players.get(sound);
      if (!playing || !track.enabled) {
        if (player) this.rewind(player);
        continue;
      }

      if (!player) {
        player = this.createPlayer(sound);
        player.loop = true;
        this.players.set(sound, player);
      }
      player.volume = (track.volume / 100) * 0.5 * master;
      player.muted = muted;
      if (player.paused) {
        void player.play().catch((error: unknown) => {
          if (error instanceof DOMException && error.name === "AbortError")
            return;
          this.unavailable(sound);
        });
      }
    }
  }

  stop() {
    for (const player of this.players.values()) this.rewind(player);
  }

  private rewind(player: AmbientPlayer) {
    player.pause();
    player.currentTime = 0;
  }
}

export function createAmbientMixer(unavailable: (sound: AmbientSound) => void) {
  return new AmbientMixer(
    (sound) =>
      new Audio(`${import.meta.env.BASE_URL}sounds/meditation/${sound}.wav`),
    unavailable,
  );
}
