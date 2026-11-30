// build preview entries from the artwork bundled with the launcher

import path from 'node:path';
import fs from 'node:fs';
export function showcase(artRoot) {
  const specs = [
    [
      'zelda',
      'The Legend of Zelda: Ocarina of Time',
      'n64',
      1998,
      'Nintendo',
      'Adventure',
      'An adventure across time. Explore Hyrule, find your courage, and rediscover the journey that defined a generation.',
    ],
    [
      'mario',
      'Super Mario 64',
      'n64',
      1996,
      'Nintendo',
      'Platformer',
      'A castle full of worlds. Leap through paintings and chase Power Stars in a joyful three-dimensional playground.',
    ],
    [
      'metroid',
      'Metroid Prime',
      'gamecube',
      2002,
      'Retro Studios',
      'Action adventure',
      'Touch down on Tallon IV. Explore the ruins of a lost civilization through the visor of bounty hunter Samus Aran.',
    ],
    [
      'chrono',
      'Chrono Trigger',
      'snes',
      1995,
      'Square',
      'Role-playing',
      'An unlikely meeting becomes a journey across eras. Gather companions and change the future, one adventure at a time.',
    ],
    [
      'colossus',
      'Shadow of the Colossus',
      'ps2',
      2005,
      'Team Ico',
      'Adventure',
      'Ride into a forbidden land, discover its towering inhabitants, and uncover the cost of a desperate promise.',
    ],
    [
      'halo',
      'Halo: Combat Evolved',
      'xbox',
      2001,
      'Bungie',
      'First-person shooter',
      'A mysterious ringworld. An impossible mission. Step into the armor of the Master Chief and explore the beginning of a sci-fi saga.',
    ],
    [
      'kart',
      'Mario Kart: Double Dash!!',
      'gamecube',
      2003,
      'Nintendo',
      'Racing',
      'Two racers, one kart. Team up, trade places, and find your favorite shortcuts in a colorful couch-racing classic.',
    ],
    [
      'recomp',
      'Majora’s Mask · Recompiled',
      'pc',
      2000,
      'Nintendo · community recompilation',
      'Adventure',
      'A familiar world, a different way to play. This showcase illustrates how a native recomp can live alongside your console collection.',
    ],
  ];
  return specs.map(([key, title, system, year, developer, genre, description]) => {
    const image = ['jpg', 'png']
      .map((ext) => path.join(artRoot, `${key}.${ext}`))
      .find((file) => fs.existsSync(file));
    return {
      id: `showcase-${key}`,
      title,
      system,
      year,
      developer,
      genre,
      description,
      cover: image,
      hero: path.join(artRoot, 'quest-landscape.svg'),
      favorite: false,
      playtime: 0,
      addedAt: '2026-01-01T00:00:00Z',
      installations: [],
      demo: true,
      links: [
        {
          title: 'About this game · Wikipedia',
          url: `https://en.wikipedia.org/wiki/${encodeURIComponent((key === 'recomp' ? "The Legend of Zelda: Majora's Mask" : title).replaceAll(' ', '_'))}`,
        },
      ],
    };
  });
}
