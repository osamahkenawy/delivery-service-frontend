/**
 * DriversJoining — Drivers › Joining (release 1.9c-a, D42, D43; Figma D3 236:480; docs/drivers-1.9c-2026-11/SPEC.md).
 * Left: the join link (Copy, QR code, Send on WhatsApp, Pause), the requests, how joining works. Right: one request with its
 * papers as tiles, zone and pay, the checklist, then Approve and send the login (the driver is made like Add driver and the
 * login is sent on WhatsApp from the team's phone), Ask for a paper, or Reject.
 * API: /api/drivers/joining (routes/drivers.js, lib/driver-join.js). Styles: DriversJoining.css (djn-).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import QRCode from 'qrcode';
import { Copy, Check, Whatsapp, Page, WarningTriangle, Xmark, OpenNewWindow, Download } from 'iconoir-react';
import api from '../../lib/api';
import { formatServerDate } from '../../lib/dates';
import { VehicleIcon, initialsOf } from './DriversList';
import ZoneMultiSelect from './ZoneMultiSelect';
import './DriversJoining.css';

const IOS = 'https://apps.apple.com/app/traseallo-driver/id6825702509';
const ANDROID = 'https://play.google.com/store/apps/details?id=com.traseallo.driver';
const CHECKS = ['guide', 'test_delivery', 'uniform'];
const VEHICLE_EN = { motorcycle: 'Motorcycle', car: 'Car', van: 'Van', truck: 'Truck', bicycle: 'Bicycle' };
const iso = (c) => { const s = String(c || '').toLowerCase(); return ['ae', 'uae', 'united arab emirates'].includes(s) ? 'AE' : ['sa', 'ksa', 'saudi arabia'].includes(s) ? 'SA' : ''; };
const waTo = (phone, text) => `https://wa.me/${String(phone || '').replace(/\D/g, '')}?text=${encodeURIComponent(text)}`;

export default function DriversJoining({ tenant, zones, currency, initialReq, onChanged }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage || i18n.language;
  const navigate = useNavigate();
  const T = (k, d, o) => t(`drivers.join.${k}`, d, o);
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [sel, setSel] = useState(initialReq ? Number(initialReq) : null);
  const [copied, setCopied] = useState(false);
  const [qr, setQr] = useState('');

  const load = useCallback(async () => {
    try {
      const r = await api.get('/drivers/joining');
      if (r?.success) { setData(r.data); setFailed(false); setSel(s => s ?? (r.data.requests.find(x => x.status === 'sent' || x.status === 'needs_papers')?.id || null)); }
      else setFailed(true);
    } catch { setFailed(true); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const link = data?.link?.slug ? `${window.location.origin}/join/${data.link.slug}` : '';
  const country = iso(tenant?.country);
  const label = useCallback((type) => ({
    license: T('p_license', 'Driving licence'),
    national_id: country === 'AE' ? T('p_eid', 'Emirates ID') : country === 'SA' ? T('p_iqama', 'ID or iqama') : T('p_id', 'ID card'),
    registration: country === 'SA' ? T('p_istimara', 'Vehicle registration (istimara)') : T('p_registration', 'Vehicle registration'),
    visa: T('p_visa', 'Visa'),
  }[type] || type), [country, t]); // eslint-disable-line react-hooks/exhaustive-deps

  const copy = async () => { try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1600); } catch { /* blocked */ } };
  const showQr = async () => { if (qr) { setQr(''); return; } try { setQr(await QRCode.toDataURL(link, { margin: 1, width: 360 })); } catch { /* no qr */ } };
  const shareText = T('share_text', { company: tenant?.name || '', link, defaultValue: 'Drive with {{company}}. Sign up here, it takes a few minutes: {{link}}' });
  const togglePause = async () => {
    const r = await api.patch('/drivers/joining/link', { paused: !data.link.paused });
    if (r?.success) setData(d => ({ ...d, link: { ...d.link, paused: r.data.paused } }));
  };

  if (failed) return <div className="djn-empty" role="alert"><WarningTriangle width={18} height={18} /> {T('load_failed', 'Joining did not load.')} <button type="button" className="djn-link" onClick={load}>{t('common.retry', 'Retry')}</button></div>;
  if (!data) return <div className="djn-grid"><div className="djn-skel" /><div className="djn-skel tall" /></div>;

  const reqs = data.requests;
  const when = (v) => (v ? formatServerDate(v, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }, lang) : '');
  const papersChip = (r) => (r.papers >= r.total ? { text: T('all_papers', 'All papers in'), tone: 'ok' }
    : { text: T('n_papers', { n: r.papers, total: r.total, defaultValue: '{{n}} of {{total}} papers' }), tone: r.papers >= r.required ? 'ok' : 'warn' });
  const statusChip = (s) => ({ sent: null, needs_papers: { text: T('st_needs', 'Waiting for papers'), tone: 'warn' },
    approved: { text: T('st_approved', 'Approved'), tone: 'ok' }, rejected: { text: T('st_rejected', 'Rejected'), tone: 'off' } }[s]);

  return (
    <div className="djn-grid">
      <div className="djn-side">
        <section className="djn-card djn-linkcard">
          <div className="djn-linkhead">
            <h3>{T('link_title', 'Your join link')}</h3>
            <button type="button" className={`djn-switch${data.link.paused ? '' : ' on'}`} role="switch" aria-checked={!data.link.paused} onClick={togglePause}
              title={data.link.paused ? T('link_open', 'Open the link') : T('link_pause', 'Pause the link')}>
              <i aria-hidden="true" /><span>{data.link.paused ? T('paused', 'Paused') : T('open', 'Open')}</span>
            </button>
          </div>
          <input className="djn-url" readOnly dir="ltr" value={link} onFocus={e => e.target.select()} aria-label={T('link_title', 'Your join link')} />
          <div className="djn-linkacts">
            <button type="button" className="djn-btn" onClick={copy}>{copied ? <Check width={15} height={15} /> : <Copy width={15} height={15} />} {copied ? T('copied', 'Copied') : T('copy', 'Copy')}</button>
            <button type="button" className={`djn-btn${qr ? ' on' : ''}`} onClick={showQr}>{T('qr', 'QR code')}</button>
            <a className="djn-btn" href={`https://wa.me/?text=${encodeURIComponent(shareText)}`} target="_blank" rel="noopener noreferrer"><Whatsapp width={15} height={15} /> {T('send_wa', 'Send on WhatsApp')}</a>
          </div>
          {qr && (
            <div className="djn-qr">
              <img src={qr} alt={T('qr_alt', 'QR code of the join link')} width="180" height="180" />
              <a className="djn-link" href={qr} download={`join-${data.link.slug}.png`}><Download width={14} height={14} /> {T('qr_save', 'Save the picture')}</a>
            </div>
          )}
          {data.link.paused && <p className="djn-note is-warn">{T('paused_note', 'The link is paused: nobody can sign up until you open it.')}</p>}
        </section>

        {reqs.length ? (
          <ul className="djn-list">
            {reqs.map(r => {
              const pc = papersChip(r); const sc = statusChip(r.status);
              return (
                <li key={r.id}>
                  <button type="button" className={`djn-item${sel === r.id ? ' on' : ''}`} onClick={() => setSel(r.id)} aria-pressed={sel === r.id}>
                    <span className="djn-av" aria-hidden="true">{initialsOf(r.full_name)}</span>
                    <span className="djn-item-text">
                      <b>{r.full_name}</b>
                      <span>{[r.vehicle_type ? t(`drivers.vehicle.${r.vehicle_type}`, { defaultValue: VEHICLE_EN[r.vehicle_type] }) : '', r.works_as ? T(`w_${r.works_as}`, r.works_as) : '',
                        T('applied', { when: when(r.submitted_at || r.created_at), defaultValue: 'applied {{when}}' })].filter(Boolean).join(' · ')}</span>
                      <span className="djn-chips">
                        {sc ? <span className={`djn-chip is-${sc.tone}`}>{sc.text}</span> : null}
                        {r.status !== 'approved' && r.status !== 'rejected' && <span className={`djn-chip is-${pc.tone}`}>{pc.text}</span>}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="djn-card djn-none">{T('none', 'No requests yet. Share your link and new drivers show here.')}</div>
        )}

        <section className="djn-card djn-how">
          <h3>{T('how_title', 'How joining works')}</h3>
          <ol>
            <li>{T('how_1', 'They open your link and check their WhatsApp number with a code')}</li>
            <li>{T('how_2', 'They add their vehicle and photos of their papers')}</li>
            <li>{T('how_3', 'You check and approve here')}</li>
            <li>{T('how_4', 'They get their login on WhatsApp and appear on your map')}</li>
          </ol>
        </section>
      </div>

      <div className="djn-main">
        {sel ? <RequestPanel key={sel} id={sel} T={T} t={t} lang={lang} label={label} papers={data.papers} zones={zones} currency={currency}
          tenant={tenant} link={link} onDone={() => { load(); onChanged?.(); }} navigate={navigate} />
          : <div className="djn-card djn-none">{T('pick', 'Choose a request to see the papers.')}</div>}
      </div>
    </div>
  );
}

function RequestPanel({ id, T, t, lang, label, papers, zones, currency, tenant, link, onDone, navigate }) {
  const [r, setR] = useState(null);
  const [failed, setFailed] = useState(false);
  const [zoneIds, setZoneIds] = useState([]); // several zones, the main one first (Nov 17 2026)
  const [payOwn, setPayOwn] = useState(false);
  const [payRate, setPayRate] = useState('');
  const [mode, setMode] = useState(null); // null | 'ask' | 'reject'
  const [askTypes, setAskTypes] = useState([]);
  const [note, setNote] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [made, setMade] = useState(null); // the login after approve
  const [asked, setAsked] = useState(false);

  useEffect(() => {
    let live = true;
    api.get(`/drivers/joining/${id}`).then(x => { if (!live) return; if (x?.success) setR(x.data); else setFailed(true); }).catch(() => live && setFailed(true));
    return () => { live = false; };
  }, [id]);
  const have = useMemo(() => new Map((r?.papers || []).map(p => [p.doc_type, p])), [r]);
  const missing = papers.filter(p => !have.has(p.type));
  useEffect(() => { setAskTypes(missing.map(p => p.type)); }, [r]); // eslint-disable-line react-hooks/exhaustive-deps

  if (failed) return <div className="djn-card djn-none" role="alert">{T('req_failed', 'This request did not load.')}</div>;
  if (!r) return <div className="djn-skel tall" />;
  const open = r.status === 'sent' || r.status === 'needs_papers';
  const day = (s) => { try { return new Intl.DateTimeFormat(`${lang}-u-nu-latn`, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${s}T12:00:00Z`)); } catch { return s; } };
  const isImg = (u) => /\.(jpe?g|png|webp)$/i.test(u || '');

  const toggleCheck = async (k) => {
    const next = r.checklist.includes(k) ? r.checklist.filter(x => x !== k) : [...r.checklist, k];
    setR(v => ({ ...v, checklist: next }));
    await api.put(`/drivers/joining/${id}/checklist`, { checklist: next }).catch(() => null);
  };
  const approve = async () => {
    setBusy(true); setErr('');
    const ids = zoneIds.map(Number).filter(Boolean);
    const body = { zone_id: ids[0] || null, zone_ids: ids, ...(payOwn && payRate !== '' ? { pay_type: 'fixed', pay_rate: payRate, pay_pickup: '' } : {}) };
    const x = await api.post(`/drivers/joining/${id}/approve`, body).catch(() => null);
    setBusy(false);
    if (x?.success) { setMade({ account: x.account, driver: x.data }); setR(x.request || { ...r, status: 'approved' }); onDone(); }
    else if (x?.upgrade_required) setErr(T('e_seats', 'Your plan has no free seat for another driver. Upgrade, or switch off a driver you no longer use.'));
    else setErr(x?.message || T('e_generic', 'Something went wrong. Please try again.'));
  };
  const ask = async () => {
    setBusy(true); setErr('');
    const x = await api.post(`/drivers/joining/${id}/ask`, { doc_types: askTypes, note }).catch(() => null);
    setBusy(false);
    if (x?.success) { setR(x.data); setAsked(true); setMode(null); onDone(); } else setErr(x?.message || T('e_generic', 'Something went wrong. Please try again.'));
  };
  const reject = async () => {
    setBusy(true); setErr('');
    const x = await api.post(`/drivers/joining/${id}/reject`, { reason }).catch(() => null);
    setBusy(false);
    if (x?.success) { setR(x.data); setMode(null); onDone(); } else setErr(x?.message || T('e_generic', 'Something went wrong. Please try again.'));
  };
  const loginText = made?.account ? T('login_text', {
    name: r.full_name.split(' ')[0], company: tenant?.name || '', username: made.account.username, password: made.account.password, ios: IOS, android: ANDROID,
    defaultValue: 'Hi {{name}}, welcome to {{company}}. Download the Traseallo Driver app (iPhone: {{ios}} Android: {{android}}) and sign in. Username: {{username}} Password: {{password}}',
  }) : '';
  const askText = T('ask_text', { name: r.full_name.split(' ')[0], papers: (r.ask_papers?.length ? r.ask_papers : askTypes).map(label).join(', '), link,
    defaultValue: 'Hi {{name}}, please add these papers to finish joining: {{papers}}. Use the same link and your WhatsApp number: {{link}}' });

  return (
    <section className="djn-card djn-req">
      <header className="djn-req-head">
        <span className="djn-av lg" aria-hidden="true">{initialsOf(r.full_name)}</span>
        <div className="djn-req-id">
          <h3>{r.full_name}</h3>
          <p><bdi dir="ltr">{r.phone}</bdi>{r.phone_verified ? ` · ${T('verified', 'number checked with a code')}` : ''}{r.email ? <> · <bdi dir="ltr">{r.email}</bdi></> : null}</p>
        </div>
        {r.vehicle_type && <span className="djn-veh"><VehicleIcon type={r.vehicle_type} size="sm" /><span>{[t(`drivers.vehicle.${r.vehicle_type}`, { defaultValue: VEHICLE_EN[r.vehicle_type] }), r.vehicle_plate].filter(Boolean).join(' · ')}</span></span>}
      </header>

      <h4 className="djn-over">{T('papers', 'Papers')}</h4>
      <div className="djn-papers">
        {papers.map(p => {
          const doc = have.get(p.type);
          return (
            <div key={p.type} className={`djn-paper${doc ? '' : ' is-missing'}${!doc && !p.required ? ' is-optional' : ''}`}>
              {doc ? (
                <a className="djn-thumb" href={doc.file_url} target="_blank" rel="noopener noreferrer" aria-label={`${label(p.type)}: ${T('open_file', 'Open the file')}`}>
                  {isImg(doc.file_url) ? <img src={doc.file_url} alt="" loading="lazy" /> : <Page width={26} height={26} />}
                </a>
              ) : <span className="djn-thumb is-empty" aria-hidden="true"><Page width={22} height={22} /></span>}
              <b>{label(p.type)}</b>
              <span>{doc ? [doc.doc_number ? T('no', { n: doc.doc_number, defaultValue: 'No. {{n}}' }) : '', doc.expiry_date ? T('till', { date: day(doc.expiry_date), defaultValue: 'till {{date}}' }) : ''].filter(Boolean).join(' · ') || T('added', 'Added')
                : p.required ? T('not_yet', 'Not added yet') : T('optional', 'If they have one')}</span>
            </div>
          );
        })}
      </div>
      <p className="djn-note">{T('check_note', 'Open each photo and check the number and date match before you approve.')}</p>

      {made ? (
        <div className="djn-done" role="status">
          <span className="djn-done-icon" aria-hidden="true"><Check width={20} height={20} /></span>
          <div className="djn-done-text">
            <b>{T('done_title', { name: r.full_name, defaultValue: '{{name}} is a driver now' })}</b>
            {made.account ? <span>{T('done_login', 'Send the login on WhatsApp. They sign in to the Traseallo Driver app.')} <bdi dir="ltr" className="djn-mono">{made.account.username}</bdi> · <bdi dir="ltr" className="djn-mono">{made.account.password}</bdi></span>
              : <span>{T('done_no_login', 'The driver was added, but no login was made. Use Reset login on their page.')}</span>}
          </div>
          <div className="djn-actions">
            {made.account && <a className="djn-btn primary" href={waTo(r.phone, loginText)} target="_blank" rel="noopener noreferrer"><Whatsapp width={16} height={16} /> {T('send_login', 'Send the login on WhatsApp')}</a>}
            <button type="button" className="djn-btn" onClick={() => navigate(`/drivers/${made.driver.id}`)}><OpenNewWindow width={15} height={15} /> {T('open_driver', 'Open the driver')}</button>
          </div>
        </div>
      ) : r.status === 'approved' ? (
        <div className="djn-done is-quiet"><span>{T('was_approved', 'Approved.')}</span>{r.driver_id && <button type="button" className="djn-link" onClick={() => navigate(`/drivers/${r.driver_id}`)}>{T('open_driver', 'Open the driver')}</button>}</div>
      ) : r.status === 'rejected' ? (
        <div className="djn-done is-quiet"><span>{T('was_rejected', 'Rejected.')}{r.reject_reason ? ` “${r.reject_reason}”` : ''}</span></div>
      ) : (
        <>
          <div className="djn-form">
            <div className="djn-field"><span id={`djn-zones-${id}`}>{t('drivers.sheet.zones', 'Zones')}</span>
              <ZoneMultiSelect zones={zones} value={zoneIds} onChange={setZoneIds} labelledBy={`djn-zones-${id}`} disabled={busy} />
            </div>
            <div className="djn-field"><span>{T('pay', 'Pay')}</span>
              <div className="djn-pay">
                <select className="djn-input" value={payOwn ? 'own' : 'company'} onChange={e => setPayOwn(e.target.value === 'own')}>
                  <option value="company">{T('pay_company', 'The company rate')}</option>
                  <option value="own">{T('pay_own', 'Their own amount per delivery')}</option>
                </select>
                {payOwn && <input className="djn-input" type="number" min="0" step="0.01" inputMode="decimal" dir="ltr" value={payRate} onChange={e => setPayRate(e.target.value)} placeholder={currency || ''} aria-label={T('pay_own', 'Their own amount per delivery')} />}
              </div>
            </div>
          </div>
          <div className="djn-checks" role="group" aria-label={T('checks', 'Before they start')}>
            {CHECKS.map(k => (
              <label key={k} className="djn-check"><input type="checkbox" checked={r.checklist.includes(k)} onChange={() => toggleCheck(k)} /> {T(`c_${k}`, { guide: 'Watched the app guide', test_delivery: 'Test delivery done', uniform: 'Uniform and bag given' }[k])}</label>
            ))}
          </div>
          {r.status === 'needs_papers' && !asked && (
            <p className="djn-note is-warn">{T('waiting_papers', { papers: r.ask_papers.map(label).join(', '), defaultValue: 'Waiting for: {{papers}}' })}
              {' '}<a className="djn-link" href={waTo(r.phone, askText)} target="_blank" rel="noopener noreferrer"><Whatsapp width={14} height={14} /> {T('remind', 'Remind on WhatsApp')}</a></p>
          )}
          {asked && <p className="djn-note">{T('asked_note', 'Saved. Send them the message so they know.')} <a className="djn-link" href={waTo(r.phone, askText)} target="_blank" rel="noopener noreferrer"><Whatsapp width={14} height={14} /> {T('send_wa', 'Send on WhatsApp')}</a></p>}
          {mode === 'ask' && (
            <div className="djn-sub">
              <b>{T('ask_title', 'Which papers are missing or not clear?')}</b>
              <div className="djn-checks">
                {papers.map(p => (
                  <label key={p.type} className="djn-check"><input type="checkbox" checked={askTypes.includes(p.type)} onChange={() => setAskTypes(a => (a.includes(p.type) ? a.filter(x => x !== p.type) : [...a, p.type]))} /> {label(p.type)}</label>
                ))}
              </div>
              <input className="djn-input" value={note} onChange={e => setNote(e.target.value)} maxLength={500} placeholder={T('ask_note', 'A short note for them (optional)')} />
              <div className="djn-actions">
                <button type="button" className="djn-btn primary" disabled={busy || !askTypes.length} onClick={ask}>{T('ask_save', 'Ask for these')}</button>
                <button type="button" className="djn-btn" onClick={() => setMode(null)}>{t('common.cancel', 'Cancel')}</button>
              </div>
            </div>
          )}
          {mode === 'reject' && (
            <div className="djn-sub">
              <b>{T('reject_title', 'Reject this request?')}</b>
              <input className="djn-input" value={reason} onChange={e => setReason(e.target.value)} maxLength={500} placeholder={T('reject_reason', 'Why, for your team (optional)')} />
              <div className="djn-actions">
                <button type="button" className="djn-btn danger" disabled={busy} onClick={reject}><Xmark width={15} height={15} /> {T('reject_yes', 'Reject')}</button>
                <button type="button" className="djn-btn" onClick={() => setMode(null)}>{t('common.cancel', 'Cancel')}</button>
              </div>
            </div>
          )}
          {err && <p className="djn-err" role="alert"><WarningTriangle width={15} height={15} /> {err}</p>}
          {!mode && open && (
            <div className="djn-actions">
              <button type="button" className="djn-btn primary" disabled={busy} onClick={approve}>{busy ? T('approving', 'Approving…') : T('approve', 'Approve and send the login')}</button>
              <button type="button" className="djn-btn" onClick={() => setMode('ask')}>{missing.length === 1 ? T('ask_one', { paper: label(missing[0].type), defaultValue: 'Ask for the {{paper}}' }) : T('ask', 'Ask for a paper')}</button>
              <button type="button" className="djn-link is-bad" onClick={() => setMode('reject')}>{T('reject', 'Reject')}</button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
