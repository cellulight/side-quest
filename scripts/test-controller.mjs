// exercise the launcher through its standard gamepad polling loop

import { _electron as electron } from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { LibraryStore } from '../electron/store.mjs';

const output = path.resolve('test-results', 'controller-' + Date.now());
const env = {
  ...process.env,
  SIDEQUEST_CONFIG_ROOT: path.join(output, 'Config'),
  SIDEQUEST_LIBRARY_ROOT: path.join(output, 'Library'),
};
delete env.ELECTRON_RUN_AS_NODE;
// give the older session more playtime so the two play-based sorts differ
const library = new LibraryStore(env.SIDEQUEST_LIBRARY_ROOT);
try {
  library.seedDemo([
    { id: 'long-session', title: 'Zeta Session', system: 'gba' },
    { id: 'short-session', title: 'Alpha Session', system: 'gba' },
  ]);
  library.recordSession('demo-long-session', 3600);
  library.recordSession('demo-short-session', 15);
} finally {
  library.close();
}
const launch = {
  args: [],
  executablePath: path.resolve(process.argv[2] || 'release/Side Quest/Side Quest.exe'),
  env,
};
let app = await electron.launch(launch);
const page = await app.firstWindow();
page.setDefaultTimeout(6000);
await page.getByRole('heading', { name: 'Game Boy Advance' }).waitFor();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
// inject only the device state. all interactions go through the production polling loop
await page.evaluate(() => {
  window.padButtons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
  Object.defineProperty(navigator, 'getGamepads', {
    value: () => [{ buttons: window.padButtons, axes: [0, 0, 0, 0] }],
  });
});
async function press(button) {
  await page.evaluate(async (button) => {
    const frames = () =>
      new Promise((resolve) =>
        requestAnimationFrame(() =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        ),
      );
    window.padButtons[button].pressed = true;
    await frames();
    window.padButtons[button].pressed = false;
    await frames();
  }, button);
}
async function reach(locator) {
  await locator.waitFor({ state: 'visible' });
  for (let i = 0; i < 100; i++) {
    if (await locator.evaluate((el) => document.activeElement === el)) return;
    await press(5);
  }
  throw Error('Unreachable with gamepad: ' + locator);
}
async function choose(locator) {
  await reach(locator);
  await press(0);
}
const button = (name) => page.getByRole('button', { name, exact: true });
try {
  await page.waitForFunction(() =>
    [...document.querySelectorAll('.orbit-object img')].every(
      (i) => i.complete && i.naturalWidth > 0 && i.src.endsWith('.png'),
    ),
  );
  await page.screenshot({ path: path.join(output, 'orbit-dark.png') });
  await choose(button('Settings'));
  for (const name of ['Start in fullscreen', 'Reduce motion', 'Light theme']) {
    const row = page.getByRole('switch', { name, exact: true });
    await choose(row);
    await page.waitForFunction(
      (name) =>
        document
          .querySelector('[role="switch"][aria-label="' + name + '"]')
          .getAttribute('aria-checked') === 'true',
      name,
    );
    if (name === 'Start in fullscreen') {
      await press(0);
      await page.waitForFunction(
        () =>
          document
            .querySelector('[aria-label="Start in fullscreen"]')
            .getAttribute('aria-checked') === 'false',
      );
    }
  }
  await press(1);
  await page.waitForFunction(
    () =>
      document.documentElement.dataset.theme === 'light' &&
      !document.querySelector('[role="dialog"]'),
  );
  await page.screenshot({ path: path.join(output, 'orbit-light.png') });
  await choose(button('All Games'));
  assert.equal(await page.locator('.nav-label span').textContent(), '9');
  assert.equal(await page.locator('kbd, .local-card, .controller-bar').count(), 0);
  const sort = page.getByRole('combobox', { name: 'Sort games' });
  await choose(sort);
  await press(13);
  await press(0);
  assert.equal(await sort.inputValue(), 'added');
  await choose(sort);
  await choose(
    page
      .getByRole('listbox', { name: 'Sort games' })
      .getByRole('option', { name: 'Time Played', exact: true }),
  );
  assert.deepEqual(
    (await page.locator('.game-title-row h3').allTextContents()).slice(0, 2),
    ['Zeta Session', 'Alpha Session'],
  );
  await choose(sort);
  await press(13);
  await press(1);
  assert.equal(await sort.inputValue(), 'time');
  const search = page.getByRole('textbox', { name: 'Search your games' });
  await choose(search);
  await choose(button('Type a'));
  await choose(button('Done entering text'));
  assert.equal(await search.inputValue(), 'a');
  await choose(button('Add Game'));
  const romFolder = path.join(env.SIDEQUEST_LIBRARY_ROOT, 'Games', 'GBA');
  await fs.writeFile(
    path.join(romFolder, 'Picker test.gba'),
    'controller file selection fixture',
  );
  await choose(button('Browse'));
  await page.locator('.padfiles').waitFor();
  await press(1);
  assert.equal(await page.locator('.padfiles').count(), 0);
  await page.getByRole('dialog').waitFor();
  await choose(button('Browse'));
  assert.equal(await page.locator('.padfiles-footer b').count(), 0);
  assert.equal(
    await page
      .locator('.padfiles')
      .evaluate(
        (el) =>
          getComputedStyle(el).fontFamily === getComputedStyle(document.body).fontFamily,
      ),
    true,
  );
  await choose(page.locator('.padfiles-entry').filter({ hasText: 'Picker test.gba' }));
  await page.waitForFunction(() =>
    document.querySelector('.file-picker')?.textContent.includes('Picker test.gba'),
  );
  await press(1);
  assert.deepEqual(errors, []);
  await app.close();
  app = await electron.launch(launch);
  const reopened = await app.firstWindow();
  await reopened.waitForFunction(() => document.documentElement.dataset.theme === 'light');
  console.log(
    'PASS: controller-only settings, fullscreen toggle twice, motion, theme persistence, sort commit/cancel, keyboard text entry, file browser and nested Back. Screenshots: ' +
      output,
  );
} catch (e) {
  await page.screenshot({ path: path.join(output, 'failure.png') }).catch(() => {});
  throw e;
} finally {
  await app.close().catch(() => {});
}
