/**
 * AI-3 in the New order sheet (Figma RMbN "AI-3 and AI-4 · attachments" C1 to C3): "Fill from a WhatsApp chat or
 * screenshot". The person pastes a chat or adds a screenshot (choose, drop or paste it); Traseallo AI reads the order out
 * of it (POST /ai/order-fill) and the sheet fills its fields. Nothing is saved here: the person checks and saves.
 * Shown only when the company has Traseallo AI on (aiStatus, feature order_fill).
 */
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Image as ImageIcon, X, Loader2, CircleCheck, TriangleAlert } from 'lucide-react';
import ClaudeMark from './ClaudeMark';
import { aiStatus, aiFeatureOn, readOrderMessage, shrinkImage } from '../../lib/aiAssistant';
import './FillFromMessage.css';

const ERRORS = { limit: 'err_limit', daily_limit: 'err_daily', person_limit: 'err_person', paused: 'err_paused', busy: 'err_busy', timeout: 'err_timeout', refused: 'err_refused', off: 'off', not_configured: 'unavailable' };

/** A picked, dropped or pasted image file → { blob, url, name } (made small enough to send) */
export async function screenshotOf(file) {
  if (!file || !/^image\/(png|jpe?g|webp|gif)$/i.test(file.type)) return null;
  const blob = await shrinkImage(file);
  return { blob, url: URL.createObjectURL(blob), name: file.name || 'screenshot.jpg' };
}

export default function FillFromMessage({ onFill, outcome }) {
  const { t } = useTranslation();
  const a = (k, opts) => t(`aiFill.${k}`, opts);
  const [on, setOn] = useState(false);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [shot, setShot] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [drag, setDrag] = useState(false);
  const fileRef = useRef(null);
  const ctrl = useRef(null);

  useEffect(() => { let live = true; aiStatus().then((s) => { if (live) setOn(aiFeatureOn(s, 'order_fill')); }); return () => { live = false; }; }, []);
  useEffect(() => () => ctrl.current?.abort(), []);
  useEffect(() => () => { if (shot?.url) URL.revokeObjectURL(shot.url); }, [shot]);
  if (!on) return null;

  const addFile = async (file) => { const s = await screenshotOf(file); if (s) { setShot(s); setError(''); } else if (file) setError(a('bad_image')); };
  const onPaste = (e) => {
    const item = [...(e.clipboardData?.items || [])].find((x) => x.kind === 'file' && /^image\//.test(x.type));
    if (item) { e.preventDefault(); addFile(item.getAsFile()); }
  };
  const close = () => { ctrl.current?.abort(); setOpen(false); setText(''); setShot(null); setError(''); setBusy(false); };

  const fill = async () => {
    if (busy || (!text.trim() && !shot)) return;
    setBusy(true); setError('');
    ctrl.current = new AbortController();
    let r;
    try { r = await readOrderMessage({ text: text.trim(), image: shot?.blob || null, signal: ctrl.current.signal }); } catch { setBusy(false); return; }
    setBusy(false);
    if (!r?.success) { setError(r?.message && !ERRORS[r?.code] ? r.message : t(`aiPanel.${ERRORS[r?.code] || 'error'}`)); return; }
    onFill(r.data);
    setOpen(false); setText(''); setShot(null);
  };

  if (!open) {
    return (
      <div className="aif">
        <button type="button" className="aif-open" onClick={() => setOpen(true)}>
          <ClaudeMark size={15} />{a('open', { defaultValue: 'Fill from a WhatsApp chat or screenshot' })}
        </button>
        {outcome && <FillOutcome outcome={outcome} a={a} />}
      </div>
    );
  }
  return (
    <div className={`aif aif-card${drag ? ' is-drag' : ''}`} onPaste={onPaste}
      onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
      onDrop={(e) => { e.preventDefault(); setDrag(false); addFile(e.dataTransfer.files?.[0]); }}>
      <div className="aif-head"><ClaudeMark size={15} /><strong>{a('title', { defaultValue: 'Fill from a message' })}</strong></div>
      <textarea className="nos-input aif-text" rows={4} value={text} onChange={(e) => setText(e.target.value)} disabled={busy}
        placeholder={a('paste', { defaultValue: 'Paste the WhatsApp chat here' })} aria-label={a('paste')} maxLength={8000} />
      {shot ? (
        <div className="aif-shot">
          <img src={shot.url} alt="" />
          <span dir="ltr">{shot.name}</span>
          <button type="button" onClick={() => setShot(null)} aria-label={a('remove', { defaultValue: 'Remove the screenshot' })} disabled={busy}><X size={15} /></button>
        </div>
      ) : (
        <button type="button" className="aif-drop" onClick={() => fileRef.current?.click()} disabled={busy}>
          <ImageIcon size={16} aria-hidden="true" />{a('drop', { defaultValue: 'Or drop a screenshot here, or paste it' })}
        </button>
      )}
      <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={(e) => { addFile(e.target.files?.[0]); e.target.value = ''; }} />
      {error && <p className="aif-error" role="alert">{error}</p>}
      <div className="aif-btns">
        <button type="button" className="nos-btn primary aif-go" onClick={fill} disabled={busy || (!text.trim() && !shot)}>
          {busy ? <Loader2 size={15} className="aif-spin" aria-hidden="true" /> : null}{busy ? a('reading', { defaultValue: 'Reading the message' }) : a('fill', { defaultValue: 'Fill the order' })}
        </button>
        <button type="button" className="nos-btn ghost" onClick={close}>{a('cancel', { defaultValue: 'Cancel' })}</button>
      </div>
      <p className="aif-note">{a('note', { defaultValue: 'Traseallo AI reads it to fill the form. Check every field before you save.' })}</p>
    </div>
  );
}

/** What the fill did: how many fields, what the message didn't have, anything to check */
export function FillOutcome({ outcome, a }) {
  if (!outcome) return null;
  if (outcome.not_order) return <p className="aif-line warn"><TriangleAlert size={15} aria-hidden="true" />{a('not_order', { defaultValue: 'This doesn’t look like a delivery order. Nothing was filled.' })}</p>;
  return (
    <div className="aif-lines" role="status">
      <p className="aif-line ok"><CircleCheck size={15} aria-hidden="true" />{a('filled', { count: outcome.filled, defaultValue: `Filled ${outcome.filled} fields. Check them, then save.` })}</p>
      {outcome.missing?.length > 0 && <p className="aif-line warn"><TriangleAlert size={15} aria-hidden="true" />{a('missing', { fields: outcome.missing.join(', ') })}</p>}
      {outcome.unclear?.length > 0 && <p className="aif-line warn"><TriangleAlert size={15} aria-hidden="true" />{a('unclear', { fields: outcome.unclear.join(', ') })}</p>}
      {outcome.when && <p className="aif-line warn"><TriangleAlert size={15} aria-hidden="true" />{a('when', { when: outcome.when })}</p>}
      {outcome.currency && <p className="aif-line warn"><TriangleAlert size={15} aria-hidden="true" />{a('currency', { currency: outcome.currency })}</p>}
      {outcome.several > 1 && <p className="aif-line warn"><TriangleAlert size={15} aria-hidden="true" />{a('several', { count: outcome.several })}</p>}
      {outcome.needPin && <p className="aif-line warn"><TriangleAlert size={15} aria-hidden="true" />{a('pin', { defaultValue: 'Search the address to set the pin and the zone.' })}</p>}
    </div>
  );
}
