// open controller input overlays and return the selection to the original field

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { PadKeyboard } from './PadKeyboard';
import { PadFiles } from './PadFiles';

type FileRequest = Parameters<typeof PadFiles>[0]['request'];
type Layer =
  | { kind: 'select'; field: HTMLSelectElement }
  | { kind: 'keyboard'; field: HTMLInputElement | HTMLTextAreaElement }
  | { kind: 'files'; request: FileRequest; resolve: (path: string | null) => void };

export function requestPadFile(method: string, payload?: unknown) {
  return new Promise<string | null>((resolve) =>
    showPadLayer({
      kind: 'files',
      request: { method, payload: payload as FileRequest['payload'] },
      resolve,
    }),
  );
}
export function showPadLayer(layer: Layer) {
  window.dispatchEvent(new CustomEvent('pad-open', { detail: layer }));
}
export function PadControls() {
  const [layer, setLayer] = useState<Layer | null>(null);
  const origin = useRef<HTMLElement | null>(null);
  const current = useRef<Layer | null>(null);
  const selection = useRef<HTMLDivElement>(null);
  function finish(value: string | null) {
    const active = current.current;
    if (!active) return;
    current.current = null;
    if (active.kind === 'files') active.resolve(value);
    else if (value !== null) {
      const field = active.field;
      // the native setter lets react observe this edit through the ordinary field event
      const prototype = Object.getPrototypeOf(field);
      const setValue = Object.getOwnPropertyDescriptor(prototype, 'value')?.set;
      setValue?.call(field, value);

      const eventName = field instanceof HTMLSelectElement ? 'change' : 'input';
      field.dispatchEvent(new Event(eventName, { bubbles: true }));
    }
    setLayer(null);

    // restore focus after the overlay has left the document
    const previous = origin.current;
    requestAnimationFrame(() => {
      if (previous?.isConnected && !previous.matches(':disabled')) previous.focus();
    });
  }
  useEffect(() => {
    function open(e: Event) {
      const next = (e as CustomEvent<Layer>).detail;

      // resolve a second file request immediately while another input overlay is open
      if (current.current) {
        if (next.kind === 'files') next.resolve(null);
        return;
      }
      origin.current = document.activeElement as HTMLElement;
      current.current = next;
      setLayer(next);
    }
    const cancel = () => finish(null);
    window.addEventListener('pad-open', open);
    window.addEventListener('pad-cancel', cancel);
    return () => {
      window.removeEventListener('pad-open', open);
      window.removeEventListener('pad-cancel', cancel);
    };
  }, []);
  useLayoutEffect(() => {
    if (layer?.kind === 'select')
      selection.current
        ?.querySelector<HTMLElement>(
          '[aria-selected="true"]:not(:disabled),button:only-child',
        )
        ?.focus();
    if (layer?.kind === 'select' && !selection.current?.contains(document.activeElement))
      selection.current?.querySelector<HTMLElement>('button:not(:disabled)')?.focus();
  }, [layer]);
  if (!layer) return null;
  if (layer.kind === 'files')
    return (
      <PadFiles
        request={layer.request}
        finish={finish}
      />
    );
  if (layer.kind === 'keyboard')
    return (
      <PadKeyboard
        field={layer.field}
        finish={finish}
      />
    );
  const label =
    layer.field.getAttribute('aria-label') ||
    layer.field.labels?.[0]?.firstChild?.textContent ||
    'Choose an option';
  return (
    <div
      data-pad-layer
      className="sq-pad-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={label}
    >
      <div
        className="sq-pad-choice"
        ref={selection}
      >
        <h2>{label}</h2>
        <div
          role="listbox"
          aria-label={label}
        >
          {Array.from(layer.field.options).map((option, i) => (
            <button
              key={i}
              role="option"
              aria-selected={option.selected}
              disabled={option.disabled}
              onClick={() => finish(option.value)}
            >
              {option.text}
              {option.selected ? ' ✓' : ''}
            </button>
          ))}
        </div>
        <button onClick={() => finish(null)}>Cancel</button>
      </div>
    </div>
  );
}
