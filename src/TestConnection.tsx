// check whether the saved provider credentials can look up a game

import { useEffect, useState } from 'react';
import { CheckCircle2, LoaderCircle, PlugZap } from 'lucide-react';
import { errorText, invoke } from './api';

type Credentials = { igdbClientId: string; igdbClientSecret: string; steamGridKey: string };

export function TestConnection({
  credentials,
  disabled = false,
  onSaved,
}: {
  credentials: Credentials;
  disabled?: boolean;
  onSaved?: () => void | Promise<void>;
}) {
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<{ message: string; ok: boolean } | null>(null);
  useEffect(() => {
    setResult(null);
  }, [credentials.igdbClientId, credentials.igdbClientSecret, credentials.steamGridKey]);

  async function testConnection() {
    setTesting(true);
    setResult(null);
    try {
      // save pending edits first so the test uses the credentials shown in the dialog
      if (Object.values(credentials).some((value) => value.trim())) {
        await invoke('saveCredentials', credentials);
        await onSaved?.();
      }
      const response = await invoke<{ ok: boolean; message: string }>('testIGDB');
      setResult(response);
    } catch (error) {
      setResult({ ok: false, message: errorText(error) });
    } finally {
      setTesting(false);
    }
  }

  return (
    <div className="form-stack">
      <div className="button-row">
        <button
          type="button"
          className="button secondary small"
          disabled={disabled || testing}
          onClick={() => void testConnection()}
        >
          {testing ? <LoaderCircle size={16} /> : <PlugZap size={16} />}
          {testing ? 'Testing IGDB…' : 'Test IGDB Connection'}
        </button>
      </div>
      <p className="hint">
        Any entered keys are saved first. This checks authentication and a small game lookup
        without sending your library.
      </p>
      {result && (
        <p
          className={result.ok ? 'form-success' : 'form-error'}
          role={result.ok ? 'status' : 'alert'}
        >
          {result.ok && <CheckCircle2 size={16} />} {result.message}
        </p>
      )}
    </div>
  );
}
