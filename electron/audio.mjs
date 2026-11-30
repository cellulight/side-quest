// store per-library audio preferences and discover local music and effects
import fs from 'node:fs/promises';
import path from 'node:path';
import { resolveLibraryPath, storablePath } from './store.mjs';

const defaults = { musicVolume: 28, effectsVolume: 44, source: null, sourceKind: 'folder' };
const cues = ['up', 'down', 'left', 'right', 'move', 'open', 'launch', 'back', 'error'];
const order = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

function preferences(store) {
  const row = store.db.prepare("SELECT value FROM settings WHERE key='audio'").get();
  return { ...defaults, ...(row && JSON.parse(row.value)) };
}

// keep sources inside the library portable while leaving external music in place
export async function updateAudio(store, patch) {
  if (!patch || typeof patch !== 'object') throw new Error('Choose valid audio settings.');
  const changes = {};
  for (const key of ['musicVolume', 'effectsVolume']) {
    if (!(key in patch)) continue;
    if (!Number.isInteger(patch[key]) || patch[key] < 0 || patch[key] > 100)
      throw new Error('Volume must be between 0 and 100.');
    changes[key] = patch[key];
  }
  if ('source' in patch) {
    if (patch.source === null)
      Object.assign(changes, { source: null, sourceKind: 'folder' });
    else {
      const file = resolveLibraryPath(store.root, patch.source);
      const stat = await fs.stat(file).catch(() => null);
      const fileOk =
        patch.sourceKind === 'file' &&
        stat?.isFile() &&
        path.extname(file).toLowerCase() === '.mp3';
      if (!(fileOk || (patch.sourceKind === 'folder' && stat?.isDirectory())))
        throw new Error('Choose an existing MP3 file or music folder.');
      Object.assign(changes, {
        source: storablePath(store.root, file),
        sourceKind: patch.sourceKind,
      });
    }
  }
  const next = { ...preferences(store), ...changes };
  store.db
    .prepare("INSERT OR REPLACE INTO settings(key,value) VALUES ('audio',?)")
    .run(JSON.stringify(next));
  return next;
}

async function trackFiles(source, kind) {
  if (kind === 'file') {
    if (!(await fs.stat(source)).isFile()) throw new Error('Missing music file');
    return [source];
  }
  const entries = await fs.readdir(source, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && path.extname(entry.name).toLowerCase() === '.mp3')
    .map((entry) => path.join(source, entry.name))
    .sort((a, b) => order.compare(a, b) || a.localeCompare(b));
}

// scan the selected directory only so effect files stay out of the playlist
export async function audioState(store, localMedia) {
  const prefs = preferences(store);
  const musicFolder = path.join(store.root, 'Music');
  const effectsFolder = path.join(musicFolder, 'Effects');
  await fs.mkdir(effectsFolder, { recursive: true });
  const sourcePath = prefs.source
    ? resolveLibraryPath(store.root, prefs.source)
    : musicFolder;
  const tracks = [];
  let sourceError = '';
  try {
    const filenames = await trackFiles(sourcePath, prefs.sourceKind);
    for (const filename of filenames) {
      const url = localMedia(filename);
      if (url) tracks.push({ title: path.basename(filename, path.extname(filename)), url });
    }
  } catch {
    sourceError =
      'The music source is unavailable. Reconnect its drive or choose another source.';
  }
  const effects = {};
  const files = await fs.readdir(effectsFolder, { withFileTypes: true });
  // prefer wave files when a cue has both supported formats
  for (const cue of cues) {
    const match = ['wav', 'mp3']
      .map((ext) =>
        files.find((file) => file.isFile() && file.name.toLowerCase() === cue + '.' + ext),
      )
      .find(Boolean);
    if (match) effects[cue] = localMedia(path.join(effectsFolder, match.name));
  }
  return { ...prefs, musicFolder, effectsFolder, sourcePath, sourceError, tracks, effects };
}
