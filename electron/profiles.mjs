// keep personal play history and favorites alongside shared library records

import { randomUUID } from 'node:crypto';
import { LibraryStore } from './store.mjs';

// the initial household profile reads the original library records, so upgrading
// preserves everyone's existing favorites and play history without a migration
export class PlayerLibrary extends LibraryStore {
  constructor(root) {
    super(root);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS players (
        id TEXT PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE UNIQUE
      );
      INSERT OR IGNORE INTO players VALUES ('household','Household');
      CREATE TABLE IF NOT EXISTS player_games (
        player TEXT REFERENCES players(id), game TEXT REFERENCES games(id) ON DELETE CASCADE,
        favorite INTEGER NOT NULL DEFAULT 0, seconds INTEGER NOT NULL DEFAULT 0, played TEXT,
        PRIMARY KEY (player,game)
      );
    `);
    const row = this.db
      .prepare("SELECT value FROM settings WHERE key='activePlayer'")
      .get();
    this.player = row ? JSON.parse(row.value) : 'household';
  }

  profiles() {
    return {
      active: this.player,
      players: this.db.prepare('SELECT id,name FROM players ORDER BY rowid').all(),
    };
  }

  selectPlayer(id) {
    if (!this.db.prepare('SELECT id FROM players WHERE id=?').get(id))
      throw new Error('Choose an existing player.');
    this.db
      .prepare("INSERT OR REPLACE INTO settings(key,value) VALUES ('activePlayer',?)")
      .run(JSON.stringify(id));
    this.player = id;
    return this.profiles();
  }

  addPlayer(name) {
    const clean = typeof name === 'string' ? name.trim() : '';
    if (!clean || clean.length > 40)
      throw new Error('Enter a player name between 1 and 40 characters.');
    if (this.db.prepare('SELECT id FROM players WHERE name=?').get(clean))
      throw new Error('That player already exists.');
    const id = randomUUID();
    this.db.prepare('INSERT INTO players VALUES (?,?)').run(id, clean);
    return this.selectPlayer(id);
  }

  // overlay the active player’s activity on the shared game details
  getGame(id) {
    const game = super.getGame(id);
    if (this.player === 'household') return game;
    const activity = this.db
      .prepare('SELECT * FROM player_games WHERE player=? AND game=?')
      .get(this.player, id);
    return {
      ...game,
      favorite: !!activity?.favorite,
      playtime: activity?.seconds ?? 0,
      lastPlayed: activity?.played ?? undefined,
    };
  }

  updateGame({ id, patch }) {
    if (this.player === 'household' || !Object.hasOwn(patch, 'favorite'))
      return super.updateGame({ id, patch });
    const { favorite, ...shared } = patch;
    if (typeof favorite !== 'boolean') throw new Error('Favorite must be true or false.');
    return this.transaction(() => {
      super.updateGame({ id, patch: shared });
      this.db
        .prepare(
          `INSERT INTO player_games(player,game,favorite) VALUES (?,?,?)
        ON CONFLICT(player,game) DO UPDATE SET favorite=excluded.favorite`,
        )
        .run(this.player, id, Number(favorite));
      return this.getGame(id);
    });
  }

  recordSession(id, seconds) {
    if (this.player === 'household') return super.recordSession(id, seconds);
    this.db
      .prepare(
        `INSERT INTO player_games(player,game,seconds,played) VALUES (?,?,?,?)
      ON CONFLICT(player,game) DO UPDATE SET seconds=player_games.seconds+excluded.seconds,played=excluded.played`,
      )
      .run(this.player, id, Math.max(0, Math.floor(seconds)), new Date().toISOString());
  }
}
