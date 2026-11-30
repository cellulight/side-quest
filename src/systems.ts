// combine built-in and custom systems for the carousel and library selectors

import type { CustomSystem, SystemId } from '../shared/types';
import builtins from '../electron/builtins.json';
import { resolveHardwareArt } from './hardwareArt';

export type ConsoleSystem = Omit<CustomSystem, 'custom'> & { custom?: boolean };
const byName = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
export function listSystems(custom: CustomSystem[]): ConsoleSystem[] {
  return [...builtins, ...custom].sort((a, b) => byName.compare(a.name, b.name));
}
export function systemInfo(systems: ConsoleSystem[], id: SystemId): ConsoleSystem {
  return (
    systems.find((system) => system.id === id) ?? {
      id,
      name: id,
      short: id,
      company: '',
      year: '',
      color: '#999999',
      tagline: '',
      extensions: [],
      copyableExtensions: [],
      args: ['{rom}'],
      folder: '',
      emulatorName: '',
      custom: true,
    }
  );
}
export const asset = (path: string) =>
  `${import.meta.env.BASE_URL}${path.replace(/^\//, '')}`;
export function systemArt(system: ConsoleSystem) {
  return (
    system.imagePath ||
    (system.custom
      ? resolveHardwareArt(system.name, system.short)
      : asset('art/hardware/' + system.id + '.png'))
  );
}
export const timePlayed = (seconds: number) =>
  seconds < 60
    ? 'Not played yet'
    : seconds < 3600
      ? `${Math.floor(seconds / 60)} min played`
      : `${(seconds / 3600).toFixed(1)} hours played`;
