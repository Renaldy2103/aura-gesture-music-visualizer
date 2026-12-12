import { Dices, Shuffle } from 'lucide-react';
import { LYRIC_MODES, type LyricModeId } from '../types/aura';

interface VisualizerSelectorProps {
  activeMode: LyricModeId;
  autoShuffleMode: boolean;
  onSelectMode: (mode: LyricModeId) => void;
  onToggleAutoShuffle: () => void;
  onRandomizeNow: () => void;
}

export function VisualizerSelector({
  activeMode,
  autoShuffleMode,
  onSelectMode,
  onToggleAutoShuffle,
  onRandomizeNow,
}: VisualizerSelectorProps) {
  return (
    <nav className="visualizer-selector" aria-label="3D Lyric Modes">
      {LYRIC_MODES.map((mode) => {
        const selected = mode.id === activeMode;
        return (
          <button
            key={mode.id}
            type="button"
            className={`mode-tab ${selected ? 'is-selected' : ''}`}
            onClick={() => onSelectMode(mode.id)}
            aria-pressed={selected}
            title={`${mode.name} — ${mode.description} (Shortcut ${mode.shortcut})`}
          >
            <span>{mode.shortName}</span>
            <span className="mode-shortcut">{mode.shortcut}</span>
          </button>
        );
      })}

      <span className="selector-divider" aria-hidden="true" />

      <button
        type="button"
        className={`mode-tab ${autoShuffleMode ? 'is-selected' : ''}`}
        onClick={onToggleAutoShuffle}
        aria-pressed={autoShuffleMode}
        title="Otomatis mengacak mode & posisi lirik 3D setiap beberapa baris lagu"
      >
        <Shuffle size={13} />
        <span>Auto Acak</span>
      </button>

      <button
        type="button"
        className="mode-tab mode-tab-action"
        onClick={onRandomizeNow}
        title="Acak mode & posisi lirik 3D sekarang (Shortcut R)"
      >
        <Dices size={13} />
        <span>Acak</span>
        <span className="mode-shortcut">R</span>
      </button>
    </nav>
  );
}
