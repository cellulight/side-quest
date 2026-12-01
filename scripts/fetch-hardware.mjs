// download hardware photographs and retain the credits for each image

import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
const sharp = createRequire(import.meta.url)(process.argv[2] || 'sharp');
const folder = 'public/art/hardware';
await fs.mkdir(folder, { recursive: true });
const files = {
  snes: 'SNES-Mod1-Console-Set.png',
  n64: 'Nintendo-64-Console-FL.png',
  gamecube: 'GameCube-Console-Set.png',
  ps2: 'PS2-Fat-Console-Set.png',
  xbox: 'Xbox-Console-Set.png',
  gba: 'Nintendo-Game-Boy-Advance-Purple-FL.png',
  pc: 'IBM PC XT (transparent).png',
  wiiu: 'Wii U Console and Gamepad.png',
  nds: 'Nintendo-DS-Fat-Blue.png',
  switch: 'Nintendo-Switch-wJoyCons-BlRd-Standing-FL.png',
  nes: 'NES-Console-Set.png',
  genesis: 'Sega-Genesis-Mk2-6button.png',
  dreamcast: 'Dreamcast-Console-Set.png',
  ps1: 'PSX-Console-wController.png',
  wii: 'Wii-Console.png',
  gbc: 'Nintendo-Game-Boy-Color-FL.png',
  gb: 'Game-Boy-FL.png',
  psp: 'PSP-1000.png',
  custom: 'WICO Command Control Red Ball Joystick Controller Atari (cropped).png',
};
const requested = process.argv.slice(3);
const selected = Object.entries(files).filter(
  ([id]) => !requested.length || requested.includes(id),
);
const headers = {
  'User-Agent':
    'SideQuest/0.1 (local offline photo library; Wikimedia Commons credits retained)',
};
const params = new URLSearchParams({
  action: 'query',
  format: 'json',
  redirects: '1',
  prop: 'imageinfo',
  iiprop: 'url|extmetadata',
  iiurlwidth: '960',
  titles: selected.map(([, f]) => 'File:' + f).join('|'),
});
const data = await (
  await fetch('https://commons.wikimedia.org/w/api.php?' + params, { headers })
).json();
const pages = Object.values(data.query.pages);
// preserve the existing credits when refreshing only a few consoles
const credits = JSON.parse(
  await fs.readFile(folder + '/credits.json', 'utf8').catch(() => '[]'),
);
for (const [system, title] of selected) {
  const page = pages.find((p) => p.title === 'File:' + title);
  const info = page?.imageinfo?.[0];
  if (!info) throw Error('No source for ' + title);
  const meta = info.extmetadata;
  let response = await fetch(info.thumburl || info.url, { headers });
  if (!response.ok) response = await fetch(info.url, { headers });
  if (!response.ok) throw Error(title + ' ' + response.status);
  const data = Buffer.from(await response.arrayBuffer());
  await sharp(data)
    .trim()
    .resize(960, 580, { fit: 'contain', background: '#0000' })
    .png()
    .toFile(folder + '/' + system + '.png');
  const credit = {
    system,
    title,
    artist: meta.Artist?.value,
    license: meta.LicenseShortName?.value,
    licenseUrl: meta.LicenseUrl?.value,
    source: info.descriptionurl,
    changes: 'Trimmed and scaled for display.',
  };
  const previous = credits.findIndex((item) => item.system === system);
  if (previous === -1) credits.push(credit);
  else credits[previous] = credit;
  console.log(system, meta.LicenseShortName?.value);
  await fs.writeFile(folder + '/credits.json', JSON.stringify(credits, null, 2));
  await fs.writeFile(
    folder + '/Credits.txt',
    credits
      .map((item) =>
        [
          item.title,
          item.artist
            ?.replace(/<[^>]*>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim(),
          item.source,
          item.license,
          item.licenseUrl,
          item.changes,
        ]
          .filter(Boolean)
          .join('\n'),
      )
      .join('\n\n') + '\n',
  );
  await new Promise((resolve) => setTimeout(resolve, 1200));
}
