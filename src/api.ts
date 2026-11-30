// send library commands through the desktop bridge and route controller file requests

import { requestPadFile } from './PadControls';
export async function invoke<T>(method: string, payload?: unknown): Promise<T> {
  if (!window.sidequest)
    throw new Error('Open Side Quest as a desktop app to manage your library.');
  if (
    document.documentElement.dataset.input === 'pad' &&
    (method === 'pickFile' || method === 'pickDirectory')
  )
    return (await requestPadFile(method, payload)) as T;
  return window.sidequest.invoke<T>(method, payload);
}
// returned by an action when the user closed a picker, so no success message shows
export const cancelled = Symbol('cancelled');
export const errorText = (error: unknown) =>
  error instanceof Error
    ? error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
    : String(error);
