// match a local game with a release from the metadata provider

import { useCallback, useEffect, useRef, useState } from 'react';
import { Search, Sparkles, ArrowRight } from 'lucide-react';
import type { Game, MetadataCandidate } from '../shared/types';
import { invoke, errorText } from './api';
import { Modal } from './Modal';

export function MetadataDialog({
  game,
  configured,
  onClose,
  onUpdated,
  onSettings,
}: {
  game: Game;
  configured: boolean;
  onClose: () => void;
  onUpdated: () => void;
  onSettings: () => void;
}) {
  const [query, setQuery] = useState(game.title);
  const [results, setResults] = useState<MetadataCandidate[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [searched, setSearched] = useState(false);
  const initialSearch = useRef(false);

  const searchTitle = useCallback(
    async (title: string) => {
      setBusy(true);
      setError('');
      try {
        const matches = await invoke<MetadataCandidate[]>('searchMetadata', {
          query: title,
          system: game.system,
        });
        setResults(matches);
        setSearched(true);
      } catch (cause) {
        setError(errorText(cause));
      } finally {
        setBusy(false);
      }
    },
    [game.system],
  );

  // search the imported title once before letting the user refine the query
  useEffect(() => {
    if (!configured || initialSearch.current) return;
    initialSearch.current = true;
    void searchTitle(game.title);
  }, [configured, game.title, searchTitle]);

  function search(event: React.FormEvent) {
    event.preventDefault();
    void searchTitle(query);
  }

  async function select(id: number) {
    setBusy(true);
    setError('');
    try {
      await invoke('enrichGame', { gameId: game.id, providerId: id });
      onUpdated();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title="Find the Perfect Match."
      eyebrow="ARTWORK & GAME INFORMATION"
      onClose={onClose}
    >
      {!configured ? (
        <div className="empty compact">
          <Sparkles size={38} />
          <h3>A Little Connection Goes a Long Way.</h3>
          <p>
            Connect your IGDB credentials in Settings to find descriptions, ratings, covers,
            and screenshots. Your games still launch without it.
          </p>
          <button
            className="button primary"
            onClick={onSettings}
          >
            Connect a Provider
            <ArrowRight size={17} />
          </button>
        </div>
      ) : (
        <>
          <p className="muted">
            Search for <strong>{game.title}</strong>, then choose its original release. Your
            notes and chosen artwork are preserved.
          </p>
          <form
            className="search-form"
            onSubmit={search}
          >
            <div className="search-field">
              <Search size={18} />
              <input
                aria-label="Search game metadata"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Game Title"
              />
            </div>
            <button
              className="button primary"
              disabled={busy || !query.trim()}
            >
              {busy ? 'Working…' : 'Search'}
            </button>
          </form>
          {error && (
            <p
              className="form-error"
              role="alert"
            >
              {error}
            </p>
          )}
          <div className="match-list">
            {results.map((result) => (
              <button
                key={result.id}
                className="match"
                disabled={busy}
                onClick={() => select(result.id)}
              >
                {result.cover ? (
                  <img
                    src={result.cover}
                    alt=""
                  />
                ) : (
                  <div className="match-placeholder">
                    <Sparkles />
                  </div>
                )}
                <span>
                  <strong>{result.title}</strong>
                  <small>
                    {[result.year, result.platforms?.join(' · ')]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                </span>
                <ArrowRight size={20} />
              </button>
            ))}
          </div>
          {searched && !results.length && !busy && (
            <p className="hint">
              No match yet. Try the title without subtitles or regional tags.
            </p>
          )}
        </>
      )}
    </Modal>
  );
}
