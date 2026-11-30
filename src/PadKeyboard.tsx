// edit a text field from the controller without changing its value until confirmed

import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CornerDownLeft,
  Delete,
  Keyboard,
  LockKeyhole,
  Space,
  X,
} from 'lucide-react';
import './PadKeyboard.css';

type Field = HTMLInputElement | HTMLTextAreaElement;
const LETTER_ROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
const SYMBOL_ROWS = ['!@#$%^&*()', '-_=+[]{}|\\', ';:\'",.<>/?', '`~'];
const symbolName: Record<string, string> = {
  ' ': 'Space',
  '\\': 'Backslash',
  '/': 'Forward slash',
  '.': 'Period',
  ',': 'Comma',
  ':': 'Colon',
  ';': 'Semicolon',
  "'": 'Single quote',
  '"': 'Double quote',
  '`': 'Backtick',
  '~': 'Tilde',
  '!': 'Exclamation mark',
  '@': 'At sign',
  '#': 'Hash',
  $: 'Dollar sign',
  '%': 'Percent',
  '^': 'Caret',
  '&': 'Ampersand',
  '*': 'Asterisk',
  '(': 'Open parenthesis',
  ')': 'Close parenthesis',
  '-': 'Hyphen',
  _: 'Underscore',
  '=': 'Equals',
  '+': 'Plus',
  '[': 'Open bracket',
  ']': 'Close bracket',
  '{': 'Open brace',
  '}': 'Close brace',
  '|': 'Pipe',
  '<': 'Less than',
  '>': 'Greater than',
  '?': 'Question mark',
};

export function PadKeyboard({
  field,
  finish,
}: {
  field: Field;
  finish: (value: string | null) => void;
}) {
  const [value, setValue] = useState(field.value);
  const [range, setRange] = useState<[number, number]>([
    field.selectionStart ?? field.value.length,
    field.selectionEnd ?? field.value.length,
  ]);
  const [upper, setUpper] = useState(false);
  const [symbols, setSymbols] = useState(false);
  const [limitNotice, setLimitNotice] = useState(false);
  const first = useRef<HTMLButtonElement>(null);
  const secret = field instanceof HTMLInputElement && field.type === 'password';
  const multiline = field instanceof HTMLTextAreaElement;
  const limit = field.maxLength >= 0 ? field.maxLength : Infinity;
  const label =
    field.getAttribute('aria-label') ||
    field.labels?.[0]?.textContent?.replace(/\s+/g, ' ').trim() ||
    field.placeholder ||
    'Enter text';

  // mask both the preview and its accessible description for password fields
  const shown = secret ? '•'.repeat(value.length) : value;

  useEffect(() => {
    first.current?.focus();
  }, []);

  function insert(text: string) {
    // replace the selected text before checking the field length
    const [start, end] = range;
    if (value.length - (end - start) + text.length > limit) {
      setLimitNotice(true);
      return;
    }
    setValue(value.slice(0, start) + text + value.slice(end));
    setRange([start + text.length, start + text.length]);
    setLimitNotice(false);
  }
  function backspace() {
    const [start, end] = range;
    if (start !== end) {
      insert('');
      return;
    }

    // remove the entire unicode code point immediately before the cursor
    const previous = Array.from(value.slice(0, start)).at(-1)?.length ?? 0;
    setValue(value.slice(0, start - previous) + value.slice(end));
    setRange([start - previous, start - previous]);
    setLimitNotice(false);
  }
  function move(direction: number) {
    const [start, end] = range;
    const position =
      direction < 0
        ? start - (Array.from(value.slice(0, start)).at(-1)?.length ?? 0)
        : end + (Array.from(value.slice(end))[0]?.length ?? 0);
    const safe = Math.min(value.length, Math.max(0, position));
    setRange([safe, safe]);
  }
  function clearText() {
    setValue('');
    setRange([0, 0]);
    setLimitNotice(false);
  }

  function key(char: string, index: number) {
    const text = upper && !symbols ? char.toUpperCase() : char;
    return (
      <button
        key={`${char}-${index}`}
        type="button"
        className="pad-key"
        aria-label={`Type ${symbolName[text] || text}`}
        onClick={() => insert(text)}
      >
        {text}
      </button>
    );
  }

  return (
    <div
      className="pad-keyboard-backdrop"
      data-pad-layer
      role="dialog"
      aria-modal="true"
      aria-label={`On-screen keyboard: ${label}`}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          finish(null);
        }
      }}
    >
      <section className="pad-keyboard">
        <header className="pad-keyboard-header">
          <div>
            <p>
              <Keyboard size={16} />
              CONTROLLER KEYBOARD
            </p>
            <h2>{label}</h2>
          </div>
          <button
            type="button"
            className="pad-key pad-key-icon"
            aria-label="Cancel text entry"
            onClick={() => finish(null)}
          >
            <X size={22} />
          </button>
        </header>
        <div
          className={`pad-preview ${secret ? 'pad-secret' : ''}`}
          aria-label={secret ? `Password, ${value.length} characters` : `Text: ${value}`}
        >
          {secret && (
            <LockKeyhole
              className="pad-secret-icon"
              size={17}
            />
          )}
          <span>
            {shown.slice(0, range[0])}
            <span
              className="pad-caret"
              aria-hidden="true"
            >
              |
            </span>
            <mark>{shown.slice(range[0], range[1])}</mark>
            {shown.slice(range[1])}
          </span>
          {!value && (
            <span
              className="pad-placeholder"
              aria-hidden="true"
            >
              {secret ? 'Password stays hidden' : 'Your text appears here'}
            </span>
          )}
        </div>
        <div className="pad-keyboard-meta">
          {secret && <span>Characters are hidden on this screen.</span>}
          <span>
            {value.length}
            {Number.isFinite(limit) ? ` / ${limit}` : ''} characters
          </span>
        </div>
        {limitNotice && (
          <p
            className="pad-limit"
            role="status"
          >
            This field has reached its {limit}-character limit.
          </p>
        )}
        <div
          className="pad-keys"
          aria-label="Keyboard keys"
        >
          <div className="pad-key-row">
            {Array.from('1234567890').map((char, index) => (
              <button
                key={char}
                ref={index === 0 ? first : undefined}
                type="button"
                className="pad-key"
                aria-label={`Type ${char}`}
                onClick={() => insert(char)}
              >
                {char}
              </button>
            ))}
          </div>
          {(symbols ? SYMBOL_ROWS : LETTER_ROWS).map((row, index) => (
            <div
              className="pad-key-row"
              key={`${symbols}-${index}`}
            >
              {Array.from(row).map(key)}
            </div>
          ))}
          <div className="pad-key-row pad-action-row">
            <button
              type="button"
              className={`pad-key pad-wide ${symbols ? 'pad-active' : ''}`}
              aria-pressed={symbols}
              onClick={() => setSymbols((current) => !current)}
            >
              {symbols ? 'ABC' : '#+='}
            </button>
            <button
              type="button"
              className={`pad-key pad-wide ${upper ? 'pad-active' : ''}`}
              aria-label="Toggle uppercase letters"
              aria-pressed={upper}
              onClick={() => setUpper((current) => !current)}
            >
              ⇧ {upper ? 'ABC' : 'abc'}
            </button>
            <button
              type="button"
              className="pad-key pad-space"
              aria-label="Type space"
              onClick={() => insert(' ')}
            >
              <Space size={21} />
              Space
            </button>
            <button
              type="button"
              className="pad-key pad-wide"
              aria-label="Delete previous character"
              onClick={backspace}
            >
              <Delete size={21} />
              Backspace
            </button>
          </div>
          <div className="pad-key-row pad-action-row">
            <button
              type="button"
              className="pad-key pad-wide"
              aria-label="Move text cursor left"
              onClick={() => move(-1)}
            >
              <ArrowLeft size={20} />
              Cursor
            </button>
            <button
              type="button"
              className="pad-key pad-wide"
              aria-label="Move text cursor right"
              onClick={() => move(1)}
            >
              Cursor
              <ArrowRight size={20} />
            </button>
            {multiline && (
              <button
                type="button"
                className="pad-key pad-wide"
                aria-label="Insert new line"
                onClick={() => insert('\n')}
              >
                <CornerDownLeft size={20} />
                New Line
              </button>
            )}
            <button
              type="button"
              className="pad-key pad-wide"
              aria-label="Clear all text"
              onClick={clearText}
            >
              Clear
            </button>
            <button
              type="button"
              className="pad-key pad-wide"
              onClick={() => finish(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="pad-key pad-done"
              aria-label="Done entering text"
              onClick={() => finish(value)}
            >
              <Check size={20} />
              Done
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
