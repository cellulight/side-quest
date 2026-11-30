// verify favorites and play history for each household player

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PlayerLibrary } from '../electron/profiles.mjs';

test('players share installations but preserve independent favorites and history across restart', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sq-profile-'));
  let store = new PlayerLibrary(root);
  t.after(() => {
    store.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const { id } = store.importGame({
    path: process.execPath,
    kind: 'native',
    system: 'pc',
    title: 'Test game',
  });
  store.updateGame({ id, patch: { favorite: true } });
  store.recordSession(id, 37);
  const { active } = store.addPlayer('Player Two');
  assert.equal(store.getGame(id).favorite, false);
  assert.equal(store.getGame(id).playtime, 0);
  assert.equal(store.getGame(id).installations.length, 1);
  store.recordSession(id, 12);
  store.updateGame({ id, patch: { favorite: true, notes: 'Shared note' } });
  store.updateGame({ id, patch: { favorite: false } });
  store.close();
  store = new PlayerLibrary(root);
  assert.equal(store.profiles().active, active);
  assert.equal(store.getGame(id).playtime, 12);
  assert.equal(store.getGame(id).favorite, false);
  store.selectPlayer('household');
  assert.equal(store.getGame(id).favorite, true);
  assert.equal(store.getGame(id).playtime, 37);
  assert.equal(store.getGame(id).notes, 'Shared note');
});
