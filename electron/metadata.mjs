// retrieve release information and cache its artwork in the library

import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import path from 'node:path';

import builtins from './builtins.json' with { type: 'json' };
const platformsBySystem = new Map(
  builtins.map((system) => [system.id, system.platformIds]),
);
const IMAGE_HOSTS = new Set([
  'images.igdb.com',
  'cdn2.steamgriddb.com',
  'cdn.steamgriddb.com',
]);
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const clean = (value, max = 20000) =>
  typeof value === 'string' ? value.slice(0, max).trim() : '';
const normalize = (value) =>
  clean(value)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
const compact = (obj) =>
  Object.fromEntries(Object.entries(obj).filter(([, value]) => value !== undefined));
const yearOf = (stamp) =>
  Number.isFinite(stamp) && stamp > 0 ? new Date(stamp * 1000).getUTCFullYear() : undefined;
const safeURL = (value) => {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && !u.username && !u.password ? u.href : undefined;
  } catch {
    return undefined;
  }
};

export function igdbImage(image, size = 'cover_big') {
  if (!image || !/^[a-zA-Z0-9_-]+$/.test(image.image_id ?? '')) return undefined;
  return `https://images.igdb.com/igdb/image/upload/t_${size}/${image.image_id}.jpg`;
}

/* native-process provider client. credentials never cross into urls, logs, or renderer state */
export class MetadataService {
  constructor({ getCredentials, mediaRoot, fetchImpl = globalThis.fetch }) {
    this.getCredentials = getCredentials;
    this.mediaRoot = path.resolve(mediaRoot);
    this.fetch = fetchImpl;
    this.token = undefined;
    this.queue = Promise.resolve();
    this.lastRequest = 0;
  }

  async request(url, options = {}, label = 'Metadata provider') {
    try {
      return await this.fetch(url, {
        ...options,
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
      });
    } catch {
      throw new Error(
        `${label} could not be reached. Check your connection and try again; your local library is unchanged.`,
      );
    }
  }

  async json(response, label) {
    try {
      return await response.json();
    } catch {
      throw new Error(`${label} returned an unreadable response. Please try again later.`);
    }
  }

  async auth(credentials) {
    const clientId = clean(credentials.igdbClientId, 500);
    const clientSecret = clean(credentials.igdbClientSecret, 1000);
    if (!clientId || !clientSecret)
      throw new Error(
        'Connect IGDB in Settings → Metadata with your Twitch Client ID and Client Secret to find game information.',
      );
    const key = createHash('sha256').update(`${clientId}\0${clientSecret}`).digest('hex');
    if (this.token?.key === key && this.token.expires > Date.now()) return this.token.value;
    const response = await this.request(
      'https://id.twitch.tv/oauth2/token',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret,
          grant_type: 'client_credentials',
        }).toString(),
      },
      'Twitch authentication',
    );
    if (!response.ok)
      throw new Error(
        response.status === 400 || response.status === 401
          ? 'IGDB could not authenticate. Check the Twitch Client ID and Client Secret in Settings → Metadata.'
          : 'Twitch authentication is temporarily unavailable. Try again later.',
      );
    const data = await this.json(response, 'Twitch');
    if (typeof data.access_token !== 'string' || !data.access_token)
      throw new Error(
        'Twitch did not return an access token. Check your IGDB connection settings.',
      );
    this.token = {
      key,
      value: data.access_token,
      expires: Date.now() + Math.max(1, (Number(data.expires_in) || 3600) - 60) * 1000,
    };
    return this.token.value;
  }

  async query(body) {
    // queue complete requests, including token renewal and retries. igdb allows 4/s
    const operation = this.queue.then(async () => {
      const credentials = await this.getCredentials();
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const token = await this.auth(credentials ?? {});
        await sleep(Math.max(0, 270 - (Date.now() - this.lastRequest)));
        this.lastRequest = Date.now();
        const response = await this.request(
          'https://api.igdb.com/v4/games',
          {
            method: 'POST',
            headers: {
              'Client-ID': credentials.igdbClientId.trim(),
              Authorization: `Bearer ${token}`,
              'Content-Type': 'text/plain',
              Accept: 'application/json',
            },
            body,
          },
          'IGDB',
        );
        if (response.status === 401 && attempt === 0) {
          this.token = undefined;
          continue;
        }
        if ((response.status === 429 || response.status >= 500) && attempt === 0) {
          const retry = Number(response.headers?.get('retry-after'));
          await sleep(
            Number.isFinite(retry) && retry > 0 ? Math.min(retry * 1000, 3000) : 1000,
          );
          continue;
        }
        if (!response.ok) {
          if (response.status === 401 || response.status === 403)
            throw new Error(
              'IGDB access was denied. Check your Twitch application credentials in Settings → Metadata.',
            );
          if (response.status === 429)
            throw new Error('IGDB is limiting requests. Wait a moment, then try again.');
          if (response.status >= 500)
            throw new Error('IGDB is temporarily unavailable. Try again later.');
          throw new Error(
            'IGDB could not complete this lookup. Try a shorter title or a different game match.',
          );
        }
        const data = await this.json(response, 'IGDB');
        if (!Array.isArray(data))
          throw new Error('IGDB returned an unexpected response. Try again later.');
        return data;
      }
      throw new Error('IGDB could not complete this request. Please try again.');
    });
    this.queue = operation.catch(() => undefined);
    return operation;
  }

  async search({ query, system } = {}) {
    const title = clean(query, 160).replace(/[\x00-\x1f]/g, ' ');
    if (title.length < 2) throw new Error('Enter at least two characters to find a game.');
    // json quoting protects the apicalypse query language from user-input injection
    const platforms = platformsBySystem.get(system) || [];
    const constraint = platforms.length
      ? `where platforms = (${platforms.join(',')});`
      : '';
    const games = await this.query(
      `search ${JSON.stringify(title)}; fields name,first_release_date,cover.image_id,platforms.name; ${constraint} limit 16;`,
    );
    return games
      .filter((game) => Number.isSafeInteger(game.id) && game.id > 0)
      .map((game) =>
        compact({
          id: game.id,
          title: clean(game.name, 300) || 'Untitled game',
          year: yearOf(game.first_release_date),
          cover: igdbImage(game.cover),
          platforms: (game.platforms ?? [])
            .map((platform) => clean(platform.name, 100))
            .filter(Boolean),
        }),
      );
  }

  async testConnection() {
    // validate both oauth and game api access without sending library information
    await this.query('fields id; limit 1;');
    return {
      ok: true,
      message: 'IGDB connected. Authentication and game lookup both succeeded.',
    };
  }

  async cacheImage(url, providerId) {
    if (!url || !Number.isSafeInteger(providerId) || providerId < 1) return undefined;
    try {
      const parsed = new URL(url);
      if (
        parsed.protocol !== 'https:' ||
        !IMAGE_HOSTS.has(parsed.hostname) ||
        parsed.port ||
        parsed.username ||
        parsed.password
      )
        return undefined;
      const dir = path.join(this.mediaRoot, String(providerId));
      const ext =
        /\.(jpe?g|png|webp|gif)$/i.exec(parsed.pathname)?.[0]?.toLowerCase() ?? '.jpg';
      const file = path.join(
        dir,
        `${createHash('sha256').update(parsed.href).digest('hex').slice(0, 32)}${ext}`,
      );
      try {
        const existing = await readFile(file);
        if (existing.length > 0 && existing.length <= MAX_IMAGE_BYTES) return file;
      } catch {
        /* not yet cached */
      }
      const response = await this.request(parsed.href, {}, 'Artwork');
      if (
        !response.ok ||
        !/^image\/(jpeg|png|webp|gif)(?:;|$)/i.test(
          response.headers.get('content-type') ?? '',
        )
      )
        return undefined;
      if (Number(response.headers.get('content-length')) > MAX_IMAGE_BYTES)
        return undefined;
      const reader = response.body?.getReader();
      if (!reader) return undefined;
      const chunks = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > MAX_IMAGE_BYTES) {
          await reader.cancel();
          return undefined;
        }
        chunks.push(Buffer.from(value));
      }
      const bytes = Buffer.concat(chunks);
      const valid =
        (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) ||
        bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ||
        bytes.subarray(0, 6).toString() === 'GIF89a' ||
        bytes.subarray(0, 6).toString() === 'GIF87a' ||
        (bytes.subarray(0, 4).toString() === 'RIFF' &&
          bytes.subarray(8, 12).toString() === 'WEBP');
      if (!valid) return undefined;
      await mkdir(dir, { recursive: true });
      // publish each downloaded image only after its contents are complete
      const temporary = `${file}.${randomUUID()}.part`;
      await writeFile(temporary, bytes);
      await rename(temporary, file);
      return file;
    } catch {
      // keep the game details available when an image download fails
      return undefined;
    }
  }

  async steamGridArtwork(title, providerId) {
    const credentials = await this.getCredentials();
    const key = clean(credentials?.steamGridKey, 500);
    if (!key) return {};
    try {
      const headers = { Authorization: `Bearer ${key}`, Accept: 'application/json' };
      const searchResponse = await this.request(
        `https://www.steamgriddb.com/api/v2/search/autocomplete/${encodeURIComponent(title)}`,
        { headers },
        'SteamGridDB',
      );
      if (!searchResponse.ok) return {};
      const found = await this.json(searchResponse, 'SteamGridDB');
      const matches = (found.data ?? []).filter(
        (game) =>
          normalize(game.name) === normalize(title) && Number.isSafeInteger(game.id),
      );
      // do not silently choose between editions with the same title
      if (matches.length !== 1) return {};
      const assets = {};
      for (const [type, field] of [
        ['heroes', 'hero'],
        ['grids', 'cover'],
      ]) {
        const response = await this.request(
          `https://www.steamgriddb.com/api/v2/${type}/game/${matches[0].id}?types=static${type === 'grids' ? '&dimensions=600x900' : ''}`,
          { headers },
          'SteamGridDB',
        );
        if (!response.ok) continue;
        const data = await this.json(response, 'SteamGridDB');
        const item = (data.data ?? []).find(
          (image) => image.nsfw !== true && image.humor !== true && safeURL(image.url),
        );
        if (item) assets[field] = await this.cacheImage(item.url, providerId);
      }
      return compact(assets);
    } catch {
      return {};
    }
  }

  async enrich({ providerId, system } = {}) {
    if (!Number.isSafeInteger(providerId) || providerId < 1)
      throw new Error('Choose a valid game match before downloading metadata.');
    const fields =
      'name,summary,first_release_date,involved_companies.developer,involved_companies.company.name,genres.name,game_modes.name,multiplayer_modes.platform,multiplayer_modes.offlinemax,multiplayer_modes.offlinecoopmax,rating,rating_count,aggregated_rating,aggregated_rating_count,cover.image_id,artworks.image_id,screenshots.image_id,url,websites.url,videos.name,videos.video_id';
    const [game] = await this.query(`fields ${fields}; where id = ${providerId}; limit 1;`);
    if (!game || game.id !== providerId)
      throw new Error(
        'This game match is no longer available on IGDB. Search for another match.',
      );
    const cover = await this.cacheImage(igdbImage(game.cover), providerId);
    const screenshotURLs = (game.screenshots ?? [])
      .slice(0, 5)
      .map((shot) => igdbImage(shot, '1080p'))
      .filter(Boolean);
    const screenshots = [];
    for (const url of screenshotURLs) {
      const file = await this.cacheImage(url, providerId);
      if (file) screenshots.push(file);
    }
    const hero =
      (await this.cacheImage(igdbImage(game.artworks?.[0], '1080p'), providerId)) ??
      screenshots[0];
    const extras =
      !cover || !hero ? await this.steamGridArtwork(game.name, providerId) : {};
    const links = [];
    const igdbURL = safeURL(game.url);
    if (igdbURL) links.push({ title: 'Game information · IGDB', url: igdbURL });
    for (const website of (game.websites ?? []).slice(0, 12)) {
      const url = safeURL(website.url);
      if (url && !links.some((link) => link.url === url))
        links.push({ title: new URL(url).hostname.replace(/^www\./, ''), url });
    }
    const video = (game.videos ?? []).find((item) =>
      /^[a-zA-Z0-9_-]{11}$/.test(item.video_id ?? ''),
    );
    if (video)
      links.push({
        title: `${clean(video.name, 80) || 'Trailer'} · YouTube (online)`,
        url: `https://www.youtube.com/watch?v=${video.video_id}`,
      });
    const critic =
      Number.isFinite(game.aggregated_rating) && Number(game.aggregated_rating_count) > 0;
    const community = Number.isFinite(game.rating) && Number(game.rating_count) > 0;
    const platforms = platformsBySystem.get(system) || [];
    const modes = (game.multiplayer_modes ?? []).filter(
      (mode) => !platforms.length || platforms.includes(mode.platform),
    );
    const max = Math.max(
      0,
      ...modes.flatMap((mode) => [
        Number(mode.offlinemax) || 0,
        Number(mode.offlinecoopmax) || 0,
      ]),
    );
    const single = (game.game_modes ?? []).some((mode) => mode.name === 'Single player');
    return compact({
      providerId,
      title: clean(game.name, 300) || undefined,
      description: clean(game.summary) || undefined,
      year: yearOf(game.first_release_date),
      developer:
        (game.involved_companies ?? [])
          .filter((company) => company.developer)
          .map((company) => clean(company.company?.name, 200))
          .filter(Boolean)
          .join(', ') || undefined,
      genre:
        (game.genres ?? [])
          .map((genre) => clean(genre.name, 100))
          .filter(Boolean)
          .join(' · ') || undefined,
      players:
        max > 1 ? `1–${max} local players` : single || max === 1 ? '1 player' : undefined,
      rating:
        critic || community
          ? Math.round(
              Math.min(100, Math.max(0, critic ? game.aggregated_rating : game.rating)),
            )
          : undefined,
      ratingSource: critic
        ? `IGDB critic average · ${game.aggregated_rating_count} reviews`
        : community
          ? `IGDB community · ${game.rating_count} ratings`
          : undefined,
      cover: cover ?? extras.cover,
      hero: hero ?? extras.hero,
      screenshots: screenshots.length ? screenshots : undefined,
      links: links.length ? links : undefined,
    });
  }
}
