// check for the selected emulator and show where its files belong

import { useEffect, useState } from 'react';
import type { Emulator, SystemId } from '../shared/types';
import { invoke, errorText } from './api';

interface Detection {
  status: 'ready' | 'missing' | 'native';
  folder: string;
  games: string;
  name?: string;
  expected?: string;
  emulator?: Emulator;
}
export function useEmulator(system: SystemId, revision?: Emulator[]) {
  const [result, setResult] = useState<{
    system: SystemId;
    data?: Detection;
    error?: string;
  }>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    // ignore a late check after the player has rotated to another system
    let current = true;
    invoke<Detection>('detectEmulator', { system })
      .then((data) => {
        if (current) setResult({ system, data });
      })
      .catch((e) => {
        if (current) setResult({ system, error: errorText(e) });
      });
    return () => {
      current = false;
    };
  }, [system, attempt, revision]);
  return {
    ...(result?.system === system ? result : {}),
    retry: () => setAttempt((n) => n + 1),
  };
}

export function EmulatorStatus({
  system,
  check,
  onConfigure,
}: {
  system: SystemId;
  onConfigure?: () => void;
  check: ReturnType<typeof useEmulator>;
}) {
  const [error, setError] = useState('');
  const { data } = check;
  async function open() {
    try {
      await invoke('openSystemFolder', {
        system,
        kind: data?.status === 'native' ? 'games' : 'emulators',
      });
      setError('');
    } catch (e) {
      setError(errorText(e));
    }
  }
  return (
    <div
      className="emulator-status"
      aria-live="polite"
    >
      <span>
        {data?.status === 'ready'
          ? data.emulator?.name + ' ready'
          : data?.status === 'native'
            ? 'Launches directly from a Windows executable'
            : data
              ? 'Extract ' + data.name + ' into this folder, then refresh.'
              : check.error || 'Checking emulator folder…'}
      </span>
      {data?.status === 'missing' && (
        <>
          <code>{data.folder}</code>
          <div>
            <button
              type="button"
              onClick={open}
            >
              Open Emulator Folder
            </button>
            <button
              type="button"
              onClick={check.retry}
            >
              Refresh
            </button>
            {onConfigure && (
              <button
                type="button"
                onClick={onConfigure}
              >
                Choose an Emulator
              </button>
            )}
          </div>
        </>
      )}
      {error && <span role="alert">{error}</span>}
    </div>
  );
}

export function SystemSetup({
  system,
  revision,
  onConfigure,
}: {
  system: SystemId;
  revision?: Emulator[];
  onConfigure?: () => void;
}) {
  const check = useEmulator(system, revision);
  return (
    <EmulatorStatus
      system={system}
      check={check}
      onConfigure={onConfigure}
    />
  );
}
