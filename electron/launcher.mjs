// launch games and record their play time when the process exits

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { resolveLibraryPath, validateArgs } from './store.mjs';

export function buildLaunchCommand(store, { gameId, installationId }) {
  const game = store.getGame(gameId);
  if (game.demo)
    throw new Error('Showcase games are previews. Add your own game file to play.');
  const installation = installationId
    ? game.installations.find((item) => item.id === installationId)
    : game.installations[0];
  if (!installation) throw new Error('Add a game installation before playing.');
  const gamePath = resolveLibraryPath(store.root, installation.path);
  if (!fs.statSync(gamePath, { throwIfNoEntry: false })?.isFile())
    throw new Error(
      'The game file has moved or is missing. Locate it and add the installation again.',
    );
  let executable = gamePath;
  let args = installation.args || [];
  // a rom runs through its emulator while a native game runs its own executable
  if (installation.kind === 'rom') {
    const emulator = store
      .snapshot()
      .emulators.find((item) => item.id === installation.emulatorId);
    if (!emulator) throw new Error('The emulator is missing. Configure it in Settings.');
    executable = resolveLibraryPath(store.root, emulator.path);
    args = [...emulator.args, ...(installation.args || [])];
  }
  if (!fs.statSync(executable, { throwIfNoEntry: false })?.isFile())
    throw new Error('The executable has moved or is missing. Update its path in Settings.');
  if (process.platform === 'win32' && path.extname(executable).toLowerCase() !== '.exe')
    throw new Error('Only Windows executable files can be launched.');
  args = validateArgs(args).map((arg) =>
    arg.replaceAll('{rom}', gamePath).replaceAll('{library}', store.root),
  );
  const cwd = installation.cwd
    ? resolveLibraryPath(store.root, installation.cwd)
    : path.dirname(executable);
  if (!fs.statSync(cwd, { throwIfNoEntry: false })?.isDirectory())
    throw new Error('The game’s working directory is missing.');
  return { executable, args, cwd, gameId: game.id, installationId: installation.id };
}

export class GameLauncher {
  constructor(store, { onExit = () => {} } = {}) {
    this.store = store;
    this.onExit = onExit;
    this.active = new Map();
  }

  async launch(input) {
    if (this.active.has(input.gameId)) throw new Error('This game is already running.');
    const command = buildLaunchCommand(this.store, input);
    const started = Date.now();
    // hold the slot before spawn, so two simultaneous requests cannot launch twice
    this.active.set(input.gameId, null);
    return new Promise((resolve, reject) => {
      let child;
      let spawned = false;
      let errorMessage;
      try {
        child = spawn(command.executable, command.args, {
          cwd: command.cwd,
          shell: false,
          windowsHide: false,
          stdio: 'ignore',
        });
        this.active.set(input.gameId, child);
      } catch (error) {
        this.active.delete(input.gameId);
        reject(new Error(`Could not launch the game: ${error.message}`));
        return;
      }
      child.once('spawn', () => {
        spawned = true;
        resolve({ started: true });
      });
      child.once('error', (error) => {
        errorMessage = `Could not launch the game: ${error.message}`;
        this.active.delete(input.gameId);
        if (!spawned) reject(new Error(errorMessage));
      });
      // record elapsed time only after a process has successfully started
      child.once('close', (code, signal) => {
        this.active.delete(input.gameId);
        if (!spawned) return;
        const seconds = Math.max(0, Math.floor((Date.now() - started) / 1000));
        try {
          this.store.recordSession(input.gameId, seconds);
        } catch (error) {
          errorMessage ??= `Session could not be saved: ${error.message}`;
        }
        if (code && !errorMessage)
          errorMessage = `Game exited with code ${code}. Check its emulator or game configuration.`;
        try {
          this.onExit({
            gameId: input.gameId,
            seconds,
            ...(errorMessage ? { error: errorMessage } : {}),
            ...(signal ? { signal } : {}),
          });
        } catch {
          /* ui listeners must not crash the launcher */
        }
      });
    });
  }

  dispose() {
    // closing side quest never force-closes a game or risks its unsaved progress
    this.onExit = () => {};
  }
}
