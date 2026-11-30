// check playlist discovery, portable settings, and optional local sound replacements
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { audioState, updateAudio } from '../electron/audio.mjs';
import { LibraryStore } from '../electron/store.mjs';

async function fixture(t) {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'sidequest-audio-'));
  const store = new LibraryStore(path.join(base, 'Library'));
  t.after(async () => {
    store.close();
    await fs.rm(base, { recursive: true, force: true });
  });
  return { base, store, scan: () => audioState(store, (filename) => filename) };
}

test('music folder sorts numbered mp3s and keeps custom effect files out of the playlist', async (t) => {
  const { scan } = await fixture(t);
  const { musicFolder, effectsFolder } = await scan();
  await Promise.all(
    ['Track 10.mp3', 'Track 2.MP3', 'notes.txt'].map((name) =>
      fs.writeFile(path.join(musicFolder, name), ''),
    ),
  );
  await Promise.all(
    ['OPEN.WAV', 'open.mp3', 'move.mp3', 'unknown.mp3'].map((name) =>
      fs.writeFile(path.join(effectsFolder, name), ''),
    ),
  );
  const state = await scan();
  assert.deepEqual(
    state.tracks.map((track) => track.title),
    ['Track 2', 'Track 10'],
  );
  assert.deepEqual(state.effects, {
    move: path.join(effectsFolder, 'move.mp3'),
    open: path.join(effectsFolder, 'OPEN.WAV'),
  });
});

test('file selection, portable paths and independent volume settings survive a reopen', async (t) => {
  const { base, store, scan } = await fixture(t);
  const { musicFolder } = await scan();
  const track = path.join(musicFolder, 'Theme.mp3');
  await fs.writeFile(track, '');
  await updateAudio(store, { source: track, sourceKind: 'file', musicVolume: 0 });
  await updateAudio(store, { effectsVolume: 90 });
  const second = new LibraryStore(store.root);
  try {
    const state = await audioState(second, (file) => file);
    assert.equal(state.source, 'Music/Theme.mp3');
    assert.equal(state.musicVolume, 0);
    assert.equal(state.effectsVolume, 90);
    assert.deepEqual(state.tracks, [{ title: 'Theme', url: track }]);
  } finally {
    second.close();
  }
  await fs.unlink(track);
  assert.match((await scan()).sourceError, /unavailable/i);
  await updateAudio(store, { source: base, sourceKind: 'folder' });
  assert.equal((await scan()).source, base);
  await updateAudio(store, { source: null });
  assert.equal((await scan()).sourcePath, musicFolder);
});

test('invalid volume and source changes preserve the previous preferences', async (t) => {
  const { base, store, scan } = await fixture(t);
  const before = await scan();
  const wrongType = path.join(base, 'note.wav');
  await fs.writeFile(wrongType, '');
  await assert.rejects(updateAudio(store, { musicVolume: 101 }), /volume/i);
  await assert.rejects(updateAudio(store, { effectsVolume: 3.5 }), /volume/i);
  await assert.rejects(
    updateAudio(store, { source: wrongType, sourceKind: 'file', effectsVolume: 0 }),
    /mp3/i,
  );
  await assert.rejects(
    updateAudio(store, { source: wrongType, sourceKind: 'folder' }),
    /folder/i,
  );
  assert.deepEqual(await scan(), before);
});
