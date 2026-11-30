// describe the records and commands shared by the interface and desktop process

export type SystemId = string;
export interface CustomSystem {
  id: SystemId;
  name: string;
  short: string;
  company: string;
  year: string;
  color: string;
  tagline: string;
  folder: string;
  extensions: string[];
  copyableExtensions: string[];
  imagePath?: string;
  emulatorName: string;
  args: string[];
  custom: true;
}
export interface Installation {
  id: string;
  gameId: string;
  system?: SystemId;
  name: string;
  kind: 'rom' | 'native';
  path: string;
  emulatorId?: string;
  args?: string[];
  cwd?: string;
}
export interface Game {
  id: string;
  title: string;
  system: SystemId;
  description: string;
  year?: number;
  developer?: string;
  genre?: string;
  players?: string;
  rating?: number;
  ratingSource?: string;
  personalRating?: number;
  review?: string;
  cover?: string;
  hero?: string;
  screenshots?: string[];
  trailer?: string;
  favorite: boolean;
  // total seconds played by the active player
  playtime: number;
  // iso timestamp of the most recently recorded session
  lastPlayed?: string;
  addedAt: string;
  installations: Installation[];
  demo?: boolean;
  providerId?: number;
  notes?: string;
  links?: { title: string; url: string }[];
}
export interface Emulator {
  id: string;
  name: string;
  system: SystemId;
  path: string;
  args: string[];
}
export interface Settings {
  theme?: 'dark' | 'light';
  libraryRoot: string;
  fullscreen: boolean;
  reducedMotion: boolean;
  sound: boolean;
  igdbConfigured: boolean;
  steamGridConfigured: boolean;
}
export interface Snapshot {
  games: Game[];
  emulators: Emulator[];
  customSystems: CustomSystem[];
  settings: Settings;
}
export interface ImportInput {
  title: string;
  system: SystemId;
  kind: 'rom' | 'native';
  path: string;
  emulatorId?: string;
  gameId?: string;
  copyIntoLibrary?: boolean;
}
export interface MetadataCandidate {
  id: number;
  title: string;
  year?: number;
  cover?: string;
  platforms?: string[];
}
export interface SideQuestAPI {
  onForeground(callback: (active: boolean) => void): () => void;
  invoke<T = unknown>(method: string, payload?: unknown): Promise<T>;
  onLaunchExit(
    callback: (event: { gameId: string; seconds: number; error?: string }) => void,
  ): () => void;
}
declare global {
  interface Window {
    sidequest?: SideQuestAPI;
  }
}
