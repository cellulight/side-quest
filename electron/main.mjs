// connect the desktop window to the active library and native windows dialogs

import {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  protocol,
  net,
  shell,
  safeStorage,
} from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { resolveLibraryPath } from './store.mjs';
import { FileBrowser } from './browse.mjs';
import { PlayerLibrary } from './profiles.mjs';
import { detectEmulator, romExtensions, systemFolder } from './discovery.mjs';
import { audioState, updateAudio } from './audio.mjs';
import { GameLauncher } from './launcher.mjs';
import { MetadataService } from './metadata.mjs';
import { showcase } from './showcase.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(here, '..');
const dev =
  !app.isPackaged && process.env.SIDEQUEST_DEV_URL === 'http://127.0.0.1:5173'
    ? process.env.SIDEQUEST_DEV_URL
    : undefined;
// keep the packaged settings beside the executable so the library can move with it
const configRoot =
  process.env.SIDEQUEST_CONFIG_ROOT ||
  (app.isPackaged
    ? path.join(path.dirname(app.getPath('exe')), 'Config')
    : path.join(appRoot, '.runtime', 'Config'));
fs.mkdirSync(configRoot, { recursive: true });
fs.mkdirSync(path.join(configRoot, 'Chromium'), { recursive: true });
app.setPath('userData', path.join(configRoot, 'Chromium'));
app.setName('Side Quest');
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'sq-media',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
  },
]);
let window;
let store;
let launcher;
let metadata;
let pendingImports = 0;
const portableBase = app.isPackaged ? path.dirname(app.getPath('exe')) : appRoot;
const mediaFiles = new Map();
const mediaIds = new Map();
const configPath = path.join(configRoot, 'preferences.json');
function readConfig() {
  try {
    return JSON.parse(fs.readFileSync(configPath, 'utf8'));
  } catch {
    return {};
  }
}
function writeConfig(patch) {
  fs.writeFileSync(configPath, JSON.stringify({ ...readConfig(), ...patch }, null, 2));
}
function seedShowcase() {
  const games = showcase(path.join(appRoot, dev ? 'public' : 'dist', 'art'));
  const mediaRoot = path.join(store.root, 'Media', 'showcase');
  fs.mkdirSync(mediaRoot, { recursive: true });
  for (const game of games) {
    for (const key of ['cover', 'hero']) {
      if (!game[key]) continue;
      const target = path.join(mediaRoot, path.basename(game[key]));
      if (!fs.existsSync(target)) fs.copyFileSync(game[key], target);
      game[key] = path.relative(store.root, target);
    }
  }
  store.seedDemo(games);
}
function credentials() {
  try {
    const encrypted = fs.readFileSync(path.join(configRoot, 'credentials.bin'));
    return JSON.parse(safeStorage.decryptString(encrypted));
  } catch {
    return {};
  }
}
function saveCredentials(input) {
  if (!safeStorage.isEncryptionAvailable())
    throw new Error(
      'Windows credential encryption is unavailable. Credentials were not saved.',
    );
  const next = credentials();
  for (const field of ['igdbClientId', 'igdbClientSecret', 'steamGridKey']) {
    if (typeof input[field] === 'string' && input[field].trim())
      next[field] = input[field].trim();
  }
  fs.writeFileSync(
    path.join(configRoot, 'credentials.bin'),
    safeStorage.encryptString(JSON.stringify(next)),
  );
  metadata = new MetadataService({
    getCredentials: credentials,
    mediaRoot: path.join(store.root, 'Media'),
  });
}
// serve approved files through stable media urls for the lifetime of this library
function localMedia(value) {
  if (!value || typeof value !== 'string') return value;
  if (
    /^https:\/\//i.test(value) ||
    value.startsWith('data:') ||
    value.startsWith('sq-media:')
  )
    return value;
  const filename = path.isAbsolute(value) ? value : resolveLibraryPath(store.root, value);
  if (!fs.existsSync(filename)) return undefined;
  let id = mediaIds.get(filename);
  if (!id) {
    id = randomUUID();
    mediaFiles.set(id, filename);
    mediaIds.set(filename, id);
  }
  return `sq-media://asset/${id}`;
}
function presentGame(game) {
  if (!game) return game;
  return {
    ...game,
    cover: localMedia(game.cover),
    hero: localMedia(game.hero),
    screenshots: (game.screenshots || []).map(localMedia).filter(Boolean),
    trailer: localMedia(game.trailer),
  };
}
// give the interface displayable media urls and connection status
function snapshot() {
  const result = store.snapshot();
  const secrets = credentials();
  result.games = result.games.map(presentGame);
  result.customSystems = result.customSystems.map((system) => ({
    ...system,
    imagePath: localMedia(system.imagePath),
  }));
  result.settings.igdbConfigured = Boolean(
    secrets.igdbClientId && secrets.igdbClientSecret,
  );
  result.settings.steamGridConfigured = Boolean(secrets.steamGridKey);
  return result;
}
function loadLibrary(root) {
  if (pendingImports)
    throw new Error('Wait for the current import to finish before switching libraries.');
  if (launcher?.active?.size)
    throw new Error('Close the running game before switching libraries.');
  // open first, so a failed root selection cannot discard the current library
  const next = new PlayerLibrary(root);
  launcher?.dispose();
  store?.close();
  store = next;
  mediaFiles.clear();
  mediaIds.clear();
  launcher = new GameLauncher(store, {
    onExit(event) {
      if (window && !window.isDestroyed()) {
        window.show();
        window.focus();
        window.webContents.send('sidequest:launchExit', event);
      }
    },
  });
  metadata = new MetadataService({
    getCredentials: credentials,
    mediaRoot: path.join(root, 'Media'),
  });
  const relative = path.relative(portableBase, root);
  writeConfig({
    libraryRoot:
      relative && !relative.startsWith('..') && !path.isAbsolute(relative)
        ? relative
        : root,
  });
}
const fileFilters = {
  music: [{ name: 'MP3 music', extensions: ['mp3'] }],
  png: [{ name: 'Console artwork', extensions: ['png'] }],
  native: [{ name: 'Windows application', extensions: ['exe'] }],
  emulator: [{ name: 'Emulator application', extensions: ['exe'] }],
  image: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
  video: [{ name: 'Video clips', extensions: ['mp4', 'webm'] }],
};
const fileBrowser = new FileBrowser({
  getLibraryRoot: () => store.root,
  getStore: () => store,
});
const windowForeground = () =>
  window.isVisible() && window.isFocused() && !window.isMinimized();
// expose each library operation under a named desktop command
const methods = {
  windowForeground,
  audioState: () => audioState(store, localMedia),
  updateAudio: (input) => updateAudio(store, input),
  registerSystem: (input) => store.registerSystem(input),
  browseFiles: (input) => fileBrowser.browse(input),
  snapshot: () => snapshot(),
  profiles: () => store.profiles(),
  addPlayer: ({ name }) => {
    if (launcher.active.size) throw new Error('Close the running game to change players.');
    return store.addPlayer(name);
  },
  selectPlayer: ({ id }) => {
    if (launcher.active.size) throw new Error('Close the running game to change players.');
    return store.selectPlayer(id);
  },
  detectEmulator: ({ system }) => detectEmulator(store, system),
  openSystemFolder: async ({ system, kind }) => {
    const error = await shell.openPath(
      systemFolder(store, system, kind === 'games' ? 'Games' : 'Emulators'),
    );
    if (error) throw new Error(error);
  },
  pickFile: async ({ kind = 'rom', system } = {}) => {
    let defaultPath = store.root;
    if (kind === 'music') defaultPath = path.join(store.root, 'Music');
    else if (kind === 'emulator' && !system)
      defaultPath = path.join(store.root, 'Emulators');
    else if (['image', 'png', 'video'].includes(kind))
      defaultPath = path.join(store.root, 'Media');
    else if (system)
      defaultPath = systemFolder(
        store,
        system,
        kind === 'emulator' ? 'Emulators' : 'Games',
      );
    const filters =
      kind === 'rom'
        ? [{ name: 'Game files', extensions: romExtensions(store, system) }]
        : fileFilters[kind];
    if (!filters) throw new Error('Choose a supported file type.');
    const result = await dialog.showOpenDialog(window, {
      title: 'Choose a file for Side Quest',
      defaultPath,
      properties: ['openFile'],
      filters,
    });
    return result.canceled ? null : result.filePaths[0];
  },
  pickDirectory: async ({ kind } = {}) => {
    const music = kind === 'music';
    const result = await dialog.showOpenDialog(window, {
      title: music ? 'Choose a music folder' : 'Choose a library folder',
      defaultPath: music ? path.join(store.root, 'Music') : store.root,
      properties: ['openDirectory', 'createDirectory'],
    });
    return result.canceled ? null : result.filePaths[0];
  },
  importGame: async (input) => {
    pendingImports++;
    try {
      return presentGame(await store.importGame(input));
    } finally {
      pendingImports--;
    }
  },
  repairInstallation: (input) => presentGame(store.repairInstallation(input)),
  updateGame: async (input) => {
    // copy user-selected artwork into the portable library, preserving originals
    const patch = { ...input.patch };
    for (const field of ['cover', 'hero', 'trailer']) {
      if (patch[field] && path.isAbsolute(patch[field])) {
        const ext = path.extname(patch[field]).toLowerCase();
        const allowed =
          field === 'trailer' ? ['.mp4', '.webm'] : ['.png', '.jpg', '.jpeg', '.webp'];
        if (!allowed.includes(ext))
          throw new Error('Choose a supported image or video file.');
        const folder = path.join(store.root, 'Media', 'custom');
        fs.mkdirSync(folder, { recursive: true });
        const target = path.join(folder, `${randomUUID()}${ext}`);
        fs.copyFileSync(patch[field], target);
        patch[field] = path.relative(store.root, target);
      }
    }
    return presentGame(store.updateGame({ id: input.id, patch }));
  },
  removeGame: (input) => store.removeGame(input),
  saveEmulator: (input) => store.saveEmulator(input),
  removeEmulator: (input) => store.removeEmulator(input),
  saveSettings: (input) => {
    if (input.libraryRoot && path.resolve(input.libraryRoot) !== path.resolve(store.root))
      loadLibrary(path.resolve(input.libraryRoot));
    const { libraryRoot, ...settings } = input;
    store.saveSettings(settings);
    if ('fullscreen' in settings) window.setFullScreen(Boolean(settings.fullscreen));
    return snapshot().settings;
  },
  saveCredentials,
  testIGDB: () => metadata.testConnection(),
  searchMetadata: (input) => metadata.search(input),
  enrichGame: async ({ gameId, providerId }) => {
    const targetStore = store;
    const targetMetadata = metadata;
    const game = targetStore.getGame(gameId);
    if (!game) throw new Error('Game not found.');
    const patch = await targetMetadata.enrich({ providerId, system: game.system });
    if (store !== targetStore)
      throw new Error(
        'The library changed during download. Open the original library and retry.',
      );
    return presentGame(targetStore.applyMetadata(gameId, patch));
  },
  launchGame: async (input) => {
    const result = await launcher.launch(input);
    window.minimize();
    return result;
  },
  openExternal: async ({ url }) => {
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      throw new Error('Invalid link.');
    }
    if (parsed.protocol !== 'https:')
      throw new Error('Only secure web links can be opened.');
    await shell.openExternal(parsed.href);
  },
  openFolder: async ({ kind }) => {
    const folders = {
      library: store.root,
      saves: path.join(store.root, 'Saves'),
      logs: path.join(store.root, 'Logs'),
      music: path.join(store.root, 'Music'),
      effects: path.join(store.root, 'Music', 'Effects'),
    };
    if (!folders[kind]) throw new Error('Unknown folder.');
    const error = await shell.openPath(folders[kind]);
    if (error) throw new Error(error);
  },
  toggleFullscreen: () => {
    const enabled = !window.isFullScreen();
    window.setFullScreen(enabled);
    store.saveSettings({ fullscreen: enabled });
    return enabled;
  },
  backup: () => store.backup(),
  demo: () => {
    seedShowcase();
    return snapshot();
  },
  clearDemo: () => {
    store.clearDemo();
    return snapshot();
  },
};
const acquired = app.requestSingleInstanceLock();
if (!acquired) app.quit();
else {
  app.on('second-instance', () => {
    window?.show();
    window?.focus();
  });
  app
    .whenReady()
    .then(async () => {
      const prefs = readConfig();
      const defaultRoot =
        process.env.SIDEQUEST_LIBRARY_ROOT ||
        path.resolve(portableBase, prefs.libraryRoot || 'SideQuestLibrary');
      loadLibrary(defaultRoot);
      if (!prefs.initialized && !process.env.SIDEQUEST_NO_DEMO) {
        seedShowcase();
        writeConfig({ initialized: true });
      }
      // stream registered media files and forward range requests from the player
      protocol.handle('sq-media', (request) => {
        const url = new URL(request.url);
        const file =
          url.hostname === 'asset' ? mediaFiles.get(url.pathname.slice(1)) : null;
        if (!file) return new Response('Not found', { status: 404 });
        return net.fetch(pathToFileURL(file).href, { headers: request.headers });
      });
      window = new BrowserWindow({
        width: 1500,
        height: 980,
        minWidth: 960,
        minHeight: 680,
        backgroundColor: '#111311',
        title: 'Side Quest',
        icon: path.join(appRoot, dev ? 'public' : 'dist', 'art', 'icon.png'),
        autoHideMenuBar: true,
        show: false,
        fullscreen: store.snapshot().settings.fullscreen,
        webPreferences: {
          autoplayPolicy: 'no-user-gesture-required',
          preload: path.join(here, 'preload.cjs'),
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
          webSecurity: true,
        },
      });
      window.setMenu(null);
      // native focus events also cover a hidden window that chromium still considers visible
      const sendForeground = (active) =>
        window.webContents.send('sidequest:foreground', active);
      for (const event of ['blur', 'hide', 'minimize'])
        window.on(event, () => sendForeground(false));
      for (const event of ['focus', 'show', 'restore'])
        window.on(event, () => sendForeground(windowForeground()));
      window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      window.webContents.on('will-navigate', (event, url) => {
        if (url !== window.webContents.getURL()) event.preventDefault();
      });
      window.webContents.session.setPermissionRequestHandler(
        (_contents, _permission, callback) => callback(false),
      );
      // accept calls only from the top frame of the launcher window
      ipcMain.handle('sidequest:invoke', async (event, method, payload) => {
        if (
          event.sender !== window.webContents ||
          event.senderFrame !== window.webContents.mainFrame
        )
          throw new Error('Unauthorized window.');
        if (!Object.hasOwn(methods, method)) throw new Error('Unknown Side Quest command.');
        try {
          return await methods[method](payload);
        } catch (error) {
          throw new Error(
            error instanceof Error ? error.message : 'The action could not be completed.',
          );
        }
      });
      window.once('ready-to-show', () => window.show());
      window.on('close', (event) => {
        if (launcher?.active?.size && !app.isQuitting) {
          event.preventDefault();
          window.minimize();
        }
      });
      if (dev) await window.loadURL(dev);
      else await window.loadFile(path.join(appRoot, 'dist', 'index.html'));
      if (process.env.SIDEQUEST_SMOKE)
        window.webContents.on('console-message', (_event, _level, message) =>
          console.log('[renderer]', message),
        );
    })
    .catch((error) => {
      console.error(error);
      dialog.showErrorBox('Side Quest could not start', error.message);
      app.quit();
    });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', () => {
    app.isQuitting = true;
  });
  app.on('will-quit', () => {
    launcher?.dispose();
    store?.close();
  });
}
