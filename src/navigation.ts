// translate keyboard and controller input into focus, selection, and back actions

import { useEffect, useRef } from 'react';
import { showPadLayer } from './PadControls';

const focusable =
  'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), video[controls], [tabindex="0"]';
function scope(): HTMLElement {
  return (
    Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"]')).at(-1) ??
    document.body
  );
}
function candidates() {
  return Array.from(scope().querySelectorAll<HTMLElement>(focusable)).filter((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
  });
}
function editing() {
  const tag = document.activeElement?.tagName;
  return ['INPUT', 'TEXTAREA', 'SELECT'].includes(tag ?? '');
}
export function moveFocus(direction: string, fromGamepad = false) {
  if (editing() && !fromGamepad) return;
  const field = document.activeElement;
  // keep horizontal input on a slider and use vertical input to leave it
  if (
    fromGamepad &&
    field instanceof HTMLInputElement &&
    field.type === 'range' &&
    ['ArrowLeft', 'ArrowRight'].includes(direction)
  ) {
    const steps = Number(field.dataset.padStep) || 1;
    if (direction === 'ArrowRight') field.stepUp(steps);
    else field.stepDown(steps);
    field.dispatchEvent(new Event('input', { bubbles: true }));
    return;
  }
  if (
    document.activeElement?.hasAttribute('data-orbit-enter') &&
    !document.querySelector('[role="dialog"]') &&
    ['ArrowLeft', 'ArrowRight'].includes(direction)
  ) {
    const label = direction === 'ArrowLeft' ? 'Previous system' : 'Next system';
    document.querySelector<HTMLButtonElement>('[aria-label="' + label + '"]')?.click();
    return;
  }
  const elements = candidates().filter((el) => el.tabIndex >= 0);
  const current = document.activeElement as HTMLElement;
  if (!elements.includes(current)) {
    elements[0]?.focus();
    return;
  }
  const rect = current.getBoundingClientRect();
  const cx = rect.x + rect.width / 2,
    cy = rect.y + rect.height / 2;
  let best: HTMLElement | undefined,
    score = Infinity;
  for (const el of elements) {
    if (el === current) continue;
    const r = el.getBoundingClientRect(),
      dx = r.x + r.width / 2 - cx,
      dy = r.y + r.height / 2 - cy;
    const primary =
      direction === 'ArrowRight'
        ? dx
        : direction === 'ArrowLeft'
          ? -dx
          : direction === 'ArrowDown'
            ? dy
            : -dy;
    const secondary =
      direction === 'ArrowRight' || direction === 'ArrowLeft' ? Math.abs(dy) : Math.abs(dx);
    if (primary > 5 && primary + secondary * 3.5 < score) {
      best = el;
      score = primary + secondary * 3.5;
    }
  }
  best?.focus();
  best?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
}
export function useNavigation(back: () => void) {
  const backAction = useRef(back);
  backAction.current = back;
  useEffect(() => {
    const pointer = () => {
      document.documentElement.dataset.input = 'pointer';
    };
    const goBack = () => {
      window.dispatchEvent(new Event('sq-audio-back'));
      if (document.querySelector('[data-pad-layer],.padfiles-backdrop'))
        window.dispatchEvent(new Event('pad-cancel'));
      else backAction.current();
    };
    function activate() {
      const field = document.activeElement as HTMLElement;
      if (!scope().contains(field) || field === document.body) {
        candidates()[0]?.focus();
        return;
      }
      if (field instanceof HTMLSelectElement) {
        window.dispatchEvent(new Event('sq-audio-open'));
        showPadLayer({ kind: 'select', field });
      } else if (
        (field instanceof HTMLTextAreaElement ||
          (field instanceof HTMLInputElement &&
            ['text', 'url', 'search', 'password', 'email'].includes(field.type))) &&
        !field.readOnly
      ) {
        window.dispatchEvent(new Event('sq-audio-open'));
        showPadLayer({ kind: 'keyboard', field });
      } else if (field instanceof HTMLVideoElement) {
        if (field.paused) void field.play().catch(() => {});
        else field.pause();
      } else field.click();
    }
    function key(event: KeyboardEvent) {
      document.documentElement.dataset.input = 'keyboard';
      if (event.key === 'Escape') {
        event.preventDefault();
        goBack();
      }
      if (event.key === '/' && !editing() && scope() === document.body) {
        event.preventDefault();
        document
          .querySelector<HTMLInputElement>('[aria-label="Search your games"]')
          ?.focus();
      }
      if (event.key.startsWith('Arrow') && !editing()) {
        event.preventDefault();
        moveFocus(event.key);
      }
    }
    window.addEventListener('keydown', key);
    window.addEventListener('pointerdown', pointer, true);
    let frame = 0,
      last = 0;
    const pressed = new Set<number>();
    function poll(time: number) {
      const pad = Array.from(navigator.getGamepads?.() ?? []).find(Boolean);
      if (pad) {
        const active = new Set(
          pad.buttons.map((b, i) => (b.pressed ? i : -1)).filter((i) => i >= 0),
        );
        if (active.size || pad.axes.some((axis) => Math.abs(axis) > 0.65))
          document.documentElement.dataset.input = 'pad';
        if (active.has(0) && !pressed.has(0)) activate();
        if (active.has(1) && !pressed.has(1)) goBack();
        if ([4, 5].some((index) => active.has(index) && !pressed.has(index))) {
          const items = candidates().filter((el) => el.tabIndex >= 0);
          const at = items.indexOf(document.activeElement as HTMLElement);
          items[(at + (active.has(5) ? 1 : -1) + items.length) % items.length]?.focus();
        }
        if (time - last > 190) {
          const direction =
            active.has(12) || pad.axes[1] < -0.65
              ? 'ArrowUp'
              : active.has(13) || pad.axes[1] > 0.65
                ? 'ArrowDown'
                : active.has(14) || pad.axes[0] < -0.65
                  ? 'ArrowLeft'
                  : active.has(15) || pad.axes[0] > 0.65
                    ? 'ArrowRight'
                    : undefined;
          if (direction) {
            moveFocus(direction, true);
            last = time;
          }
        }
        pressed.clear();
        active.forEach((i) => pressed.add(i));
      } else pressed.clear();
      frame = requestAnimationFrame(poll);
    }
    frame = requestAnimationFrame(poll);
    return () => {
      window.removeEventListener('pointerdown', pointer, true);
      window.removeEventListener('keydown', key);
      cancelAnimationFrame(frame);
    };
  }, []);
}
