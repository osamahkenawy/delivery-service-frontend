/**
 * SetupPanel: the "Finish setting up" card that floats on the inline end of the live map.
 *
 * The same six steps as the dashboard checklist (SETUP_STEPS, counts from /dashboard/setup-status),
 * minus "Add a merchant" for Merchant companies. Each step links to the page that does it.
 *
 *   status null        loading: skeleton rows (or a plain "Setup" pill)
 *   collapsed          a pill "Setup 2/6" with a progress ring; clicking it expands the card
 *   phones (<768px)    always the pill; tapping it opens the card as a sheet over the map
 *                      (closed with X, Esc or a tap outside) without changing `collapsed`
 */
import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Check, NavArrowRight, NavArrowUp, Xmark } from 'iconoir-react';
import { SETUP_STEPS } from '../onboarding/SetupChecklist';
import './lv-top.css';

const PHONE_QUERY = '(max-width: 767px)';

function usePhone() {
  const [phone, setPhone] = useState(() => {
    try { return typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia(PHONE_QUERY).matches; } catch { return false; }
  });
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mq = window.matchMedia(PHONE_QUERY);
    const sync = () => setPhone(mq.matches);
    sync();
    if (mq.addEventListener) mq.addEventListener('change', sync);
    else mq.addListener(sync);
    return () => {
      if (mq.removeEventListener) mq.removeEventListener('change', sync);
      else mq.removeListener(sync);
    };
  }, []);
  return phone;
}

/** The order step comes back to the map after saving (the order form reads back=map) */
const stepHref = (to) => (
  typeof to === 'string' && to.startsWith('/orders?') && /(^|[?&])new=1(&|$)/.test(to.slice(to.indexOf('?'))) && !/[?&]back=/.test(to)
    ? `${to}&back=map`
    : to
);

/** Links do not react to Space by default; list rows here should */
const onLinkKeyDown = (e) => {
  if (e.key === ' ' || e.key === 'Spacebar') {
    e.preventDefault();
    e.currentTarget.click();
  }
};

function ProgressRing({ done, total, size = 28 }) {
  const stroke = 3;
  const r = (size - stroke * 2) / 2 + 1;
  const c = 2 * Math.PI * r;
  const frac = total > 0 ? Math.min(1, Math.max(0, done / total)) : 0;
  const mid = size / 2;
  return (
    <svg
      className={`lv-setup-ring${total > 0 && done >= total ? ' is-complete' : ''}`}
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      aria-hidden="true"
      focusable="false"
    >
      <circle className="lv-setup-ring-track" cx={mid} cy={mid} r={r} fill="none" strokeWidth={stroke} />
      <circle
        className="lv-setup-ring-fill"
        cx={mid}
        cy={mid}
        r={r}
        fill="none"
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - frac)}
        transform={`rotate(-90 ${mid} ${mid})`}
      />
    </svg>
  );
}

export default function SetupPanel({
  status,
  businessType = null,
  onChangeBusinessType,
  collapsed = false,
  onCollapse,
  onHide,
}) {
  const { t } = useTranslation();
  const phone = usePhone();
  const [sheetOpen, setSheetOpen] = useState(false);
  const cardRef = useRef(null);
  const pillRef = useRef(null);
  const headBtnRef = useRef(null);
  const focusNext = useRef(null);
  const uid = useId();
  const titleId = `${uid}-title`;

  // Leaving the phone layout closes the sheet, so the desktop card follows `collapsed` again
  useEffect(() => { if (!phone) setSheetOpen(false); }, [phone]);

  // Move focus between the pill and the card when the user switches between them
  useEffect(() => {
    const target = focusNext.current;
    if (!target) return;
    focusNext.current = null;
    if (target === 'pill') pillRef.current?.focus();
    else headBtnRef.current?.focus();
  });

  // A tap outside the phone sheet closes it
  useEffect(() => {
    if (!sheetOpen) return undefined;
    const onDown = (e) => {
      if (cardRef.current && !cardRef.current.contains(e.target)) setSheetOpen(false);
    };
    // Capture phase: the map may stop the event before it bubbles up
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [sheetOpen]);

  const loading = !status;
  const steps = SETUP_STEPS
    .filter((s) => !(businessType === 'merchant' && s.key === 'merchant'))
    .map((s) => ({ ...s, done: !loading && (Number(status[s.countKey]) || 0) > 0 }));
  const total = steps.length;
  const done = steps.filter((s) => s.done).length;
  const nextKey = loading ? null : steps.find((s) => !s.done)?.key;
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;

  const title = t('home.setup.title', 'Finish setting up');
  const progressText = t('home.setup.progress', { done, total, defaultValue: '{{done}} of {{total}} done' });

  const showPill = phone ? !sheetOpen : collapsed;

  const expand = () => {
    focusNext.current = 'card';
    if (phone) setSheetOpen(true);
    else onCollapse?.(false);
  };
  const collapse = () => {
    focusNext.current = 'pill';
    if (phone) setSheetOpen(false);
    else onCollapse?.(true);
  };

  if (showPill) {
    const pillText = loading
      ? t('liveMap.room.setup.pill_loading', 'Setup')
      : t('liveMap.room.setup.pill', { done, total, defaultValue: 'Setup {{done}}/{{total}}' });
    // The spoken name starts with the visible word (voice control), and says "2 of 6" instead of "2/6",
    // which some screen readers read as a date
    const pillLabel = loading
      ? undefined
      : t('liveMap.room.setup.pill_label', { done, total, defaultValue: 'Setup: {{done}} of {{total}} done' });
    const pillTitle = loading ? t('liveMap.room.setup.loading', 'Loading setup steps') : pillLabel;
    return (
      <button
        ref={pillRef}
        type="button"
        className="lv-setup-pill"
        data-tour="setup"
        aria-expanded="false"
        aria-label={pillLabel}
        title={pillTitle}
        onClick={expand}
      >
        <ProgressRing done={done} total={loading ? 0 : total} />
        <span className="lv-setup-pill-text">{pillText}</span>
      </button>
    );
  }

  const isSheet = phone && sheetOpen;
  const collapseLabel = isSheet ? t('liveMap.room.setup.close', 'Close') : t('liveMap.room.setup.collapse', 'Collapse');

  const onCardKeyDown = (e) => {
    if (isSheet && e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      collapse();
    }
  };

  let typeText;
  if (businessType === 'logistics') typeText = t('liveMap.room.setup.type_logistics', 'Logistics company');
  else if (businessType === 'merchant') typeText = t('liveMap.room.setup.type_merchant', 'Merchant');
  else typeText = t('liveMap.room.setup.type_none', 'Business type not set');
  const typeSet = businessType === 'logistics' || businessType === 'merchant';

  return (
    <section
      ref={cardRef}
      className={`lv-card lv-setup${isSheet ? ' is-sheet' : ''}${!loading && done >= total ? ' is-complete' : ''}`}
      data-tour="setup"
      aria-labelledby={titleId}
      aria-busy={loading || undefined}
      onKeyDown={onCardKeyDown}
    >
      <div className="lv-setup-head">
        <div className="lv-setup-heading">
          <h2 id={titleId} className="lv-card-title lv-setup-title">{title}</h2>
          {loading ? (
            <p className="lv-card-sub lv-setup-sub">
              <span className="lv-skel lv-setup-skel-sub" aria-hidden="true" />
              <span className="sr-only">{t('liveMap.room.setup.loading', 'Loading setup steps')}</span>
            </p>
          ) : (
            <p className="lv-card-sub lv-setup-sub">{progressText}</p>
          )}
        </div>
        <button
          ref={headBtnRef}
          type="button"
          className="lv-iconbtn lv-setup-collapse"
          aria-label={collapseLabel}
          title={collapseLabel}
          aria-expanded="true"
          onClick={collapse}
        >
          {isSheet
            ? <Xmark width={20} height={20} aria-hidden="true" />
            : <NavArrowUp width={20} height={20} aria-hidden="true" />}
        </button>
      </div>

      <div
        className="lv-setup-bar"
        role="progressbar"
        aria-labelledby={titleId}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={loading ? undefined : done}
        aria-valuetext={loading ? undefined : progressText}
      >
        <span className="lv-setup-fill" style={{ width: `${loading ? 0 : pct}%` }} />
      </div>

      {loading ? (
        <ul className="lv-card-body lv-setup-steps" aria-hidden="true">
          {[0, 1, 2, 3, 4].map((i) => (
            <li key={i} className="lv-setup-step lv-setup-step--skel">
              <span className="lv-setup-mark lv-setup-mark--skel" />
              <span className="lv-setup-text">
                <span className="lv-skel lv-setup-skel-title" />
                <span className="lv-skel lv-setup-skel-desc" />
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <ol className="lv-card-body lv-setup-steps">
          {steps.map((s, i) => {
            const stepTitle = t(s.titleKey, s.titleDefault);
            const descId = `${uid}-${s.key}-desc`;
            const rowLabel = s.done
              ? t('home.setup.step_done', { step: stepTitle, defaultValue: '{{step}}: done' })
              : t('home.setup.step_todo', { step: stepTitle, defaultValue: '{{step}}: to do' });
            return (
              <li key={s.key} className="lv-setup-item">
                <Link
                  to={stepHref(s.to)}
                  className={`lv-setup-step${s.done ? ' is-done' : ''}${s.key === nextKey ? ' is-next' : ''}`}
                  aria-label={rowLabel}
                  aria-describedby={descId}
                  onKeyDown={onLinkKeyDown}
                >
                  <span className="lv-setup-mark" aria-hidden="true">
                    {s.done ? <Check width={15} height={15} strokeWidth={2.5} /> : i + 1}
                  </span>
                  <span className="lv-setup-text">
                    <span className="lv-setup-step-title">{stepTitle}</span>
                    <span id={descId} className="lv-setup-step-desc">{t(s.descKey, s.descDefault)}</span>
                  </span>
                  {!s.done && <NavArrowRight className="lv-setup-go" width={16} height={16} aria-hidden="true" />}
                </Link>
              </li>
            );
          })}
        </ol>
      )}

      <div className="lv-setup-foot">
        <div className="lv-setup-type">
          {typeSet && <span className="lv-setup-type-label">{t('liveMap.room.setup.business_type', 'Business type')}</span>}
          <span className="lv-setup-type-row">
            <span className={`lv-setup-type-value${typeSet ? '' : ' is-unset'}`}>{typeText}</span>
            {onChangeBusinessType ? (
              <button
                type="button"
                className="lv-btn lv-btn--link lv-btn--sm lv-setup-link"
                onClick={onChangeBusinessType}
                aria-label={typeSet
                  ? t('liveMap.room.setup.change_label', 'Change business type')
                  : t('liveMap.room.setup.choose_label', 'Choose business type')}
              >
                {typeSet ? t('liveMap.room.setup.change', 'Change') : t('liveMap.room.setup.choose', 'Choose')}
              </button>
            ) : null}
          </span>
        </div>
        {onHide ? (
          <button
            type="button"
            className="lv-btn lv-btn--link lv-btn--sm lv-setup-hide"
            onClick={onHide}
            aria-label={t('liveMap.room.setup.hide_label', 'Hide setup steps')}
            title={t('liveMap.room.setup.hide_label', 'Hide setup steps')}
          >
            {t('liveMap.room.setup.hide', 'Hide')}
          </button>
        ) : null}
      </div>
    </section>
  );
}
