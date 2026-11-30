// browse local folders and choose files with the controller

import './PadFiles.css';
import { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Check,
  ChevronRight,
  File,
  Folder,
  FolderOpen,
  HardDrive,
  LoaderCircle,
  RotateCcw,
  X,
} from 'lucide-react';
import { errorText } from './api';

type Entry = { name: string; path: string; directory: boolean };
type Listing = {
  path: string | null;
  parent: string | null;
  entries: Entry[];
  locations: { name: string; path: string }[];
  filterLabel: string;
  offset?: number;
  truncated: boolean;
};
type Request = {
  method: string;
  payload?: { kind?: string; system?: string; path?: string; defaultPath?: string };
};

export function PadFiles({
  request,
  finish,
}: {
  request: Request;
  finish: (path: string | null) => void;
}) {
  const directory = request.method === 'pickDirectory';
  const kind = request.payload?.kind ?? 'rom';
  const system = request.payload?.system;
  const [listing, setListing] = useState<Listing>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const dialog = useRef<HTMLDivElement>(null);
  const busyRef = useRef(false);
  const done = useRef(false);
  const generation = useRef(0);
  const lastRequest = useRef<{ path?: string; offset?: number; drives?: boolean }>({});
  const finishOnce = (value: string | null) => {
    if (done.current) return;
    done.current = true;
    finish(value);
  };

  async function browse(target: { path?: string; offset?: number; drives?: boolean } = {}) {
    if (busyRef.current || done.current) return;
    busyRef.current = true;
    const current = ++generation.current;
    lastRequest.current = target;
    setBusy(true);
    setError('');
    try {
      if (!window.sidequest) throw new Error('Open the desktop app to browse local files.');
      const next = await window.sidequest.invoke<Listing>('browseFiles', {
        ...target,
        kind,
        system,
        directory,
      });
      if (generation.current === current && !done.current) setListing(next);
    } catch (cause) {
      if (generation.current === current && !done.current) setError(errorText(cause));
    } finally {
      if (generation.current === current && !done.current) {
        busyRef.current = false;
        setBusy(false);
      }
    }
  }

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    done.current = false;
    const initialPath = request.payload?.path || request.payload?.defaultPath;
    void browse(initialPath ? { path: initialPath } : {});
    function trap(event: KeyboardEvent) {
      if (event.key !== 'Tab') return;
      const elements = Array.from(
        dialog.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [],
      ).filter((element) => element.getBoundingClientRect().height > 0);
      const current = document.activeElement;
      const first = elements[0],
        last = elements.at(-1);
      event.stopImmediatePropagation();
      if (event.shiftKey && (current === first || !dialog.current?.contains(current))) {
        event.preventDefault();
        last?.focus();
      } else if (
        !event.shiftKey &&
        (current === last || !dialog.current?.contains(current))
      ) {
        event.preventDefault();
        first?.focus();
      }
    }
    document.addEventListener('keydown', trap, true);
    return () => {
      done.current = true;
      generation.current++;
      busyRef.current = false;
      document.removeEventListener('keydown', trap, true);
      if (previous?.isConnected) previous.focus();
    };
  }, []);

  useEffect(() => {
    if (busy) return;
    const frame = requestAnimationFrame(() =>
      dialog.current
        ?.querySelector<HTMLButtonElement>(
          error ? '[data-retry]' : '[data-file-entry], [data-select-folder], [data-drives]',
        )
        ?.focus(),
    );
    return () => cancelAnimationFrame(frame);
  }, [busy, listing, error]);

  const title = directory
    ? 'Choose a Folder'
    : kind === 'native'
      ? 'Choose Your PC Game'
      : kind === 'emulator'
        ? 'Choose an Emulator'
        : kind === 'png'
          ? 'Choose Console PNG Artwork'
          : kind === 'music'
            ? 'Choose Background Music'
            : kind === 'image'
              ? 'Choose Artwork'
              : kind === 'video'
                ? 'Choose a Preview Clip'
                : 'Choose Your Game File';
  return (
    <div className="padfiles-backdrop">
      <div
        className="padfiles"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        ref={dialog}
      >
        <header className="padfiles-heading">
          <div>
            <p className="eyebrow">BROWSE YOUR PC</p>
            <h2>{title}</h2>
          </div>
          <button
            className="icon-button"
            aria-label="Cancel file selection"
            onClick={() => finishOnce(null)}
          >
            <X size={23} />
          </button>
        </header>
        <div className="padfiles-locations">
          <button
            className="button secondary small"
            data-drives
            disabled={busy}
            onClick={() => void browse({ drives: true })}
          >
            <HardDrive size={18} />
            Drives
          </button>
          {listing?.locations.map((location) => (
            <button
              key={location.path}
              className="button secondary small"
              disabled={busy}
              onClick={() => void browse({ path: location.path })}
            >
              <FolderOpen size={17} />
              {location.name}
            </button>
          ))}
        </div>
        <div className="padfiles-path">
          <button
            className="icon-button"
            aria-label="Parent folder"
            disabled={busy || !listing?.parent}
            onClick={() => listing?.parent && void browse({ path: listing.parent })}
          >
            <ArrowUp size={20} />
          </button>
          <span>
            {listing?.path ?? (listing ? 'Your drives' : 'Opening your library…')}
          </span>
        </div>
        {error && (
          <div
            className="padfiles-error"
            role="alert"
          >
            <p>{error}</p>
            <button
              className="button secondary small"
              data-retry
              onClick={() => void browse(lastRequest.current)}
              disabled={busy}
            >
              <RotateCcw size={16} />
              Try Again
            </button>
          </div>
        )}
        <div
          className="padfiles-entries"
          aria-busy={busy}
        >
          {busy ? (
            <div
              className="padfiles-empty"
              role="status"
            >
              <LoaderCircle
                size={28}
                className="padfiles-spinner"
              />
              <p>Opening folder…</p>
            </div>
          ) : listing?.entries.length ? (
            listing.entries.map((entry) => (
              <button
                className="padfiles-entry"
                data-file-entry
                key={entry.path}
                onClick={() =>
                  entry.directory
                    ? void browse({ path: entry.path })
                    : finishOnce(entry.path)
                }
              >
                <span className={`padfiles-fileicon ${entry.directory ? 'is-folder' : ''}`}>
                  {entry.directory ? <Folder size={24} /> : <File size={23} />}
                </span>
                <span>
                  <strong>{entry.name}</strong>
                  <small>
                    {entry.directory
                      ? 'Folder'
                      : entry.name.split('.').at(-1)?.toUpperCase() + ' file'}
                  </small>
                </span>
                {entry.directory ? <ChevronRight size={20} /> : <Check size={18} />}
              </button>
            ))
          ) : (
            <div className="padfiles-empty">
              <FolderOpen size={30} />
              <p>
                {directory
                  ? 'This folder has no subfolders.'
                  : 'No supported files in this folder.'}
              </p>
              <small>
                {directory
                  ? 'Choose this folder below, or browse another location.'
                  : 'Try another folder or use the parent button above.'}
              </small>
            </div>
          )}
        </div>
        {listing?.path && ((listing.offset ?? 0) > 0 || listing.truncated) && (
          <div className="button-row">
            {!!listing.offset && (
              <button
                className="button secondary"
                onClick={() =>
                  browse({
                    path: listing.path!,
                    offset: Math.max(0, (listing.offset ?? 0) - 1000),
                  })
                }
              >
                Previous Files
              </button>
            )}
            {listing.truncated && (
              <button
                className="button secondary"
                onClick={() =>
                  browse({ path: listing.path!, offset: (listing.offset ?? 0) + 1000 })
                }
              >
                More Files
              </button>
            )}
          </div>
        )}
        <footer className="padfiles-footer">
          <small title={listing?.filterLabel}>{listing?.filterLabel}</small>
          <button
            className="button secondary"
            onClick={() => finishOnce(null)}
          >
            Cancel
          </button>
          {directory && (
            <button
              className="button primary"
              data-select-folder
              disabled={busy || !listing?.path || !!error}
              onClick={() => listing?.path && finishOnce(listing.path)}
            >
              <Check size={18} />
              Use This Folder
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}
