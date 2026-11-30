// add a local game file or attach another installation to an existing game

import { useEmulator, EmulatorStatus } from './EmulatorStatus';
import { useState } from 'react';
import { ArrowRight, Check, FilePlus2, FolderOpen, Gamepad2, Sparkles } from 'lucide-react';
import type { Game, ImportInput, Snapshot, SystemId } from '../shared/types';
import { invoke, errorText } from './api';
import { Modal } from './Modal';
import { listSystems, systemInfo } from './systems';

export function ImportDialog({
  snapshot,
  onClose,
  onImported,
  versionOf,
  defaultSystem,
}: {
  snapshot: Snapshot;
  onClose: () => void;
  onImported: (game: Game, enrich: boolean) => void | Promise<void>;
  versionOf?: Game;
  defaultSystem: SystemId;
}) {
  const [form, setForm] = useState<ImportInput>({
    title: versionOf?.title ?? '',
    system: versionOf?.system ?? defaultSystem,
    kind: (versionOf?.system ?? defaultSystem) === 'pc' ? 'native' : 'rom',
    path: '',
    emulatorId: '',
    gameId: versionOf?.id,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [enrich, setEnrich] = useState(snapshot.settings.igdbConfigured);
  const systems = listSystems(snapshot.customSystems);
  const extension = /\.([^.\\/]+)$/.exec(form.path)?.[1].toLowerCase() || '';
  const copyAllowed =
    form.kind === 'rom' &&
    systemInfo(systems, form.system).copyableExtensions.includes(extension);
  const check = useEmulator(form.system);
  // include the automatically detected emulator alongside manually configured profiles
  const known = snapshot.emulators.filter((e) => e.system === form.system);
  const found = check.data?.emulator;
  const emulators =
    check.data?.status === 'ready' && found
      ? [found, ...known.filter((e) => e.id !== found.id)]
      : [];
  const patch = (value: Partial<ImportInput>) => setForm((f) => ({ ...f, ...value }));
  async function choose() {
    try {
      const path = await invoke<string | null>('pickFile', {
        kind: form.kind,
        system: form.system,
      });
      if (path) {
        const name =
          path
            .split(/[\\/]/)
            .pop()
            ?.replace(/\.[^.]+$/, '')
            .replace(/\([^)]*\)|\[[^\]]*\]/g, '')
            .replace(/[_]+/g, ' ')
            .trim() ?? '';
        patch({ path, title: form.title || name });
      }
    } catch (e) {
      setError(errorText(e));
    }
  }
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const game = await invoke<Game>('importGame', {
        ...form,
        copyIntoLibrary: copyAllowed && !!form.copyIntoLibrary,
        emulatorId: form.emulatorId || emulators[0]?.id,
      });
      await onImported(game, enrich);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={versionOf ? 'Add Another Version' : 'Make Room for a New Favorite.'}
      eyebrow="ADD TO YOUR COLLECTION"
      onClose={onClose}
    >
      <form
        onSubmit={submit}
        className="form-stack"
      >
        <div className="segmented">
          <button
            type="button"
            className={form.kind === 'rom' ? 'selected' : ''}
            onClick={() =>
              patch({
                kind: 'rom',
                system: form.system === 'pc' ? 'gba' : form.system,
                path: '',
                emulatorId: '',
              })
            }
          >
            <Gamepad2 size={18} /> Console Game
          </button>
          <button
            type="button"
            className={form.kind === 'native' ? 'selected' : ''}
            onClick={() =>
              patch({
                kind: 'native',
                system: 'pc',
                path: '',
                emulatorId: '',
                copyIntoLibrary: false,
              })
            }
          >
            <FilePlus2 size={18} /> PC / Recomp
          </button>
        </div>
        <div className="file-picker">
          <FolderOpen size={30} />
          <div>
            <strong>
              {form.path
                ? form.path.split(/[\\/]/).pop()
                : form.kind === 'rom'
                  ? 'Choose Your ROM or Disc Image'
                  : 'Choose the Game Executable'}
            </strong>
            <p>{form.path || 'Your files stay exactly where they are.'}</p>
          </div>
          <button
            type="button"
            className="button secondary small"
            onClick={choose}
          >
            Browse
          </button>
        </div>
        <label>
          Game Title
          <input
            required
            value={form.title}
            onChange={(e) => patch({ title: e.target.value })}
            placeholder="What are we playing?"
          />
        </label>
        <div className="form-row">
          <label>
            System
            <select
              aria-label="System"
              value={form.system}
              onChange={(e) =>
                patch({
                  system: e.target.value as SystemId,
                  emulatorId: '',
                  path: '',
                  copyIntoLibrary: false,
                })
              }
            >
              {systems
                .filter((s) => (form.kind === 'native' ? s.id === 'pc' : s.id !== 'pc'))
                .map((s) => (
                  <option
                    key={s.id}
                    value={s.id}
                  >
                    {s.name}
                  </option>
                ))}
            </select>
          </label>
          {form.kind === 'rom' && (
            <label>
              Launch with
              <select
                aria-label="Launch with"
                value={form.emulatorId || emulators[0]?.id || ''}
                onChange={(e) => patch({ emulatorId: e.target.value })}
              >
                {!emulators.length && <option value="">Configure an emulator first</option>}
                {emulators.map((e) => (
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
        {form.kind === 'rom' && (
          <EmulatorStatus
            system={form.system}
            check={check}
          />
        )}
        {copyAllowed && (
          <label className="check-row">
            <input
              type="checkbox"
              checked={!!form.copyIntoLibrary}
              onChange={(e) => patch({ copyIntoLibrary: e.target.checked })}
            />
            <span>
              <strong>Copy into My Library Folder</strong>
              <small>
                Keep a managed copy under Games. The original file stays untouched.
              </small>
            </span>
          </label>
        )}
        {!versionOf && (
          <label className="check-row">
            <input
              type="checkbox"
              checked={enrich}
              onChange={(e) => setEnrich(e.target.checked)}
            />
            <span>
              <strong>
                <Sparkles size={16} /> Find Artwork and Game Information
              </strong>
              <small>
                {snapshot.settings.igdbConfigured
                  ? 'Review the match before anything is added.'
                  : 'Connect IGDB in Settings to enable automatic backfill.'}
              </small>
            </span>
          </label>
        )}
        {error && (
          <p
            className="form-error"
            role="alert"
          >
            {error}
          </p>
        )}
        <div className="modal-footer">
          <span className="muted">
            <Check size={15} /> Local library. Always yours.
          </span>
          <button
            className="button primary"
            disabled={
              busy ||
              !form.path ||
              !form.title.trim() ||
              (form.kind === 'rom' && !emulators.length)
            }
          >
            {busy ? 'Adding…' : 'Add to Library'}
            <ArrowRight size={17} />
          </button>
        </div>
      </form>
    </Modal>
  );
}
