/**
 * RateDriver — the customer rates the driver from the tracking page once the order is Delivered (release 1.9a, D50;
 * docs/drivers-1.9a-2026-11/SPEC.md). 1 to 5 stars, quick tags (what went well, or what went wrong), an optional
 * comment, then thanks. One rating per order, within 14 days: the server says which (`order.rating`).
 * POST /api/tracking/:token/rate (public, the tracking token is the only key). Styles: .tp-rate in TrackingPublic.css.
 */
import { useState } from 'react';
import { Star, Check, TriangleAlert } from 'lucide-react';

const GOOD = ['on_time', 'friendly', 'careful'];
const BAD = ['late', 'rude', 'damaged', 'no_call'];
const TAG_EN = {
  on_time: 'On time', friendly: 'Friendly', careful: 'Careful with my parcel',
  late: 'Late', rude: 'Rude', damaged: 'Parcel damaged', no_call: 'Did not call me',
};
const WORD_EN = { 1: 'Very bad', 2: 'Bad', 3: 'Okay', 4: 'Good', 5: 'Excellent' };

function Stars({ value, size = 18 }) {
  return (
    <span className="tp-rate-stars-ro" aria-hidden="true">
      {[1, 2, 3, 4, 5].map(i => (
        <Star key={i} size={size} className={i <= value ? 'on' : ''} fill={i <= value ? 'currentColor' : 'none'} />
      ))}
    </span>
  );
}

export default function RateDriver({ token, apiBase, rating, driverFirst, companyName, T, onRated, onStale }) {
  const [stars, setStars] = useState(0);
  const [hover, setHover] = useState(0);
  const [tags, setTags] = useState([]);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [thanks, setThanks] = useState(false);

  if (!rating || (!rating.can_rate && !rating.rated)) return null;
  const tagLabel = (k) => T('rate.tag.' + k, TAG_EN[k]);
  const who = driverFirst || '';

  if (rating.rated) {
    const given = rating.stars || 0;
    return (
      <section className="tp-card tp-rate tp-rate--done" aria-labelledby="tp-rate-h">
        <span className="tp-rate-badge" aria-hidden="true"><Check size={20} /></span>
        <div className="tp-rate-done-text">
          <h2 id="tp-rate-h">{thanks ? T('rate.thanks_title', 'Thanks for your rating') : (who ? T('rate.rated_title', 'You rated {{driver}}', { driver: who }) : T('rate.rated_title_plain', 'You rated this delivery'))}</h2>
          <span className="tp-rate-given">
            <Stars value={given} />
            <span className="tp-rate-sr">{T('rate.star_aria', '{{n}} of 5 stars', { n: given })}</span>
            <span className="tp-rate-word">{T('rate.word.' + given, WORD_EN[given] || '')}</span>
          </span>
          {rating.tags?.length > 0 && (
            <span className="tp-rate-tags tp-rate-tags--ro">
              {rating.tags.map(k => <span key={k} className="tp-chip">{tagLabel(k)}</span>)}
            </span>
          )}
          {rating.comment && <p className="tp-rate-comment">“{rating.comment}”</p>}
          {thanks && <p className="tp-rate-note">{T('rate.thanks_body', 'It helps {{company}} keep every delivery great.', { company: companyName })}</p>}
        </div>
      </section>
    );
  }

  const shown = hover || stars;
  const list = stars >= 4 ? GOOD : stars ? BAD : [];
  const pick = (n) => {
    setStars(n); setErr('');
    const keep = n >= 4 ? GOOD : BAD;
    setTags(ts => ts.filter(x => keep.includes(x)));
  };
  const toggle = (k) => setTags(ts => (ts.includes(k) ? ts.filter(x => x !== k) : [...ts, k]));
  const onKey = (e) => {
    const fwd = e.key === 'ArrowRight' || e.key === 'ArrowUp';
    const back = e.key === 'ArrowLeft' || e.key === 'ArrowDown';
    if (!fwd && !back) return;
    e.preventDefault();
    const rtl = e.currentTarget.closest('[dir="rtl"]');
    const step = (e.key === 'ArrowUp' || e.key === 'ArrowDown') ? (fwd ? 1 : -1) : ((fwd ? 1 : -1) * (rtl ? -1 : 1));
    const n = Math.min(5, Math.max(1, (stars || 0) + step));
    pick(n);
    e.currentTarget.querySelector(`[data-star="${n}"]`)?.focus();
  };

  const send = async () => {
    if (!stars || busy) return;
    setBusy(true); setErr('');
    try {
      const r = await fetch(`${apiBase}/tracking/${encodeURIComponent(token)}/rate`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stars, tags, comment: comment.trim() || undefined }),
      });
      const data = await r.json().catch(() => null);
      if (data?.success) {
        setThanks(true);
        onRated({ can_rate: false, rated: true, stars: data.data.stars, tags: data.data.tags || [], comment: data.data.comment || null });
      } else if (data?.code === 'ALREADY_RATED' || data?.code === 'TOO_OLD' || data?.code === 'NOT_DELIVERED') {
        onStale();
      } else if (r.status === 429) {
        setErr(T('rate.too_many', 'Too many tries. Please wait a few minutes and try again.'));
      } else {
        setErr(T('rate.error', 'We could not save your rating. Please try again.'));
      }
    } catch {
      setErr(T('rate.error', 'We could not save your rating. Please try again.'));
    } finally { setBusy(false); }
  };

  return (
    <section className="tp-card tp-rate" aria-labelledby="tp-rate-h">
      <div className="tp-rate-head">
        <h2 id="tp-rate-h">{T('rate.title', 'How was your delivery?')}</h2>
        <p>{who ? T('rate.sub', 'Rate {{driver}}. It takes a few seconds.', { driver: who }) : T('rate.sub_plain', 'Rate your driver. It takes a few seconds.')}</p>
      </div>
      <div className="tp-rate-pick">
        <div className="tp-rate-stars" role="radiogroup" aria-label={T('rate.title', 'How was your delivery?')}
          onKeyDown={onKey} onMouseLeave={() => setHover(0)}>
          {[1, 2, 3, 4, 5].map(i => (
            <button key={i} type="button" role="radio" data-star={i} aria-checked={stars === i}
              tabIndex={(stars || 1) === i ? 0 : -1}
              aria-label={T('rate.star_aria', '{{n}} of 5 stars', { n: i })}
              className={i <= shown ? 'on' : ''}
              onMouseEnter={() => setHover(i)} onFocus={() => setHover(0)} onClick={() => pick(i)}>
              <Star size={34} fill={i <= shown ? 'currentColor' : 'none'} aria-hidden="true" />
            </button>
          ))}
        </div>
        <span className="tp-rate-word" aria-live="polite">{shown ? T('rate.word.' + shown, WORD_EN[shown]) : T('rate.tap', 'Tap a star')}</span>
      </div>

      {stars > 0 && (
        <>
          <div className="tp-rate-q">
            <span className="tp-over">{stars >= 4 ? T('rate.went_well', 'What went well?') : T('rate.went_wrong', 'What went wrong?')}</span>
            <span className="tp-rate-tags">
              {list.map(k => (
                <button key={k} type="button" aria-pressed={tags.includes(k)} className={`tp-rate-tag${tags.includes(k) ? ' on' : ''}`} onClick={() => toggle(k)}>
                  {tags.includes(k) && <Check size={14} aria-hidden="true" />}{tagLabel(k)}
                </button>
              ))}
            </span>
          </div>
          <label className="tp-rate-field">
            <span className="tp-over">{T('rate.comment_label', 'Comment (optional)')}</span>
            <textarea rows={3} maxLength={500} value={comment} onChange={e => setComment(e.target.value)}
              placeholder={T('rate.comment_ph', 'Anything else we should know?')} />
            {comment.length > 400 && <span className="tp-rate-count">{comment.length} / 500</span>}
          </label>
          {err && <p className="tp-rate-err" role="alert"><TriangleAlert size={15} aria-hidden="true" /> {err}</p>}
          <button type="button" className="tp-btn tp-btn--primary tp-btn--block" onClick={send} disabled={busy}>
            {busy ? T('rate.sending', 'Sending…') : T('rate.send', 'Send rating')}
          </button>
        </>
      )}
    </section>
  );
}
