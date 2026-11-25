/**
 * CodeBoxes — a 6-digit code drawn as six boxes over ONE real input, so paste, one-time-code
 * autofill and screen readers all see a single field. `prefix` names the page's own classes
 * (`ss` = SignupSuccess.css, `su` = SignupPage.css): -otp, -otp-input, -otp-cells, -otp-cell, -otp-caret.
 */
import { useState } from 'react';

export const CODE_LENGTH = 6;

// Arabic, Persian, Hindi and full width keyboards type their own digits; the emailed code is 0-9
const DIGIT_ZEROS = [0x0660, 0x06f0, 0x0966];
const toLatinDigits = (s) => s.normalize('NFKC').replace(/[\u0660-\u0669\u06f0-\u06f9\u0966-\u096f]/g, (d) => {
  const code = d.charCodeAt(0);
  return String(code - DIGIT_ZEROS.find((zero) => code >= zero && code <= zero + 9));
});

export default function CodeBoxes({ value, onChange, invalid, inputRef, label, describedBy, shake, id, prefix }) {
  const [focused, setFocused] = useState(false);
  // Typing always happens at the end; select-all is still allowed (to retype the code)
  const keepCaretAtEnd = (e) => {
    const el = e.currentTarget;
    const end = el.value.length;
    const all = el.selectionStart === 0 && el.selectionEnd === end;
    if (!all && (el.selectionStart !== end || el.selectionEnd !== end)) el.setSelectionRange(end, end);
  };
  const active = Math.min(value.length, CODE_LENGTH - 1);
  return (
    <div className={`${prefix}-otp${invalid ? ' is-invalid' : ''}${focused ? ' is-focused' : ''}`}>
      <input
        id={id}
        ref={inputRef}
        className={`${prefix}-otp-input`}
        value={value}
        // No maxLength: the browser would cut a pasted "123 456" to "123 45" before we strip the space
        onChange={(e) => {
          let digits = toLatinDigits(e.target.value).replace(/\D/g, '');
          // Typing (or pasting) into a full code starts a new one, e.g. after "That code isn't right"
          if (value.length === CODE_LENGTH && digits.length > CODE_LENGTH) digits = digits.slice(CODE_LENGTH);
          onChange(digits.slice(0, CODE_LENGTH));
        }}
        onFocus={(e) => { setFocused(true); keepCaretAtEnd(e); }}
        onBlur={() => setFocused(false)}
        onSelect={keepCaretAtEnd}
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]*"
        dir="ltr"
        spellCheck={false}
        autoCorrect="off"
        enterKeyHint="done"
        aria-label={label}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        data-1p-ignore="true"
        data-lpignore="true"
      />
      <div key={shake} className={`${prefix}-otp-cells${shake ? ' is-shaking' : ''}`} dir="ltr" aria-hidden="true">
        {Array.from({ length: CODE_LENGTH }, (_, i) => (
          <span key={i} className={`${prefix}-otp-cell${value[i] ? ' is-filled' : ''}${focused && i === active ? ' is-active' : ''}`}>
            {value[i] || (focused && i === active ? <span className={`${prefix}-otp-caret`} /> : null)}
          </span>
        ))}
      </div>
    </div>
  );
}
