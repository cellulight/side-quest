// edit library, display, emulator, audio, and connection preferences

import { AudioSettings } from './AudioSettings';
import { version } from '../package.json';
import { Volume2 } from 'lucide-react';
import { EmulatorSettings } from './EmulatorSettings';
import { PlayerProfiles } from './PlayerProfiles';
import { useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  FolderOpen,
  Gamepad2,
  HardDrive,
  KeyRound,
  Monitor,
  Plus,
  Save,
  ShieldCheck,
} from 'lucide-react';
import type { Snapshot, SystemId } from '../shared/types';
import { invoke, errorText, cancelled } from './api';
import { Modal } from './Modal';

import { TestConnection } from './TestConnection';

type Tab = 'general' | 'emulators' | 'audio' | 'connections';
export function SettingsDialog({
  snapshot,
  onClose,
  onChanged,
  initialTab = 'general',
  initialSystem,
  onSystemAdded,
}: {
  snapshot: Snapshot;
  onClose: () => void;
  onChanged: () => Promise<void>;
  initialTab?: Tab;
  initialSystem?: SystemId;
  onSystemAdded: (id: SystemId) => void;
}) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [credentials, setCredentials] = useState({
    igdbClientId: '',
    igdbClientSecret: '',
    steamGridKey: '',
  });
  async function action(fn: () => Promise<unknown>, success = 'Saved.') {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await fn();
      if (result === cancelled) return;
      await onChanged();
      // an action can return its own message, like the backup's saved path
      setNotice(typeof result === 'string' ? result : success);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  async function chooseRoot() {
    const root = await invoke<string | null>('pickDirectory');
    if (!root) return cancelled;
    await invoke('saveSettings', { libraryRoot: root });
  }
  return (
    <Modal
      title="Settings."
      eyebrow={`Side Quest · v${version}`}
      onClose={onClose}
      wide
    >
      <div
        className="settings-tabs"
        role="tablist"
        aria-label="Settings sections"
      >
        {(
          [
            { id: 'general', label: 'General', icon: HardDrive },
            { id: 'emulators', label: 'Emulators', icon: Gamepad2 },
            { id: 'audio', label: 'Audio', icon: Volume2 },
            { id: 'connections', label: 'Connections', icon: KeyRound },
          ] as const
        ).map((t) => (
          <button
            role="tab"
            aria-selected={tab === t.id}
            className={tab === t.id ? 'active' : ''}
            key={t.id}
            onClick={() => {
              setTab(t.id);
              setError('');
              setNotice('');
            }}
          >
            <t.icon size={17} />
            {t.label}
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
      {notice && (
        <p
          className="form-success"
          role="status"
        >
          <CheckCircle2 size={16} />
          {notice}
        </p>
      )}
      {tab === 'general' && (
        <div className="form-stack">
          <PlayerProfiles
            key={snapshot.settings.libraryRoot}
            onChanged={onChanged}
          />
          <div className="settings-block">
            <div className="section-label">
              <HardDrive size={19} />
              <h3>Game Directory.</h3>
            </div>
            <p className="muted">
              Artwork, your database, and backups live here. Game files can stay in their
              original folders.
            </p>
            <div className="path-box">
              {snapshot.settings.libraryRoot || 'Choose a library folder'}
            </div>
            <div className="button-row">
              <button
                className="button secondary small"
                disabled={busy}
                onClick={() =>
                  action(
                    () => invoke('openFolder', { kind: 'library' }),
                    'Library folder opened.',
                  )
                }
              >
                <FolderOpen size={16} />
                Open Folder
              </button>
              <button
                className="button secondary small"
                disabled={busy}
                onClick={() =>
                  action(chooseRoot, 'Library opened. Your existing files were not moved.')
                }
              >
                Open Another Library
              </button>
              <button
                className="button secondary small"
                disabled={busy}
                onClick={() =>
                  action(async () => {
                    const result = await invoke<{ path: string }>('backup');
                    return `Backup saved: ${result.path}`;
                  }, 'Library backup created.')
                }
              >
                Back Up Database
              </button>
            </div>
            <p className="hint">
              Opening another library switches folders; it does not move files. Database
              backups exclude artwork, games, and saves. Copy the complete library folder
              for a full backup.
            </p>
          </div>
          <div className="settings-block">
            <div className="section-label">
              <Monitor size={19} />
              <h3>Graphics.</h3>
            </div>
            <div className="screen-options">
              <button
                className="screen-setting"
                type="button"
                role="switch"
                aria-label="Light theme"
                aria-checked={snapshot.settings.theme === 'light'}
                onClick={() =>
                  !busy &&
                  action(() =>
                    invoke('saveSettings', {
                      theme: snapshot.settings.theme === 'light' ? 'dark' : 'light',
                    }),
                  )
                }
              >
                <span>
                  <strong>Theme</strong>
                  <small>{snapshot.settings.theme === 'light' ? 'Light' : 'Dark'}</small>
                </span>
                <i />
              </button>
              {(
                [
                  {
                    key: 'fullscreen',
                    name: 'Default Fullscreen',
                    hint: 'Launch Side Quest in fullscreen.',
                  },
                  {
                    key: 'reducedMotion',
                    name: 'Reduce Motion',
                    hint: 'Keep the console orbit still between selections.',
                  },
                ] as const
              ).map((option) => (
                <button
                  className="screen-setting"
                  type="button"
                  role="switch"
                  key={option.key}
                  aria-label={option.name}
                  aria-checked={snapshot.settings[option.key]}
                  onClick={() =>
                    !busy &&
                    action(() =>
                      invoke('saveSettings', {
                        [option.key]: !snapshot.settings[option.key],
                      }),
                    )
                  }
                >
                  <span>
                    <strong>{option.name}</strong>
                    <small>{option.hint}</small>
                  </span>
                  <i />
                </button>
              ))}
            </div>
          </div>
          <div className="settings-block">
            <h3>Take a Look Around.</h3>
            <p className="muted">
              Showcase games demonstrate the library design. They contain no ROMs and cannot
              be launched.
            </p>
            <div className="button-row">
              <button
                className="button secondary small"
                disabled={busy}
                onClick={() =>
                  action(
                    () => invoke('demo'),
                    'Showcase added. Your own games are unchanged.',
                  )
                }
              >
                <Plus size={16} />
                Load Showcase
              </button>
              <button
                className="button text small"
                disabled={busy}
                onClick={() => action(() => invoke('clearDemo'), 'Showcase removed.')}
              >
                Hide Showcase Games
              </button>
            </div>
          </div>
        </div>
      )}
      {tab === 'emulators' && (
        <EmulatorSettings
          snapshot={snapshot}
          initialSystem={initialSystem}
          onChanged={onChanged}
          onSystemAdded={onSystemAdded}
        />
      )}
      {tab === 'audio' && <AudioSettings />}
      {tab === 'connections' && (
        <form
          className="form-stack"
          onSubmit={(e) => {
            e.preventDefault();
            void action(async () => {
              await invoke('saveCredentials', credentials);
              setCredentials({ igdbClientId: '', igdbClientSecret: '', steamGridKey: '' });
            }, 'Credentials saved securely on this PC.');
          }}
        >
          <div className="settings-block">
            <div className="connection-title">
              <div>
                <h3>IGDB</h3>
                <p className="muted">Descriptions, covers, screenshots, and ratings.</p>
              </div>
              <span
                className={`status-chip ${snapshot.settings.igdbConfigured ? 'connected' : ''}`}
              >
                {snapshot.settings.igdbConfigured ? 'Credentials saved' : 'Not configured'}
              </span>
            </div>
            <p className="hint">
              Create an application in the Twitch Developer Console. Use a Confidential
              client and http://localhost:3000 as the redirect URL. Paste its client ID and
              secret below.
            </p>
            <button
              type="button"
              className="button text small"
              onClick={() =>
                action(
                  () =>
                    invoke('openExternal', { url: 'https://dev.twitch.tv/console/apps' }),
                  'Developer console opened.',
                )
              }
            >
              <ExternalLink size={15} />
              Open Twitch Developer Console
            </button>
            <div className="form-row">
              <label>
                Client ID
                <input
                  autoComplete="off"
                  value={credentials.igdbClientId}
                  onChange={(e) =>
                    setCredentials((c) => ({ ...c, igdbClientId: e.target.value }))
                  }
                  placeholder={
                    snapshot.settings.igdbConfigured
                      ? 'Saved — leave blank to keep'
                      : 'Your client ID'
                  }
                />
              </label>
              <label>
                Client Secret
                <input
                  type="password"
                  autoComplete="new-password"
                  value={credentials.igdbClientSecret}
                  onChange={(e) =>
                    setCredentials((c) => ({ ...c, igdbClientSecret: e.target.value }))
                  }
                  placeholder={
                    snapshot.settings.igdbConfigured
                      ? 'Saved — leave blank to keep'
                      : 'Your client secret'
                  }
                />
              </label>
            </div>
          </div>
          <div className="settings-block">
            <div className="connection-title">
              <div>
                <h3>SteamGridDB</h3>
                <p className="muted">Alternative cover art and cinematic backgrounds.</p>
              </div>
              <span
                className={`status-chip ${snapshot.settings.steamGridConfigured ? 'connected' : ''}`}
              >
                {snapshot.settings.steamGridConfigured ? 'Credentials saved' : 'Optional'}
              </span>
            </div>
            <label>
              API Key
              <input
                type="password"
                autoComplete="new-password"
                value={credentials.steamGridKey}
                onChange={(e) =>
                  setCredentials((c) => ({ ...c, steamGridKey: e.target.value }))
                }
                placeholder={
                  snapshot.settings.steamGridConfigured
                    ? 'Saved — leave blank to keep'
                    : 'Your SteamGridDB API Key'
                }
              />
            </label>
            <button
              type="button"
              className="button text small"
              onClick={() =>
                action(
                  () =>
                    invoke('openExternal', {
                      url: 'https://www.steamgriddb.com/profile/preferences/api',
                    }),
                  'SteamGridDB opened.',
                )
              }
            >
              <ExternalLink size={15} />
              Get Your API Key
            </button>
          </div>
          <TestConnection
            credentials={credentials}
            disabled={busy}
            onSaved={onChanged}
          />
          <div className="modal-footer">
            <span className="muted">
              <ShieldCheck size={17} />
              Stored on this PC. Never in your library export.
            </span>
            <button
              className="button primary"
              disabled={busy || !Object.values(credentials).some(Boolean)}
            >
              <Save size={16} />
              Save Connections
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
