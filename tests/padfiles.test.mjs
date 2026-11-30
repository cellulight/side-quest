// check supported files, folder navigation, and pagination in the controller picker

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { FileBrowser } from '../electron/browse.mjs';

function fixture(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sidequest-picker-'));
  const root = path.join(base, 'library');
  for (const sub of [
    'Games/GBA',
    'Games/N64',
    'Games/PC-Recomps',
    'Emulators/N64',
    'Media',
    'Other',
  ])
    fs.mkdirSync(path.join(root, sub), { recursive: true });
  const browser = new FileBrowser({
    getLibraryRoot: () => root,
    driveRoots: [base, path.join(base, 'absent-drive')],
    homeDirectory: base,
  });
  t.after(() => {
    if (
      path.dirname(base) !== os.tmpdir() ||
      !path.basename(base).startsWith('sidequest-picker-')
    )
      throw new Error('Unexpected cleanup location.');
    fs.rmSync(base, { recursive: true, force: true });
  });
  return { base, root, browser };
}

test('controller picker opens the matching system folder and filters supported files', async (t) => {
  const { root, browser } = fixture(t);
  const folder = path.join(root, 'Games', 'GBA');
  fs.mkdirSync(path.join(folder, 'Folder 2'));
  for (const name of [
    'Game 10.GBA',
    'Game 2.gba',
    'Original.gb',
    'Game.sav',
    'not-a-game.txt',
    'pc.exe',
  ])
    fs.writeFileSync(path.join(folder, name), 'fixture');
  const result = await browser.browse({ kind: 'rom', system: 'gba' });
  assert.equal(result.path, folder);
  assert.equal(result.parent, path.dirname(folder));
  assert.deepEqual(
    result.entries.map((entry) => entry.name),
    ['Folder 2', 'Game 2.gba', 'Game 10.GBA', 'Original.gb'],
  );
  assert.equal(result.entries[0].directory, true);
  assert.equal(result.entries[1].directory, false);
});

test('remembers per-system context without leaking a previous system or library location', async (t) => {
  const { root, browser } = fixture(t);
  const selected = path.join(root, 'Other');
  await browser.browse({ kind: 'rom', system: 'n64', path: selected });
  assert.equal((await browser.browse({ kind: 'rom', system: 'n64' })).path, selected);
  assert.equal(
    (await browser.browse({ kind: 'rom', system: 'gba' })).path,
    path.join(root, 'Games', 'GBA'),
  );
  assert.equal(
    (await browser.browse({ kind: 'emulator', system: 'n64' })).path,
    path.join(root, 'Emulators', 'N64'),
  );
  assert.equal(
    (await browser.browse({ kind: 'native' })).path,
    path.join(root, 'Games', 'PC-Recomps'),
  );
});

test('directory selection hides files; available drives omit missing roots', async (t) => {
  const { root, base, browser } = fixture(t);
  fs.writeFileSync(path.join(root, 'program.exe'), 'fixture');
  const folder = await browser.browse({ directory: true });
  assert.equal(folder.path, root);
  assert.ok(folder.entries.every((entry) => entry.directory));
  const drives = await browser.browse({ directory: true, drives: true });
  assert.equal(drives.path, null);
  assert.deepEqual(drives.entries, [{ name: base, path: base, directory: true }]);
});

test('missing folders and invalid paths produce actionable errors; stale history falls back', async (t) => {
  const { root, browser } = fixture(t);
  const temporary = path.join(root, 'temporary');
  fs.mkdirSync(temporary);
  await browser.browse({ kind: 'image', path: temporary });
  fs.rmdirSync(temporary);
  assert.equal((await browser.browse({ kind: 'image' })).path, path.join(root, 'Media'));
  await assert.rejects(browser.browse({ path: temporary }), /missing or unavailable/);
  await assert.rejects(browser.browse({ path: '../relative' }), /absolute/);
  await assert.rejects(browser.browse({ kind: 'script' }), /supported file/);
});

test('file context starts in its parent and large results are bounded with an explicit flag', async (t) => {
  const { root, browser } = fixture(t);
  const folder = path.join(root, 'Media');
  fs.writeFileSync(path.join(folder, 'photo.png'), 'fixture');
  assert.equal(
    (await browser.browse({ kind: 'image', path: path.join(folder, 'photo.png') })).path,
    folder,
  );
  for (let index = 0; index < 1001; index++)
    fs.writeFileSync(path.join(folder, `screen-${index}.jpg`), 'fixture');
  const result = await browser.browse({ kind: 'image' });
  assert.equal(result.entries.length, 1000);
  assert.equal(result.truncated, true);
});
