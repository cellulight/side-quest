// connect the console carousel, library views, and dialogs to the current player

import { useArcadeAudio } from './audio';
import { PadControls } from './PadControls';
import { ConsoleOrbit } from './ConsoleOrbit';
import { SystemSetup } from './EmulatorStatus';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { version } from '../package.json';
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Compass,
  Gamepad2,
  Heart,
  LayoutGrid,
  Maximize2,
  Plus,
  Search,
  Settings2,
  Sparkles,
  WifiOff,
  X,
} from 'lucide-react';
import type { Game, Snapshot, SystemId } from '../shared/types';
import { invoke, errorText } from './api';
import { listSystems, systemInfo } from './systems';
import { useNavigation } from './navigation';
import { ImportDialog } from './ImportDialog';
import { SettingsDialog } from './SettingsDialog';
import { MetadataDialog } from './MetadataDialog';
import { GameDetail } from './GameDetail';
import { GamePreview } from './GamePreview';
import { AppFooter } from './AppFooter';

type View = 'home' | 'library' | 'favorites' | 'recent';
type Dialog =
  | { kind: 'import'; game?: Game }
  | {
      kind: 'settings';
      system?: SystemId;
      tab?: 'general' | 'emulators' | 'connections' | 'audio';
    }
  | { kind: 'metadata'; game: Game }
  | null;
const initial: Snapshot = {
  games: [],
  emulators: [],
  customSystems: [],
  settings: {
    libraryRoot: '',
    fullscreen: false,
    reducedMotion: false,
    sound: false,
    igdbConfigured: false,
    steamGridConfigured: false,
  },
};

export default function App() {
  const [snapshot, setSnapshot] = useState<Snapshot>(initial);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<View>('home');
  const [system, setSystem] = useState<SystemId | 'all'>('all');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('title');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);
  const [launching, setLaunching] = useState<string | null>(null);
  const [online, setOnline] = useState(navigator.onLine);
  const [selectedStation, setStation] = useState<SystemId>();
  const systems = useMemo(
    () => listSystems(snapshot.customSystems),
    [snapshot.customSystems],
  );
  useArcadeAudio(snapshot.settings.libraryRoot, Boolean(launching));
  const station = selectedStation ?? systems[0].id;
  // restore a valid selection when a different library has its own custom systems
  const refresh = useCallback(async () => {
    const next = await invoke<Snapshot>('snapshot');
    setSnapshot(next);
    const available = listSystems(next.customSystems);
    setStation((current) =>
      available.some((s) => s.id === current) ? current : undefined,
    );
    setSystem((current) =>
      current === 'all' || available.some((s) => s.id === current) ? current : 'all',
    );
  }, []);
  useEffect(() => {
    if (!window.sidequest) {
      setLoading(false);
      return;
    }
    refresh()
      .catch((e) => setToast({ text: errorText(e), error: true }))
      .finally(() => setLoading(false));
    return window.sidequest.onLaunchExit((event) => {
      setLaunching(null);
      void refresh();
      setToast({
        text: event.error || 'Welcome back. Ready for another side quest?',
        error: !!event.error,
      });
    });
  }, [refresh]);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  useEffect(() => {
    document.documentElement.classList.toggle(
      'reduce-motion',
      snapshot.settings.reducedMotion,
    );
  }, [snapshot.settings.reducedMotion]);
  useEffect(() => {
    if (system !== 'all')
      document.querySelector<HTMLElement>(`[data-system="${system}"]`)?.scrollIntoView({
        block: 'nearest',
        inline: 'nearest',
        behavior: snapshot.settings.reducedMotion ? 'instant' : 'smooth',
      });
  }, [system, snapshot.settings.reducedMotion]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), toast.error ? 12000 : 5500);
    return () => clearTimeout(timer);
  }, [toast]);
  const back = useCallback(() => {
    if (dialog) setDialog(null);
    else if (selectedId) setSelectedId(null);
    else if (query) setQuery('');
    else {
      setView('home');
      setSystem('all');
    }
  }, [dialog, selectedId, query]);
  useNavigation(back);
  useEffect(() => {
    document.documentElement.dataset.theme = snapshot.settings.theme || 'dark';
  }, [snapshot.settings.theme]);
  const selected = snapshot.games.find((g) => g.id === selectedId);
  const hasDemo = snapshot.games.some((g) => g.demo);
  // filter a new list so sorting leaves the library snapshot in its original order
  const filtered = useMemo(() => {
    const search = query.toLowerCase();
    const matches = snapshot.games.filter((game) => {
      if (system !== 'all' && game.system !== system) return false;
      if (view === 'favorites' && !game.favorite) return false;
      if (view === 'recent' && !game.lastPlayed) return false;
      const searchableText = [game.title, game.genre, game.developer].join(' ');
      return searchableText.toLowerCase().includes(search);
    });
    return matches.sort((first, second) => {
      if (sort === 'time') {
        const difference = (second.playtime ?? 0) - (first.playtime ?? 0);
        return difference || first.title.localeCompare(second.title);
      }
      if (sort === 'added') return second.addedAt.localeCompare(first.addedAt);
      if (sort === 'played' || view === 'recent') {
        return (second.lastPlayed ?? '').localeCompare(first.lastPlayed ?? '');
      }
      return first.title.localeCompare(second.title);
    });
  }, [snapshot.games, system, view, query, sort]);
  const activeSystem = systemInfo(systems, system === 'all' ? station : system);
  const title =
    view === 'favorites'
      ? 'The Ones You Love.'
      : view === 'recent'
        ? 'Pick Up Where You Left Off.'
        : system !== 'all'
          ? activeSystem.name
          : view === 'library'
            ? 'A World Worth Getting Lost In.'
            : 'Your Games.';
  const favoriting = useRef(new Set<string>());
  async function perform(fn: () => Promise<unknown>, message?: string) {
    try {
      await fn();
      if (message) setToast({ text: message });
    } catch (e) {
      setToast({ text: errorText(e), error: true });
    }
  }
  async function launch(game: Game, installationId?: string) {
    setLaunching(game.id);
    try {
      await invoke('launchGame', { gameId: game.id, installationId });
      setToast({ text: `Starting ${game.title}. Have a good one.` });
    } catch (e) {
      setLaunching(null);
      setToast({ text: errorText(e), error: true });
    }
  }
  const navigate = (next: View) => {
    setView(next);
    setSystem('all');
    setQuery('');
  };
  const countFor = (id: SystemId) => snapshot.games.filter((g) => g.system === id).length;
  return (
    <div className={view === 'home' ? 'orbit-shell' : 'app-shell'}>
      {view === 'home' ? (
        <ConsoleOrbit
          systems={systems}
          onConfigure={() =>
            setDialog({ kind: 'settings', tab: 'emulators', system: station })
          }
          games={snapshot.games}
          active={station}
          reduced={snapshot.settings.reducedMotion}
          revision={snapshot.emulators}
          onChange={setStation}
          onEnter={() => {
            setSystem(station);
            setView('library');
          }}
          onAll={() => navigate('library')}
          onAdd={() => setDialog({ kind: 'import' })}
          onSettings={() => setDialog({ kind: 'settings' })}
        />
      ) : (
        <>
          <aside className="sidebar">
            <button
              className="brand"
              aria-label="Side Quest home"
              onClick={() => navigate('home')}
            >
              <img
                className="brand-symbol"
                src="./art/icon.png"
                alt=""
              />
              <span>
                SIDE
                <span>
                  QUEST<span className="brand-period">.</span>
                </span>
              </span>
            </button>
            <span className="sidebar-caption">YOUR PERSONAL ARCADE</span>
            <nav
              className="main-nav"
              aria-label="Main navigation"
            >
              {(
                [
                  { id: 'home', label: 'Discover', icon: Compass },
                  { id: 'library', label: 'All Games', icon: LayoutGrid },
                  { id: 'favorites', label: 'Favorites', icon: Heart },
                  { id: 'recent', label: 'Recents', icon: Clock3 },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  className={String(view) === item.id && system === 'all' ? 'active' : ''}
                  onClick={() => navigate(item.id)}
                >
                  <item.icon size={19} />
                  <span>{item.label}</span>
                  {item.id === 'library' && <small>{snapshot.games.length}</small>}
                </button>
              ))}
            </nav>
            <div className="nav-divider" />
            <p className="nav-label">
              YOUR SYSTEMS<span>{systems.length}</span>
            </p>
            <nav
              className="system-nav"
              aria-label="Systems"
            >
              {systems.map((s) => (
                <button
                  className={system === s.id ? 'active' : ''}
                  key={s.id}
                  data-system={s.id}
                  aria-label={s.name}
                  title={s.name}
                  onClick={() => {
                    setStation(s.id);
                    setSystem(s.id);
                    setView('library');
                    setQuery('');
                  }}
                >
                  <span
                    className="system-dot"
                    style={{ background: s.color }}
                  />
                  <span>{s.name}</span>
                  <small>{countFor(s.id)}</small>
                </button>
              ))}
            </nav>
            <div className="sidebar-bottom">
              <button
                className="settings-nav"
                onClick={() => setDialog({ kind: 'settings' })}
              >
                <Settings2 size={19} />
                Settings<span>v{version}</span>
              </button>
            </div>
          </aside>
          <main className="main-content">
            <header className="topbar">
              <div className="breadcrumb">
                YOUR ARCADE<span>/</span>
                <strong>
                  {view === 'library'
                    ? 'LIBRARY'
                    : view === 'favorites'
                      ? 'FAVORITES'
                      : 'RECENTLY PLAYED'}
                </strong>
              </div>
              <div className="topbar-actions">
                <div className="search-field global-search">
                  <Search size={17} />
                  <input
                    aria-label="Search your games"
                    placeholder="Find your next adventure"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                  {query && (
                    <button
                      aria-label="Clear Search"
                      onClick={() => setQuery('')}
                    >
                      <X size={15} />
                    </button>
                  )}
                </div>
                <button
                  className="icon-button fullscreen-button"
                  title="Toggle fullscreen"
                  aria-label="Toggle fullscreen"
                  onClick={() => perform(() => invoke('toggleFullscreen'))}
                >
                  <Maximize2 size={18} />
                </button>
                <button
                  className="button primary small"
                  onClick={() => setDialog({ kind: 'import' })}
                >
                  <Plus size={18} />
                  Add Game
                </button>
              </div>
            </header>
            <div className="page-content">
              {system !== 'all' && (
                <SystemSetup
                  system={system}
                  revision={snapshot.emulators}
                  onConfigure={() =>
                    setDialog({ kind: 'settings', tab: 'emulators', system })
                  }
                />
              )}
              {!window.sidequest && (
                <div className="preview-notice">
                  <MonitorNotice />
                  Desktop preview · Open the Side Quest app to connect your local library.
                </div>
              )}
              {!online && (
                <div className="offline-notice">
                  <WifiOff size={16} />
                  Offline and still in good company. Your local games are ready.
                </div>
              )}
              <section
                className="collection-section"
                id="collection"
              >
                <div className="section-heading">
                  <div>
                    <p className="eyebrow">
                      {query
                        ? 'THE SEARCH IS ON'
                        : view === 'favorites'
                          ? 'THE KEEPERS'
                          : view === 'recent'
                            ? 'ANOTHER CHAPTER'
                            : 'YOUR COLLECTION'}
                    </p>
                    <h2>{query ? `Results for “${query}”` : title}</h2>
                  </div>
                  <div className="collection-tools">
                    {system !== 'all' && (
                      <button
                        className="filter-chip"
                        onClick={() => setSystem('all')}
                      >
                        {activeSystem.short}
                        <X size={13} />
                      </button>
                    )}
                    <span className="game-count">{filtered.length} games</span>
                    <select
                      aria-label="Sort games"
                      value={sort}
                      onChange={(e) => setSort(e.target.value)}
                    >
                      <option value="title">Title A–Z</option>
                      <option value="added">Recently Added</option>
                      <option value="played">Last Played</option>
                      <option value="time">Time Played</option>
                    </select>
                  </div>
                </div>
                {hasDemo && (
                  <div className="showcase-banner">
                    <Sparkles size={15} />
                    <span>
                      <strong>A taste of what’s possible.</strong> Showcase games are
                      inspiration. Add your own files to start playing.
                    </span>
                    <button onClick={() => setDialog({ kind: 'import' })}>
                      Make It Yours
                      <ArrowRight size={14} />
                    </button>
                  </div>
                )}
                {loading ? (
                  <div className="loading-state">
                    <span className="loading-orbit" />
                    <p>Opening your little universe…</p>
                  </div>
                ) : filtered.length ? (
                  <div className="game-grid">
                    {/* each filtered game becomes one library card */}
                    {filtered.map((game) => (
                      <article
                        className="game-card"
                        key={game.id}
                        style={
                          {
                            '--game-accent': systemInfo(systems, game.system).color,
                          } as React.CSSProperties
                        }
                      >
                        <button
                          className="game-open"
                          onClick={() => setSelectedId(game.id)}
                          aria-label={`View ${game.title}`}
                        >
                          <div className="game-cover">
                            {game.cover ? (
                              <img
                                src={game.cover}
                                alt={`${game.title} cover`}
                                loading="lazy"
                                onError={(e) => {
                                  e.currentTarget.style.display = 'none';
                                }}
                              />
                            ) : (
                              <div className="cover-fallback">
                                <Gamepad2 size={34} />
                                <strong>{game.title}</strong>
                              </div>
                            )}
                            <GamePreview
                              src={game.trailer}
                              enabled={
                                !dialog &&
                                !selectedId &&
                                !launching &&
                                !snapshot.settings.reducedMotion
                              }
                            />
                            <div className="cover-bottom-shade" />
                            {game.demo && <span className="showcase-pill">SHOWCASE</span>}
                            {/* the circled arrow appears when the cover is hovered or focused */}
                            <span className="cover-open">
                              <ArrowRight size={23} />
                            </span>
                            <span className="platform-badge">
                              {systemInfo(systems, game.system).short}
                            </span>
                          </div>
                          <div className="game-title-row">
                            <h3>{game.title}</h3>
                          </div>
                          {game.lastPlayed ? (
                            <>
                              <p className="game-meta">
                                Last played{' '}
                                <time dateTime={game.lastPlayed}>
                                  {new Date(game.lastPlayed).toLocaleString(undefined, {
                                    dateStyle: 'medium',
                                    timeStyle: 'short',
                                  })}
                                </time>
                              </p>
                              <p className="game-meta">
                                {game.playtime < 60
                                  ? 'Under a minute played'
                                  : game.playtime < 3600
                                    ? `${Math.floor(game.playtime / 60)} min played`
                                    : `${(game.playtime / 3600).toFixed(1)} hours played`}
                              </p>
                            </>
                          ) : (
                            <p className="game-meta">Never played</p>
                          )}
                        </button>
                        <button
                          className={`card-favorite ${game.favorite ? 'is-favorite' : ''}`}
                          aria-label={`${game.favorite ? 'Unfavorite' : 'Favorite'} ${game.title}`}
                          onClick={() => {
                            // ignore repeat clicks until the first one lands, or both send the same value
                            if (favoriting.current.has(game.id)) return;
                            favoriting.current.add(game.id);
                            void perform(async () => {
                              try {
                                await invoke('updateGame', {
                                  id: game.id,
                                  patch: { favorite: !game.favorite },
                                });
                                await refresh();
                              } finally {
                                favoriting.current.delete(game.id);
                              }
                            });
                          }}
                        >
                          <Heart
                            size={16}
                            fill={game.favorite ? 'currentColor' : 'none'}
                          />
                        </button>
                      </article>
                    ))}
                  </div>
                ) : (
                  <div className="empty collection-empty">
                    <div className="empty-icon">
                      {view === 'favorites' ? (
                        <Heart size={34} />
                      ) : query ? (
                        <Search size={34} />
                      ) : (
                        <Gamepad2 size={38} />
                      )}
                    </div>
                    <h3>
                      {query
                        ? 'No Adventures by That Name.'
                        : view === 'favorites'
                          ? 'Keep Your Favorites Close.'
                          : view === 'recent'
                            ? 'Your Next Chapter Starts Here.'
                            : 'Every Collection Starts with One Game.'}
                    </h3>
                    <p>
                      {query
                        ? 'Try another title, genre, or developer.'
                        : view === 'favorites'
                          ? 'Tap the heart on any game to give it a home here.'
                          : view === 'recent'
                            ? 'Games you launch will appear here, ready for another round.'
                            : 'Bring a ROM, a disc image, or a PC recomp. We’ll make it feel at home.'}
                    </p>
                    <button
                      className="button primary"
                      onClick={() =>
                        query
                          ? setQuery('')
                          : view === 'favorites' || view === 'recent'
                            ? navigate('library')
                            : setDialog({ kind: 'import' })
                      }
                    >
                      {query
                        ? 'Clear Search'
                        : view === 'favorites' || view === 'recent'
                          ? 'Browse Your Collection'
                          : 'Add Your First Game'}
                      <ArrowRight size={17} />
                    </button>
                  </div>
                )}
              </section>
              <AppFooter />
            </div>
          </main>
        </>
      )}
      {toast && (
        <div
          className={`toast ${toast.error ? 'error' : ''}`}
          role={toast.error ? 'alert' : 'status'}
        >
          <span>{toast.text}</span>
          <button
            aria-label="Dismiss notification"
            onClick={() => setToast(null)}
          >
            <X size={17} />
          </button>
        </div>
      )}
      {/* stay mounted under dialogs so unsaved reviews and notes survive */}
      {selected && (
        <GameDetail
          key={selected.id}
          game={selected}
          system={systemInfo(systems, selected.system)}
          emulators={snapshot.emulators}
          onClose={() => setSelectedId(null)}
          onRefresh={refresh}
          onMetadata={() => setDialog({ kind: 'metadata', game: selected })}
          onAddVersion={() => setDialog({ kind: 'import', game: selected })}
          onLaunch={launch}
          launching={launching}
        />
      )}
      {dialog?.kind === 'import' && (
        <ImportDialog
          snapshot={snapshot}
          defaultSystem={system === 'all' ? station : system}
          versionOf={dialog.game}
          onClose={() => setDialog(null)}
          onImported={async (game, enrich) => {
            await refresh();
            setSelectedId(game.id);
            setDialog(enrich ? { kind: 'metadata', game } : null);
            setToast({ text: `${game.title} is in your collection.` });
          }}
        />
      )}
      {dialog?.kind === 'settings' && (
        <SettingsDialog
          snapshot={snapshot}
          onClose={() => setDialog(null)}
          onChanged={refresh}
          initialTab={dialog.tab}
          initialSystem={dialog.system ?? (system === 'all' ? station : system)}
          onSystemAdded={(id) => {
            setStation(id);
            if (view !== 'home') {
              setSystem(id);
              setView('library');
              setQuery('');
            }
          }}
        />
      )}
      {dialog?.kind === 'metadata' && (
        <MetadataDialog
          game={dialog.game}
          configured={snapshot.settings.igdbConfigured}
          onClose={() => setDialog(null)}
          onUpdated={async () => {
            await refresh();
            setDialog(null);
            setToast({ text: 'A fresh look for a great game. Metadata updated.' });
          }}
          onSettings={() => setDialog({ kind: 'settings', tab: 'connections' })}
        />
      )}
      <PadControls />
    </div>
  );
}
function MonitorNotice() {
  return <Gamepad2 size={17} />;
}
