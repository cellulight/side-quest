// verify imports, edits, backups, and persistence in isolated libraries

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { LibraryStore, resolveLibraryPath, storablePath } from '../electron/store.mjs';

function fixture(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sidequest-store-test-'));
  let store = new LibraryStore(path.join(base, 'library'));
  t.after(() => {
    try {
      store.close();
    } catch {}
    if (
      path.dirname(base) !== os.tmpdir() ||
      !path.basename(base).startsWith('sidequest-store-test-')
    )
      throw new Error('Unexpected cleanup location.');
    fs.rmSync(base, { recursive: true, force: true });
  });
  const rom = path.join(store.root, 'Games', 'N64', 'Example Game (USA) [!].z64');
  fs.writeFileSync(rom, 'test ROM placeholder');
  const emulator = store.saveEmulator({
    name: 'Test emulator',
    system: 'n64',
    path: process.execPath,
    args: ['{rom}'],
  });
  const input = {
    title: '',
    system: 'n64',
    kind: 'rom',
    path: rom,
    emulatorId: emulator.id,
  };
  return {
    get store() {
      return store;
    },
    set store(value) {
      store = value;
    },
    base,
    rom,
    emulator,
    input,
  };
}

test('removing an emulator reuses an equivalent profile or detaches the installation', (t) => {
  const f = fixture(t);
  const game = f.store.importGame(f.input);
  const duplicate = f.store.saveEmulator({ ...f.emulator, id: undefined });
  f.store.removeEmulator({ id: f.emulator.id });
  assert.equal(f.store.getGame(game.id).installations[0].emulatorId, duplicate.id);
  f.store.removeEmulator({ id: duplicate.id });
  const [installation] = f.store.getGame(game.id).installations;
  assert.equal(installation.emulatorId, undefined);
  assert.equal(installation.system, 'n64');
  assert.ok(fs.existsSync(f.rom));
  const next = f.store.saveEmulator({ ...f.emulator, id: undefined });
  f.store.repairInstallation({ id: installation.id, emulatorId: next.id });
  assert.equal(f.store.getGame(game.id).installations[0].emulatorId, next.id);
});

test('SQLite library persists games, favorites, notes and session history across restarts', (t) => {
  const f = fixture(t);
  const game = f.store.importGame(f.input);
  assert.equal(game.title, 'Example Game');
  f.store.updateGame({
    id: game.id,
    patch: { favorite: true, notes: 'Try the second route.' },
  });
  f.store.recordSession(game.id, 90);
  const root = f.store.root;
  f.store.close();
  f.store = new LibraryStore(root);
  const restored = f.store.getGame(game.id);
  assert.equal(restored.favorite, true);
  assert.equal(restored.notes, 'Try the second route.');
  assert.equal(restored.playtime, 90);
  assert.ok(restored.lastPlayed);
  assert.equal(restored.installations.length, 1);
});

test('one game groups multiple installations and duplicate paths do not duplicate records', (t) => {
  const f = fixture(t);
  const game = f.store.importGame(f.input);
  const duplicate = f.store.importGame(f.input);
  assert.equal(duplicate.id, game.id);
  const second = f.store.importGame({
    title: game.title,
    system: 'pc',
    kind: 'native',
    path: process.execPath,
    gameId: game.id,
    args: ['--version'],
  });
  assert.equal(second.installations.length, 2);
  assert.equal(f.store.snapshot().games.length, 1);
  assert.equal(second.system, 'n64');
});

test('managed paths survive moving the complete library root', (t) => {
  const f = fixture(t);
  const game = f.store.importGame(f.input);
  assert.equal(game.installations[0].path, 'Games/N64/Example Game (USA) [!].z64');
  const cover = path.join(f.store.root, 'Media', 'cached-cover.jpg');
  fs.writeFileSync(cover, 'image fixture');
  const enriched = f.store.applyMetadata(game.id, {
    cover,
    screenshots: [cover, 'https://example.com/remote.jpg'],
  });
  assert.equal(enriched.cover, 'Media/cached-cover.jpg');
  assert.equal(enriched.screenshots[1], 'https://example.com/remote.jpg');
  const oldRoot = f.store.root;
  f.store.close();
  const movedRoot = path.join(f.base, 'moved-library');
  fs.renameSync(oldRoot, movedRoot);
  f.store = new LibraryStore(movedRoot);
  assert.equal(
    fs.existsSync(
      resolveLibraryPath(f.store.root, f.store.getGame(game.id).installations[0].path),
    ),
    true,
  );
  assert.equal(
    fs.existsSync(resolveLibraryPath(f.store.root, f.store.getGame(game.id).cover)),
    true,
  );
  assert.equal(f.store.snapshot().settings.libraryRoot, movedRoot);
});

test('metadata refresh preserves manual choices and local notes', (t) => {
  const f = fixture(t);
  const game = f.store.importGame(f.input);
  f.store.applyMetadata(game.id, {
    title: 'Matched title',
    description: 'Remote description',
    rating: 91,
  });
  f.store.updateGame({
    id: game.id,
    patch: {
      cover: 'Media/my-cover.png',
      title: 'My title',
      notes: 'Local notes',
      favorite: true,
    },
  });
  const refreshed = f.store.applyMetadata(game.id, {
    title: 'Overwritten title',
    cover: 'https://example.com/cover.jpg',
    description: 'New description',
    notes: 'Bad overwrite',
    favorite: false,
  });
  assert.equal(refreshed.title, 'My title');
  assert.equal(refreshed.cover, 'Media/my-cover.png');
  assert.equal(refreshed.description, 'New description');
  assert.equal(refreshed.notes, 'Local notes');
  assert.equal(refreshed.favorite, true);
  assert.equal('_manualFields' in refreshed, false);
});

test('backup includes committed WAL changes and opens as an independent database', (t) => {
  const f = fixture(t);
  const game = f.store.importGame(f.input);
  f.store.updateGame({ id: game.id, patch: { notes: 'Backup content' } });
  const backup = f.store.backup();
  const db = new DatabaseSync(backup.path, { readOnly: true });
  try {
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    assert.equal(
      JSON.parse(db.prepare('SELECT data FROM games WHERE id=?').get(game.id).data).notes,
      'Backup content',
    );
  } finally {
    db.close();
  }
});

test('removing a library entry leaves source ROMs untouched; demos never have installations', (t) => {
  const f = fixture(t);
  const game = f.store.importGame(f.input);
  f.store.removeGame({ id: game.id });
  assert.equal(fs.existsSync(f.rom), true);
  assert.equal(f.store.snapshot().games.length, 0);
  f.store.seedDemo([
    {
      id: 'preview',
      title: 'Preview',
      system: 'n64',
      description: 'Example',
      installations: [{ path: 'fake' }],
    },
  ]);
  const demo = f.store.snapshot().games[0];
  assert.equal(demo.demo, true);
  assert.deepEqual(demo.installations, []);
  f.store.clearDemo();
  assert.equal(f.store.snapshot().games.length, 0);
});

test('rejects invalid paths, missing emulators, invalid arguments and unsafe external link schemes', (t) => {
  const f = fixture(t);
  assert.throws(() => resolveLibraryPath(f.store.root, '../escape'), /inside/);
  assert.throws(() => f.store.importGame({ ...f.input, path: 'missing.z64' }), /not found/);
  assert.throws(
    () => f.store.importGame({ ...f.input, emulatorId: 'missing' }),
    /Add an emulator/,
  );
  assert.throws(
    () =>
      f.store.saveEmulator({
        name: 'Broken',
        system: 'n64',
        path: process.execPath,
        args: 'quoted command',
      }),
    /list/,
  );
  const game = f.store.importGame(f.input);
  assert.throws(
    () =>
      f.store.updateGame({
        id: game.id,
        patch: { links: [{ title: 'Unsafe', url: 'file:///C:/Windows' }] },
      }),
    /HTTP/,
  );
  assert.equal(storablePath(f.store.root, process.execPath), process.execPath);
});

test('repair relinks a moved file without duplicating a version and persists the new path', (t) => {
  const f = fixture(t);
  const game = f.store.importGame(f.input);
  const moved = path.join(f.store.root, 'Games', 'N64', 'Renamed.z64');
  fs.renameSync(f.rom, moved);
  const repaired = f.store.repairInstallation({
    id: game.installations[0].id,
    gameId: game.id,
    path: moved,
  });
  assert.equal(repaired.installations.length, 1);
  assert.equal(repaired.installations[0].id, game.installations[0].id);
  assert.equal(repaired.installations[0].path, 'Games/N64/Renamed.z64');
  assert.equal(f.store.importGame({ ...f.input, path: moved }).id, game.id);
  const root = f.store.root;
  f.store.close();
  f.store = new LibraryStore(root);
  assert.equal(f.store.getGame(game.id).installations[0].path, 'Games/N64/Renamed.z64');
});

test('repair rejects cross-game ids and duplicate paths without modifying the installation', (t) => {
  const f = fixture(t);
  const game = f.store.importGame(f.input);
  const otherPath = path.join(f.store.root, 'Games', 'N64', 'Other.z64');
  fs.writeFileSync(otherPath, 'placeholder');
  const other = f.store.importGame({ ...f.input, path: otherPath });
  assert.throws(
    () =>
      f.store.repairInstallation({
        id: game.installations[0].id,
        gameId: other.id,
        path: f.rom,
      }),
    /different game/,
  );
  assert.throws(
    () => f.store.repairInstallation({ id: game.installations[0].id, path: otherPath }),
    /already linked/,
  );
  assert.equal(f.store.getGame(game.id).installations[0].path, game.installations[0].path);
  const wrongSystem = f.store.saveEmulator({
    system: 'ps2',
    name: 'Wrong system',
    path: process.execPath,
  });
  assert.throws(
    () =>
      f.store.repairInstallation({
        id: game.installations[0].id,
        emulatorId: wrongSystem.id,
      }),
    /installation’s system/,
  );
});

test('household reviews and star ratings validate, persist, back up, and survive metadata refresh', (t) => {
  const f = fixture(t);
  const game = f.store.importGame(f.input);
  f.store.updateGame({
    id: game.id,
    patch: {
      personalRating: 5,
      review: 'A household favorite.',
      notes: 'Find the hidden exit.',
    },
  });
  f.store.applyMetadata(game.id, {
    rating: 92,
    personalRating: 1,
    review: 'Provider must not replace this.',
  });
  const root = f.store.root;
  f.store.close();
  f.store = new LibraryStore(root);
  const restored = f.store.getGame(game.id);
  assert.equal(restored.personalRating, 5);
  assert.equal(restored.review, 'A household favorite.');
  assert.equal(restored.rating, 92);
  assert.equal(restored.notes, 'Find the hidden exit.');
  for (const personalRating of [0, 6, 2.5, '5'])
    assert.throws(
      () => f.store.updateGame({ id: game.id, patch: { personalRating } }),
      /1 to 5/,
    );
  assert.throws(
    () => f.store.updateGame({ id: game.id, patch: { review: 'x'.repeat(4001) } }),
    /4000/,
  );
  const backup = f.store.backup();
  const db = new DatabaseSync(backup.path, { readOnly: true });
  try {
    assert.equal(
      JSON.parse(db.prepare('SELECT data FROM games WHERE id=?').get(game.id).data).review,
      restored.review,
    );
  } finally {
    db.close();
  }
  assert.equal(
    f.store.updateGame({ id: game.id, patch: { personalRating: null } }).personalRating,
    undefined,
  );
});

test('adding a real file to showcase adopts the entry and preserves versions and portable artwork', (t) => {
  const f = fixture(t);
  const bundled = path.join(f.base, 'bundled-cover.svg');
  fs.writeFileSync(bundled, '<svg xmlns="http://www.w3.org/2000/svg"/>');
  f.store.seedDemo([
    {
      id: 'adopt',
      title: 'Showcase title',
      system: 'n64',
      description: 'Example description',
      cover: bundled,
      hero: bundled,
    },
  ]);
  const game = f.store.importGame({ ...f.input, gameId: 'demo-adopt' });
  assert.equal(game.demo, false);
  assert.equal(game.title, 'Showcase title');
  assert.ok(game.cover.startsWith('Media/showcase/'));
  assert.equal(
    fs.readFileSync(resolveLibraryPath(f.store.root, game.cover), 'utf8'),
    fs.readFileSync(bundled, 'utf8'),
  );
  f.store.importGame({
    title: game.title,
    system: 'pc',
    kind: 'native',
    path: process.execPath,
    gameId: game.id,
  });
  f.store.clearDemo();
  assert.equal(f.store.getGame(game.id).installations.length, 2);
  f.store.seedDemo([{ id: 'adopt', title: 'Reset attempt', system: 'n64' }]);
  assert.equal(f.store.getGame(game.id).demo, false);
  assert.equal(f.store.getGame(game.id).title, 'Showcase title');
});

test('managed import copies once, deduplicates concurrent repeats, and keeps originals untouched', async (t) => {
  const f = fixture(t);
  const external = path.join(f.base, 'Outside game.z64');
  fs.writeFileSync(external, 'external content');
  const input = { ...f.input, path: external, copyIntoLibrary: true };
  const [first, repeated] = await Promise.all([
    f.store.importGame(input),
    f.store.importGame(input),
  ]);
  assert.equal(first.id, repeated.id);
  assert.equal(first.title, 'Outside game');
  assert.ok(first.installations[0].path.startsWith('Games/N64/Managed/'));
  assert.equal(fs.readFileSync(external, 'utf8'), 'external content');
  assert.equal(
    fs.readFileSync(resolveLibraryPath(f.store.root, first.installations[0].path), 'utf8'),
    'external content',
  );
  assert.equal(f.store.snapshot().games.length, 1);
  assert.equal(
    fs.readdirSync(path.join(f.store.root, 'Games', 'N64', 'Managed')).length,
    1,
  );
  const root = f.store.root;
  f.store.close();
  f.store = new LibraryStore(root);
  assert.equal((await f.store.importGame(input)).id, first.id);
});

test('managed import never overwrites a colliding destination or copies companion-file formats', async (t) => {
  const f = fixture(t);
  const fingerprint = createHash('sha256').update(fs.readFileSync(f.rom)).digest('hex');
  const folder = path.join(f.store.root, 'Games', 'N64', 'Managed');
  fs.mkdirSync(folder, { recursive: true });
  const occupied = path.join(folder, `${fingerprint}.z64`);
  fs.writeFileSync(occupied, 'existing different data');
  await assert.rejects(
    f.store.importGame({ ...f.input, copyIntoLibrary: true }),
    /different data/,
  );
  assert.equal(fs.readFileSync(occupied, 'utf8'), 'existing different data');
  assert.equal(
    fs.readdirSync(folder).filter((name) => name.endsWith('.partial')).length,
    0,
  );
  for (const extension of [
    '.cue',
    '.m3u',
    '.bin',
    '.img',
    '.mdf',
    '.wbfs',
    '.dol',
    '.elf',
    '.xbe',
    '.zip',
    '.7z',
  ]) {
    const companion = path.join(f.base, `companion${extension}`);
    fs.writeFileSync(companion, 'fixture');
    await assert.rejects(
      f.store.importGame({ ...f.input, path: companion, copyIntoLibrary: true }),
      /single-file ROMs/,
    );
  }
  await assert.rejects(
    f.store.importGame({
      title: 'PC',
      system: 'pc',
      kind: 'native',
      path: process.execPath,
      copyIntoLibrary: true,
    }),
    /single-file ROMs/,
  );
  assert.equal(f.store.snapshot().games.length, 0);
});

test('copying an already-linked external ROM repairs its existing version instead of duplicating it', async (t) => {
  const f = fixture(t);
  const external = path.join(f.base, 'Linked.z64');
  fs.writeFileSync(external, 'linked fixture');
  const game = f.store.importGame({ ...f.input, path: external });
  const copied = await f.store.importGame({
    ...f.input,
    path: external,
    copyIntoLibrary: true,
  });
  assert.equal(copied.id, game.id);
  assert.equal(copied.installations[0].id, game.installations[0].id);
  assert.equal(copied.installations.length, 1);
  assert.ok(copied.installations[0].path.startsWith('Games/N64/Managed/'));
  assert.ok(fs.existsSync(external));
});
