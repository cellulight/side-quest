// choose a local playlist and set music and menu volumes independently

import { useState } from 'react';
import {
  FolderOpen,
  Music2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Volume2,
} from 'lucide-react';
import { invoke, errorText } from './api';
import {
  playCue,
  refreshAudio,
  selectMusic,
  setAudioVolume,
  skipMusic,
  toggleMusic,
  useAudioState,
} from './audio';
import './audio.css';

function Level({
  name,
  value,
  change,
}: {
  name: string;
  value: number;
  change: (value: number) => void;
}) {
  return (
    <label className="audio-level">
      <span>
        {name} <output>{value}%</output>
      </span>
      <input
        type="range"
        aria-label={name}
        aria-valuetext={value + ' percent'}
        min="0"
        max="100"
        step="1"
        data-pad-step="5"
        value={value}
        onInput={(event) => change(event.currentTarget.valueAsNumber)}
        onChange={() => {}}
      />
    </label>
  );
}
export function AudioSettings() {
  const { library, index, paused, error } = useAudioState();
  const [problem, setProblem] = useState('');
  const track = library.tracks[index];
  async function act(fn: () => Promise<unknown>) {
    setProblem('');
    try {
      await fn();
    } catch (cause) {
      setProblem(errorText(cause));
    }
  }
  async function choose(folder: boolean) {
    const source = await invoke<string | null>(folder ? 'pickDirectory' : 'pickFile', {
      kind: 'music',
    });
    if (source) await selectMusic(source, folder ? 'folder' : 'file');
  }
  return (
    <div className="form-stack audio-settings">
      {(problem || error) && (
        <p
          role="alert"
          className="form-error"
        >
          {problem || error}
        </p>
      )}
      <section className="settings-block">
        <div className="section-label">
          <Music2 size={19} />
          <h3>Background Music</h3>
        </div>
        <p className="muted">
          Drop MP3s into your library’s Music folder, or choose a track or folder below.
          Music loops in filename order and pauses when you leave Side Quest.
        </p>
        <div className="audio-deck">
          <div className="audio-now">
            <span>{paused ? 'Paused' : 'Soundtrack'}</span>
            <strong>{track?.title || 'No MP3s in this source'}</strong>
            {track && (
              <small>
                Track {index + 1} of {library.tracks.length}
              </small>
            )}
          </div>
          <div className="button-row">
            <button
              className="icon-button"
              disabled={library.tracks.length < 2}
              aria-label="Previous music track"
              onClick={() => skipMusic(-1)}
            >
              <SkipBack size={18} />
            </button>
            <button
              className="icon-button"
              disabled={!track}
              aria-label={paused ? 'Play background music' : 'Pause background music'}
              onClick={toggleMusic}
            >
              {paused ? <Play size={19} /> : <Pause size={19} />}
            </button>
            <button
              className="icon-button"
              disabled={library.tracks.length < 2}
              aria-label="Next music track"
              onClick={() => skipMusic(1)}
            >
              <SkipForward size={18} />
            </button>
          </div>
        </div>
        <Level
          name="Music Volume"
          value={library.musicVolume}
          change={(value) => void setAudioVolume('musicVolume', value)}
        />
        <div className="path-box">{library.sourcePath || 'Loading music folder…'}</div>
        {library.sourceError && (
          <p
            role="status"
            className="hint"
          >
            {library.sourceError}
          </p>
        )}
        <div className="button-row">
          <button
            className="button secondary small"
            onClick={() => act(() => choose(false))}
          >
            Choose MP3
          </button>
          <button
            className="button secondary small"
            onClick={() => act(() => choose(true))}
          >
            Choose Music Folder
          </button>
          <button
            className="button text small"
            onClick={() => act(() => invoke('openFolder', { kind: 'music' }))}
          >
            <FolderOpen size={16} />
            Open Library Music Folder
          </button>
          {library.source && (
            <button
              className="button text small"
              onClick={() => act(() => selectMusic(null, 'folder'))}
            >
              Use Library Music Folder
            </button>
          )}
        </div>
      </section>
      <section className="settings-block">
        <div className="section-label">
          <Volume2 size={19} />
          <h3>Menu Sounds</h3>
        </div>
        <Level
          name="Sound Effects Volume"
          value={library.effectsVolume}
          change={(value) => {
            void setAudioVolume('effectsVolume', value);
            playCue('move');
          }}
        />
        <div className="button-row">
          {(['move', 'open', 'launch', 'back', 'error'] as const).map((cue) => (
            <button
              key={cue}
              className="button secondary small"
              data-audio-preview
              onClick={() => playCue(cue)}
            >
              Preview {cue[0].toUpperCase() + cue.slice(1)}
            </button>
          ))}
        </div>
        <p className="hint">
          To use your own sounds, add files named move, open, launch, back, or error to
          Music/Effects. WAV and MP3 are supported. A move sound covers any direction
          without its own up, down, left, or right file.
        </p>
        <div className="button-row">
          <button
            className="button text small"
            onClick={() => act(() => invoke('openFolder', { kind: 'effects' }))}
          >
            <FolderOpen size={16} />
            Open Effects Folder
          </button>
          <button
            className="button text small"
            onClick={() => act(refreshAudio)}
          >
            Rescan Audio
          </button>
        </div>
      </section>
    </div>
  );
}
