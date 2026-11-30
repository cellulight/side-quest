// store games, installations, emulators, and settings in the local sqlite library

import { DatabaseSync } from 'node:sqlite';
import { randomUUID, createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import builtins from './builtins.json' with { type: 'json' };

const builtinsById = new Map(builtins.map((system) => [system.id, system]));
const singleFileFormats = new Set([
  ...builtins.flatMap((system) => system.copyableExtensions),
  'nes',
  'unf',
  'unif',
  'a26',
  'sms',
  'gg',
  'pce',
  'smd',
  'gen',
  'md',
  'ngp',
  'ngc',
  'ws',
  'wsc',
  'lnx',
]);
const EDITABLE = new Set([
  'title',
  'description',
  'year',
  'developer',
  'genre',
  'players',
  'rating',
  'ratingSource',
  'personalRating',
  'review',
  'cover',
  'hero',
  'screenshots',
  'trailer',
  'providerId',
  'links',
  'favorite',
  'notes',
]);
const METADATA = new Set(
  [...EDITABLE].filter(
    (key) => !['favorite', 'notes', 'personalRating', 'review'].includes(key),
  ),
);
const now = () => new Date().toISOString();
const text = (value, max = 20000) =>
  typeof value === 'string' ? value.trim().slice(0, max) : '';

export function resolveLibraryPath(root, filePath) {
  if (typeof filePath !== 'string' || !filePath.trim() || filePath.includes('\0'))
    throw new Error('Choose a valid file path.');
  if (path.isAbsolute(filePath)) return path.normalize(filePath);
  const resolved = path.resolve(root, filePath);
  const relative = path.relative(path.resolve(root), resolved);
  if (
    relative === '..' ||
    relative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relative)
  )
    throw new Error('Relative paths must stay inside your library.');
  return resolved;
}

// save paths relative to the library whenever the original file travels with it
export function storablePath(root, filePath) {
  const absolute = resolveLibraryPath(root, filePath);
  const relative = path.relative(path.resolve(root), absolute);
  return relative &&
    relative !== '..' &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
    ? relative.split(path.sep).join('/')
    : absolute;
}

export function validateArgs(args) {
  if (
    !Array.isArray(args) ||
    args.length > 100 ||
    args.some((arg) => typeof arg !== 'string' || arg.includes('\0') || arg.length > 8192)
  )
    throw new Error('Launch arguments must be a list of text values.');
  return args;
}

function requireFile(root, filePath, label) {
  const resolved = resolveLibraryPath(root, filePath);
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile())
    throw new Error(`${label} was not found. Locate the file and try again.`);
  return resolved;
}

// validate editable fields before writing them to the shared game record
function validatePatch(patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch))
    throw new Error('Invalid game changes.');
  const clean = {};
  for (const [key, value] of Object.entries(patch)) {
    if (!EDITABLE.has(key)) continue;
    if (value == null) {
      clean[key] = undefined;
      continue;
    }
    if (key === 'favorite') {
      if (typeof value !== 'boolean') throw new Error('Favorite must be true or false.');
      clean[key] = value;
    } else if (key === 'personalRating') {
      if (!Number.isInteger(value) || value < 1 || value > 5)
        throw new Error('Your rating must be a whole number from 1 to 5 stars.');
      clean[key] = value;
    } else if (key === 'review') {
      if (typeof value !== 'string' || value.length > 4000)
        throw new Error('Your review must be text with at most 4000 characters.');
      clean[key] = value.trim();
    } else if (['year', 'rating', 'providerId'].includes(key)) {
      if (!Number.isFinite(value) || (key === 'rating' && (value < 0 || value > 100)))
        throw new Error(`Invalid ${key}.`);
      clean[key] = value;
    } else if (key === 'screenshots') {
      if (!Array.isArray(value) || value.some((url) => typeof url !== 'string'))
        throw new Error('Screenshots must be a list of paths.');
      clean[key] = value.slice(0, 30);
    } else if (key === 'links') {
      if (!Array.isArray(value)) throw new Error('Links must be a list.');
      clean[key] = value.slice(0, 30).map((link) => {
        const url = new URL(link.url);
        if (!['http:', 'https:'].includes(url.protocol))
          throw new Error('Links must use HTTP or HTTPS.');
        return { title: text(link.title, 150) || url.hostname, url: url.href };
      });
    } else {
      if (typeof value !== 'string') throw new Error(`Invalid ${key}.`);
      clean[key] = text(value);
    }
  }
  if ('title' in clean && !clean.title) throw new Error('A game needs a title.');
  return clean;
}

function portableMedia(root, patch) {
  const normalize = (value) =>
    typeof value === 'string' && path.isAbsolute(value) ? storablePath(root, value) : value;
  for (const field of ['cover', 'hero', 'trailer'])
    if (patch[field]) patch[field] = normalize(patch[field]);
  if (patch.screenshots) patch.screenshots = patch.screenshots.map(normalize);
  return patch;
}

export class LibraryStore {
  constructor(root) {
    this.root = path.resolve(root);
    for (const folder of ['Library', 'Media', 'Saves', 'Backups', 'Logs', 'BIOS', 'Music'])
      fs.mkdirSync(path.join(this.root, folder), { recursive: true });
    this.databasePath = path.join(this.root, 'Library', 'library.sqlite');
    this.db = new DatabaseSync(this.databasePath);
    this.db.exec(
      'PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;',
    );
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL);
      INSERT INTO schema_version(version) SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM schema_version);
      CREATE TABLE IF NOT EXISTS games (id TEXT PRIMARY KEY, system TEXT NOT NULL, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS installations (id TEXT PRIMARY KEY, game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE, file_key TEXT NOT NULL UNIQUE, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS emulators (id TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS ignored_emulators (system TEXT, path TEXT COLLATE NOCASE, PRIMARY KEY(system,path));
      CREATE TABLE IF NOT EXISTS custom_systems (id TEXT PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE UNIQUE, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    `);
    const version = this.db.prepare('SELECT version FROM schema_version').get().version;
    if (version !== 1) {
      this.db.close();
      throw new Error(
        `Library version ${version} is not supported by this Side Quest build.`,
      );
    }
    for (const system of [...builtins, ...this.customSystems()])
      this.ensureSystemFolders(system.folder);
  }

  ensureSystemFolders(folder) {
    for (const kind of ['Games', 'Emulators'])
      fs.mkdirSync(path.join(this.root, kind, folder), { recursive: true });
  }

  customSystems() {
    return this.db
      .prepare('SELECT data FROM custom_systems ORDER BY rowid')
      .all()
      .map((row) => JSON.parse(row.data));
  }

  systemDefinition(id) {
    if (builtinsById.has(id)) return builtinsById.get(id);
    const row =
      typeof id === 'string' &&
      this.db.prepare('SELECT data FROM custom_systems WHERE id=?').get(id);
    if (!row) throw new Error('Choose a supported system.');
    return JSON.parse(row.data);
  }

  systemFolderName(id) {
    return this.systemDefinition(id).folder;
  }

  // register the system and its first emulator together so both appear on the next refresh
  registerSystem(input) {
    const name = text(input?.name, 100);
    if (!name) throw new Error('Enter a name for this system.');
    const equivalent = (value) => value.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    if (
      [...builtins, ...this.customSystems()].some((system) =>
        [system.name, system.id, system.short].some(
          (alias) => equivalent(alias) === equivalent(name),
        ),
      )
    )
      throw new Error(
        'This system already exists. Add an emulator to its existing profile.',
      );
    if (
      !Array.isArray(input.extensions) ||
      !input.extensions.length ||
      input.extensions.length > 50
    )
      throw new Error('Enter the supported game file extensions.');
    const extensions = [
      ...new Set(
        input.extensions.map((value) => text(value, 30).toLowerCase().replace(/^\./, '')),
      ),
    ];
    if (extensions.some((extension) => !/^[a-z0-9]{1,12}$/.test(extension)))
      throw new Error('Enter extensions such as nes or iso.');
    const executable = requireFile(this.root, input.emulatorPath, 'Emulator executable');
    const args = validateArgs(input.args ?? ['{rom}']);
    const emulatorName =
      text(input.emulatorName, 150) || path.basename(executable, path.extname(executable));
    const slug =
      name
        .normalize('NFKD')
        .toLowerCase()
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 55) || 'system';
    const base = `custom-${slug}`;
    let id = base;
    while (this.db.prepare('SELECT id FROM custom_systems WHERE id=?').get(id))
      id = `${base}-${randomUUID().slice(0, 8)}`;
    const system = {
      id,
      name,
      short: text(input.short, 40) || name,
      company: 'CUSTOM SYSTEM',
      year: '',
      color: '#d76277',
      tagline: '',
      folder: id,
      custom: true,
      extensions,
      copyableExtensions: extensions.filter((extension) =>
        singleFileFormats.has(extension),
      ),
      emulatorName,
      args,
      filenames: [path.basename(executable).toLowerCase()],
    };
    let art;
    if (input.imagePath) {
      const file = requireFile(this.root, input.imagePath, 'Console artwork');
      if (fs.statSync(file).size > 16 * 1024 * 1024)
        throw new Error('Choose a PNG smaller than 16 MB.');
      art = fs.readFileSync(file);
      if (
        art.length < 33 ||
        !art.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) ||
        art.toString('ascii', 12, 16) !== 'IHDR'
      )
        throw new Error('Choose valid PNG console artwork.');
      system.imagePath = `Media/systems/${id}-${randomUUID().slice(0, 8)}.png`;
    }
    let wroteArt = false;
    try {
      return this.transaction(() => {
        this.db
          .prepare('INSERT INTO custom_systems(id,name,data) VALUES(?,?,?)')
          .run(id, name, JSON.stringify(system));
        this.saveEmulator({ system: id, name: emulatorName, path: executable, args });
        this.ensureSystemFolders(system.folder);
        if (art) {
          fs.mkdirSync(path.join(this.root, 'Media', 'systems'), { recursive: true });
          fs.writeFileSync(path.join(this.root, system.imagePath), art, { flag: 'wx' });
          wroteArt = true;
        }
        return system;
      });
    } catch (error) {
      if (wroteArt) fs.rmSync(path.join(this.root, system.imagePath), { force: true });
      throw error;
    }
  }

  transaction(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  readGame(id) {
    const row = this.db.prepare('SELECT data FROM games WHERE id=?').get(id);
    if (!row) throw new Error('This game is no longer in your library.');
    return JSON.parse(row.data);
  }

  getGame(id) {
    const data = this.readGame(id);
    delete data._manualFields;
    return {
      ...data,
      installations: this.db
        .prepare('SELECT data FROM installations WHERE game_id=? ORDER BY rowid')
        .all(id)
        .map((row) => JSON.parse(row.data)),
    };
  }

  snapshot() {
    const settings = {
      theme: 'dark',
      libraryRoot: this.root,
      fullscreen: false,
      reducedMotion: false,
      sound: false,
      igdbConfigured: false,
      steamGridConfigured: false,
    };
    for (const row of this.db.prepare('SELECT key,value FROM settings').all())
      settings[row.key] = JSON.parse(row.value);
    settings.libraryRoot = this.root;
    return {
      games: this.db
        .prepare('SELECT id FROM games ORDER BY rowid DESC')
        .all()
        .map((row) => this.getGame(row.id)),
      emulators: this.db
        .prepare('SELECT data FROM emulators ORDER BY rowid')
        .all()
        .map((row) => JSON.parse(row.data)),
      customSystems: this.customSystems(),
      settings,
    };
  }

  importGame(input) {
    if (input?.copyIntoLibrary !== undefined && typeof input.copyIntoLibrary !== 'boolean')
      throw new Error('Choose whether to copy this ROM into the library.');
    if (input?.copyIntoLibrary) return this.importManagedGame(input);
    const system = this.systemDefinition(input?.system);
    if (!['native', 'rom'].includes(input.kind))
      throw new Error('Choose a ROM or a PC executable.');
    const absolute = requireFile(this.root, input.path, 'Game file');
    const extension = path.extname(absolute).toLowerCase();
    if (input.kind === 'native' && process.platform === 'win32' && extension !== '.exe')
      throw new Error(
        'Choose the game’s .exe file. Scripts and shortcuts are not supported.',
      );
    if (input.kind === 'rom' && !system.extensions.includes(extension.slice(1)))
      throw new Error(
        `Choose a supported ${system.short} game file (${system.extensions.join(', ')}).`,
      );
    if (input.kind === 'rom') {
      const emulatorRow = this.db
        .prepare('SELECT data FROM emulators WHERE id=?')
        .get(input.emulatorId ?? '');
      if (!emulatorRow)
        throw new Error('Add an emulator in Settings, then select it for this game.');
      if (JSON.parse(emulatorRow.data).system !== input.system)
        throw new Error('Choose an emulator configured for this system.');
    }
    const stored = storablePath(this.root, absolute);
    const fileKey = process.platform === 'win32' ? stored.toLowerCase() : stored;
    const existing = this.db
      .prepare('SELECT game_id FROM installations WHERE file_key=?')
      .get(fileKey);
    if (existing) {
      if (input.gameId && existing.game_id !== input.gameId)
        throw new Error('This file is already linked to another game.');
      return this.getGame(existing.game_id);
    }
    if (input.args) validateArgs(input.args);
    if (
      input.cwd &&
      !fs
        .statSync(resolveLibraryPath(this.root, input.cwd), { throwIfNoEntry: false })
        ?.isDirectory()
    )
      throw new Error('The working directory was not found.');
    return this.transaction(() => {
      let game;
      if (input.gameId) {
        game = this.readGame(input.gameId);
        if (game.demo) {
          game = this.adoptShowcase(game);
          this.db
            .prepare('UPDATE games SET data=? WHERE id=?')
            .run(JSON.stringify(game), game.id);
        }
      } else {
        game = {
          id: randomUUID(),
          title:
            text(input.title, 250) ||
            path
              .basename(absolute, extension)
              .replace(/[_]/g, ' ')
              .replace(/\s*\([^)]*\)|\s*\[[^\]]*\]/g, '')
              .trim() ||
            'Untitled game',
          system: input.system,
          description: '',
          favorite: false,
          playtime: 0,
          addedAt: now(),
          screenshots: [],
          links: [],
        };
        this.db
          .prepare('INSERT INTO games(id,system,data) VALUES(?,?,?)')
          .run(game.id, game.system, JSON.stringify(game));
      }
      const installation = {
        id: randomUUID(),
        gameId: game.id,
        system: input.system,
        name:
          text(input.name, 150) ||
          (input.kind === 'native' ? 'PC version' : `${system.short} original`),
        kind: input.kind,
        path: stored,
        ...(input.emulatorId ? { emulatorId: input.emulatorId } : {}),
        ...(input.args ? { args: input.args } : {}),
        ...(input.cwd ? { cwd: storablePath(this.root, input.cwd) } : {}),
      };
      this.db
        .prepare('INSERT INTO installations(id,game_id,file_key,data) VALUES(?,?,?,?)')
        .run(installation.id, game.id, fileKey, JSON.stringify(installation));
      return this.getGame(game.id);
    });
  }

  // keep the existing library entry when a playable copy replaces its preview
  adoptShowcase(game) {
    const imported = { ...game, demo: false, addedAt: now() };
    const copyArt = (value) => {
      if (typeof value !== 'string' || !path.isAbsolute(value)) return value;
      const stat = fs.statSync(value, { throwIfNoEntry: false });
      if (!stat?.isFile() || stat.size > 16 * 1024 * 1024) return value;
      const extension = path.extname(value).toLowerCase();
      if (!['.png', '.jpg', '.jpeg', '.webp', '.svg'].includes(extension)) return value;
      const bytes = fs.readFileSync(value);
      const folder = path.join(this.root, 'Media', 'showcase');
      fs.mkdirSync(folder, { recursive: true });
      const destination = path.join(
        folder,
        `${createHash('sha256').update(bytes).digest('hex')}${extension}`,
      );
      try {
        fs.writeFileSync(destination, bytes, { flag: 'wx' });
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
      }
      return storablePath(this.root, destination);
    };
    for (const field of ['cover', 'hero']) imported[field] = copyArt(imported[field]);
    if (imported.screenshots) imported.screenshots = imported.screenshots.map(copyArt);
    return imported;
  }

  // finish and verify the file copy before attaching it to a game
  async importManagedGame(input) {
    const system = this.systemDefinition(input.system);
    const source = requireFile(this.root, input.path, 'Game file');
    const extension = path.extname(source).toLowerCase();
    if (input.kind !== 'rom' || !system.copyableExtensions.includes(extension.slice(1)))
      throw new Error(
        'Only supported single-file ROMs can be copied. Keep PC games, playlists, archives, and companion-file formats in their original folders.',
      );
    const emulatorRow = this.db
      .prepare('SELECT data FROM emulators WHERE id=?')
      .get(input.emulatorId ?? '');
    if (!emulatorRow || JSON.parse(emulatorRow.data).system !== input.system)
      throw new Error('Choose an emulator configured for this system before copying.');
    if (input.gameId) this.readGame(input.gameId);
    if (input.args) validateArgs(input.args);
    if (
      input.cwd &&
      !fs
        .statSync(resolveLibraryPath(this.root, input.cwd), { throwIfNoEntry: false })
        ?.isDirectory()
    )
      throw new Error('The working directory was not found.');
    const sourceStored = storablePath(this.root, source);
    const sourceKey =
      process.platform === 'win32' ? sourceStored.toLowerCase() : sourceStored;
    const existingSource = this.db
      .prepare('SELECT id,game_id FROM installations WHERE file_key=?')
      .get(sourceKey);
    if (existingSource && input.gameId && existingSource.game_id !== input.gameId)
      throw new Error('This file is already linked to another game.');
    const folder = path.join(this.root, 'Games', system.folder, 'Managed');
    await fs.promises.mkdir(folder, { recursive: true });
    const staging = path.join(folder, `.import-${randomUUID()}.partial`);
    let destination;
    let created = false;
    let committed = false;
    try {
      const hash = createHash('sha256');
      await pipeline(
        fs.createReadStream(source),
        new Transform({
          transform(chunk, _encoding, callback) {
            hash.update(chunk);
            callback(null, chunk);
          },
        }),
        fs.createWriteStream(staging, { flags: 'wx' }),
      );
      const fingerprint = hash.digest('hex');
      destination = path.join(folder, `${fingerprint}${extension}`);
      try {
        // linking publishes the complete copied file atomically and never overwrites
        await fs.promises.link(staging, destination);
        created = true;
      } catch (error) {
        if (error.code !== 'EEXIST')
          throw new Error(
            'This drive could not safely finish the managed copy. Keep the file in place or choose an NTFS library drive.',
          );
        const stat = await fs.promises.lstat(destination);
        if (!stat.isFile() || stat.isSymbolicLink())
          throw new Error(
            'The managed destination is occupied by a different file. Your original was not changed.',
          );
        const existingHash = createHash('sha256');
        for await (const chunk of fs.createReadStream(destination))
          existingHash.update(chunk);
        if (existingHash.digest('hex') !== fingerprint)
          throw new Error(
            'The managed destination contains different data. Your original was not changed.',
          );
      }
      const result = existingSource
        ? this.repairInstallation({
            id: existingSource.id,
            gameId: input.gameId,
            path: destination,
          })
        : this.importGame({
            ...input,
            copyIntoLibrary: false,
            path: destination,
            title:
              input.title ||
              path
                .basename(source, extension)
                .replace(/[_]/g, ' ')
                .replace(/\s*\([^)]*\)|\s*\[[^\]]*\]/g, '')
                .trim(),
          });
      committed = true;
      return result;
    } finally {
      await fs.promises.unlink(staging).catch((error) => {
        if (error.code !== 'ENOENT') throw error;
      });
      if (created && !committed && destination)
        await fs.promises.unlink(destination).catch(() => {});
    }
  }

  repairInstallation(input) {
    if (!input || typeof input.id !== 'string')
      throw new Error('Choose the installation to repair.');
    const row = this.db
      .prepare('SELECT game_id,data FROM installations WHERE id=?')
      .get(input.id);
    if (!row) throw new Error('This installation is no longer in your library.');
    if (input.gameId && input.gameId !== row.game_id)
      throw new Error('This installation belongs to a different game.');
    const previous = JSON.parse(row.data);
    const game = this.readGame(row.game_id);
    const updated = { ...previous };
    const absolute = requireFile(this.root, input.path ?? previous.path, 'Game file');
    const extension = path.extname(absolute).toLowerCase();
    if (previous.kind === 'native' && process.platform === 'win32' && extension !== '.exe')
      throw new Error('Choose the game’s .exe file.');
    if (
      previous.kind === 'rom' &&
      extension !== path.extname(previous.path).toLowerCase() &&
      !this.systemDefinition(previous.system || game.system).extensions.includes(
        extension.slice(1),
      )
    )
      throw new Error('This file format is not supported for this system.');
    updated.path = storablePath(this.root, absolute);
    const fileKey =
      process.platform === 'win32' ? updated.path.toLowerCase() : updated.path;
    const duplicate = this.db
      .prepare('SELECT id FROM installations WHERE file_key=? AND id<>?')
      .get(fileKey, input.id);
    if (duplicate) throw new Error('This file is already linked to another installation.');
    if ('emulatorId' in input) {
      if (previous.kind !== 'rom')
        throw new Error('PC executables do not use an emulator.');
      const emulatorRow = this.db
        .prepare('SELECT data FROM emulators WHERE id=?')
        .get(input.emulatorId ?? '');
      if (!emulatorRow) throw new Error('Choose an existing emulator in Settings.');
      const emulator = JSON.parse(emulatorRow.data);
      const oldEmulator = this.db
        .prepare('SELECT data FROM emulators WHERE id=?')
        .get(previous.emulatorId ?? '');
      const system =
        previous.system ||
        (oldEmulator && JSON.parse(oldEmulator.data).system) ||
        game.system;
      if (emulator.system !== system)
        throw new Error('Choose an emulator configured for this installation’s system.');
      updated.emulatorId = emulator.id;
    }
    if ('args' in input) updated.args = validateArgs(input.args);
    if ('cwd' in input) {
      if (!input.cwd) delete updated.cwd;
      else {
        const cwd = resolveLibraryPath(this.root, input.cwd);
        if (!fs.statSync(cwd, { throwIfNoEntry: false })?.isDirectory())
          throw new Error('The working directory was not found.');
        updated.cwd = storablePath(this.root, cwd);
      }
    }
    this.db
      .prepare('UPDATE installations SET file_key=?,data=? WHERE id=? AND game_id=?')
      .run(fileKey, JSON.stringify(updated), input.id, row.game_id);
    return this.getGame(row.game_id);
  }

  updateGame({ id, patch }) {
    const clean = portableMedia(this.root, validatePatch(patch));
    const data = this.readGame(id);
    const manual = new Set(data._manualFields ?? []);
    for (const key of Object.keys(clean)) if (METADATA.has(key)) manual.add(key);
    const updated = { ...data, ...clean, _manualFields: [...manual] };
    this.db.prepare('UPDATE games SET data=? WHERE id=?').run(JSON.stringify(updated), id);
    return this.getGame(id);
  }

  // preserve manual edits when provider data is refreshed
  applyMetadata(gameId, patch) {
    const clean = portableMedia(this.root, validatePatch(patch));
    const data = this.readGame(gameId);
    const manual = new Set(data._manualFields ?? []);
    for (const [key, value] of Object.entries(clean))
      if (METADATA.has(key) && !manual.has(key) && value !== undefined) data[key] = value;
    this.db.prepare('UPDATE games SET data=? WHERE id=?').run(JSON.stringify(data), gameId);
    return this.getGame(gameId);
  }

  removeGame({ id }) {
    // only library records are removed; roms, executables, and saves are never touched
    this.db.prepare('DELETE FROM games WHERE id=?').run(id);
  }

  saveEmulator(input) {
    const system = this.systemDefinition(input?.system);
    const absolute = requireFile(this.root, input.path, 'Emulator executable');
    if (process.platform === 'win32' && path.extname(absolute).toLowerCase() !== '.exe')
      throw new Error('Choose the emulator’s .exe file.');
    const args = validateArgs(input.args ?? system.args);
    if (input.system !== 'pc' && !args.some((arg) => arg.includes('{rom}')))
      throw new Error(
        'Include {rom} in the emulator arguments so Side Quest can open the game.',
      );
    const emulator = {
      id: input.id || randomUUID(),
      name: text(input.name, 150) || path.basename(absolute, path.extname(absolute)),
      system: input.system,
      path: storablePath(this.root, absolute),
      args,
    };
    this.db
      .prepare(
        'INSERT INTO emulators(id,data) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data',
      )
      .run(emulator.id, JSON.stringify(emulator));
    return emulator;
  }

  // detach installations and remember the path so discovery respects the removal
  removeEmulator({ id }) {
    return this.transaction(() => {
      const row = this.db.prepare('SELECT data FROM emulators WHERE id=?').get(id);
      if (!row) return;
      const emulator = JSON.parse(row.data);
      this.db.prepare('DELETE FROM emulators WHERE id=?').run(id);
      this.db
        .prepare('INSERT OR IGNORE INTO ignored_emulators VALUES(?,?)')
        .run(emulator.system, emulator.path);
      const duplicate = this.db
        .prepare(
          `
        SELECT id FROM emulators
        WHERE json_extract(data,'$.system')=? AND json_extract(data,'$.path')=? COLLATE NOCASE
        AND json_extract(data,'$.args')=? ORDER BY rowid LIMIT 1
      `,
        )
        .get(emulator.system, emulator.path, JSON.stringify(emulator.args));
      // older installations can inherit their system from the removed profile
      this.db
        .prepare(
          `
        UPDATE installations SET data=json_patch(data,json_object('system',coalesce(json_extract(data,'$.system'),?), 'emulatorId',?))
        WHERE json_extract(data,'$.emulatorId')=?
      `,
        )
        .run(emulator.system, duplicate?.id ?? null, id);
    });
  }

  saveSettings(patch) {
    if (!patch || typeof patch !== 'object') throw new Error('Invalid settings.');
    if (patch.libraryRoot && path.resolve(patch.libraryRoot) !== this.root)
      throw new Error('Switch library folders through the library setup dialog.');
    const allowed = [
      'fullscreen',
      'reducedMotion',
      'sound',
      'igdbConfigured',
      'steamGridConfigured',
    ];
    this.transaction(() => {
      if ('theme' in patch) {
        if (!['dark', 'light'].includes(patch.theme))
          throw new Error('Choose a valid appearance.');
        this.db
          .prepare('INSERT OR REPLACE INTO settings(key,value) VALUES (?,?)')
          .run('theme', JSON.stringify(patch.theme));
      }
      for (const key of allowed)
        if (key in patch) {
          if (typeof patch[key] !== 'boolean') throw new Error(`Invalid ${key} setting.`);
          this.db
            .prepare(
              'INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',
            )
            .run(key, JSON.stringify(patch[key]));
        }
    });
    return this.snapshot().settings;
  }

  recordSession(gameId, seconds) {
    if (!Number.isFinite(seconds) || seconds < 0)
      throw new Error('Invalid session duration.');
    const game = this.readGame(gameId);
    game.playtime = (game.playtime || 0) + Math.floor(seconds);
    game.lastPlayed = now();
    this.db.prepare('UPDATE games SET data=? WHERE id=?').run(JSON.stringify(game), gameId);
  }

  seedDemo(games) {
    this.transaction(() => {
      for (const entry of games) {
        if (!builtinsById.has(entry.system)) continue;
        const game = {
          ...entry,
          id: `demo-${entry.id}`,
          demo: true,
          favorite: false,
          playtime: 0,
          addedAt: now(),
        };
        delete game.installations;
        this.db
          .prepare('INSERT OR IGNORE INTO games(id,system,data) VALUES(?,?,?)')
          .run(game.id, game.system, JSON.stringify(game));
      }
    });
    return this.snapshot();
  }

  clearDemo() {
    this.transaction(() => {
      for (const row of this.db.prepare('SELECT id,data FROM games').all())
        if (JSON.parse(row.data).demo)
          this.db.prepare('DELETE FROM games WHERE id=?').run(row.id);
    });
    return this.snapshot();
  }

  backup() {
    const destination = path.join(
      this.root,
      'Backups',
      `library-${now().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 6)}.sqlite`,
    );
    // vacuum into takes a consistent snapshot, including committed wal data
    this.db.prepare('VACUUM INTO ?').run(destination);
    return { path: destination };
  }

  close() {
    this.db.close();
  }
}
