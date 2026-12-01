// match custom console names to the hardware photographs shipped with the app

const aliases: Record<string, string[]> = {
  nes: ['nes', 'nintendo entertainment system', 'nintendo nes'],
  snes: ['snes', 'super nintendo', 'super nintendo entertainment system'],
  n64: ['n64', 'nintendo 64'],
  gamecube: ['gamecube', 'nintendo gamecube', 'ngc'],
  wii: ['wii', 'nintendo wii'],
  wiiu: ['wii u', 'nintendo wii u'],
  gb: ['gb', 'game boy', 'nintendo game boy'],
  gbc: ['gbc', 'game boy color', 'nintendo game boy color'],
  gba: ['gba', 'game boy advance', 'nintendo game boy advance'],
  nds: ['ds', 'nds', 'nintendo ds'],
  switch: ['switch', 'nintendo switch'],
  genesis: ['genesis', 'sega genesis', 'mega drive', 'sega mega drive'],
  dreamcast: ['dc', 'dreamcast', 'sega dreamcast'],
  ps1: ['ps1', 'psx', 'playstation', 'sony playstation', 'playstation 1'],
  ps2: ['ps2', 'playstation 2', 'sony playstation 2'],
  psp: ['psp', 'playstation portable', 'sony playstation portable'],
  xbox: ['xbox', 'microsoft xbox'],
};
// ignore punctuation and spacing when matching names such as wii u
const normalize = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '');
const hardware = new Map(
  Object.entries(aliases).flatMap(([file, names]) =>
    names.map((name) => [normalize(name), file] as const),
  ),
);

export function resolveHardwareArt(name: string, short: string) {
  const file = hardware.get(normalize(name)) ?? hardware.get(normalize(short)) ?? 'custom';
  return `${import.meta.env.BASE_URL}art/hardware/${file}.png`;
}
