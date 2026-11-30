// cache showcase artwork alongside its source and attribution

import fs from 'node:fs/promises';
import path from 'node:path';
const entries = [
  ['zelda', 'The Legend of Zelda: Ocarina of Time'],
  ['mario', 'Super Mario 64'],
  ['metroid', 'Metroid Prime'],
  ['chrono', 'Chrono Trigger'],
  ['colossus', 'Shadow of the Colossus'],
  ['halo', 'Halo: Combat Evolved'],
  ['kart', 'Mario Kart: Double Dash'],
  ['recomp', "The Legend of Zelda: Majora's Mask"],
];
const out = path.resolve('public/art');
await fs.mkdir(out, { recursive: true });
let provenance = [];
try {
  provenance = JSON.parse(await fs.readFile(path.join(out, 'sources.json'), 'utf8'));
} catch {}

// reuse recorded downloads so an interrupted artwork refresh can resume
for (const [id, title] of entries) {
  if (provenance.some((entry) => entry.id === id)) continue;
  await new Promise((resolve) => setTimeout(resolve, 1500));
  try {
    const response = await fetch(
      `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replaceAll(' ', '_'))}`,
      {
        headers: {
          'User-Agent':
            'SideQuestPrototype/0.1 (personal local game library; artwork attribution retained)',
        },
        signal: AbortSignal.timeout(15000),
      },
    );
    if (!response.ok) throw new Error(`Page ${response.status}`);
    const data = await response.json();
    const image = data.thumbnail?.source || data.originalimage?.source;
    if (!image) throw new Error('No image');
    const media = await fetch(image, { signal: AbortSignal.timeout(20000) });
    if (!media.ok) throw new Error(`Image ${media.status}`);
    const bytes = Buffer.from(await media.arrayBuffer());
    const ext = /\.png(?:$|\?)/i.test(image) ? 'png' : 'jpg';
    await fs.writeFile(path.join(out, `${id}.${ext}`), bytes);
    provenance.push({
      id,
      title,
      file: `${id}.${ext}`,
      image,
      source: data.content_urls?.desktop?.page,
      notice:
        'Game cover artwork belongs to its respective copyright holder; included in the clearly labeled private showcase only.',
    });
    console.log(`${id}: ${bytes.length} bytes`);
  } catch (error) {
    console.log(`${id}: ${error.message}`);
  }
}
await fs.writeFile(path.join(out, 'sources.json'), JSON.stringify(provenance, null, 2));
