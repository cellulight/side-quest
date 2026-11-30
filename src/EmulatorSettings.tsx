// configure emulator profiles and register new systems from settings

import { useState } from 'react';
import { FolderOpen, Gamepad2, Plus, Save, Trash2 } from 'lucide-react';
import type { CustomSystem, Emulator, Snapshot } from '../shared/types';
import { errorText, invoke } from './api';
import { SystemSetup } from './EmulatorStatus';
import { listSystems, type ConsoleSystem } from './systems';
import { resolveHardwareArt } from './hardwareArt';

type Draft = { id?: string; system: string; name: string; path: string; args: string };

function profileFor(system: ConsoleSystem): Draft {
  return {
    system: system.id,
    name: system.emulatorName,
    path: '',
    args: system.args.join('\n'),
  };
}

export function EmulatorSettings({
  snapshot,
  initialSystem,
  onChanged,
  onSystemAdded,
}: {
  snapshot: Snapshot;
  initialSystem?: string;
  onChanged: () => Promise<void>;
  onSystemAdded: (id: string) => void;
}) {
  const consoles = listSystems(snapshot.customSystems).filter(
    (system) => system.id !== 'pc',
  );
  const [profile, setProfile] = useState(() =>
    profileFor(consoles.find((system) => system.id === initialSystem) ?? consoles[0]),
  );
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [extensions, setExtensions] = useState('');
  const [art, setArt] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const selected = consoles.find((system) => system.id === profile.system) ?? consoles[0];
  const patch = (value: Partial<Draft>) =>
    setProfile((current) => ({ ...current, ...value }));

  function changeMode(custom: boolean) {
    setCreating(custom);
    setProfile(
      custom ? { system: '', name: '', path: '', args: '{rom}' } : profileFor(selected),
    );
    setName('');
    setExtensions('');
    setArt('');
    setError('');
    setNotice('');
  }

  function edit(emulator: Emulator) {
    setCreating(false);
    setProfile({ ...emulator, args: emulator.args.join('\n') });
    setError('');
    setNotice('');
  }

  // use the system folder for an existing console or the emulator root for a new one
  async function browse(kind: 'png' | 'emulator') {
    try {
      const chosen = await invoke<string | null>('pickFile', {
        kind,
        system: kind === 'emulator' && !creating ? profile.system : undefined,
      });
      if (chosen && kind === 'png') setArt(chosen);
      if (chosen && kind === 'emulator') patch({ path: chosen });
    } catch (cause) {
      setError(errorText(cause));
    }
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const args = profile.args
        .split('\n')
        .map((arg) => arg.trim())
        .filter(Boolean);
      if (creating) {
        const system = await invoke<CustomSystem>('registerSystem', {
          name,
          extensions: extensions
            .trim()
            .split(/[\s,;]+/)
            .filter(Boolean),
          imagePath: art,
          emulatorPath: profile.path,
          emulatorName: profile.name,
          args,
        });
        await onChanged();
        onSystemAdded(system.id);
        setCreating(false);
        setProfile(profileFor(system));
        setNotice(system.name + ' added to your arcade.');
      } else {
        const emulator = await invoke<Emulator>('saveEmulator', { ...profile, args });
        setProfile({ ...emulator, args: emulator.args.join('\n') });
        await onChanged();
        setNotice('Emulator saved.');
      }
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!profile.id || busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await invoke('removeEmulator', { id: profile.id });
      setProfile(profileFor(selected));
      await onChanged();
      setNotice('Emulator profile removed. Your files are still in place.');
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="form-stack">
      <div className="button-row">
        <button
          className="button secondary small"
          onClick={() => changeMode(false)}
        >
          <Gamepad2 size={16} />
          Add Emulator
        </button>
        <button
          className="button secondary small"
          onClick={() => changeMode(true)}
        >
          <Plus size={16} />
          Add System
        </button>
      </div>
      {!creating && (
        <>
          <SystemSetup
            system={selected.id}
            revision={snapshot.emulators}
          />
          {snapshot.emulators.length > 0 && (
            <div className="emulator-list">
              {snapshot.emulators.map((emulator) => (
                <button
                  key={emulator.id}
                  className={
                    'emulator-item' + (profile.id === emulator.id ? ' active' : '')
                  }
                  onClick={() => edit(emulator)}
                >
                  <Gamepad2 size={20} />
                  <span>
                    <strong>{emulator.name}</strong>
                    <small>
                      {consoles.find((system) => system.id === emulator.system)?.name}
                    </small>
                  </span>
                  <span className="pill">Edit</span>
                </button>
              ))}
            </div>
          )}
        </>
      )}
      <form
        onSubmit={save}
        className="form-stack settings-block"
      >
        <h3>
          {creating ? 'Add a System' : profile.id ? 'Edit Emulator' : 'Add an Emulator'}
        </h3>
        {creating ? (
          <>
            <label>
              System Name
              <input
                required
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="e.g. Sega Genesis"
              />
            </label>
            <label>
              Game File Extensions
              <input
                required
                value={extensions}
                onChange={(event) => setExtensions(event.target.value)}
                placeholder="e.g. gen, md, bin"
              />
            </label>
            <label>
              Console Artwork
              <div className="input-with-button">
                <input
                  value={art}
                  readOnly
                  placeholder="Use matching artwork or the arcade joystick"
                />
                <button
                  type="button"
                  aria-label="Choose console PNG"
                  onClick={() => browse('png')}
                >
                  <FolderOpen size={18} />
                </button>
              </div>
            </label>
            {art ? (
              <button
                className="button text small"
                type="button"
                onClick={() => setArt('')}
              >
                Use Automatic Artwork
              </button>
            ) : (
              <img
                width="100"
                height="60"
                style={{ objectFit: 'contain' }}
                src={resolveHardwareArt(name, name)}
                alt="Automatic console artwork"
              />
            )}
          </>
        ) : (
          <label>
            System
            <select
              value={profile.system}
              onChange={(event) =>
                setProfile(
                  profileFor(consoles.find((system) => system.id === event.target.value)!),
                )
              }
            >
              {consoles.map((system) => (
                <option
                  value={system.id}
                  key={system.id}
                >
                  {system.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          Display Name
          <input
            value={profile.name}
            onChange={(event) => patch({ name: event.target.value })}
            placeholder="Emulator name"
          />
        </label>
        <label>
          Emulator Executable
          <div className="input-with-button">
            <input
              value={profile.path}
              placeholder="Select the emulator .exe"
              readOnly
            />
            <button
              type="button"
              aria-label="Browse emulator executable"
              onClick={() => browse('emulator')}
            >
              <FolderOpen size={18} />
            </button>
          </div>
        </label>
        <label>
          Launch Arguments <span className="label-hint">One argument per line</span>
          <textarea
            rows={4}
            value={profile.args}
            onChange={(event) => patch({ args: event.target.value })}
            spellCheck={false}
          />
        </label>
        <p className="hint">
          Use <code>{'{rom}'}</code> for the game file. Set up controllers, graphics, and
          any required firmware in the emulator.
        </p>
        <div className="button-row end">
          {profile.id && (
            <button
              type="button"
              className="button secondary remove-emulator"
              disabled={busy}
              onClick={remove}
            >
              <Trash2 size={16} />
              Remove Emulator
            </button>
          )}
          <button
            type="submit"
            className="button primary"
            disabled={
              busy || !profile.path || (creating && (!name.trim() || !extensions.trim()))
            }
          >
            <Save size={16} />
            {creating ? 'Save System' : 'Save Emulator'}
          </button>
        </div>
      </form>
      {error && (
        <p
          className="form-error"
          role="alert"
        >
          {error}
        </p>
      )}
      {notice && (
        <p
          className="form-success"
          role="status"
        >
          {notice}
        </p>
      )}
    </div>
  );
}
