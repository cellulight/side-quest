// exercise the packaged desktop library using an isolated game collection

import { _electron as electron } from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
const folder = path.resolve('test-results', `smoke-${Date.now()}`);
await fs.mkdir(folder, { recursive: true });
const env = {
  ...process.env,
  SIDEQUEST_CONFIG_ROOT: path.join(folder, 'Config'),
  SIDEQUEST_LIBRARY_ROOT: path.join(folder, 'Arcade'),
  SIDEQUEST_SMOKE: '1',
};
delete env.ELECTRON_RUN_AS_NODE;
const launchOptions = process.argv[2]
  ? { executablePath: path.resolve(process.argv[2]), args: [], env, timeout: 30000 }
  : { args: ['.'], env, timeout: 30000 };
const application = await electron.launch(launchOptions);
const page = await application.firstWindow();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
let game;
try {
  await page.getByRole('heading', { name: 'Game Boy Advance', exact: true }).waitFor();
  await page.waitForFunction(() =>
    Array.from(document.querySelectorAll('.orbit-object img')).every(
      (img) => img.complete && img.naturalWidth > 0,
    ),
  );
  assert.equal(await page.locator('.orbit-object').count(), 9);
  await page.screenshot({ path: path.join(folder, 'home.png') });
  await page.getByRole('button', { name: 'Open Library' }).focus();
  await page.keyboard.press('ArrowRight');
  await page.getByRole('heading', { name: 'Nintendo 64' }).waitFor();
  await page.getByRole('button', { name: 'Select Game Boy Advance', exact: true }).click();
  await page.getByText('Extract mGBA into this folder, then refresh.').waitFor();
  const mgbaDir = path.join(env.SIDEQUEST_LIBRARY_ROOT, 'Emulators', 'GBA', 'extracted');
  await fs.mkdir(mgbaDir, { recursive: true });
  await fs.writeFile(path.join(mgbaDir, 'mGBA.exe'), 'Discovery fixture only');
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await page.getByText('mGBA ready', { exact: true }).waitFor();
  await page.getByRole('button', { name: /^open library$/i }).click();
  await page.getByRole('button', { name: 'Add Game', exact: true }).first().click();
  assert.equal(await page.getByLabel('System', { exact: true }).inputValue(), 'gba');
  await page
    .getByLabel('Launch with')
    .getByRole('option', { name: 'mGBA', exact: true })
    .waitFor({ state: 'attached' });
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Side Quest home', exact: true }).click();
  await page.getByRole('button', { name: 'All Games', exact: true }).click();
  console.log(
    'PASS: nine-system orbit, keyboard rotation, missing/found emulator, GBA import selection',
  );
  await page.getByRole('button', { name: 'View Super Mario 64', exact: true }).click();
  await page.getByRole('button', { name: 'Showcase Only', exact: true }).waitFor();
  assert.equal(
    await page.getByRole('button', { name: 'Showcase Only', exact: true }).isDisabled(),
    true,
  );
  await page.getByRole('button', { name: 'Add to Favorites', exact: true }).click();
  await page.getByRole('button', { name: 'Remove from Favorites', exact: true }).waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Favorites', exact: true }).click();
  assert.equal(await page.locator('.game-card').count(), 1);
  await page.getByRole('button', { name: /^side quest home$/i }).click();
  await page.getByRole('button', { name: 'All Games', exact: true }).click();
  await page
    .getByRole('textbox', { name: 'Search your games', exact: true })
    .fill('zzzz-no-result');
  await page.getByRole('heading', { name: 'No Adventures by That Name.' }).waitFor();
  await page.getByRole('textbox', { name: 'Search your games', exact: true }).fill('');
  console.log(
    'PASS: details, disabled showcase launch, favorites, search and Escape navigation',
  );
  // simulate the native dialog selection, while exercising the real form and ipc
  await application.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
  }, process.execPath);
  await page.getByRole('button', { name: 'Add Game', exact: true }).first().click();
  await page.getByRole('button', { name: 'PC / Recomp', exact: true }).click();
  await page.getByRole('button', { name: 'Browse', exact: true }).click();
  await page
    .getByRole('textbox', { name: 'Game Title', exact: true })
    .fill('Side Quest launch verification');
  await page.getByRole('button', { name: 'Add to Library', exact: true }).click();
  await page.getByRole('button', { name: 'Play Now', exact: true }).waitFor();
  game = await page.evaluate(async () => {
    const snapshot = await window.sidequest.invoke('snapshot');
    return snapshot.games.find((g) => g.title === 'Side Quest launch verification');
  });
  assert.equal(game.installations.length, 1);
  const marker = path.join(folder, 'launched.txt');
  const launchScript = path.join(folder, 'fixture.cjs');
  await fs.writeFile(
    launchScript,
    `require('node:fs').writeFileSync(${JSON.stringify(marker)},'launched');setTimeout(()=>{},1200);`,
  );
  await page.evaluate(
    async ({ id, script }) =>
      window.sidequest.invoke('repairInstallation', { id, args: [script] }),
    { id: game.installations[0].id, script: launchScript },
  );
  await page.getByRole('button', { name: 'Play Now', exact: true }).click();
  await page
    .getByRole('button', { name: 'Play Now', exact: true })
    .waitFor({ timeout: 15000 });
  assert.equal(await fs.readFile(marker, 'utf8'), 'launched');
  const after = await page.evaluate(
    async (id) =>
      (await window.sidequest.invoke('snapshot')).games.find((g) => g.id === id),
    game.id,
  );
  assert.ok(after.lastPlayed);
  assert.ok(after.playtime >= 1);
  console.log(
    'PASS: actual UI import, native process launch, return to library and session recording',
  );
  await page.getByRole('button', { name: 'Rate 4 stars' }).click();
  await page.locator('.household-review textarea').fill('A local household review.');
  await page.getByRole('button', { name: 'Save Review' }).click();
  await page.waitForFunction(
    async (id) =>
      (await window.sidequest.invoke('snapshot')).games.find((g) => g.id === id)
        .personalRating === 4,
    game.id,
  );
  await page.getByRole('button', { name: 'Extras', exact: true }).click();
  await page.getByLabel('Label', { exact: true }).fill('Guide');
  await page.getByLabel('HTTPS URL').fill('https://example.org/guide');
  await page.getByRole('button', { name: 'Add Link', exact: true }).click();
  await page.getByRole('button', { name: 'Remove Guide Link' }).waitFor();
  const clip = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const context = canvas.getContext('2d');
    const stream = canvas.captureStream(15);
    const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8' });
    const chunks = [];
    recorder.ondataavailable = (e) => chunks.push(e.data);
    const done = new Promise((resolve) => {
      recorder.onstop = resolve;
    });
    recorder.start();
    for (let i = 0; i < 10; i++) {
      context.fillStyle = i % 2 ? 'green' : 'blue';
      context.fillRect(0, 0, 64, 64);
      await new Promise((resolve) => setTimeout(resolve, 80));
    }
    recorder.stop();
    await done;
    stream.getTracks().forEach((t) => t.stop());
    return Array.from(new Uint8Array(await new Blob(chunks).arrayBuffer()));
  });
  const clipPath = path.join(folder, 'preview.webm');
  await fs.writeFile(clipPath, Buffer.from(clip));
  await application.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
  }, clipPath);
  await page.getByRole('button', { name: 'Gallery', exact: true }).click();
  await page.getByRole('button', { name: 'Add Preview Clip' }).click();
  await page.locator('.gallery video').evaluate(async (video) => {
    video.muted = true;
    await video.play();
  });
  await page.waitForFunction(
    () => document.querySelector('.gallery video')?.currentTime > 0,
  );
  await page.getByRole('button', { name: 'Overview', exact: true }).click();
  console.log(
    'PASS: household review, custom guide link, local WebM attachment and playback',
  );
  await page.getByRole('button', { name: 'Find Game Information', exact: true }).click();
  // the game page stays open underneath, so pick the metadata dialog by name
  await page.getByRole('dialog', { name: 'Find the Perfect Match.' }).waitFor();
  await page.getByRole('button', { name: 'Connect a Provider' }).waitFor();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /Settings/ }).click();
  await page.getByRole('textbox', { name: 'New Player Name' }).fill('Second player');
  await page.getByRole('button', { name: 'Add Player', exact: true }).click();
  await page.waitForFunction(
    async () => (await window.sidequest.invoke('profiles')).players.length === 2,
  );
  await page.getByLabel('Active Player').selectOption('household');
  await page.waitForFunction(
    async () => (await window.sidequest.invoke('profiles')).active === 'household',
  );
  await page.getByRole('tab', { name: 'Connections', exact: true }).click();
  await page.getByLabel('Client Secret', { exact: true }).waitFor();
  assert.equal(
    await page.getByLabel('Client Secret', { exact: true }).getAttribute('type'),
    'password',
  );
  await page.getByRole('button', { name: 'Test IGDB Connection' }).click();
  await page
    .getByRole('alert')
    .filter({ hasText: /Client ID/i })
    .waitFor();
  await page.screenshot({ path: path.join(folder, 'connections.png'), fullPage: true });
  await page.keyboard.press('Escape');
  console.log('PASS: provider setup is actionable and secrets use password inputs');
  const backup = await page.evaluate(() => window.sidequest.invoke('backup'));
  assert.ok((await fs.stat(backup.path)).size > 0);
  assert.deepEqual(errors, []);
  // restart the app to validate real ipc + database persistence, including favorites
  await application.close();
  const restarted = await electron.launch(launchOptions);
  try {
    const p = await restarted.firstWindow();
    await p.getByRole('heading', { name: 'Game Boy Advance', exact: true }).waitFor();
    const saved = await p.evaluate(() => window.sidequest.invoke('snapshot'));
    assert.ok(saved.games.find((g) => g.id === game.id)?.lastPlayed);
    assert.equal(
      saved.games.find((g) => g.demo && g.title === 'Super Mario 64').favorite,
      true,
    );
    console.log('PASS: database backup and full application restart persistence');
  } finally {
    await restarted.close();
  }
  await fs.writeFile(
    path.join(folder, 'results.json'),
    JSON.stringify({ passed: true, rendererErrors: errors, gameId: game.id }, null, 2),
  );
  console.log(`All desktop smoke checks passed. Artifacts: ${folder}`);
} catch (error) {
  await page
    .screenshot({ path: path.join(folder, 'failure.png'), fullPage: true })
    .catch(() => {});
  console.error(`Smoke artifacts: ${folder}`);
  throw error;
} finally {
  await application.close().catch(() => {});
}
