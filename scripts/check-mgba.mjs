// verify emulator discovery by running a cartridge that writes to save memory

import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { PlayerLibrary } from '../electron/profiles.mjs';
import { detectEmulator, systemFolder } from '../electron/discovery.mjs';
import { GameLauncher } from '../electron/launcher.mjs';

if (!process.argv[2]) throw new Error('Pass the extracted portable mGBA folder.');
const root = path.resolve('test-results', 'mgba-' + Date.now());
const store = new PlayerLibrary(root);
const detected = detectEmulator(store, 'gba');
assert.equal(detected.status, 'missing');
await fs.cp(path.resolve(process.argv[2]), path.join(detected.folder, 'portable'), {
  recursive: true,
});
const { emulator } = detectEmulator(store, 'gba');
assert.ok(emulator);

// the cartridge writes a known byte to save memory so the test can prove the code ran
const rom = Buffer.alloc(32768);
rom.writeUInt32LE(0xea00002e, 0); // skip the cartridge header and start the arm program
rom.write('SIDEQUEST', 0xa0);
rom.write('ASQE01', 0xac);
rom[0xb2] = 0x96;
rom[0xbd] = (-0x19 - rom.subarray(0xa0, 0xbd).reduce((sum, b) => sum + b, 0)) & 255;
[0xe3a0040e, 0xe3a01053, 0xe5c01000, 0xeafffffe].forEach((word, index) =>
  rom.writeUInt32LE(word, 0xc0 + index * 4),
);
rom.write('SRAM_V113', 0x180);
const gamePath = path.join(systemFolder(store, 'gba', 'Games'), 'SideQuest-test.gba');
await fs.writeFile(gamePath, rom);
const game = store.importGame({
  system: 'gba',
  kind: 'rom',
  path: gamePath,
  title: 'Side Quest test cartridge',
  emulatorId: emulator.id,
});
let finished;
const returned = new Promise((resolve) => {
  finished = resolve;
});
const launcher = new GameLauncher(store, { onExit: finished });
let child;
try {
  await launcher.launch({ gameId: game.id });
  child = launcher.active.get(game.id);
  await new Promise((resolve) => setTimeout(resolve, 3500));
  const pid = Number(child.pid);
  assert.ok(Number.isInteger(pid));

  // close the emulator through its own window so it can flush the save file
  const windowTitle = execFileSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-Command',
      '(Get-Process -Id ' +
        pid +
        ').MainWindowTitle; (Get-Process -Id ' +
        pid +
        ').CloseMainWindow()',
    ],
    { encoding: 'utf8', windowsHide: true },
  );
  console.log(windowTitle.trim());
  await Promise.race([
    returned,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error('mGBA did not return')), 8000).unref(),
    ),
  ]);
  const save = await fs.readFile(gamePath.replace('.gba', '.sav'));
  assert.equal(save[0], 0x53, 'Cartridge program executed and mGBA saved its SRAM');
  assert.ok(store.getGame(game.id).lastPlayed);
  console.log(
    'PASS: detected extracted mGBA, executed original cartridge, verified SRAM and recorded return',
  );
} finally {
  if (child && child.exitCode === null) child.kill();
  launcher.dispose();
  store.close();
}
