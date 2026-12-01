// regressions for portable console registration and platform-specific imports

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LibraryStore } from '../electron/store.mjs';
import { FileBrowser } from '../electron/browse.mjs';
import { detectEmulator, systemFolder } from '../electron/discovery.mjs';
import { buildLaunchCommand } from '../electron/launcher.mjs';

function library(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sidequest-systems-'));
  const store = new LibraryStore(root);
  t.after(() => {
    store.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  return {
    root,
    store,
    picker: new FileBrowser({ getLibraryRoot: () => root, getStore: () => store }),
  };
}

test('Wii U, DS and Switch detect their emulator, filter ROMs and build launch arguments', async (t) => {
  const { store, picker } = library(t);
  for (const [system, exe, rom, args] of [
    ['wiiu', 'Cemu.exe', 'sample.wua', ['-f', '-g']],
    ['nds', 'melonDS.exe', 'sample.nds', ['-f']],
    ['switch', 'Ryujinx.exe', 'sample.nsp', ['--fullscreen']],
  ]) {
    const gameFolder = systemFolder(store, system, 'Games');
    const gamePath = path.join(gameFolder, rom);
    fs.writeFileSync(gamePath, 'test input');
    fs.writeFileSync(path.join(gameFolder, 'save.sav'), '');
    assert.equal(detectEmulator(store, system).status, 'missing');
    const emulator = path.join(systemFolder(store, system), exe);
    fs.writeFileSync(emulator, 'test discovery fixture');
    const profile = detectEmulator(store, system).emulator;
    const files = await picker.browse({ kind: 'rom', system });
    assert.equal(files.path, gameFolder);
    assert.deepEqual(
      files.entries.map((file) => file.name),
      [rom],
    );
    const game = store.importGame({
      system,
      path: gamePath,
      kind: 'rom',
      emulatorId: profile.id,
    });
    const command = buildLaunchCommand(store, { gameId: game.id });
    assert.equal(command.executable, emulator);
    assert.deepEqual(command.args, [...args, gamePath]);
  }
});

test('custom artwork, file filters, managed imports and emulator profiles survive reopening a library', async (t) => {
  const { store, root, picker } = library(t);
  const emulatorPath = path.join(root, 'Example.exe');
  fs.writeFileSync(emulatorPath, 'test discovery fixture');
  const imagePath = path.resolve('public/art/hardware/nes.png');
  const input = {
    name: 'Example Console',
    short: 'EX',
    extensions: ['.NES', 'nes', 'cue'],
    emulatorPath,
    imagePath,
  };
  const system = store.registerSystem(input);
  assert.ok(!path.isAbsolute(system.imagePath));
  assert.deepEqual(
    fs.readFileSync(path.join(root, system.imagePath)),
    fs.readFileSync(imagePath),
  );
  assert.deepEqual(system.extensions, ['nes', 'cue']);
  const folder = systemFolder(store, system.id, 'Games');
  const file = path.join(folder, 'Fixture.nes');
  fs.writeFileSync(file, 'test rom');
  fs.writeFileSync(path.join(folder, 'Fixture.sav'), 'save');
  const found = await picker.browse({ kind: 'rom', system: system.id });
  assert.equal(found.path, folder);
  assert.deepEqual(
    found.entries.map((entry) => entry.name),
    ['Fixture.nes'],
  );
  const profile = detectEmulator(store, system.id).emulator;
  const imported = await store.importGame({
    system: system.id,
    path: file,
    kind: 'rom',
    emulatorId: profile.id,
    copyIntoLibrary: true,
  });
  assert.equal(imported.installations[0].name, 'EX original');
  assert.match(imported.installations[0].path, /\/Managed\//);
  assert.throws(() => store.registerSystem(input), /already exists/);
  assert.throws(
    () => store.registerSystem({ ...input, name: 'Bad arguments', args: ['-f'] }),
    /\{rom\}/,
  );
  const reopened = new LibraryStore(root);
  try {
    assert.deepEqual(reopened.customSystems(), [system]);
    const command = buildLaunchCommand(reopened, { gameId: imported.id });
    assert.equal(command.executable, emulatorPath);
    assert.equal(fs.readFileSync(command.args[0], 'utf8'), 'test rom');
    const relocated = path.join(systemFolder(reopened, system.id), 'Example.exe');
    fs.renameSync(emulatorPath, relocated);
    assert.equal(detectEmulator(reopened, system.id).emulator.id, profile.id);
    assert.equal(
      buildLaunchCommand(reopened, { gameId: imported.id }).executable,
      relocated,
    );
  } finally {
    reopened.close();
  }
});
