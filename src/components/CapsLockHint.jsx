/**
 * Caps Lock warning for password inputs.
 *
 *   const pwCaps = useCapsLock();
 *   <input type="password" {...pwCaps.inputProps} aria-describedby={pwCaps.on ? 'pw-caps' : undefined} />
 *   <CapsLockHint active={pwCaps.on} id="pw-caps" />
 *
 * The state is read from keyboard / mouse events on the input (getModifierState), so it
 * appears as soon as the user types or clicks into the field and clears when it loses focus.
 */
import { useState, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { WarningTriangle } from 'iconoir-react';
import './CapsLockHint.css';

export function useCapsLock() {
  const [on, setOn] = useState(false);
  const inputProps = useMemo(() => {
    const read = (e) => {
      if (typeof e.getModifierState === 'function') setOn(e.getModifierState('CapsLock'));
    };
    return { onKeyDown: read, onKeyUp: read, onMouseDown: read, onBlur: () => setOn(false) };
  }, []);
  return { on, inputProps };
}

export default function CapsLockHint({ active, id, className = '' }) {
  const { t } = useTranslation();
  if (!active) return null;
  return (
    <p id={id} className={`caps-hint${className ? ` ${className}` : ''}`} role="status">
      <WarningTriangle width={13} height={13} aria-hidden="true" />
      {t('auth.caps_lock_on', 'Caps Lock is on')}
    </p>
  );
}
