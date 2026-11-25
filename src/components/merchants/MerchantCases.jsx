/**
 * The merchant profile's Cases tab, the team's side (release 1.8f-f, Figma Merchants M9 229:1748, its left and middle columns
 * 229:2074 to 229:2171, and the frames M9b to M9g on 215:5; docs/release-1.8f-2026-11/DESIGN-f.md R25 to R28, R35 and
 * section 6; docs/release-1.8f-f-2026-11/CONTRACT.md 3.1 and 4.1 to 4.2).
 * The cases card (330 px from 1100 px: New case, the cards with their chip and line, Show more) and the thread (the header
 * with the order's cash facts, the payouts line and Hold, the closed banner, messages and internal notes with their email
 * line and Send on WhatsApp, event lines, proof photos, the order's photos with Use as proof, the money button, Not owed,
 * Close as fixed, the reply box and its footnote). Under 1100 px one view at a time: the list, then a case or New case full
 * width with All cases; a pick pushes one history entry, so Back returns to the list. ?case=<id> or ?case=new.
 * Data: GET /merchant-cases?client_id=, GET /merchant-cases/:id and the actions under it. The page never guesses from the
 * role: amounts, money buttons and holds come from the server (can, actions). Words with the company's currency or none.
 * Props: id (the merchant), name, approved (OK given), onCount(open), onChanged() (the header's health), onToast(text).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Lock, NavArrowLeft, NavArrowRight, Plus, MediaImage, Xmark, Check } from 'iconoir-react';
import api from '../../lib/api';
import { isRtlLang } from '../../lib/rtl';
import useModalA11y from '../../hooks/useModalA11y';
import { postForm, tenantToken, fetchFileUrl } from '../../lib/supportTickets';
import { TicketFiles, useFileDrop } from '../support/TicketParts';
import {
  LIMITS, ltr, iso, en, money, isMoneyKind, captionOf, caseDates, caseTitle, ageText, openFor, outcomeLine, waHref,
  pickCaseFiles, caseFilePath, newClientKey, errorText, blockedText,
} from '../../lib/merchantCases';
import { NewCaseForm, PayDialog, CloseDialog, HoldDialog, UndoDialog, CaseFilePicker } from './MerchantCaseDialogs';
import './MerchantCases.css';

const WIDE = '(min-width: 1100px)';
const PAGE = 20;
const ID = /^\d{1,10}$/;

/** matchMedia as state (the Customers tab's pattern) */
function useMedia(query) {
  const [on, setOn] = useState(() => {
    try { return typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia(query).matches; } catch { return false; }
  });
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mq = window.matchMedia(query);
    const sync = () => setOn(mq.matches);
    sync();
    if (mq.addEventListener) mq.addEventListener('change', sync); else mq.addListener(sync);
    return () => { if (mq.removeEventListener) mq.removeEventListener('change', sync); else mq.removeListener(sync); };
  }, [query]);
  return on;
}

/** A case file as a blob URL (the session token goes with it), revoked when the row goes */
function useFileUrl(path) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    if (!path) return undefined;
    let alive = true;
    let made = null;
    fetchFileUrl(path, tenantToken()).then((u) => { if (alive) { made = u; setUrl(u); } else if (u) URL.revokeObjectURL(u); });
    return () => { alive = false; if (made) URL.revokeObjectURL(made); };
  }, [path]);
  return url;
}

/** The photo viewer: the private copy full size; Esc or the button closes, focus goes back */
function Viewer({ url, name, onClose }) {
  const { t } = useTranslation();
  const ref = useModalA11y(true, onClose);
  return (
    <div className="mcs-viewer" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={name} className="mcs-viewer-box">
        <button type="button" className="mcs-viewer-x" onClick={onClose} aria-label={t('merchantCases.close', 'Close')}><Xmark width={22} height={22} aria-hidden="true" /></button>
        <img src={url} alt={name} />
      </div>
    </div>
  );
}

const PHOTO_KIND = (t, type) => (type === 'pickup_proof' ? t('merchantCases.photo_pickup', 'Pickup photo')
  : type === 'damage' ? t('merchantCases.photo_damage', 'Damage photo')
    : type && /deliver/.test(type) ? t('merchantCases.photo_delivery', 'Delivery photo') : t('merchantCases.photo', 'Photo'));

/** One proof copy (229:2139): the private copy's thumbnail, what it is and when, its caption */
function ProofRow({ caseId, file, dates }) {
  const { t } = useTranslation();
  const url = useFileUrl(/^image\//.test(file.mime || '') ? caseFilePath(caseId, file.id) : null);
  const [view, setView] = useState(false);
  const when = dates.at(file.taken_at);
  const caption = captionOf(file.caption);
  const label = PHOTO_KIND(t, file.photo_type);
  return (
    <li className="mcs-proof">
      <button type="button" className="mcs-proof-thumb" onClick={() => url && setView(true)} disabled={!url}
        aria-label={t('merchantCases.open_photo', { name: label, defaultValue: 'Open {{name}}' })}>
        {url ? <img src={url} alt="" /> : <MediaImage width={20} height={20} aria-hidden="true" />}
      </button>
      <span className="mcs-proof-text">
        <b>{label}{when ? <>{' · '}<bdi dir="ltr">{when}</bdi></> : null}</b>
        {caption && <span dir="auto">{caption}</span>}
      </span>
      {view && url && <Viewer url={url} name={label} onClose={() => setView(false)} />}
    </li>
  );
}

/** A public photo of the order (as the order panel shows it) */
const photoSrc = (u) => (/^(\/uploads\/|https?:\/\/)/i.test(String(u || '')) ? u : null);

export default function MerchantCases({ id, name = '', approved = true, onCount, onChanged, onToast }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage || i18n.language || 'en';
  const rtl = isRtlLang(lang);
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const wide = useMedia(WIDE);

  const raw = params.get('case') || '';
  const picked = ID.test(raw) ? Number(raw) : null;
  const composing = raw === 'new';

  const [list, setList] = useState(null); // CaseList
  const [listFail, setListFail] = useState(''); // '' | code
  const [loadingList, setLoadingList] = useState(true);
  const [paging, setPaging] = useState(false);
  const [detail, setDetail] = useState(null); // { id, state: 'loading' | 'ok' | 'error' | 'missing', code, data }
  const [tick, setTick] = useState(0);
  const [dialog, setDialog] = useState(null); // 'pay' | 'not_owed' | 'fixed' | 'hold' | 'undo'
  const [busy, setBusy] = useState(''); // 'reopen' | 'mail:<id>' | 'proof:<id>'
  const [photoErr, setPhotoErr] = useState({}); // photo id -> words
  const [photosOpen, setPhotosOpen] = useState(false);
  const [actErr, setActErr] = useState('');

  const seq = useRef(0);
  const dseq = useRef(0);
  const autoPicked = useRef(false);
  const focusHead = useRef(false);
  const focusCard = useRef(null);
  const headRef = useRef(null);
  const newBtnRef = useRef(null);
  const listRef = useRef(null);
  const backRef = useRef(null);
  const latest = useRef({});
  latest.current = { setParams, wide, onCount, location };

  // The cases: open first by last activity, then closed; a reload keeps as many as were shown
  const loadList = useCallback(async (limit = PAGE) => {
    const my = ++seq.current;
    setLoadingList(true);
    const r = await api.get('/merchant-cases', { params: { client_id: id, status: 'all', page: 1, limit: Math.min(50, Math.max(PAGE, limit)) } }).catch(() => null);
    if (my !== seq.current) return;
    setLoadingList(false);
    if (!r?.success) { setListFail(r?.code || 'ERROR'); return; }
    setListFail('');
    setList(r.data);
    latest.current.onCount?.(Number(r.data?.counts?.open) || 0);
  }, [id]);
  useEffect(() => { setList(null); autoPicked.current = false; loadList(); }, [loadList]);
  const shownCount = list?.cases?.length || 0;
  const reloadList = () => loadList(shownCount);

  const showMore = async () => {
    if (paging || !list) return;
    const page = Math.floor(shownCount / PAGE) + 1;
    setPaging(true);
    const my = seq.current;
    const r = await api.get('/merchant-cases', { params: { client_id: id, status: 'all', page, limit: PAGE } }).catch(() => null);
    setPaging(false);
    if (my !== seq.current || !r?.success) { if (!r?.success) onToast?.(errorText(t, r?.code, {}, 'load')); return; }
    setList((prev) => {
      if (!prev) return prev;
      const seen = new Set(prev.cases.map((x) => x.id));
      const add = (r.data?.cases || []).filter((x) => !seen.has(x.id));
      if (add.length) focusCard.current = add[0].id;
      return { ...prev, cases: [...prev.cases, ...add], pagination: r.data?.pagination || prev.pagination };
    });
  };
  useEffect(() => {
    const k = focusCard.current;
    if (k == null) return;
    const el = listRef.current?.querySelector(`button[data-case="${k}"]`);
    if (el) { focusCard.current = null; el.focus(); }
  });

  // Picking a case: replace at 1100 px and wider; below, one history entry so Back returns to the list (R35)
  const go = useCallback((value) => {
    const { setParams: set, wide: isWide, location: loc } = latest.current;
    set((prev) => { const n = new URLSearchParams(prev); n.set('case', String(value)); return n; },
      isWide ? { replace: true, state: loc.state } : (loc.state?.mcsCase ? { replace: true, state: loc.state } : { state: { ...(loc.state || {}), mcsCase: true } }));
  }, []);
  const pick = (caseId) => { focusHead.current = !latest.current.wide; go(caseId); };
  const backToList = () => {
    focusCard.current = picked;
    if (location.state?.mcsCase) { navigate(-1); return; }
    setParams((prev) => { const n = new URLSearchParams(prev); n.delete('case'); return n; }, { replace: true });
  };
  const openNew = () => go('new');
  const cancelNew = () => {
    if (!wide && location.state?.mcsCase) { navigate(-1); } else {
      setParams((prev) => { const n = new URLSearchParams(prev); n.delete('case'); return n; }, { replace: true });
    }
    setTimeout(() => newBtnRef.current?.focus(), 0);
  };

  // From 1100 px the first open case is picked when the tab opens
  useEffect(() => {
    if (autoPicked.current || !list || !wide) return;
    autoPicked.current = true;
    if (raw) return;
    const first = list.cases.find((x) => x.status === 'open');
    if (first) go(first.id);
  }, [list, wide, raw, go]);

  // One case: fetched for the picked id; an older answer is dropped; another merchant's case is "missing"
  useEffect(() => {
    if (!picked) { setDetail(null); return undefined; }
    const my = ++dseq.current;
    setDetail((x) => (x?.id === picked && x.data ? { ...x, state: 'ok', reloading: true } : { id: picked, state: 'loading', data: null }));
    api.get(`/merchant-cases/${picked}`).then((r) => {
      if (my !== dseq.current) return;
      if (r?.success && r.data && String(r.data.merchant?.id) === String(id)) setDetail({ id: picked, state: 'ok', data: r.data });
      else if (r?.success || r?.code === 'NOT_FOUND') setDetail({ id: picked, state: 'missing', data: null });
      else setDetail({ id: picked, state: 'error', code: r?.code || '', data: null });
    }).catch(() => { if (my === dseq.current) setDetail({ id: picked, state: 'error', code: '', data: null }); });
    return undefined;
  }, [picked, id, tick]);
  // A dialog belongs to the case it was opened on (review Nov 13: Back on a phone, then another case, reopened it there)
  useEffect(() => { setPhotoErr({}); setActErr(''); setPhotosOpen(false); setDialog(null); }, [picked]);

  // Focus moves to a stable element after a view swap: the thread's title, or the card the phone came back to
  // (after a dialog closes, its own focus return runs first; the title then takes focus, as the button that opened it may go)
  useEffect(() => {
    if (!focusHead.current || detail?.state !== 'ok') return;
    focusHead.current = false;
    setTimeout(() => headRef.current?.focus({ preventScroll: false }), 0);
  }, [detail]);
  useEffect(() => {
    if (picked || composing) { if (picked && !wide && !focusHead.current) backRef.current?.focus({ preventScroll: true }); return; }
    const k = focusCard.current;
    if (k == null) return;
    const el = listRef.current?.querySelector(`button[data-case="${k}"]`);
    if (el) { focusCard.current = null; el.focus({ preventScroll: false }); }
  }, [picked, composing, wide]);

  const refresh = (opts = {}) => {
    if (opts.focus) focusHead.current = true;
    setTick((x) => x + 1);
    reloadList();
    onChanged?.();
  };

  const d = detail?.state === 'ok' ? detail.data : null;
  const merchant = d?.merchant || list?.merchant || null;
  const tz = d?.timezone || list?.timezone || 'UTC';
  const cur = d?.currency ?? list?.currency ?? '';
  const dates = useMemo(() => caseDates(lang, tz), [lang, tz]);
  const M = money(cur);
  const who = merchant?.name || name;
  const canNew = approved && (!merchant || merchant.approval === 'approved' || merchant.approval == null);

  // ── Toast words after an action ──
  const mailWords = (email) => (email?.status === 'sent' ? t('merchantCases.toast_mailed', { name: iso(who), defaultValue: 'Emailed to {{name}}.' })
    : email?.status === 'failed' ? t('merchantCases.toast_mail_failed', 'The email didn’t go out. Use Email again in the thread.') : '');
  const holdWords = (h) => (!h ? '' : h.released ? t('merchantCases.toast_released', 'Payouts released.')
    : h.kept_reason ? t('merchantCases.toast_kept', { reason: iso(h.kept_reason), defaultValue: 'Payouts stay on hold: {{reason}}.' }) : '');
  const say = (...parts) => { const s = parts.filter(Boolean).join(' '); if (s) onToast?.(s); };

  const created = (r) => {
    say(t('merchantCases.toast_opened', { number: en(r.number), defaultValue: 'Case {{number}} opened.' }), mailWords(r.email),
      r.files_saved === false ? t('merchantCases.toast_files_unsaved', 'Its files couldn’t be saved. Add them again in a reply.') : '');
    focusHead.current = true;
    const { setParams: set, location: loc } = latest.current;
    set((prev) => { const n = new URLSearchParams(prev); n.set('case', String(r.id)); return n; }, { replace: true, state: loc.state });
    reloadList();
    onChanged?.();
  };
  const paidDone = (r) => {
    setDialog(null);
    say(t('merchantCases.toast_paid', { number: en(r?.case?.number ?? d?.case?.number), defaultValue: 'Case {{number}} is paid and closed.' }), mailWords(r?.email), holdWords(r?.hold));
    refresh({ focus: true });
  };
  const closedDone = (r) => {
    setDialog(null);
    say(t('merchantCases.toast_closed', { number: en(r?.case?.number ?? d?.case?.number), defaultValue: 'Case {{number}} is closed.' }), mailWords(r?.email), holdWords(r?.hold));
    refresh({ focus: true });
  };
  const undoneDone = () => {
    setDialog(null);
    say(t('merchantCases.toast_undone', { number: en(d?.case?.number), defaultValue: 'The payment is undone. Case {{number}} is open again.' }));
    refresh({ focus: true });
  };
  const heldDone = (r) => {
    setDialog(null);
    const h = r?.hold;
    say(h?.state === 'linked' ? t('merchantCases.ev_hold_linked', 'Linked to the hold on their payouts') : t('merchantCases.hold_this', 'Payouts are on hold until this case closes.'),
      r?.cancelled_waiting ? t('merchantCases.hd_waiting', { amount: ltr(M(r.cancelled_waiting.amount)), defaultValue: 'The payout of {{amount}} waiting for a second admin is cancelled.' }) : '');
    refresh({ focus: true });
  };
  const reopen = async () => {
    if (busy || !d) return;
    setBusy('reopen'); setActErr('');
    const r = await api.post(`/merchant-cases/${d.case.id}/reopen`, {}).catch(() => null);
    setBusy('');
    if (!r?.success) {
      setActErr(errorText(t, r?.code, { number: r?.case?.number, order: d.order?.order_number || d.case.title?.order_number || '' }, 'reopen'));
      if (r?.status === 409 || ['USE_UNDO', 'NOT_CLOSED', 'CASE_OPEN'].includes(r?.code)) setTick((x) => x + 1); // the thread shows what changed
      return;
    }
    say(t('merchantCases.toast_reopened', { number: en(d.case.number), defaultValue: 'Case {{number}} is open again.' }));
    refresh({ focus: true });
  };
  const emailAgain = async (msg) => {
    if (busy || !d) return;
    setBusy(`mail:${msg.id}`);
    const r = await api.post(`/merchant-cases/${d.case.id}/messages/${msg.id}/email`, {}).catch(() => null);
    setBusy('');
    if (r?.success && r.data?.status === 'sent') say(mailWords({ status: 'sent' }));
    else say(t('merchantCases.mail_failed', 'The email didn’t go out'));
    setTick((x) => x + 1);
  };
  const copyProof = async (photo) => {
    if (busy || !d) return;
    setBusy(`proof:${photo.id}`);
    setPhotoErr((e) => ({ ...e, [photo.id]: '' }));
    const r = await api.post(`/merchant-cases/${d.case.id}/proof`, { photo_id: photo.id }).catch(() => null);
    setBusy('');
    if (!r?.success) { setPhotoErr((e) => ({ ...e, [photo.id]: errorText(t, r?.code, {}, 'proof') })); return; }
    setTick((x) => x + 1);
  };

  // ── The list ──
  const chipOf = (c) => (c.status === 'closed'
    ? { tone: 'ok', text: t('merchantCases.closed', 'Closed') }
    : { tone: c.money_kind ?? isMoneyKind(c.kind) ? 'bad' : 'warn', text: t('merchantCases.open', 'Open') });
  const cardSub = (c) => {
    if (c.status === 'closed') return outcomeLine(t, c, M, dates, 80);
    const by = c.opened_by?.name ? t('merchantCases.opened_by', { name: iso(c.opened_by.name), defaultValue: 'opened by {{name}}' }) : '';
    if (c.kind === 'late_pickup' && Number(c.parcels) > 0) {
      return [t('merchantCases.parcels_missed', { count: Number(c.parcels), n: en(c.parcels), defaultValue: '{{n}} parcels missed' }), by].filter(Boolean).join(' · ');
    }
    const amount = c.amount_asked != null && (c.money_kind ?? isMoneyKind(c.kind)) ? ltr(M(c.amount_asked)) : '';
    return [amount, by, ageText(t, c.age_days)].filter(Boolean).join(' · ');
  };

  const listStateText = listFail === 'CASES_NOT_READY' ? errorText(t, 'CASES_NOT_READY')
    : listFail === 'ROLE_PAGE_HIDDEN' ? errorText(t, 'ROLE_PAGE_HIDDEN') : listFail ? errorText(t, listFail === 'MERCHANT_NOT_FOUND' ? '' : listFail, {}, 'load') : '';
  const listBlocked = !list && !!listFail;
  const cases = list?.cases || [];
  const total = Number(list?.pagination?.total) || 0;

  const listCard = (
    <section className="mcs-card mcs-list" aria-labelledby="mcs-list-h">
      <div className="mcs-list-head">
        <h2 id="mcs-list-h">{t('merchantCases.cases', 'Cases')}</h2>
        {canNew && cases.length > 0 && (
          <button ref={newBtnRef} type="button" className="mcs-btn ghost small" onClick={openNew} aria-pressed={composing || undefined}>
            <Plus width={15} height={15} aria-hidden="true" /> {t('merchantCases.new_case', 'New case')}
          </button>
        )}
      </div>
      {!canNew && <p className="mcs-muted mcs-pad">{t('merchantCases.need_ok', { name: iso(who), defaultValue: 'OK {{name}} first to open a case.' })}</p>}
      {listBlocked ? (
        <div className={listFail === 'ROLE_PAGE_HIDDEN' ? 'mcs-state' : 'mcs-error'} role="alert">
          {listStateText}
          {listFail !== 'ROLE_PAGE_HIDDEN' && <button type="button" className="mcs-btn small" onClick={() => loadList()}>{t('common.retry', 'Retry')}</button>}
        </div>
      ) : !list ? (
        <div className="mcs-skel" aria-busy="true" aria-label={t('merchantCases.loading', 'Loading the cases')}><i /><i /><i /></div>
      ) : cases.length === 0 ? (
        <div className="mcs-empty">
          <b>{t('merchantCases.empty_title', 'No cases yet')}</b>
          <p>{t('merchantCases.empty_text', { name: iso(who), defaultValue: 'Open one when {{name}} reports missing cash, a late pickup, a damaged or lost parcel or a wrong price.' })}</p>
          {canNew && <button ref={newBtnRef} type="button" className="mcs-btn primary" onClick={openNew}><Plus width={15} height={15} aria-hidden="true" /> {t('merchantCases.new_case', 'New case')}</button>}
        </div>
      ) : (<>
        {listFail && <div className="mcs-error" role="alert">{listStateText} <button type="button" className="mcs-btn small" onClick={reloadList}>{t('common.retry', 'Retry')}</button></div>}
        <ul ref={listRef} className="mcs-cards" aria-busy={loadingList ? 'true' : undefined}>
          {cases.map((c) => {
            const on = c.id === picked;
            const chip = chipOf(c);
            const sub = cardSub(c);
            return (
              <li key={c.id}>
                <button type="button" data-case={c.id} className={`mcs-case${on ? ' is-on' : ''}`} aria-current={on ? 'true' : undefined} onClick={() => pick(c.id)}>
                  <span className="mcs-case-top">
                    <b className="mcs-case-title">{caseTitle(t, c, dates.day)}</b>
                    <span className={`mcs-chip is-${chip.tone}`}>{chip.text}</span>
                  </span>
                  {sub && <span className="mcs-case-sub">{sub}</span>}
                </button>
              </li>
            );
          })}
        </ul>
        {total > cases.length && (
          <button type="button" className="mcs-btn small mcs-more" onClick={showMore} aria-disabled={paging ? 'true' : undefined}>
            {paging ? t('merchantCases.loading_more', 'Loading…') : t('merchantCases.more', { n: en(total - cases.length), defaultValue: 'Show more · {{n}}' })}
          </button>
        )}
      </>)}
    </section>
  );

  // ── The thread ──
  const thread = () => {
    if (!picked) return null;
    if (!detail || detail.state === 'loading') return <section className="mcs-card mcs-thread"><div className="mcs-skel is-thread" aria-busy="true"><i /><i /><i /></div></section>;
    if (detail.state === 'missing' || detail.state === 'error') {
      const words = detail.code === 'CASES_NOT_READY' || detail.code === 'ROLE_PAGE_HIDDEN' ? errorText(t, detail.code) : t('merchantCases.err_case', 'Couldn’t open this case. Try again.');
      return (
        <section className="mcs-card mcs-thread">
          <div className="mcs-error" role="alert">{words}
            {detail.state === 'error' && detail.code !== 'ROLE_PAGE_HIDDEN' && <button type="button" className="mcs-btn small" onClick={() => setTick((x) => x + 1)}>{t('common.retry', 'Retry')}</button>}
          </div>
        </section>
      );
    }
    const c = d.case;
    const o = d.order;
    const a = d.actions || {};
    const can = d.can || {};
    const money_ = c.money_kind ?? isMoneyKind(c.kind);
    const open = c.status === 'open';
    const orderNo = o?.order_number || c.title?.order_number || '';
    const driver = o?.driver?.name || '';

    // Header lines (229:2120, 229:2121)
    const caseN = t('merchantCases.case_n', { number: en(c.number), defaultValue: 'Case {{number}}' });
    const line1 = [caseN];
    let line2 = '';
    if (o) {
      if (o.status === 'delivered') {
        const day = dates.dayOf(o.delivered_at);
        line1.push(driver ? t('merchantCases.delivered_by', { day, driver: iso(driver), defaultValue: 'Delivered {{day}} by {{driver}}' })
          : t('merchantCases.delivered_on', { day, defaultValue: 'Delivered {{day}}' }));
        if (o.cash) {
          line1.push(t('merchantCases.planned', { amount: ltr(M(o.cash.planned)), defaultValue: 'planned {{amount}}' }));
          line1.push(o.cash.typed != null ? t('merchantCases.typed', { amount: ltr(M(o.cash.typed)), defaultValue: 'driver typed {{amount}}' })
            : o.cash.recorded ? t('merchantCases.taken', { amount: ltr(M(o.cash.taken)), defaultValue: 'cash taken {{amount}}' })
              : t('merchantCases.no_cash', 'no cash recorded'));
          if (o.cash.stage === 'with_driver' && driver) line2 = t('merchantCases.stage_driver', { driver: iso(driver), defaultValue: 'The cash is with {{driver}}' });
          else if (o.cash.stage === 'handed_in') line2 = t('merchantCases.stage_handed', 'Handed in, paid in their next payout');
          else if (o.cash.stage === 'paid_out' && o.cash.payout) line2 = t('merchantCases.stage_paid', { day: dates.dayOf(o.cash.payout.at), number: ltr(o.cash.payout.number), defaultValue: 'Paid in the {{day}} payout ({{number}})' });
        }
      } else {
        const status = t(`orderDetail.status.${o.status}`, String(o.status || '').replace(/_/g, ' '));
        const day = o.status === 'failed' ? dates.dayOf(o.failed_at) : '';
        line1.push(day ? t('merchantCases.status_on', { status, day, defaultValue: '{{status}} {{day}}' }) : status);
      }
    } else if (c.kind === 'late_pickup') {
      if (c.happened_on || c.title?.day) line1.push(t('merchantCases.pickup_day', { day: dates.day(c.happened_on || c.title.day), defaultValue: 'Pickup day {{day}}' }));
    } else {
      const day = dates.dayOf(c.created_at);
      line1.push(c.opened_by?.name ? t('merchantCases.opened_on_by', { day, name: iso(c.opened_by.name), defaultValue: 'Opened {{day}} by {{name}}' })
        : t('merchantCases.opened_on', { day, defaultValue: 'Opened {{day}}' }));
    }
    if (c.kind === 'late_pickup' && Number(c.parcels) > 0) line1.push(t('merchantCases.parcels_missed', { count: Number(c.parcels), n: en(c.parcels), defaultValue: '{{n}} parcels missed' }));
    const chip = open ? { tone: money_ ? 'bad' : 'warn', text: openFor(t, c.age_days) } : { tone: 'ok', text: t('merchantCases.closed', 'Closed') };

    // The payouts line (Cashflow roles, open money cases)
    const h = d.hold;
    let holdLine = null;
    if (open && money_ && h) {
      const held = h.state && h.state !== 'none';
      const words = h.state === 'this_case' ? t('merchantCases.hold_this', 'Payouts are on hold until this case closes.')
        : h.state === 'linked_case' ? [t('merchantCases.hold_case', { number: en(h.case_number), defaultValue: 'Payouts are on hold for case {{number}}.' }),
          c.hold === 'linked' ? t('merchantCases.hold_linked_note', 'This case is linked to that hold.') : ''].filter(Boolean).join(' ')
          : h.state === 'by_hand' ? t('merchantCases.hold_hand', { day: dates.dayOf(h.since), reason: iso(h.reason || ''), defaultValue: 'Payouts are on hold since {{day}}: {{reason}}. That hold stays after this case closes.' })
            : t('merchantCases.hold_none', 'Payouts go out as usual.');
      holdLine = (
        <div className={`mcs-payline${held ? ' is-held' : ''}`}>
          <span>{words}</span>
          {a.hold && <button type="button" className="mcs-btn tiny" onClick={() => setDialog('hold')}>{held ? t('merchantCases.hd_link', 'Link to the hold') : t('merchantCases.hold_btn', 'Hold payouts until this case closes')}</button>}
        </div>
      );
    }

    // The closed banner
    let banner = null;
    if (!open) {
      const closedDay = dates.dayOf(c.closed_at);
      const paid = c.paid;
      const blocked = [];
      if (can.admin && c.outcome === 'paid' && paid) {
        if (paid.action === 'record_cash') blocked.push(errorText(t, 'CANT_UNDO_CASH'));
        else if (paid.action === 'credit_note') blocked.push(errorText(t, 'CANT_UNDO_FEE'));
        else if (paid.action === 'credit' && !a.undo) {
          if (paid.credit?.payout) blocked.push(errorText(t, 'IN_PAYOUT', { number: paid.credit.payout.number, day: dates.dayOf(paid.credit.payout.at) }));
          if (paid.charge?.closing) blocked.push(errorText(t, 'IN_CLOSING', { driver, closing: paid.charge.closing }));
        }
      }
      banner = (
        <div className={`mcs-banner is-${c.outcome === 'not_owed' ? 'grey' : 'green'}`}>
          <div className="mcs-banner-text">
            <b>{c.closed_by_name ? t('merchantCases.closed_by', { day: closedDay, name: iso(c.closed_by_name), defaultValue: 'Closed {{day}} by {{name}}' })
              : t('merchantCases.closed_on', { day: closedDay, defaultValue: 'Closed {{day}}' })}</b>
            {outcomeLine(t, c, M, dates) && <span>{outcomeLine(t, c, M, dates)}</span>}
            {blocked.map((x, i) => <span key={i} className="mcs-muted">{x}</span>)}
          </div>
          {(a.reopen || a.undo) && (
            <div className="mcs-banner-btns">
              {a.reopen && <button type="button" className="mcs-btn small" disabled={!!busy} onClick={reopen}>{t('merchantCases.reopen', 'Open again')}</button>}
              {a.undo && <button type="button" className="mcs-btn small" onClick={() => setDialog('undo')}>{t('merchantCases.undo_btn', 'Undo the payment')}</button>}
            </div>
          )}
        </div>
      );
    }

    // Messages and event lines, oldest first
    const fileById = new Map((d.files || []).map((f) => [f.id, f]));
    const filesOf = (msg) => (msg.file_ids || []).map((fid) => fileById.get(fid)).filter(Boolean)
      .map((f) => ({ id: f.id, mime_type: f.mime, original_name: f.name, size_bytes: f.size, is_internal: f.internal }));
    const time = (v) => { const x = Date.parse(v); return Number.isFinite(x) ? x : 0; };
    const someone = t('merchantCases.someone', 'Someone');
    const evText = (e) => {
      const nm = iso(e.actor_name || someone);
      const amount = e.amount != null ? ltr(M(e.amount)) : null;
      switch (e.event) {
        case 'opened': return t('merchantCases.ev_opened', { name: nm, defaultValue: '{{name}} opened the case' });
        case 'proof': return t('merchantCases.ev_proof', { name: nm, defaultValue: '{{name}} added a photo as proof' });
        case 'asked_set': return amount ? t('merchantCases.ev_asked', { name: nm, amount, defaultValue: '{{name}} set the value asked: {{amount}}' }) : '';
        case 'cash_recorded': return amount ? t('merchantCases.ev_cash', { name: nm, amount, driver: iso(e.detail || driver), defaultValue: '{{name}} recorded {{amount}} as cash {{driver}} took' })
          : t('merchantCases.ev_paid', { name: nm, defaultValue: '{{name}} paid this case' });
        case 'credited': return amount ? t('merchantCases.ev_credited', { name: nm, amount, merchant: iso(who), defaultValue: '{{name}} added {{amount}} to {{merchant}}’s next payout' })
          : t('merchantCases.ev_paid', { name: nm, defaultValue: '{{name}} paid this case' });
        case 'charged': return amount ? t('merchantCases.ev_charged', { amount, driver: iso(e.detail || driver), defaultValue: '{{amount}} comes off {{driver}}’s pay at their next closing' }) : '';
        case 'credit_note': return amount ? t('merchantCases.ev_credit_note', { name: nm, amount, invoice: ltr(e.detail || ''), defaultValue: '{{name}} credited {{amount}} on {{invoice}}' })
          : t('merchantCases.ev_paid', { name: nm, defaultValue: '{{name}} paid this case' });
        case 'closed': return e.detail === 'fixed' ? t('merchantCases.ev_fixed', { name: nm, defaultValue: 'Closed as fixed by {{name}}' })
          : e.detail === 'not_owed' ? t('merchantCases.ev_not_owed', { name: nm, defaultValue: 'Closed as not owed by {{name}}' }) : '';
        case 'reopened': return t('merchantCases.ev_reopened', { name: nm, defaultValue: 'Opened again by {{name}}' });
        case 'undone': return t('merchantCases.ev_undone', { name: nm, reason: iso(e.detail || ''), defaultValue: '{{name}} undid the payment: {{reason}}' });
        case 'hold_made': return t('merchantCases.ev_hold_made', { name: nm, defaultValue: 'Payouts held for this case by {{name}}' });
        case 'hold_linked': return t('merchantCases.ev_hold_linked', 'Linked to the hold on their payouts');
        case 'hold_released': return t('merchantCases.ev_hold_released', 'Payouts released');
        default: return '';
      }
    };
    const items = [
      ...(d.messages || []).map((msg) => ({ type: 'm', at: time(msg.created_at), key: `m${msg.id}`, msg })),
      ...(d.events || []).map((e) => ({ type: 'e', at: time(e.created_at), key: `e${e.id}`, e, text: evText(e) })).filter((x) => x.text),
    ].sort((x, y) => x.at - y.at || (x.type === y.type ? 0 : x.type === 'e' ? -1 : 1));

    const roleOf = (au) => au?.role || (au?.level === 'admin' ? t('team.role.admin', 'Admin') : au?.level === 'dispatcher' ? t('team.role.dispatcher', 'Dispatcher') : '');
    const mailLine = (msg) => {
      if (msg.internal || !msg.email) return msg.share_text ? waLink(msg) : null;
      const st = msg.email.status;
      const again = msg.email.retryable && (
        <button type="button" className="mcs-link" disabled={!!busy} onClick={() => emailAgain(msg)}>
          {busy === `mail:${msg.id}` ? t('merchantCases.sending', 'Sending…') : t('merchantCases.mail_again', 'Email again')}</button>);
      return (
        <div className="mcs-mail">
          {st === 'sent' && <span className="is-ok"><Check width={13} height={13} aria-hidden="true" /> {t('merchantCases.mail_sent', { name: iso(who), defaultValue: 'Emailed to {{name}}' })}</span>}
          {(st === 'pending' || st === 'sending') && <span>{t('merchantCases.mail_sending', 'Sending the email…')}</span>}
          {st === 'failed' && <span className="is-bad">{t('merchantCases.mail_failed', 'The email didn’t go out')}</span>}
          {st === 'no_email' && <span>{t('merchantCases.mail_none', 'No email on file')}</span>}
          {again}
          {msg.share_text && waLink(msg)}
        </div>
      );
    };
    function waLink(msg) {
      return <a className="mcs-link mcs-wa" href={waHref(merchant?.whatsapp, msg.share_text)} target="_blank" rel="noopener noreferrer">{t('merchantCases.wa_send', 'Send on WhatsApp')}</a>;
    }

    const proofs = (d.files || []).filter((f) => f.source === 'proof');
    const photos = d.photos || [];
    const pay = a.pay;
    const payLabel = !pay ? '' : pay.path === 'record_cash'
      ? t('merchantCases.pay_collect', { name: iso(who), amount: ltr(M(pay.default)), driver: iso(pay.driver?.name || driver), defaultValue: 'Pay {{name}} {{amount}}, collect it from {{driver}}' })
      : pay.path === 'credit_note' ? t('merchantCases.cn_title', { order: ltr(orderNo), defaultValue: 'Credit the fee on {{order}}' })
        : ['damaged', 'lost'].includes(c.kind) ? t('merchantCases.pay_parcel', { name: iso(who), defaultValue: 'Pay {{name}} for this parcel' })
          : pay.charge_default && pay.driver
            ? t('merchantCases.pay_collect', { name: iso(who), amount: ltr(M(pay.default)), driver: iso(pay.driver.name), defaultValue: 'Pay {{name}} {{amount}}, collect it from {{driver}}' })
            : t('merchantCases.pay_amount', { name: iso(who), amount: ltr(M(pay.default)), defaultValue: 'Pay {{name}} {{amount}}' });
    const whyText = pay && !pay.allowed ? errorText(t, pay.why || 'MONEY_ROLE') : '';
    const blocked = open && a.blocked ? blockedText(t, a.blocked, {
      order: orderNo, name: who, number: a.blocked_case?.number,
      taken: o?.cash ? M(o.cash.taken) : null, planned: o?.cash ? M(o.cash.planned) : null,
    }) : '';
    const fixedPrimary = !money_;

    return (
      <section className="mcs-card mcs-thread" aria-labelledby="mcs-thread-h">
        <div className="mcs-thread-head">
          <div className="mcs-thread-who">
            <h3 id="mcs-thread-h" ref={headRef} tabIndex={-1} className="mcs-thread-title">{caseTitle(t, c, dates.day)}</h3>
            <p className="mcs-thread-sub">{line1.join(' · ')}</p>
            {line2 && <p className="mcs-thread-sub">{line2}</p>}
          </div>
          <span className={`mcs-chip is-${chip.tone}`}>{chip.text}</span>
        </div>
        {holdLine}
        {banner}

        <ol className="mcs-items">
          {items.map((it) => {
            if (it.type === 'e') {
              return <li key={it.key} className="mcs-event"><span>{it.text}</span><time><bdi dir="ltr">{dates.at(it.e.created_at)}</bdi></time></li>;
            }
            const msg = it.msg;
            const files = filesOf(msg);
            if (msg.kind === 'outcome' && !String(msg.body || '').trim() && !files.length) {
              const line = mailLine(msg);
              return line ? <li key={it.key} className="mcs-outcome">{line}</li> : null;
            }
            const role = roleOf(msg.author);
            const nm = msg.author?.name || someone;
            return (
              <li key={it.key} className={`mcs-msg${msg.internal ? ' is-note' : ''}`}>
                <div className="mcs-msg-head">
                  <b dir="auto">{role ? t('merchantCases.author_role', { name: iso(nm), role: iso(role), defaultValue: '{{name}} ({{role}})' }) : nm}</b>
                  {msg.internal && <span className="mcs-note-tag"><Lock width={12} height={12} aria-hidden="true" /> {t('merchantCases.tab_note', 'Internal note')}</span>}
                  <time><bdi dir="ltr">{dates.at(msg.created_at)}</bdi></time>
                </div>
                {String(msg.body || '').length > 0 && <div className="mcs-msg-body" dir="auto">{msg.body}</div>}
                {files.length > 0 && <TicketFiles files={files} pathFor={(f) => caseFilePath(c.id, f.id)} token={tenantToken} t={t} />}
                {mailLine(msg)}
              </li>
            );
          })}
        </ol>

        {proofs.length > 0 && (
          <ul className="mcs-proofs" aria-label={t('merchantCases.proofs', 'Proof photos')}>
            {proofs.map((f) => <ProofRow key={f.id} caseId={c.id} file={f} dates={dates} />)}
          </ul>
        )}

        {o && (
          <div className="mcs-photos">
            <button type="button" className="mcs-fold" aria-expanded={photosOpen} onClick={() => setPhotosOpen((x) => !x)}>
              {t('merchantCases.photos_on', { order: ltr(orderNo), n: en(photos.length), defaultValue: 'Photos on {{order}} · {{n}}' })}
              <span aria-hidden="true" className="mcs-fold-mark">{photosOpen ? '−' : '+'}</span>
            </button>
            {photosOpen && (photos.length === 0 ? <p className="mcs-muted">{t('merchantCases.photos_none', 'No photos on this order.')}</p> : (<>
              <ul className="mcs-photo-grid">
                {photos.map((p) => {
                  const src = photoSrc(p.url);
                  const cap = captionOf(p.caption);
                  return (
                    <li key={p.id} className="mcs-photo">
                      {src ? <a href={src} target="_blank" rel="noopener noreferrer" className="mcs-photo-img"><img src={src} alt={cap || PHOTO_KIND(t, p.photo_type)} loading="lazy" /></a>
                        : <span className="mcs-photo-img"><MediaImage width={22} height={22} aria-hidden="true" /></span>}
                      <span className="mcs-photo-cap">{PHOTO_KIND(t, p.photo_type)}{' · '}<bdi dir="ltr">{dates.at(p.uploaded_at)}</bdi></span>
                      {cap && <span className="mcs-photo-cap" dir="auto">{cap}</span>}
                      {p.copied ? <span className="mcs-photo-in"><Check width={13} height={13} aria-hidden="true" /> {t('merchantCases.in_case', 'In the case')}</span>
                        : a.proof && <button type="button" className="mcs-btn tiny" disabled={!!busy} onClick={() => copyProof(p)}>
                          {busy === `proof:${p.id}` ? t('merchantCases.saving', 'Saving…') : t('merchantCases.use_proof', 'Use as proof')}</button>}
                      {photoErr[p.id] && <span className="mcs-err" role="alert">{photoErr[p.id]}</span>}
                    </li>
                  );
                })}
              </ul>
              <p className="mcs-hint">{t('merchantCases.photos_hint', 'A copy stays in the case even if the photo is deleted from the order.')}</p>
            </>))}
          </div>
        )}

        {open && (
          <div className="mcs-actions">
            {fixedPrimary && a.close_fixed && <button type="button" className="mcs-btn primary small" onClick={() => setDialog('fixed')}>{t('merchantCases.fx_btn', 'Close as fixed')}</button>}
            {pay && pay.allowed && <button type="button" className="mcs-btn primary small" onClick={() => setDialog('pay')}>{payLabel}</button>}
            {whyText && <p className="mcs-why">{whyText}</p>}
            {blocked && <p className="mcs-why">{blocked}</p>}
            {c.kind === 'wrong_price' && <Link className="mcs-link" to={`/clients/${id}?tab=prices`}>{t('merchantCases.open_prices', 'Open prices')}</Link>}
            {a.not_owed && <button type="button" className="mcs-btn small" onClick={() => setDialog('not_owed')}>{t('merchantCases.not_owed_btn', 'Not owed, close with a reason')}</button>}
            {!fixedPrimary && a.close_fixed && <button type="button" className="mcs-btn ghost small" onClick={() => setDialog('fixed')}>{t('merchantCases.fx_btn', 'Close as fixed')}</button>}
          </div>
        )}
        {actErr && <div className="mcs-error" role="alert">{actErr}</div>}

        {(a.reply || a.note) && <ReplyBox key={c.id} caseId={c.id} merchant={merchant} name={who} canReply={!!a.reply} canNote={!!a.note}
          onSent={(r) => {
            const note = r?.message?.internal;
            say(note ? t('merchantCases.toast_note', 'Note added.')
              : r?.email?.status === 'sent' ? t('merchantCases.toast_reply_sent', { name: iso(who), defaultValue: 'Reply sent. Emailed to {{name}}.' })
                : r?.email?.status === 'no_email' ? t('merchantCases.toast_reply_nomail', { name: iso(who), defaultValue: 'Reply saved. {{name}} has no email on file.' })
                  : t('merchantCases.toast_reply_failed', 'Reply saved. The email didn’t go out.'),
            r?.named_files?.length ? t('merchantCases.toast_named', { names: r.named_files.map(iso).join(', '), defaultValue: 'Some files were too big to email: {{names}}.' }) : '',
            r?.files_saved === false ? t('merchantCases.toast_files_unsaved', 'Its files couldn’t be saved. Add them again in a reply.') : '');
            setTick((x) => x + 1); reloadList();
          }} />}
      </section>
    );
  };

  const hint = <div className="mcs-card mcs-hint-card"><p>{t('merchantCases.pick', 'Pick a case to see its thread.')}</p></div>;
  const form = canNew ? (
    <NewCaseForm clientId={id} name={who} merchant={merchant} can={list?.can} currency={cur} timezone={tz}
      onCancel={cancelNew} onCreated={created} onOpenCase={(caseId) => { focusHead.current = true; go(caseId); }} />
  ) : <div className="mcs-card mcs-hint-card"><p>{t('merchantCases.need_ok', { name: iso(who), defaultValue: 'OK {{name}} first to open a case.' })}</p></div>;

  const dlg = d && dialog ? (() => {
    // Closing a dialog reloads the thread, so a refused action (someone closed or paid it first) shows the case as it is now
    const props = { c: d.case, merchant: d.merchant, currency: d.currency, timezone: d.timezone, onClose: () => { setDialog(null); setTick((x) => x + 1); } };
    if (dialog === 'pay' && d.actions?.pay) return <PayDialog {...props} plan={d.actions.pay} order={d.order} onDone={paidDone} />;
    if (dialog === 'not_owed' || dialog === 'fixed') return <CloseDialog {...props} outcome={dialog} onDone={closedDone} />;
    if (dialog === 'hold') return <HoldDialog {...props} hold={d.hold} onDone={heldDone} />;
    if (dialog === 'undo') return <UndoDialog {...props} order={d.order} onDone={undoneDone} />;
    return null;
  })() : null;

  // A role without cases, or cases not ready yet: one card, nothing else
  if (listBlocked && (listFail === 'ROLE_PAGE_HIDDEN' || listFail === 'CASES_NOT_READY')) {
    return <div className="mcs">{listCard}</div>;
  }

  const back = (
    <button ref={backRef} type="button" className="mcs-back" onClick={composing ? cancelNew : backToList}>
      {rtl ? <NavArrowRight width={18} height={18} aria-hidden="true" /> : <NavArrowLeft width={18} height={18} aria-hidden="true" />}
      {t('merchantCases.all_cases', 'All cases')}
    </button>
  );

  return (
    <div className="mcs">
      {wide ? (
        <div className="mcs-grid">
          <div className="mcs-side">{listCard}</div>
          <div className="mcs-main">{composing ? form : picked ? thread() : (cases.length ? hint : null)}</div>
        </div>
      ) : (composing || picked) ? (
        <div className="mcs-phone">{back}{composing ? form : thread()}</div>
      ) : listCard}
      {dlg}
    </div>
  );
}

/**
 * The reply box (M9c): Reply (the merchant reads it by email) or Internal note (the team only), photos or PDF by the picker
 * or a drop, Ctrl or Cmd with Enter sends, one client_key per message; it stays on closed cases. The footnote says who
 * reads it (R28).
 */
function ReplyBox({ caseId, merchant, name, canReply, canNote, onSent }) {
  const { t } = useTranslation();
  const [note, setNote] = useState(!canReply && canNote);
  const [text, setText] = useState('');
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const key = useRef(newClientKey());
  const boxRef = useRef(null);
  const areaRef = useRef(null);
  const onDrop = useCallback((list) => {
    setFiles((cur) => {
      const { ok, error } = pickCaseFiles(cur, Array.from(list || []));
      setErr(error ? errorText(t, error) : '');
      return ok;
    });
  }, [t]);
  const over = useFileDrop(boxRef, onDrop, !busy);

  const send = async (e) => {
    e?.preventDefault();
    if (busy) return;
    if (!text.trim() && !files.length) { setErr(errorText(t, 'MESSAGE_REQUIRED', {}, 'reply')); areaRef.current?.focus(); return; }
    if (text.length > LIMITS.message) { setErr(errorText(t, 'MESSAGE_TOO_LONG')); return; }
    setBusy(true); setErr('');
    const r = await postForm(`/merchant-cases/${caseId}/messages`, { message: text, internal: note ? '1' : '0', client_key: key.current }, files, { token: tenantToken() });
    setBusy(false);
    if (!r?.success) { setErr(errorText(t, r?.code || '', {}, 'reply')); return; }
    key.current = newClientKey();
    setText(''); setFiles([]);
    areaRef.current?.focus();
    onSent?.(r.data);
  };
  const keys = (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); } };
  const foot = note ? t('merchantCases.note_only_team', 'Only your team sees internal notes.')
    : merchant?.email_on_file ? t('merchantCases.foot_mail', { name: iso(name), defaultValue: '{{name}} gets our replies by email.' })
      : t('merchantCases.foot_nomail', { name: iso(name), defaultValue: '{{name}} has no email on file. Send your replies on WhatsApp.' });
  return (
    <form ref={boxRef} className={`mcs-reply${note ? ' is-note' : ''}${over ? ' is-over' : ''}`} onSubmit={send} noValidate>
      <div className="mcs-modes" role="group" aria-label={t('merchantCases.send_as', 'Send as')}>
        {canReply && <button type="button" className={`mcs-mode${!note ? ' on' : ''}`} aria-pressed={!note} disabled={busy} onClick={() => { setNote(false); setErr(''); }}>{t('merchantCases.tab_reply', 'Reply')}</button>}
        {canNote && <button type="button" className={`mcs-mode${note ? ' on' : ''}`} aria-pressed={note} disabled={busy} onClick={() => { setNote(true); setErr(''); }}>
          <Lock width={13} height={13} aria-hidden="true" /> {t('merchantCases.tab_note', 'Internal note')}</button>}
      </div>
      <textarea ref={areaRef} className="mcs-input mcs-area" dir="auto" rows={3} value={text} maxLength={LIMITS.message} disabled={busy} onKeyDown={keys}
        aria-label={note ? t('merchantCases.tab_note', 'Internal note') : t('merchantCases.tab_reply', 'Reply')}
        placeholder={note ? t('merchantCases.note_ph', 'Write a note for your team…') : t('merchantCases.reply_ph', { name: iso(name), defaultValue: 'Write to {{name}}…' })}
        onChange={(e) => { setText(e.target.value); if (err) setErr(''); }} />
      <div className="mcs-reply-row">
        <CaseFilePicker files={files} onChange={setFiles} disabled={busy} onError={setErr} />
        <button type="submit" className="mcs-btn primary small" disabled={busy}>
          {busy ? t('merchantCases.sending', 'Sending…') : note ? t('merchantCases.add_note', 'Add note') : t('merchantCases.send_reply', 'Send reply')}</button>
      </div>
      {err && <div className="mcs-error" role="alert">{err}</div>}
      <p className="mcs-foot">{foot}</p>
    </form>
  );
}

