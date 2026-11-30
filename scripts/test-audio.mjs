// exercise music, controller volume, menu cues, and game return in the desktop app
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { _electron as electron } from 'playwright';
import { LibraryStore } from '../electron/store.mjs';

const output = path.resolve('test-results', 'audio-' + Date.now());
const root = path.join(output, 'Library');
const music = path.join(root, 'Music');
const env = {
  ...process.env,
  SIDEQUEST_LIBRARY_ROOT: root,
  SIDEQUEST_CONFIG_ROOT: path.join(output, 'Config'),
  SIDEQUEST_NO_DEMO: '1',
};
delete env.ELECTRON_RUN_AS_NODE;
const launch = {
  args: [],
  executablePath: path.resolve(process.argv[2] || 'release/Side Quest/Side Quest.exe'),
  env,
};

// zero spectral coefficients encode silence in these original layer three frames
const frame = Buffer.alloc(417);
frame.set([0xff, 0xfb, 0x90, 0x00]);
const song = Buffer.concat(Array(115).fill(frame));
await fs.mkdir(path.join(music, 'Effects'), { recursive: true });
for (const file of [
  'Theme 1.mp3',
  'Theme 2.mp3',
  'Effects/back.mp3',
  'Effects/launch.mp3',
  'Effects/error.mp3',
])
  await fs.writeFile(path.join(music, file), song);

// launch a short-lived local program through the same play button as a real game
const helper = path.join(output, 'game.cjs');
const gameFolder = path.join(output, 'game-folder');
await fs.mkdir(gameFolder);
await fs.writeFile(helper, 'setTimeout(() => {}, 2600)');
const store = new LibraryStore(root);
try {
  const game = await store.importGame({
    title: 'Audio launch fixture',
    system: 'pc',
    kind: 'native',
    path: process.execPath,
  });
  store.repairInstallation({
    id: game.installations[0].id,
    args: [helper],
    cwd: gameFolder,
  });
} finally {
  store.close();
}

// a hidden test window can exercise native events without taking focus from the user
async function openTestApp() {
  const application = await electron.launch(launch);
  if (process.argv.includes('--isolated')) {
    await application.firstWindow();
    await application.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0];
      win.setFocusable(false);
      win.hide();
      win.webContents.setBackgroundThrottling(false);
      let active = false;
      win.isFocused = win.isVisible = () => active;
      win.isMinimized = () => !active;
      win.show = win.focus = () => {
        active = true;
        win.emit('focus');
      };
      win.hide = win.minimize = () => {
        active = false;
        win.emit('blur');
      };
      win.focus();
    });
  }
  return application;
}

let app = await openTestApp();
let page = await app.firstWindow();
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
page.setDefaultTimeout(8000);
const settings = () => page.getByRole('button', { name: /^settings$/i }).click();
const audioTab = () => page.getByRole('tab', { name: /^audio$/i }).click();
const playing = () =>
  page.waitForFunction(
    () => {
      const player = document.querySelector('[data-sidequest-music]');
      return player && !player.paused && player.currentTime > 0;
    },
    undefined,
    { polling: 50, timeout: 8000 },
  );
const paused = () =>
  page.waitForFunction(
    () => document.querySelector('[data-sidequest-music]')?.paused,
    undefined,
    { polling: 50, timeout: 8000 },
  );
const volumes = () => page.evaluate(() => window.sidequest.invoke('audioState'));

try {
  await playing();
  await settings();
  await audioTab();
  await refocus();
  await page.getByText('Theme 1', { exact: true }).waitFor();
  await page.getByText('Theme 2', { exact: true }).waitFor();
  await page.getByText('Theme 1', { exact: true }).waitFor();

  // drive the real polling loop while focus is parked on each volume slider
  await page.evaluate(() => {
    window.testButtons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
    Object.defineProperty(navigator, 'getGamepads', {
      value: () => [{ buttons: window.testButtons, axes: [0, 0, 0, 0] }],
    });
  });
  async function adjust(name, index) {
    const slider = page.getByRole('slider', { name });
    await slider.focus();
    const old = Number(await slider.inputValue());
    await page.evaluate((index) => {
      window.testButtons[index].pressed = true;
    }, index);
    try {
      await page.waitForFunction(
        (old) => Number(document.activeElement.value) !== old,
        old,
      );
    } finally {
      await page.evaluate((index) => {
        window.testButtons[index].pressed = false;
      }, index);
    }
    return Number(await slider.inputValue());
  }
  const musicLevel = await adjust(/music volume/i, 15);
  const effectsLevel = await adjust(/sound effects volume/i, 14);
  assert.equal(musicLevel, 33);
  assert.equal(effectsLevel, 39);
  assert.equal((await volumes()).musicVolume, musicLevel);
  assert.equal((await volumes()).effectsVolume, effectsLevel);

  // observe actual audio nodes and media playback without replacing their behavior
  await page.evaluate(() => {
    window.cueCounts = { notes: 0, clips: 0 };
    window.playedEffects = [];
    const create = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function () {
      window.cueCounts.notes++;
      return create.call(this);
    };
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      if (!this.hasAttribute('data-sidequest-music')) {
        window.cueCounts.clips++;
        window.playedEffects.push(this);
      }
      return play.call(this);
    };
  });
  await page.getByRole('button', { name: /preview open/i }).click();
  await page.waitForFunction(() => window.cueCounts.notes >= 3);
  await page.getByRole('button', { name: /preview back/i }).click();
  await page.waitForFunction(() => window.cueCounts.clips > 0);

  await page.getByRole('button', { name: /pause background music/i }).click();
  await paused();
  async function refocus() {
    await app.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0];
      win.show();
      win.focus();
    });
  }
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].hide());
  await refocus();
  await paused();
  await page.getByRole('button', { name: /play background music/i }).click();
  await playing();
  await page.waitForFunction(
    () => document.querySelector('[data-sidequest-music]').volume === 0.33,
  );
  await page.evaluate(() => {
    window.fadeSamples = [];
    const music = document.querySelector('[data-sidequest-music]');
    music.addEventListener('volumechange', () => window.fadeSamples.push(music.volume));
  });
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].hide());
  await paused();
  const fadeOut = await page.evaluate(() => window.fadeSamples.splice(0));
  assert.ok(
    fadeOut.some((volume) => volume > 0 && volume < 0.33),
    'fade out has intermediate volume levels',
  );
  await refocus();
  await playing();
  await page.waitForFunction(
    () => document.querySelector('[data-sidequest-music]').volume === 0.33,
  );
  assert.ok(
    await page.evaluate(() =>
      window.fadeSamples.some((volume) => volume > 0 && volume < 0.33),
    ),
    'fade in restores the selected volume gradually',
  );

  // select one external file and wait for its natural end and restart
  const external = path.join(output, 'External.mp3');
  await fs.writeFile(external, song);
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
  }, external);
  await page.getByRole('button', { name: /choose mp3/i }).click();
  await page.getByText('External', { exact: true }).waitFor();
  await page.evaluate(() => {
    const player = document.querySelector('[data-sidequest-music]');
    window.looped = false;
    player.addEventListener(
      'ended',
      () => {
        window.looped = true;
      },
      { once: true },
    );
  });
  await page.waitForFunction(
    () => window.looped && !document.querySelector('[data-sidequest-music]').paused,
  );
  await playing();

  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /^all games$/i }).click();
  await page.getByRole('button', { name: /^view audio launch fixture$/i }).click();
  await page.getByRole('button', { name: /^play now$/i }).click();
  await paused();
  const customCues = (await volumes()).effects;
  assert.ok(
    await page.evaluate(
      (url) => window.playedEffects.some((clip) => clip.src === url && !clip.paused),
      customCues.launch,
    ),
  );
  await refocus();
  await paused();
  await page.getByRole('button', { name: /^play now$/i }).waitFor();
  await playing();
  // a missing working directory produces a real launch error in the game dialog
  await fs.rename(gameFolder, gameFolder + '-moved');
  await page.getByRole('button', { name: /^play now$/i }).click();
  await page
    .getByRole('alert')
    .filter({ hasText: /working directory/i })
    .waitFor();
  await page.waitForFunction(
    (url) => window.playedEffects.some((clip) => clip.src === url),
    customCues.error,
  );
  assert.deepEqual(errors, []);
  await app.close();
  app = await openTestApp();
  page = await app.firstWindow();
  await playing();
  const restored = await volumes();
  assert.equal(restored.sourcePath, external);
  assert.equal(restored.effectsVolume, effectsLevel);
  assert.equal(restored.musicVolume, musicLevel);
  console.log(
    'PASS: startup, single and multi-track looping, controller volume, original and imported cues, foreground, game launch, and restart',
  );
} catch (error) {
  const playback = await page
    .evaluate(async () => {
      const music = document.querySelector('[data-sidequest-music]');
      return {
        foreground: await window.sidequest.invoke('windowForeground'),
        paused: music?.paused,
        position: music?.currentTime,
        duration: music?.duration,
        volume: music?.volume,
        error: music?.error?.message,
        deck: document.querySelector('.audio-deck')?.textContent,
      };
    })
    .catch(() => undefined);
  console.error('Playback at failure:', playback);
  throw error;
} finally {
  await app.close();
}
