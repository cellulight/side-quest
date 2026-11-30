// check portable emulator detection and recovery after a file moves

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LibraryStore } from '../electron/store.mjs';
import { detectEmulator, systemFolder } from '../electron/discovery.mjs';

test('discovery stays in the chosen system and repairs a moved detected emulator without losing its profile', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sidequest-detect-'));
  const store = new LibraryStore(root);
  t.after(() => {
    store.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const gba = systemFolder(store, 'gba');
  fs.writeFileSync(path.join(gba, 'installer.exe'), '');
  fs.writeFileSync(path.join(systemFolder(store, 'snes'), 'mGBA.exe'), '');
  assert.equal(detectEmulator(store, 'gba').status, 'missing');
  const first = path.join(gba, 'mGBA.exe');
  fs.writeFileSync(first, '');
  const profile = detectEmulator(store, 'gba').emulator;
  const nested = path.join(gba, 'mGBA portable');
  fs.mkdirSync(nested);
  fs.renameSync(first, path.join(nested, 'mGBA.exe'));
  const second = detectEmulator(store, 'gba').emulator;
  assert.equal(second.id, profile.id);
  assert.equal(second.path, 'Emulators/GBA/mGBA portable/mGBA.exe');
  assert.equal(store.snapshot().emulators.length, 1);
  assert.equal(detectEmulator(store, 'pc').status, 'native');
  store.removeEmulator({ id: profile.id });
  assert.equal(detectEmulator(store, 'gba').status, 'missing');
  assert.ok(fs.existsSync(path.join(nested, 'mGBA.exe')));
  const added = store.saveEmulator({ ...second, id: undefined });
  assert.equal(detectEmulator(store, 'gba').emulator.id, added.id);
  assert.throws(() => systemFolder(store, '../unknown'));
});
