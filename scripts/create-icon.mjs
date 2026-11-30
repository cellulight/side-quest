// build the desktop and windows icons from the approved keyring artwork

import fs from 'node:fs';
import { createRequire } from 'node:module';
const sharp = createRequire(import.meta.url)(process.argv[2] || 'sharp');
const artwork = await sharp('design/keyring/side-quest-stacked-v3.png')
  .trim({ background: '#00000000' })
  .png()
  .toBuffer();

function renderIcon(size) {
  return sharp(artwork)
    .resize(size, size, { fit: 'contain', background: '#00000000' })
    .png()
    .toBuffer();
}

fs.writeFileSync('public/art/icon.png', await renderIcon(256));

// give windows a dedicated image for each common shortcut and taskbar size
const sizes = [16, 24, 32, 48, 64, 128, 256];
const images = await Promise.all(sizes.map(renderIcon));
const header = Buffer.alloc(6 + 16 * sizes.length);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(sizes.length, 4);
let offset = header.length;
for (const [index, size] of sizes.entries()) {
  const entry = 6 + 16 * index;
  // the ico format represents a 256 pixel dimension with zero
  header[entry] = header[entry + 1] = size % 256;
  header.writeUInt16LE(1, entry + 4);
  header.writeUInt16LE(32, entry + 6);
  header.writeUInt32LE(images[index].length, entry + 8);
  header.writeUInt32LE(offset, entry + 12);
  offset += images[index].length;
}
fs.writeFileSync('public/art/icon.ico', Buffer.concat([header, ...images]));
