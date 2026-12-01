// exercises console registration and import through the windows app

import { _electron as electron } from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

const folder = path.resolve('test-results', 'systems-' + Date.now());
const root = path.join(folder, 'Library');
const options = {
  args: process.argv[2] ? [] : ['.'],
  executablePath: process.argv[2] ? path.resolve(process.argv[2]) : undefined,
  env: {
    ...process.env,
    SIDEQUEST_LIBRARY_ROOT: root,
    SIDEQUEST_CONFIG_ROOT: path.join(folder, 'Config'),
    SIDEQUEST_NO_DEMO: '1',
  },
};
delete options.env.ELECTRON_RUN_AS_NODE;
await fs.mkdir(folder, { recursive: true });
let app = await electron.launch(options);
let page = await app.firstWindow();
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));

async function chooseFile(pathToFile, button) {
  // replace the native windows picker while preserving the real form and ipc
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
  }, pathToFile);
  await page.getByRole('button', { name: button, exact: true }).click();
}

async function importFromLibrary(rom, title, emulator) {
  await page
    .getByRole('button', { name: /^add game$/i })
    .first()
    .click();
  await chooseFile(rom, 'Browse');
  await page.getByLabel('Game Title').fill(title);
  await page.getByLabel('Launch with').selectOption({ label: emulator });
  await page.getByRole('button', { name: /^add to library$/i }).click();
  await page.getByRole('button', { name: /^play now$/i }).waitFor();
  await page.keyboard.press('Escape');
}

try {
  // register an unlisted system and choose separate console and emulator files
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('tab', { name: 'Emulators' }).click();
  await page.getByRole('button', { name: 'Add System', exact: true }).click();
  await page.getByLabel('System Name').fill('Test Arcade');
  await page.getByLabel('Game File Extensions').fill('nes, gen');
  await page.getByLabel('Display Name').fill('First Profile');
  await chooseFile(path.resolve('public/art/hardware/nes.png'), 'Choose console PNG');
  const firstExe = path.join(folder, 'First.exe');
  const secondExe = path.join(folder, 'Second.exe');
  await Promise.all(
    [firstExe, secondExe].map((file) => fs.writeFile(file, 'discovery fixture')),
  );
  await chooseFile(firstExe, 'Browse emulator executable');
  await page.getByRole('button', { name: 'Save System', exact: true }).click();
  await page.getByText('Test Arcade added to your arcade.').waitFor();

  // an extra emulator for an existing console should keep a single carousel entry
  await page.getByRole('button', { name: 'Add Emulator', exact: true }).click();
  await page
    .getByRole('combobox', { name: 'System', exact: true })
    .selectOption({ label: 'Test Arcade' });
  await page.getByLabel('Display Name').fill('Second Profile');
  await chooseFile(secondExe, 'Browse emulator executable');
  await page.getByRole('button', { name: 'Save Emulator', exact: true }).click();
  await page.getByText('Emulator saved.').waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('heading', { name: 'Test Arcade', exact: true }).waitFor();
  const artwork = page.getByRole('img', { name: 'Test Arcade', exact: true });
  await artwork.evaluate((img) => img.decode());
  assert.match(await artwork.getAttribute('src'), /^sq-media:/);
  await page.getByRole('button', { name: /^open library$/i }).click();
  const names = await page
    .locator('.system-nav button > span:nth-child(2)')
    .allTextContents();
  assert.deepEqual(
    names,
    [...names].sort(
      new Intl.Collator(undefined, { sensitivity: 'base', numeric: true }).compare,
    ),
  );
  // the last system and settings should both remain reachable on a smaller display
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setSize(1000, 700),
  );
  await page.getByRole('button', { name: 'Xbox', exact: true }).click();
  await page.locator('.settings-nav').click();
  await page.getByRole('tab', { name: 'Emulators' }).waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Test Arcade', exact: true }).click();
  const customRom = path.join(folder, 'Example.nes');
  await fs.writeFile(customRom, 'fixture');
  await importFromLibrary(customRom, 'Custom Test', 'Second Profile');

  // use each built-in console folder as a user would after extracting an emulator
  for (const [systemName, systemFolder, executable, emulator, rom] of [
    ['Nintendo Wii U', 'WiiU', 'Cemu.exe', 'Cemu', 'Test.wua'],
    ['Nintendo DS', 'NDS', 'melonDS.exe', 'melonDS', 'Test.nds'],
    ['Nintendo Switch', 'Switch', 'Ryujinx.exe', 'Ryujinx', 'Test.nsp'],
  ]) {
    const romPath = path.join(root, 'Games', systemFolder, rom);
    await fs.writeFile(
      path.join(root, 'Emulators', systemFolder, executable),
      'discovery fixture',
    );
    await fs.writeFile(romPath, 'rom fixture');
    await page.getByRole('button', { name: systemName, exact: true }).click();
    await page.getByText(emulator + ' ready', { exact: true }).waitFor();
    await importFromLibrary(romPath, systemName + ' Test', emulator);
  }
  assert.deepEqual(errors, []);
  await app.close();
  app = await electron.launch(options);
  page = await app.firstWindow();
  await page.getByRole('heading', { name: 'Game Boy Advance' }).waitFor();
  const saved = await page.evaluate(() => window.sidequest.invoke('snapshot'));
  assert.equal(saved.customSystems.length, 1);
  const system = saved.customSystems[0];
  assert.equal(system.name, 'Test Arcade');
  assert.equal(saved.emulators.filter((profile) => profile.system === system.id).length, 2);
  const second = saved.emulators.find((profile) => profile.name === 'Second Profile');
  assert.equal(
    saved.games.find((game) => game.system === system.id).installations[0].emulatorId,
    second.id,
  );
  assert.deepEqual(
    saved.games.map((game) => game.system).sort(),
    [system.id, 'nds', 'switch', 'wiiu'].sort(),
  );
  console.log(
    'PASS: custom system, PNG, alternate emulator, Wii U, DS and Switch imports, and restart persistence',
  );
} catch (cause) {
  await page.screenshot({ path: path.join(folder, 'failure.png') }).catch(() => {});
  throw cause;
} finally {
  await app.close();
}
