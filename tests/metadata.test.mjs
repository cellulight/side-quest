// check metadata matching and artwork caching against simulated providers

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MetadataService, igdbImage } from '../electron/metadata.mjs';

const credentials = { igdbClientId: 'client-example', igdbClientSecret: 'secret-example' };
const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
const jpeg = Buffer.from([255, 216, 255, 224, 0, 16, 1, 2, 3, 255, 217]);
const auth = () => json({ access_token: 'token-example', expires_in: 3600 });

async function setup(t, handler, getCredentials = () => credentials) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'sidequest-metadata-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const calls = [];
  const service = new MetadataService({
    mediaRoot: dir,
    getCredentials,
    fetchImpl: async (url, options) => {
      calls.push({ url, options, at: Date.now() });
      return handler(url, options, calls);
    },
  });
  return { service, calls, dir };
}

test('missing credentials produces setup instructions without network activity', async (t) => {
  const { service, calls } = await setup(
    t,
    () => {
      throw new Error('Should not call');
    },
    () => ({}),
  );
  await assert.rejects(
    service.search({ query: 'Mario', system: 'n64' }),
    /Connect IGDB in Settings/,
  );
  assert.equal(calls.length, 0);
});

test('connection test performs authentication and a minimal private lookup', async (t) => {
  const { service, calls } = await setup(t, (url) =>
    url.includes('oauth2') ? auth() : json([{ id: 1 }]),
  );
  const result = await service.testConnection();
  assert.equal(result.ok, true);
  assert.match(result.message, /Authentication and game lookup/);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].options.body, 'fields id; limit 1;');
  assert.deepEqual(Object.keys(result).sort(), ['message', 'ok']);
});

test('connection test reports game API rejection even after successful authentication', async (t) => {
  const { service } = await setup(t, (url) =>
    url.includes('oauth2') ? auth() : json({ message: 'secret-example' }, 403),
  );
  await assert.rejects(
    service.testConnection(),
    (error) =>
      /access was denied/.test(error.message) && !error.message.includes('secret-example'),
  );
});

test('search escapes query syntax, applies platform, and reuses authentication', async (t) => {
  const { service, calls } = await setup(t, (url) =>
    url.includes('oauth2')
      ? auth()
      : json([
          {
            id: 42,
            name: 'Super Mario 64',
            first_release_date: 835574400,
            cover: { image_id: 'co123' },
            platforms: [{ name: 'Nintendo 64' }],
          },
        ]),
  );
  const results = await service.search({ query: 'Mario"; where id = 1;', system: 'n64' });
  await service.search({ query: 'Mario', system: 'n64' });
  assert.equal(calls.filter((call) => call.url.includes('oauth2')).length, 1);
  assert.ok(!calls[0].url.includes('secret-example'));
  assert.match(calls[0].options.body, /client_secret=secret-example/);
  assert.match(calls[1].options.body, /search "Mario\\"; where id = 1;"/);
  assert.match(calls[1].options.body, /where platforms = \(4\)/);
  assert.deepEqual(results[0], {
    id: 42,
    title: 'Super Mario 64',
    year: 1996,
    cover: 'https://images.igdb.com/igdb/image/upload/t_cover_big/co123.jpg',
    platforms: ['Nintendo 64'],
  });
  assert.ok(
    calls[2].at - calls[1].at >= 250,
    'IGDB calls must be spaced to avoid the 4/s limit',
  );
});

test('PC recomp searches include original console titles', async (t) => {
  const { service, calls } = await setup(t, (url) =>
    url.includes('oauth2') ? auth() : json([]),
  );
  await service.search({ query: 'Zelda', system: 'pc' });
  assert.doesNotMatch(calls[1].options.body, /where platforms/);
});

test('enrichment caches local art, supplies attribution, and never fabricates scores', async (t) => {
  const game = {
    id: 42,
    name: 'Super Mario 64',
    summary: 'Explore the castle.',
    first_release_date: 835574400,
    involved_companies: [{ developer: true, company: { name: 'Nintendo' } }],
    genres: [{ name: 'Platform' }],
    cover: { image_id: 'cover42' },
    artworks: [{ image_id: 'hero42' }],
    screenshots: [{ image_id: 'screen42' }],
    url: 'https://www.igdb.com/games/super-mario-64',
    videos: [{ name: 'Gameplay', video_id: 'abcdefghijk' }],
    game_modes: [{ name: 'Single player' }],
    websites: [{ url: 'javascript:alert(1)' }, { url: 'https://example.com/guide' }],
  };
  const { service, calls, dir } = await setup(t, (url) =>
    url.includes('oauth2')
      ? auth()
      : url.includes('api.igdb')
        ? json([game])
        : new Response(jpeg, { headers: { 'content-type': 'image/jpeg' } }),
  );
  const result = await service.enrich({ providerId: 42, system: 'n64' });
  assert.equal(result.title, 'Super Mario 64');
  assert.equal(result.players, '1 player');
  assert.equal(result.developer, 'Nintendo');
  assert.equal(result.rating, undefined);
  assert.equal(result.ratingSource, undefined);
  assert.ok(result.cover.startsWith(path.join(dir, '42')));
  assert.deepEqual(await readFile(result.cover), jpeg);
  assert.equal(result.screenshots.length, 1);
  assert.equal(result.links.length, 3);
  assert.ok(result.links.some((link) => link.title.includes('(online)')));
  const downloaded = calls.filter((call) => call.url.includes('images.igdb')).length;
  await service.enrich({ providerId: 42, system: 'n64' });
  assert.equal(
    calls.filter((call) => call.url.includes('images.igdb')).length,
    downloaded,
    'existing media is reused offline from cache',
  );
});

test('critic and community ratings are labeled and bounded', async (t) => {
  let critic = true;
  const { service } = await setup(t, (url) =>
    url.includes('oauth2')
      ? auth()
      : json([
          {
            id: 1,
            name: 'Game',
            rating: 88.2,
            rating_count: 12,
            ...(critic ? { aggregated_rating: 120, aggregated_rating_count: 4 } : {}),
          },
        ]),
  );
  const first = await service.enrich({ providerId: 1 });
  assert.equal(first.rating, 100);
  assert.equal(first.ratingSource, 'IGDB critic average · 4 reviews');
  critic = false;
  const second = await service.enrich({ providerId: 1 });
  assert.equal(second.rating, 88);
  assert.equal(second.ratingSource, 'IGDB community · 12 ratings');
});

test('expired tokens renew once and errors never include provider secrets', async (t) => {
  let gameCalls = 0;
  const { service, calls } = await setup(t, (url) =>
    url.includes('oauth2')
      ? auth()
      : ++gameCalls === 1
        ? json({ message: 'token-example secret-example' }, 401)
        : json([]),
  );
  assert.deepEqual(await service.search({ query: 'Test' }), []);
  assert.equal(calls.filter((call) => call.url.includes('oauth2')).length, 2);
  const other = await setup(t, () => json({ message: 'secret-example' }, 401));
  await assert.rejects(
    other.service.search({ query: 'Test' }),
    (error) =>
      /could not authenticate/.test(error.message) &&
      !error.message.includes('secret-example'),
  );
});

test('429 is retried once with an actionable terminal error', async (t) => {
  const { service, calls } = await setup(t, (url) =>
    url.includes('oauth2') ? auth() : json({}, 429, { 'retry-after': '0.01' }),
  );
  await assert.rejects(service.search({ query: 'Test' }), /limiting requests/);
  assert.equal(calls.filter((call) => call.url.includes('api.igdb')).length, 2);
});

test('media rejects arbitrary hosts, HTML, and excessive downloads', async (t) => {
  let mode = 'html';
  const { service, calls } = await setup(t, () =>
    mode === 'html'
      ? new Response('<script>bad</script>', { headers: { 'content-type': 'text/html' } })
      : new Response(jpeg, {
          headers: {
            'content-type': 'image/jpeg',
            'content-length': String(16 * 1024 * 1024),
          },
        }),
  );
  assert.equal(await service.cacheImage('https://localhost/private', 1), undefined);
  assert.equal(await service.cacheImage('file:///C:/private.png', 1), undefined);
  assert.equal(calls.length, 0);
  assert.equal(await service.cacheImage('https://images.igdb.com/one.jpg', 1), undefined);
  mode = 'oversize';
  assert.equal(await service.cacheImage('https://images.igdb.com/two.jpg', 1), undefined);
});

test('unavailable optional art does not block text enrichment', async (t) => {
  const { service } = await setup(
    t,
    (url) => {
      if (url.includes('oauth2')) return auth();
      if (url.includes('api.igdb'))
        return json([
          {
            id: 1,
            name: 'Game',
            summary: 'A real description.',
            cover: { image_id: 'cover' },
          },
        ]);
      throw new Error('offline secret-example');
    },
    () => ({ ...credentials, steamGridKey: 'optional-key' }),
  );
  const result = await service.enrich({ providerId: 1 });
  assert.equal(result.description, 'A real description.');
  assert.equal(result.cover, undefined);
});

test('untrusted IDs and malformed image IDs never become paths or queries', async (t) => {
  const { service, calls } = await setup(t, () => json([]));
  await assert.rejects(service.enrich({ providerId: '../private' }), /valid game match/);
  await assert.rejects(service.enrich({ providerId: 0 }), /valid game match/);
  assert.equal(igdbImage({ image_id: '../secret' }), undefined);
  assert.equal(
    await service.cacheImage('https://images.igdb.com/image.jpg', '../private'),
    undefined,
  );
  assert.equal(calls.length, 0);
});

test('optional SteamGridDB fills missing art only for an unambiguous exact title', async (t) => {
  let ambiguous = false;
  const { service, calls } = await setup(
    t,
    (url, options) => {
      if (url.includes('oauth2')) return auth();
      if (url.includes('api.igdb')) return json([{ id: 42, name: 'Example Game' }]);
      if (url.includes('search/autocomplete')) {
        assert.equal(options.headers.Authorization, 'Bearer grid-key');
        return json({
          data: ambiguous
            ? [
                { id: 8, name: 'Example Game' },
                { id: 9, name: 'Example Game' },
              ]
            : [{ id: 8, name: 'Example Game' }],
        });
      }
      if (url.includes('/heroes/'))
        return json({ data: [{ url: 'https://cdn2.steamgriddb.com/hero/a.jpg' }] });
      if (url.includes('/grids/'))
        return json({ data: [{ url: 'https://cdn2.steamgriddb.com/grid/b.jpg' }] });
      return new Response(jpeg, { headers: { 'content-type': 'image/jpeg' } });
    },
    () => ({ ...credentials, steamGridKey: 'grid-key' }),
  );
  const result = await service.enrich({ providerId: 42 });
  assert.ok(path.isAbsolute(result.hero));
  assert.ok(path.isAbsolute(result.cover));
  assert.ok(calls.some((call) => call.url.includes('dimensions=600x900')));
  ambiguous = true;
  const before = calls.length;
  assert.deepEqual(await service.steamGridArtwork('Example Game', 43), {});
  assert.equal(
    calls.length,
    before + 1,
    'ambiguous results never choose artwork for an arbitrary edition',
  );
});
