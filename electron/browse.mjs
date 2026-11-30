// list local folders and supported files for the controller file picker

import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { romExtensions } from './discovery.mjs';
import builtins from './builtins.json' with { type: 'json' };

const FILTERS = {
  native: ['exe'],
  emulator: ['exe'],
  image: ['png', 'jpg', 'jpeg', 'webp'],
  png: ['png'],
  video: ['mp4', 'webm'],
  music: ['mp3'],
};
const LIMIT = 1000;
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

function filterFor(kind, system, store) {
  const extensions = kind === 'rom' ? romExtensions(store, system) : FILTERS[kind];
  if (!extensions) throw new Error('Choose a supported file type.');
  return new Set(extensions.map((extension) => `.${extension}`));
}

async function directoryAt(candidate) {
  try {
    const stat = await fs.stat(candidate);
    return stat.isDirectory() ? candidate : stat.isFile() ? path.dirname(candidate) : null;
  } catch {
    return null;
  }
}

export class FileBrowser {
  constructor({ getLibraryRoot, getStore, driveRoots, homeDirectory = os.homedir() }) {
    if (typeof getLibraryRoot !== 'function')
      throw new Error('A library location is required.');
    this.getLibraryRoot = getLibraryRoot;
    this.getStore = getStore;
    this.driveRoots = driveRoots;
    this.homeDirectory = homeDirectory;
    this.lastDirectories = new Map();
  }

  async drives() {
    const roots =
      this.driveRoots ??
      (process.platform === 'win32'
        ? Array.from({ length: 26 }, (_, index) => `${String.fromCharCode(65 + index)}:\\`)
        : ['/']);
    const results = await Promise.all(
      roots.map(async (root) => {
        try {
          return (await fs.stat(root)).isDirectory()
            ? {
                name: /^[a-z]:\\$/i.test(root) ? `Drive ${root.slice(0, 2)}` : root,
                path: path.resolve(root),
                directory: true,
              }
            : null;
        } catch {
          return null;
        }
      }),
    );
    return results.filter(Boolean);
  }

  async browse(input = {}) {
    if (!input || typeof input !== 'object' || Array.isArray(input))
      throw new Error('Invalid folder request.');
    const kind = input.kind ?? 'rom';
    const directory = input.directory === true;
    const store = this.getStore?.();
    const filter = filterFor(kind, input.system, store);
    const root = path.resolve(this.getLibraryRoot());
    const sections = {
      emulator: 'Emulators',
      image: 'Media',
      png: 'Media',
      video: 'Media',
      music: 'Music',
      rom: 'Games',
      native: 'Games',
    };
    const section = sections[kind];
    let systemFolder = '';
    if (input.system && ['Games', 'Emulators'].includes(section)) {
      systemFolder =
        store?.systemFolderName(input.system) ??
        builtins.find((system) => system.id === input.system)?.folder ??
        '';
    } else if (kind === 'native') {
      systemFolder = 'PC-Recomps';
    }
    const defaultFolder =
      directory && kind !== 'music' ? root : path.join(root, section, systemFolder);
    const key = [root, directory ? 'directory' : 'file', kind, input.system ?? ''].join(
      '|',
    );
    const locations = [{ name: 'Library', path: root }];
    if (defaultFolder !== root)
      locations.push({ name: section + ' folder', path: defaultFolder });
    if (this.homeDirectory && path.resolve(this.homeDirectory) !== root)
      locations.push({ name: 'Home folder', path: path.resolve(this.homeDirectory) });
    const filterLabel = directory
      ? 'Folders only'
      : kind === 'native' || kind === 'emulator'
        ? 'Windows applications · .exe'
        : [...filter].join(' · ');
    if (input.drives)
      return {
        path: null,
        parent: null,
        entries: await this.drives(),
        locations,
        filterLabel,
        truncated: false,
      };
    let current;
    if (input.path !== undefined) {
      if (
        typeof input.path !== 'string' ||
        !input.path.trim() ||
        input.path.includes('\0') ||
        !path.isAbsolute(input.path)
      )
        throw new Error('Choose a valid absolute folder path.');
      current = await directoryAt(path.normalize(input.path));
      if (!current)
        throw new Error(
          'That folder is missing or unavailable. Choose another location or reconnect the drive.',
        );
    } else {
      current =
        (await directoryAt(this.lastDirectories.get(key) ?? '')) ||
        (await directoryAt(defaultFolder)) ||
        (await directoryAt(root));
      if (!current)
        throw new Error(
          'Your library folder is unavailable. Reconnect its drive or choose another library.',
        );
    }
    let contents;
    try {
      contents = await fs.readdir(current, { withFileTypes: true });
    } catch (error) {
      if (['EACCES', 'EPERM'].includes(error.code))
        throw new Error(
          'Windows did not allow access to this folder. Choose another folder.',
        );
      throw new Error('This folder could not be opened. Its drive may be disconnected.');
    }
    const entries = [];
    for (const entry of contents) {
      // keep symbolic links out of the picker; their targets may be disconnected or outside the chosen location
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory())
        entries.push({
          name: entry.name,
          path: path.join(current, entry.name),
          directory: true,
        });
      else if (
        !directory &&
        entry.isFile() &&
        filter.has(path.extname(entry.name).toLowerCase())
      )
        entries.push({
          name: entry.name,
          path: path.join(current, entry.name),
          directory: false,
        });
    }
    entries.sort(
      (a, b) =>
        Number(b.directory) - Number(a.directory) || collator.compare(a.name, b.name),
    );
    this.lastDirectories.set(key, current);
    const parent = path.dirname(current);
    const offset = Number.isSafeInteger(input.offset)
      ? Math.min(entries.length, Math.max(0, input.offset))
      : 0;
    return {
      path: current,
      parent: parent === current ? null : parent,
      entries: entries.slice(offset, offset + LIMIT),
      offset,
      locations,
      filterLabel,
      truncated: entries.length > offset + LIMIT,
    };
  }
}
