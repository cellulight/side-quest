// display a game and edit its installations, media, notes, and review

import { useEffect, useState } from 'react';
import {
  Check,
  Clock3,
  ExternalLink,
  FolderSearch,
  Heart,
  ImagePlus,
  Play,
  Plus,
  Save,
  Sparkles,
  Star,
  Trash2,
  Users,
  Video,
  X,
} from 'lucide-react';
import type { Emulator, Game, Installation } from '../shared/types';
import { invoke, errorText, cancelled } from './api';
import { Modal } from './Modal';
import { type ConsoleSystem, timePlayed } from './systems';

const hostname = (url: string) => {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
};
export function GameDetail({
  game,
  system,
  emulators,
  onClose,
  onRefresh,
  onMetadata,
  onAddVersion,
  onLaunch,
  launching,
}: {
  game: Game;
  system: ConsoleSystem;
  emulators: Emulator[];
  onClose: () => void;
  onRefresh: () => Promise<void>;
  onMetadata: () => void;
  onAddVersion: () => void;
  onLaunch: (game: Game, installationId?: string) => void;
  launching: string | null;
}) {
  const [tab, setTab] = useState('overview');
  const [notes, setNotes] = useState(game.notes ?? '');
  const [title, setTitle] = useState(game.title);
  // pick up a new title from a metadata match while this page stays open
  useEffect(() => setTitle(game.title), [game.title]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [version, setVersion] = useState(game.installations[0]?.id ?? '');
  const [review, setReview] = useState(game.review ?? '');
  const [rating, setRating] = useState(game.personalRating ?? 0);
  const [linkTitle, setLinkTitle] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  async function action(fn: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    try {
      if ((await fn()) === cancelled) return;
      await onRefresh();
      setSaved(true);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  async function pickArt(key: 'cover' | 'hero' | 'trailer') {
    const path = await invoke<string | null>('pickFile', {
      kind: key === 'trailer' ? 'video' : 'image',
    });
    if (!path) return cancelled;
    await invoke('updateGame', { id: game.id, patch: { [key]: path } });
  }
  async function repair(installation: Installation) {
    const path = await invoke<string | null>('pickFile', {
      kind: installation.kind,
      system: installation.system ?? game.system,
    });
    if (!path) return cancelled;
    await invoke('repairInstallation', { id: installation.id, gameId: game.id, path });
  }
  async function addLink(event: React.FormEvent) {
    event.preventDefault();
    await action(async () => {
      let url: URL;
      try {
        url = new URL(linkUrl.trim());
      } catch {
        throw new Error('Enter a complete HTTPS URL, such as https://example.com/guide.');
      }
      if (url.protocol !== 'https:')
        throw new Error('Use an HTTPS link for your guide, mods, or cheats.');
      await invoke('updateGame', {
        id: game.id,
        patch: {
          links: [
            ...(game.links ?? []),
            { title: linkTitle.trim() || 'Game resource', url: url.toString() },
          ],
        },
      });
      setLinkTitle('');
      setLinkUrl('');
    });
  }
  const video =
    game.trailer &&
    (/\.(mp4|webm)(\?|$)/i.test(game.trailer) || game.trailer.startsWith('sq-media:'));
  return (
    <Modal
      title={game.title}
      eyebrow={system.name.toUpperCase()}
      onClose={onClose}
      wide
    >
      <div
        className="detail-art"
        style={{ '--system-color': system.color } as React.CSSProperties}
      >
        {game.hero || game.cover ? (
          <img
            src={game.hero || game.cover}
            alt=""
          />
        ) : (
          <div className="art-pattern" />
        )}
        <div className="detail-art-shade" />
        <span className="detail-art-label">
          {game.demo ? 'SHOWCASE COLLECTION' : 'YOUR COLLECTION'}
        </span>
        <div className="detail-art-title">{game.title}</div>
        {game.year && <span className="detail-art-year">{game.year}</span>}
      </div>
      <div className="detail-actions">
        <button
          className="button primary play-button"
          data-launch-game
          disabled={game.demo || !game.installations.length || launching === game.id}
          onClick={() => onLaunch(game, version)}
        >
          <Play
            size={20}
            fill="currentColor"
          />
          {launching === game.id
            ? 'Running…'
            : game.demo
              ? 'Showcase Only'
              : game.installations.length
                ? 'Play Now'
                : 'Add a Version to Play'}
        </button>
        {game.installations.length > 1 && (
          <select
            aria-label="Choose game version"
            className="version-select"
            value={version}
            onChange={(e) => setVersion(e.target.value)}
          >
            {game.installations.map((i) => (
              <option
                key={i.id}
                value={i.id}
              >
                {i.name}
              </option>
            ))}
          </select>
        )}
        <button
          className={`icon-button favorite-button ${game.favorite ? 'is-favorite' : ''}`}
          title={game.favorite ? 'Remove from Favorites' : 'Add to Favorites'}
          aria-label={game.favorite ? 'Remove from Favorites' : 'Add to Favorites'}
          onClick={() =>
            action(() =>
              invoke('updateGame', { id: game.id, patch: { favorite: !game.favorite } }),
            )
          }
        >
          <Heart
            size={22}
            fill={game.favorite ? 'currentColor' : 'none'}
          />
        </button>
        <span className="playtime">
          <Clock3 size={15} />
          {timePlayed(game.playtime)}
        </span>
      </div>
      {game.demo && (
        <div className="demo-note">
          <Sparkles size={17} />
          <span>
            A little inspiration for your collection. Add your own game files to play.
          </span>
          <button
            className="button text small"
            onClick={onAddVersion}
          >
            Add Game
            <Plus size={15} />
          </button>
        </div>
      )}
      <div className="settings-tabs detail-tabs">
        {['overview', 'gallery', 'extras', 'manage'].map((t) => (
          <button
            key={t}
            className={tab === t ? 'active' : ''}
            onClick={() => setTab(t)}
          >
            {t[0].toUpperCase() + t.slice(1)}
          </button>
        ))}
      </div>
      {error && (
        <p
          className="form-error"
          role="alert"
        >
          {error}
        </p>
      )}
      {tab === 'overview' && (
        <>
          <div className="detail-overview">
            <div>
              <h3>The Next Adventure Awaits.</h3>
              <p className="description">
                {game.description ||
                  'Every great game has a story. Find a metadata match to add its description, artwork, and more.'}
              </p>
              <button
                className="button secondary small"
                onClick={onMetadata}
              >
                <Sparkles size={16} />
                Find Game Information
              </button>
            </div>
            <div className="facts">
              {game.rating !== undefined && (
                <div>
                  <span>
                    <Star size={14} />
                    Rating
                  </span>
                  <strong>
                    {Math.round(game.rating)}
                    <small> / 100</small>
                  </strong>
                  <small>{game.ratingSource || 'External rating'}</small>
                </div>
              )}
              <div>
                <span>Developer</span>
                <strong>{game.developer || 'Not added'}</strong>
              </div>
              <div>
                <span>Genre</span>
                <strong>{game.genre || 'Not added'}</strong>
              </div>
              <div>
                <span>
                  <Users size={14} />
                  Players
                </span>
                <strong>{game.players || 'Not added'}</strong>
              </div>
            </div>
          </div>
          <div className="settings-block household-review">
            <div className="section-label">
              <Heart size={18} />
              <h3>The Household Verdict.</h3>
            </div>
            <p className="hint">
              A private rating and review from your couch. Kept separate from external
              scores.
            </p>
            <div
              className="star-rating"
              role="group"
              aria-label="Your household rating"
            >
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  className={rating >= n ? 'rated' : ''}
                  aria-label={`Rate ${n} ${n === 1 ? 'star' : 'stars'}`}
                  aria-pressed={rating === n}
                  onClick={() => {
                    setRating(n);
                    setSaved(false);
                  }}
                >
                  <Star
                    size={25}
                    fill={rating >= n ? 'currentColor' : 'none'}
                  />
                </button>
              ))}
              <span>{rating ? `${rating} / 5` : 'Not rated'}</span>
              {rating > 0 && (
                <button
                  className="button text small"
                  onClick={() => {
                    setRating(0);
                    setSaved(false);
                  }}
                >
                  Clear
                </button>
              )}
            </div>
            <label className="review-label">
              Your Review
              <textarea
                rows={3}
                maxLength={4000}
                value={review}
                onChange={(e) => {
                  setReview(e.target.value);
                  setSaved(false);
                }}
                placeholder="Worth one more side quest? Tell your people what you think."
              />
            </label>
            <div className="button-row end">
              <button
                className="button secondary small"
                disabled={busy}
                onClick={() =>
                  action(() =>
                    invoke('updateGame', {
                      id: game.id,
                      patch: { personalRating: rating || null, review },
                    }),
                  )
                }
              >
                {saved ? <Check size={16} /> : <Save size={16} />}Save Review
              </button>
            </div>
          </div>
        </>
      )}
      {tab === 'gallery' && (
        <div className="gallery">
          {video && (
            <video
              tabIndex={0}
              aria-label="Play or pause preview"
              controls
              preload="metadata"
              src={game.trailer}
            />
          )}
          <div className="screenshot-grid">
            {game.screenshots?.map((src, i) => (
              <img
                key={src}
                src={src}
                alt={`${game.title} screenshot ${i + 1}`}
                loading="lazy"
              />
            ))}
          </div>
          {!game.screenshots?.length && !video && (
            <div className="empty compact">
              <ImagePlus size={34} />
              <h3>Picture the Possibilities.</h3>
              <p>
                Find a metadata match to fill this gallery with screenshots, or attach your
                own preview clip.
              </p>
              <div className="button-row">
                <button
                  className="button secondary"
                  onClick={onMetadata}
                >
                  Find Artwork
                </button>
                <button
                  className="button secondary"
                  disabled={busy}
                  onClick={() => action(() => pickArt('trailer'))}
                >
                  <Video size={16} />
                  Add Preview Clip
                </button>
              </div>
            </div>
          )}
        </div>
      )}
      {tab === 'extras' && (
        <div className="form-stack">
          <p className="muted">
            Keep the good stuff within reach. Links open in your browser and require
            internet.
          </p>
          {game.trailer && !video && (
            <button
              className="resource-link"
              onClick={() => action(() => invoke('openExternal', { url: game.trailer }))}
            >
              <Play size={22} />
              <span>
                <strong>Watch Trailer</strong>
                <small>Video</small>
              </span>
            </button>
          )}
          {game.links?.map((link, index) => (
            <div
              className="resource-row"
              key={`${link.url}-${index}`}
            >
              <button
                className="resource-link"
                onClick={() => action(() => invoke('openExternal', { url: link.url }))}
              >
                <ExternalLink size={21} />
                <span>
                  <strong>{link.title}</strong>
                  <small>{hostname(link.url)}</small>
                </span>
              </button>
              <button
                className="icon-button"
                disabled={busy}
                aria-label={`Remove ${link.title} link`}
                onClick={() =>
                  action(() =>
                    invoke('updateGame', {
                      id: game.id,
                      patch: { links: game.links?.filter((_, i) => i !== index) },
                    }),
                  )
                }
              >
                <X size={16} />
              </button>
            </div>
          ))}
          {!game.links?.length && !game.trailer && (
            <p className="hint">
              No links attached yet. Add a favorite guide, a mod project, or a cheat
              reference below.
            </p>
          )}
          <form
            className="settings-block"
            onSubmit={addLink}
          >
            <h3>Save a Useful Link.</h3>
            <div className="form-row">
              <label>
                Label
                <input
                  value={linkTitle}
                  required
                  maxLength={120}
                  onChange={(e) => setLinkTitle(e.target.value)}
                  placeholder="Walkthrough, mods, cheat codes…"
                />
              </label>
              <label>
                HTTPS URL
                <input
                  value={linkUrl}
                  required
                  type="url"
                  onChange={(e) => setLinkUrl(e.target.value)}
                  placeholder="https://…"
                />
              </label>
            </div>
            <div className="button-row end">
              <button
                className="button secondary small"
                disabled={busy || !linkTitle.trim() || !linkUrl.trim()}
              >
                <Plus size={16} />
                Add Link
              </button>
            </div>
          </form>
          <label>
            Your Notes
            <textarea
              rows={5}
              value={notes}
              onChange={(e) => {
                setNotes(e.target.value);
                setSaved(false);
              }}
              placeholder="A cheat code, a favorite setup, or where you left off…"
            />
          </label>
          <div className="button-row end">
            <button
              className="button secondary small"
              disabled={busy}
              onClick={() =>
                action(() => invoke('updateGame', { id: game.id, patch: { notes } }))
              }
            >
              {saved ? <Check size={16} /> : <Save size={16} />}Save Notes
            </button>
          </div>
        </div>
      )}
      {tab === 'manage' && (
        <div className="form-stack">
          <label>
            Display Title
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <div className="button-row">
            <button
              className="button secondary small"
              disabled={busy || !title.trim()}
              onClick={() =>
                action(() => invoke('updateGame', { id: game.id, patch: { title } }))
              }
            >
              <Save size={16} />
              Save Title
            </button>
            <button
              className="button secondary small"
              disabled={busy}
              onClick={() => action(() => pickArt('cover'))}
            >
              <ImagePlus size={16} />
              Choose Cover
            </button>
            <button
              className="button secondary small"
              disabled={busy}
              onClick={() => action(() => pickArt('hero'))}
            >
              <ImagePlus size={16} />
              Choose Background
            </button>
            <button
              className="button secondary small"
              disabled={busy}
              onClick={() => action(() => pickArt('trailer'))}
            >
              <Video size={16} />
              {video ? 'Replace Preview Clip' : 'Add Preview Clip'}
            </button>
          </div>
          <p className="hint">
            Local MP4 and WebM clips play silently on focused game cards, and with controls
            in the gallery.
          </p>
          <div className="settings-block">
            <div className="section-label">
              <h3>Installed Versions</h3>
              <button
                className="button text small"
                onClick={onAddVersion}
              >
                <Plus size={16} />
                Add Version
              </button>
            </div>
            {game.installations.map((i) => (
              <div
                key={i.id}
                className="installation-panel"
              >
                <div className="installation">
                  <span className="status-dot" />
                  <div>
                    <strong>{i.name}</strong>
                    <p>{i.path}</p>
                  </div>
                  <span className="pill">{i.kind === 'rom' ? 'Emulated' : 'Native'}</span>
                </div>
                <div className="installation-actions">
                  <button
                    className="button secondary small"
                    disabled={busy}
                    onClick={() => action(() => repair(i))}
                  >
                    <FolderSearch size={15} />
                    Locate File
                  </button>
                  {i.kind === 'rom' && (
                    <label>
                      Emulator
                      <select
                        aria-label={`Emulator for ${i.name}`}
                        value={i.emulatorId ?? ''}
                        onChange={(e) =>
                          action(() =>
                            invoke('repairInstallation', {
                              id: i.id,
                              gameId: game.id,
                              emulatorId: e.target.value,
                            }),
                          )
                        }
                      >
                        <option
                          value=""
                          disabled
                        >
                          Select Emulator
                        </option>
                        {emulators
                          .filter((e) => e.system === (i.system ?? game.system))
                          .map((e) => (
                            <option
                              key={e.id}
                              value={e.id}
                            >
                              {e.name}
                            </option>
                          ))}
                      </select>
                    </label>
                  )}
                </div>
              </div>
            ))}
            {!game.installations.length && (
              <p className="muted">No game files connected yet.</p>
            )}
          </div>
          <div className="danger-zone">
            {confirmRemove ? (
              <>
                <p>
                  Remove this entry from your library? Game files on disk will stay
                  untouched.
                </p>
                <div className="button-row">
                  <button
                    className="button danger small"
                    disabled={busy}
                    onClick={() =>
                      action(async () => {
                        await invoke('removeGame', { id: game.id });
                        onClose();
                      })
                    }
                  >
                    Remove
                  </button>
                  <button
                    className="button text small"
                    onClick={() => setConfirmRemove(false)}
                  >
                    <X size={15} />
                    Cancel
                  </button>
                </div>
              </>
            ) : (
              <button
                className="button text danger-text small"
                onClick={() => setConfirmRemove(true)}
              >
                <Trash2 size={15} />
                Remove from Library
              </button>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
