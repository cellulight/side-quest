// switch the active household player or create a new profile

import { useEffect, useState } from 'react';
import { invoke, errorText } from './api';
import { Plus } from 'lucide-react';
type Players = { active: string; players: { id: string; name: string }[] };

export function PlayerProfiles({ onChanged }: { onChanged: () => Promise<void> }) {
  const [data, setData] = useState<Players>();
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    invoke<Players>('profiles')
      .then(setData)
      .catch((e) => setError(errorText(e)));
  }, []);
  async function change(method: string, payload: object) {
    setBusy(true);
    setError('');
    try {
      setData(await invoke<Players>(method, payload));
      setName('');

      // reload favorites and play history for the newly active player
      await onChanged();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="settings-block form-stack">
      <h3>Players</h3>
      <p className="muted">
        Each player has their own favorites and play history. Game files, emulator saves,
        and household reviews are shared.
      </p>
      <label>
        Active Player
        <select
          value={data?.active ?? ''}
          disabled={!data || busy}
          onChange={(e) => change('selectPlayer', { id: e.target.value })}
        >
          {data?.players.map((p) => (
            <option
              key={p.id}
              value={p.id}
            >
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <form
        className="button-row"
        onSubmit={(e) => {
          e.preventDefault();
          void change('addPlayer', { name });
        }}
      >
        <input
          aria-label="New Player Name"
          placeholder="New Player Name"
          maxLength={40}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button
          className="button secondary small"
          disabled={busy || !name.trim()}
        >
          <Plus size={16} />
          Add Player
        </button>
      </form>
      {error && (
        <p
          role="alert"
          className="form-error"
        >
          {error}
        </p>
      )}
    </section>
  );
}
