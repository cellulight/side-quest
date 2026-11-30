// verify launch arguments, process tracking, and play history

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LibraryStore } from '../electron/store.mjs';
import { buildLaunchCommand, GameLauncher } from '../electron/launcher.mjs';

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sidequest-launch-test-'));
  const store = new LibraryStore(root);
  t.after(() => {
    store.close();
    if (
      path.dirname(root) !== os.tmpdir() ||
      !path.basename(root).startsWith('sidequest-launch-test-')
    )
      throw new Error('Unexpected cleanup location.');
    fs.rmSync(root, { recursive: true, force: true });
  });
  return { store, root };
}

test('ROM arguments preserve spaces and shell characters literally', (t) => {
  const { store, root } = fixture(t);
  const rom = path.join(root, 'Games', 'N64', 'Name & thing.z64');
  fs.writeFileSync(rom, 'placeholder');
  const emulator = store.saveEmulator({
    system: 'n64',
    path: process.execPath,
    name: 'Test',
    args: ['--game', '{rom}', '--literal=$(nope);&'],
  });
  const game = store.importGame({
    title: 'Game',
    system: 'n64',
    kind: 'rom',
    path: rom,
    emulatorId: emulator.id,
  });
  const command = buildLaunchCommand(store, { gameId: game.id });
  assert.deepEqual(command.args, ['--game', rom, '--literal=$(nope);&']);
  assert.equal(command.executable, process.execPath);
  assert.equal(command.cwd, path.dirname(process.execPath));
});

test('launches a real process, rejects duplicate launch, and records return to launcher', async (t) => {
  const { store } = fixture(t);
  const game = store.importGame({
    title: 'Test process',
    system: 'pc',
    kind: 'native',
    path: process.execPath,
    args: ['-e', 'setTimeout(() => {}, 150)'],
  });
  let exitResolve;
  const exit = new Promise((resolve) => {
    exitResolve = resolve;
  });
  const launcher = new GameLauncher(store, { onExit: exitResolve });
  assert.deepEqual(await launcher.launch({ gameId: game.id }), { started: true });
  await assert.rejects(launcher.launch({ gameId: game.id }), /already running/);
  const event = await exit;
  assert.equal(event.gameId, game.id);
  assert.equal(event.error, undefined);
  assert.equal(launcher.active.size, 0);
  assert.ok(store.getGame(game.id).lastPlayed);
});

test('nonzero process exits return a meaningful error', async (t) => {
  const { store } = fixture(t);
  const game = store.importGame({
    title: 'Test failure',
    system: 'pc',
    kind: 'native',
    path: process.execPath,
    args: ['-e', 'process.exit(7)'],
  });
  let exitResolve;
  const exit = new Promise((resolve) => {
    exitResolve = resolve;
  });
  const launcher = new GameLauncher(store, { onExit: exitResolve });
  await launcher.launch({ gameId: game.id });
  assert.match((await exit).error, /code 7/);
});

test('missing files and showcase entries cannot launch', async (t) => {
  const { store, root } = fixture(t);
  const rom = path.join(root, 'Games', 'N64', 'gone.z64');
  fs.writeFileSync(rom, 'placeholder');
  const emulator = store.saveEmulator({
    system: 'n64',
    path: process.execPath,
    args: ['{rom}'],
  });
  const game = store.importGame({
    title: 'Missing',
    system: 'n64',
    kind: 'rom',
    path: rom,
    emulatorId: emulator.id,
  });
  fs.unlinkSync(rom);
  const launcher = new GameLauncher(store);
  await assert.rejects(launcher.launch({ gameId: game.id }), /moved or is missing/);
  store.seedDemo([{ id: 'preview', title: 'Preview', description: '', system: 'n64' }]);
  await assert.rejects(launcher.launch({ gameId: 'demo-preview' }), /Showcase/);
  assert.equal(launcher.active.size, 0);
});
