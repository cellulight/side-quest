// coordinate local music and menu cues with the active launcher window
import { useEffect, useSyncExternalStore } from 'react';
import { errorText, invoke } from './api';

type Cue = 'up' | 'down' | 'left' | 'right' | 'move' | 'open' | 'launch' | 'back' | 'error';
type Volume = 'musicVolume' | 'effectsVolume';
interface AudioLibrary {
  musicVolume: number;
  effectsVolume: number;
  source: string | null;
  sourceKind: 'file' | 'folder';
  sourcePath: string;
  musicFolder: string;
  effectsFolder: string;
  sourceError: string;
  tracks: { title: string; url: string }[];
  effects: Partial<Record<Cue, string>>;
}
const empty: AudioLibrary = {
  musicVolume: 28,
  effectsVolume: 44,
  source: null,
  sourceKind: 'folder',
  sourcePath: '',
  musicFolder: '',
  effectsFolder: '',
  sourceError: '',
  tracks: [],
  effects: {},
};
const initial = { library: empty, index: 0, paused: false, error: '' };
let state = initial;
let player: HTMLAudioElement | undefined;
let context: AudioContext | undefined;
let effectGain: GainNode | undefined;
const ringing = new Set<OscillatorNode>();
let suspended = false,
  foreground = false,
  libraryGeneration = 0,
  scan = 0;
let failures = new Set<string>();
const effects = new Map<string, HTMLAudioElement>();
let launchClip: HTMLAudioElement | undefined;
let fadeInterval: number | undefined;
let fadeLevel = 0;
let fadeTarget = 0;
const fadeDuration = 240;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
function publish(patch: Partial<typeof state>) {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
}
export const useAudioState = () => useSyncExternalStore(subscribe, () => state);

// reverse a focus transition from its current level without restarting the track
function fadeMusic(target: number) {
  if (!player) return;
  player.volume = (fadeLevel * state.library.musicVolume) / 100;
  if (fadeTarget === target && fadeInterval !== undefined) return;
  window.clearInterval(fadeInterval);
  fadeInterval = undefined;
  fadeTarget = target;
  if (target === fadeLevel) {
    if (!target) player.pause();
    return;
  }
  const start = performance.now();
  const initialLevel = fadeLevel;
  fadeInterval = window.setInterval(() => {
    if (!player) return;
    const progress = Math.min(1, (performance.now() - start) / fadeDuration);
    fadeLevel = initialLevel + (target - initialLevel) * progress;
    player.volume = (fadeLevel * state.library.musicVolume) / 100;
    if (progress === 1) {
      window.clearInterval(fadeInterval);
      fadeInterval = undefined;
      if (!target) player.pause();
    }
  }, 16);
}

// manual pause and mute take effect immediately while window changes fade
function syncPlayer() {
  if (!player) return;
  const track = state.library.tracks[state.index];
  if (!track) {
    player.pause();
    if (player.hasAttribute('src')) {
      player.removeAttribute('src');
      player.load();
    }
    return;
  }
  if (player.getAttribute('src') !== track.url) player.src = track.url;
  if (state.paused || !state.library.musicVolume || failures.has(track.url)) {
    window.clearInterval(fadeInterval);
    fadeInterval = undefined;
    fadeLevel = 0;
    player.volume = 0;
    player.pause();
    return;
  }
  fadeMusic(foreground && !suspended ? 1 : 0);
  if (!foreground || suspended) return;
  if (player.paused)
    void player.play().catch((error: DOMException) => {
      if (
        error.name === 'NotAllowedError' &&
        state.library.tracks[state.index]?.url === track.url
      )
        publish({ error: 'Select Play to start your music.', paused: true });
    });
}
function stopEffects(keepLaunch = false) {
  for (const clip of effects.values()) {
    if (!keepLaunch || clip !== launchClip) clip.pause();
  }
  for (const note of ringing) note.stop();
  ringing.clear();
}
// discard stale directory scans after a source or library change
export async function refreshAudio() {
  const request = ++scan;
  try {
    const library = await invoke<AudioLibrary>('audioState');
    if (request !== scan) return;
    const current = state.library.tracks[state.index]?.url;
    const index = Math.max(
      0,
      library.tracks.findIndex((track) => track.url === current),
    );
    publish({ library, index });
    syncPlayer();
  } catch (error) {
    if (request === scan) publish({ error: errorText(error) });
  }
}
export async function selectMusic(source: string | null, sourceKind: 'folder' | 'file') {
  const generation = libraryGeneration;
  await invoke('updateAudio', { source, sourceKind });
  if (generation !== libraryGeneration) return;
  failures.clear();
  publish({ paused: false, error: '' });
  await refreshAudio();
}
export async function setAudioVolume(key: Volume, value: number) {
  if (state.library[key] === value) return;
  ++scan;
  publish({ library: { ...state.library, [key]: value } });
  if (key === 'effectsVolume') {
    for (const clip of effects.values()) clip.volume = value / 100;
    if (effectGain) effectGain.gain.value = value / 100;
  }
  syncPlayer();
  const generation = libraryGeneration;
  try {
    await invoke('updateAudio', { [key]: value });
  } catch (error) {
    if (generation === libraryGeneration) {
      publish({ error: errorText(error) });
      await refreshAudio();
    }
  }
}
export function toggleMusic() {
  if (state.paused && failures.size) {
    failures.clear();
    player?.load();
  }
  publish({ paused: !state.paused, error: '' });
  syncPlayer();
}
export function skipMusic(direction: number) {
  const count = state.library.tracks.length;
  if (!count) return;
  failures.clear();
  publish({ index: (state.index + direction + count) % count, error: '' });
  if (player) player.currentTime = 0;
  syncPlayer();
}

// use brief original bell intervals and longer confirmation and back cues
const tones: Record<Cue, number[]> = {
  up: [880, 1109],
  down: [830, 659],
  left: [740, 622],
  right: [740, 932],
  move: [831],
  open: [659, 988, 1319],
  launch: [659, 988, 1568],
  back: [831, 622, 415],
  error: [277, 220],
};
function synth(cue: Cue) {
  context ??= new AudioContext();
  if (!effectGain) {
    effectGain = context.createGain();
    effectGain.connect(context.destination);
  }
  effectGain.gain.value = state.library.effectsVolume / 100;
  if (context.state !== 'running') void context.resume().catch(() => {});
  const now = context.currentTime;
  const long = cue === 'open' || cue === 'back';
  for (const [i, frequency] of tones[cue].entries()) {
    const oscillator = context.createOscillator(),
      envelope = context.createGain();
    const start = now + i * (long ? 0.052 : 0.018);
    const end = start + (long ? 0.16 : 0.072);
    oscillator.type = long ? 'sine' : 'triangle';
    oscillator.frequency.value = frequency;
    envelope.gain.setValueAtTime(0.00001, start);
    envelope.gain.exponentialRampToValueAtTime(0.095, start + 0.006);
    envelope.gain.exponentialRampToValueAtTime(0.00001, end);
    oscillator.connect(envelope).connect(effectGain);
    if (cue !== 'launch') ringing.add(oscillator);
    oscillator.start(start);
    oscillator.stop(end);
    oscillator.onended = () => {
      ringing.delete(oscillator);
      oscillator.disconnect();
      envelope.disconnect();
    };
  }
}
let lastCue = -Infinity;
export function playCue(cue: Cue) {
  // a failed launch can show its error before the game running flag clears
  if (
    !player ||
    !foreground ||
    (suspended && cue !== 'error') ||
    !state.library.effectsVolume
  )
    return;
  if (cue === 'error') launchClip?.pause();
  const now = performance.now();
  // suppress incidental focus sounds immediately after a selection
  const navigation = ['up', 'down', 'left', 'right', 'move'].includes(cue);
  if (navigation && now - lastCue < 45) return;
  lastCue = now;
  const url =
    state.library.effects[cue] ?? (navigation ? state.library.effects.move : undefined);
  // no sound file in the library effects folder, so play the built-in tone
  if (!url) {
    synth(cue);
    return;
  }
  let clip = effects.get(url);
  if (!clip) {
    clip = new Audio(url);
    effects.set(url, clip);
  }
  clip.volume = state.library.effectsVolume / 100;
  if (cue === 'launch') launchClip = clip;
  clip.currentTime = 0;
  void clip.play().catch((error) => {
    if (error.name !== 'AbortError' && foreground && !suspended) synth(cue);
  });
}
export function useArcadeAudio(libraryRoot: string, gameRunning: boolean) {
  useEffect(() => {
    if (!libraryRoot || !window.sidequest) return;
    libraryGeneration++;
    player = new Audio();
    player.dataset.sidequestMusic = '';
    player.preload = 'metadata';
    document.body.appendChild(player);
    foreground = false;
    failures = new Set();
    publish(initial);
    void refreshAudio();
    player.onended = () => {
      const count = state.library.tracks.length;
      if (!count) return;
      failures.clear();
      publish({ index: (state.index + 1) % count });
      if (player) player.currentTime = 0;
      syncPlayer();
    };
    player.onerror = () => {
      const { tracks } = state.library;
      if (!tracks.length || !player?.hasAttribute('src')) return;
      failures.add(tracks[state.index].url);
      // skip unreadable tracks and stop after trying each file once
      for (let offset = 1; offset < tracks.length; offset++) {
        const index = (state.index + offset) % tracks.length;
        if (!failures.has(tracks[index].url)) {
          publish({ index });
          syncPlayer();
          return;
        }
      }
      publish({
        error:
          'These tracks could not be played. Check the MP3 files, then select Play to retry.',
        paused: true,
      });
    };
    const applyForeground = (active: boolean) => {
      foreground = active;
      syncPlayer();
      if (foreground) void refreshAudio();
      else stopEffects(true);
    };
    // a newer focus event takes precedence over the initial window state
    let awaitingInitialFocus = true;
    const unsubscribeForeground = window.sidequest.onForeground((active) => {
      awaitingInitialFocus = false;
      applyForeground(active);
    });
    void invoke<boolean>('windowForeground').then((active) => {
      if (awaitingInitialFocus) applyForeground(active);
    });
    const onMove = () => playCue('move'),
      onOpen = () => playCue('open'),
      onBack = () => playCue('back');
    const onControlFocus = (event: FocusEvent) => {
      if (
        document.documentElement.dataset.input === 'pointer' ||
        !(event.target instanceof HTMLElement) ||
        !(event.relatedTarget instanceof HTMLElement)
      )
        return;
      const a = event.relatedTarget.getBoundingClientRect(),
        b = event.target.getBoundingClientRect();
      const dx = b.x + b.width / 2 - a.x - a.width / 2,
        dy = b.y + b.height / 2 - a.y - a.height / 2;
      playCue(
        Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : dy < 0 ? 'up' : 'down',
      );
    };
    const onClick = (event: MouseEvent) => {
      const control =
        event.target instanceof Element
          ? event.target.closest('button, a[href], select, [role="button"]')
          : null;
      if (!control || control.matches('[data-orbit-move], [data-audio-preview]')) return;
      if (control.hasAttribute('data-launch-game')) {
        playCue('launch');
        return;
      }
      const label = control.getAttribute('aria-label') || control.textContent || '';
      playCue(/^(close|cancel|back|dismiss)\b/i.test(label.trim()) ? 'back' : 'open');
    };
    // announce new validation messages once even when several fields fail together
    let lastError = -Infinity;
    const onInvalid = () => {
      if (performance.now() - lastError < 100) return;
      lastError = performance.now();
      playCue('error');
    };
    let alerts = new Map<Element, string>();
    const watchErrors = new MutationObserver(() => {
      const current = new Map<Element, string>();
      for (const alert of document.querySelectorAll('[role="alert"]')) {
        const message = alert.textContent?.trim();
        if (!message) continue;
        current.set(alert, message);
        if (alerts.get(alert) !== message) onInvalid();
      }
      alerts = current;
    });
    watchErrors.observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['role'],
    });
    document.addEventListener('invalid', onInvalid, true);
    const timer = window.setInterval(() => {
      if (foreground && !suspended) void refreshAudio();
    }, 20000);
    document.addEventListener('focusin', onControlFocus);
    document.addEventListener('click', onClick, true);
    window.addEventListener('sq-audio-back', onBack);
    window.addEventListener('sq-audio-open', onOpen);
    window.addEventListener('sq-audio-move', onMove);
    return () => {
      ++libraryGeneration;
      ++scan;
      window.clearInterval(timer);
      window.clearInterval(fadeInterval);
      fadeInterval = undefined;
      fadeTarget = fadeLevel = 0;
      watchErrors.disconnect();
      document.removeEventListener('invalid', onInvalid, true);
      awaitingInitialFocus = false;
      unsubscribeForeground();
      document.removeEventListener('focusin', onControlFocus);
      document.removeEventListener('click', onClick, true);
      window.removeEventListener('sq-audio-back', onBack);
      window.removeEventListener('sq-audio-open', onOpen);
      window.removeEventListener('sq-audio-move', onMove);
      if (player) {
        player.onended = player.onerror = null;
        player.pause();
        player.removeAttribute('src');
        player.load();
        player.remove();
        player = undefined;
      }
      stopEffects();
      effects.clear();
      launchClip = undefined;
      if (context) {
        void context.close().catch(() => {});
        context = undefined;
        effectGain = undefined;
      }
    };
  }, [libraryRoot]);
  useEffect(() => {
    suspended = gameRunning;
    if (suspended) stopEffects(true);
    syncPlayer();
  }, [gameRunning]);
}
