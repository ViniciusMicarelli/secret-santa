import { Volume2, VolumeX } from "lucide-react";
import { enableSound, setMuted, setVolume, useSound } from "./audio";

// Browsers keep a page silent until the visitor does something, so sound starts with this button. The choice
// (on or off, and the volume) is kept in the browser for the next visit.
export function SoundControl() {
  const sound = useSound();
  if (!sound.ready) {
    return (
      <button
        type="button"
        className="st-sound st-sound-ask"
        onClick={() => enableSound(true)}
      >
        {sound.on || !sound.chosen ? (
          <Volume2 size={18} aria-hidden="true" />
        ) : (
          <VolumeX size={18} aria-hidden="true" />
        )}
        <span>
          {sound.chosen && !sound.on ? "Som desligado" : "Ativar som"}
        </span>
      </button>
    );
  }
  return (
    <div className="st-sound" role="group" aria-label="Som">
      <button
        type="button"
        className="st-sound-mute"
        aria-label={sound.on ? "Silenciar" : "Ativar som"}
        aria-pressed={!sound.on}
        onClick={() => setMuted(sound.on)}
      >
        {sound.on ? (
          <Volume2 size={18} aria-hidden="true" />
        ) : (
          <VolumeX size={18} aria-hidden="true" />
        )}
      </button>
      <input
        type="range"
        min={0}
        max={1}
        step={0.05}
        aria-label="Volume"
        value={sound.volume}
        onChange={(e) => setVolume(Number(e.target.value))}
      />
    </div>
  );
}
