// verify a cartridge launch and normal exit with a real snes emulator

import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { LibraryStore } from '../electron/store.mjs';
import { GameLauncher } from '../electron/launcher.mjs';

const root = path.resolve('.tools/snes9x');

// pass the snes9x executable as the first argument if it lives elsewhere
const executable = path.resolve(process.argv[2] || path.join(root, 'app/snes9x-x64.exe'));
if (!fs.existsSync(executable))
  throw new Error('Download official Snes9x into .tools/snes9x/app first.');
const runName = `smoke-${Date.now()}`;
const runRoot = path.join(root, runName);
const store = new LibraryStore(runRoot);
const romPath = path.join(runRoot, 'Games', 'SNES', `${runName}.sfc`);
const marker = Buffer.from(`SIDEQUEST:${runName}:OK`, 'ascii');
const rom = Buffer.alloc(32768, 0xea);
const program = [0x78, 0xd8, 0xa2, 0xff, 0x9a]; // sei; cld; ldx #$ff; txs, reset starts in emulation mode
for (let i = 0; i < marker.length; i += 1)
  program.push(0xa9, marker[i], 0x8f, i, 0x00, 0x70); // lda byte; sta $700000+i (lorom sram)
program.push(0xa9, 0x80, 0x8d, 0x00, 0x21); // force blank
program.push(0xa9, 0x00, 0x8d, 0x21, 0x21); // cgram color 0
program.push(0xa9, 0xe0, 0x8d, 0x22, 0x21, 0xa9, 0x03, 0x8d, 0x22, 0x21); // bright green backdrop
program.push(0xa9, 0x00, 0x8d, 0x2c, 0x21); // no main-screen layers: backdrop only
program.push(0xa9, 0x0f, 0x8d, 0x00, 0x21, 0x80, 0xfe); // unblank; bra forever
Buffer.from(program).copy(rom);
rom.fill(0, 0x7fc0);
rom.write('SIDE QUEST SMOKE TEST ', 0x7fc0, 'ascii');
rom[0x7fd5] = 0x20; // lorom, slow rom
rom[0x7fd6] = 0x02; // rom + sram + battery
rom[0x7fd7] = 0x05; // 32 kib rom
rom[0x7fd8] = 0x01; // 2 kib sram
rom[0x7fd9] = 0x01; // ntsc
for (const offset of [0x7fea, 0x7fee, 0x7ffa, 0x7ffc, 0x7ffe])
  rom.writeUInt16LE(0x8000, offset);
const checksum = (rom.reduce((sum, byte) => sum + byte, 0) + 510) & 0xffff;
rom.writeUInt16LE(checksum ^ 0xffff, 0x7fdc);
rom.writeUInt16LE(checksum, 0x7fde);
fs.writeFileSync(romPath, rom);
const emulator = store.saveEmulator({
  name: 'Snes9x 1.63 integration test',
  system: 'snes',
  path: executable,
  args: ['{rom}'],
});
const game = store.importGame({
  title: 'Side Quest original SNES smoke test',
  system: 'snes',
  kind: 'rom',
  path: romPath,
  emulatorId: emulator.id,
});
let resolveExit;
const exited = new Promise((resolve) => {
  resolveExit = resolve;
});
const launcher = new GameLauncher(store, { onExit: resolveExit });
const launchResult = await launcher.launch({ gameId: game.id });
console.log(
  JSON.stringify({
    phase: 'running',
    pid: launcher.active.get(game.id)?.pid,
    runRoot,
    romPath,
    marker: marker.toString(),
    launchResult,
  }),
);
let timedOut = false;
const timeout = setTimeout(() => {
  timedOut = true;
  console.error('Timed out waiting for normal emulator exit.');
  launcher.active.get(game.id)?.kill();
}, 45000);

// close the emulator once the green backdrop appears
const event = await exited;
clearTimeout(timeout);
function allFiles(directory, depth = 0) {
  if (depth > 5) return [];
  return fs
    .readdirSync(directory, { withFileTypes: true })
    .flatMap((entry) =>
      entry.isDirectory()
        ? allFiles(path.join(directory, entry.name), depth + 1)
        : [path.join(directory, entry.name)],
    );
}

// find the save written for this run and compare it with the cartridge marker
const candidates = allFiles(root).filter((file) => file.endsWith(`${runName}.srm`));
const sram = candidates.find((file) =>
  fs.readFileSync(file).subarray(0, marker.length).equals(marker),
);
const persisted = store.getGame(game.id);
const report = {
  passed: !!sram && !event.error && !event.signal && !timedOut,
  timedOut,
  emulator: 'Snes9x 1.63 Windows x64',
  executable,
  executableSHA256: createHash('sha256').update(fs.readFileSync(executable)).digest('hex'),
  generatedROM: romPath,
  romSHA256: createHash('sha256').update(rom).digest('hex'),
  marker: marker.toString(),
  sram: sram || null,
  launchResult,
  exitEvent: event,
  recordedPlaytime: persisted.playtime,
  lastPlayed: persisted.lastPlayed,
  checkedAt: new Date().toISOString(),
};
fs.mkdirSync('test-results', { recursive: true });
fs.writeFileSync('test-results/snes9x-integration.json', JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
store.close();
if (!report.passed) process.exitCode = 1;
