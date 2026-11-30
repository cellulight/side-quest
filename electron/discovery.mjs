// find the selected console emulator inside its portable library folder

import fs from 'node:fs';
import path from 'node:path';
import { resolveLibraryPath, storablePath } from './store.mjs';
import builtins from './builtins.json' with { type: 'json' };

export function romExtensions(store, system) {
  if (!system)
    return [
      ...new Set(
        [...builtins, ...(store?.customSystems() ?? [])].flatMap((item) => item.extensions),
      ),
    ];
  return store
    ? store.systemDefinition(system).extensions
    : (builtins.find((item) => item.id === system)?.extensions ?? []);
}

export function systemFolder(store, system, kind = 'Emulators') {
  if (!['Games', 'Emulators'].includes(kind)) throw new Error('Choose a valid folder.');
  return path.join(store.root, kind, store.systemFolderName(system));
}

// search release subfolders in order of distance from the emulator folder
function locate(folder, names, isIgnored) {
  let directories = [folder];
  for (let depth = 0; depth < 4; depth++) {
    const next = [];
    for (const dir of directories) {
      let entries;
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const name of names) {
        const hit = entries.find(
          (entry) => entry.isFile() && entry.name.toLowerCase() === name,
        );
        if (hit) {
          const file = path.join(dir, hit.name);
          if (!isIgnored(file)) return file;
        }
      }
      for (const entry of entries)
        if (entry.isDirectory() && !entry.isSymbolicLink())
          next.push(path.join(dir, entry.name));
    }
    directories = next.sort().slice(0, 180);
  }
}

export function detectEmulator(store, system) {
  const games = systemFolder(store, system, 'Games');
  const folder = systemFolder(store, system);
  if (system === 'pc') return { status: 'native', folder: games, games };
  const { emulatorName: name, filenames } = store.systemDefinition(system);
  const profiles = store.db
    .prepare('SELECT data FROM emulators ORDER BY rowid')
    .all()
    .map((row) => JSON.parse(row.data))
    .filter((e) => e.system === system);
  const existing = profiles.find((e) =>
    fs
      .statSync(resolveLibraryPath(store.root, e.path), { throwIfNoEntry: false })
      ?.isFile(),
  );
  if (existing)
    return { status: 'ready', folder, games, emulator: existing, name: existing.name };
  const candidates = [
    ...new Set([
      ...profiles.map((profile) => path.basename(profile.path).toLowerCase()),
      ...filenames,
    ]),
  ];
  const ignored = store.db.prepare(
    'SELECT 1 FROM ignored_emulators WHERE system=? AND path=?',
  );
  const executable = locate(folder, candidates, (file) =>
    ignored.get(system, storablePath(store.root, file)),
  );
  if (!executable)
    return {
      status: 'missing',
      folder,
      games,
      name: profiles[0]?.name || name,
      expected: candidates[0],
    };
  const previous =
    profiles.find(
      (profile) =>
        path.basename(profile.path).toLowerCase() ===
        path.basename(executable).toLowerCase(),
    ) ?? profiles.find((profile) => profile.name === name);
  const emulator = store.saveEmulator({
    id: previous?.id,
    system,
    path: executable,
    name: previous?.name || name,
    args: previous?.args,
  });
  return { status: 'ready', folder, games, name: emulator.name, emulator };
}
