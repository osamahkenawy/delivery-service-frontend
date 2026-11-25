/**
 * JoinDriver — a company's join link /join/:slug (release 1.9c-a, D42, D43; Figma D3 236:480; docs/drivers-1.9c-2026-11/SPEC.md).
 * Public, phone first, 12 languages: 1 name and mobile, 2 the 6 digit WhatsApp code, 3 vehicle, plate, employee or freelancer,
 * 4 the papers for the company's country (photo or PDF, number, end date), then sent to the company. Coming back with the same
 * number continues the request. API: /api/public/join/:slug (routes/driver-join-public.js). Styles: JoinDriver.css (jd-).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Check, WarningTriangle, Page, Upload, NavArrowLeft, Refresh, Whatsapp } from 'iconoir-react';
import LanguageSwitcher from '../components/LanguageSwitcher';
import PhoneInput, { getPhoneCodeForCountry } from '../components/PhoneInput';
import { VehicleIcon } from '../components/drivers/DriversList';
import './JoinDriver.css';

const API = import.meta.env.VITE_API_URL || '/api';
const VEHICLES = ['motorcycle', 'car', 'van', 'truck', 'bicycle'];
const VEHICLE_EN = { motorcycle: 'Motorcycle', car: 'Car', van: 'Van', truck: 'Truck', bicycle: 'Bicycle' };
const iso = (c) => { const s = String(c || '').toLowerCase(); return ['ae', 'uae', 'united arab emirates'].includes(s) ? 'AE' : ['sa', 'ksa', 'saudi arabia'].includes(s) ? 'SA' : ''; };
const store = {
  get: (k) => { try { return sessionStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { if (v) sessionStorage.setItem(k, v); else sessionStorage.removeItem(k); } catch { /* private mode */ } },
};

export default function JoinDriver() {
  const { t, i18n } = useTranslation();
  const dir = i18n.dir();
  const lang = i18n.resolvedLanguage || i18n.language;
  const { slug } = useParams();
  const T = (k, d, o) => t(`joinDriver.${k}`, d, o);
  const tokenKey = `join:${slug}`;

  const [company, setCompany] = useState(null);
  const [loadErr, setLoadErr] = useState('');
  const [step, setStep] = useState('start'); // start | code | details | papers | done
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [phoneCode, setPhoneCode] = useState('');
  const [code, setCode] = useState('');
  const [token, setToken] = useState(() => store.get(tokenKey) || '');
  const [req, setReq] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [wait, setWait] = useState(0);
  const timer = useRef(null);

  const call = async (path, { method = 'GET', body, form } = {}) => {
    const headers = token ? { 'X-Join-Token': token } : {};
    if (body) headers['Content-Type'] = 'application/json';
    const r = await fetch(`${API}/public/join/${encodeURIComponent(slug)}${path}`, { method, headers, body: form || (body ? JSON.stringify(body) : undefined) });
    const data = await r.json().catch(() => ({ success: false }));
    return { ...data, status: r.status };
  };
  const errText = (r) => {
    const map = {
      PAUSED: T('e_paused', 'This company is not taking new drivers right now.'),
      BAD_PHONE: T('e_phone', 'Enter your mobile number.'), BAD_NAME: T('e_name', 'Enter your full name.'),
      ALREADY_DRIVER: T('e_already', 'This number is already a driver here. Sign in to the Traseallo Driver app.'),
      APPROVED: T('e_already', 'This number is already a driver here. Sign in to the Traseallo Driver app.'),
      REJECTED: T('e_rejected', 'This company did not accept your request.'),
      WAIT: T('e_wait', 'Wait a minute before asking for a new code.'), LIMIT: T('e_limit', 'Too many codes. Try again in an hour.'),
      TOO_MANY: T('e_limit', 'Too many codes. Try again in an hour.'),
      NOT_ON_WHATSAPP: T('e_not_wa', 'This number is not on WhatsApp. Use your WhatsApp number.'),
      NOT_SENT: T('e_not_sent', 'The code could not be sent. Try again in a minute.'),
      WRONG_CODE: T('e_wrong', 'That code is not right.'), EXPIRED: T('e_expired', 'The code ended. Ask for a new one.'),
      TOO_MANY_TRIES: T('e_tries', 'Too many wrong codes. Ask for a new one.'),
      BAD_FILE: T('e_file', 'A photo (JPG, PNG, WEBP) or a PDF only.'), TOO_BIG: T('e_big', 'The file is over 8 MB.'),
      NO_FILE: T('e_no_file', 'Add a photo or a PDF of the paper.'), BAD_DATE: T('e_date', 'Check the end date.'),
      BAD_VEHICLE: T('e_vehicle', 'Choose your vehicle.'), BAD_EMAIL: T('e_email', 'Check the email.'),
      BAD_TOKEN: T('e_token', 'Your session ended. Start again with your number.'), CLOSED: T('e_closed', 'This request is closed.'),
    };
    return map[r?.code] || T('e_generic', 'Something went wrong. Please try again.');
  };

  useEffect(() => {
    let live = true;
    fetch(`${API}/public/join/${encodeURIComponent(slug)}`).then(r => r.json()).then(d => {
      if (!live) return;
      if (d?.success) { setCompany(d.data); setPhoneCode(getPhoneCodeForCountry(d.data.country)); }
      else setLoadErr('notfound');
    }).catch(() => live && setLoadErr('error'));
    return () => { live = false; };
  }, [slug]);

  // Coming back (same tab): continue where the request is
  useEffect(() => {
    if (!token || !company) return;
    call('/request').then(r => {
      if (r.success) { setReq(r.data); setStep(r.data.status === 'sent' ? 'done' : r.data.vehicle_type ? 'papers' : 'details'); }
      else { setToken(''); store.set(tokenKey, ''); }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [company]);

  useEffect(() => () => clearInterval(timer.current), []);
  const startWait = () => { setWait(60); clearInterval(timer.current); timer.current = setInterval(() => setWait(w => { if (w <= 1) { clearInterval(timer.current); return 0; } return w - 1; }), 1000); };
  const fullPhone = `${phoneCode} ${phone}`.trim();

  const sendCode = async (e) => {
    e?.preventDefault();
    setErr(''); setBusy(true);
    const r = await call('/code', { method: 'POST', body: { name, phone: fullPhone, lang } }).catch(() => null);
    setBusy(false);
    if (r?.success) { setStep('code'); setCode(''); startWait(); } else setErr(errText(r));
  };
  const checkCode = async (e) => {
    e?.preventDefault();
    setErr(''); setBusy(true);
    const r = await call('/check', { method: 'POST', body: { phone: fullPhone, code, name, lang } }).catch(() => null);
    setBusy(false);
    if (r?.success) {
      setToken(r.data.token); store.set(tokenKey, r.data.token); setReq(r.data.request);
      setStep(r.data.request.status === 'sent' ? 'done' : r.data.request.vehicle_type ? 'papers' : 'details');
    } else setErr(r?.code === 'WRONG_CODE' && r.tries_left != null ? `${errText(r)} ${T('tries_left', { count: r.tries_left, defaultValue: 'Tries left: {{count}}' })}` : errText(r));
  };

  if (loadErr) {
    return (
      <div className="jd" dir={dir}>
        <main className="jd-main"><div className="jd-card jd-center" role="alert">
          <span className="jd-badge is-bad"><WarningTriangle width={22} height={22} /></span>
          <h1>{loadErr === 'notfound' ? T('notfound_title', 'This link is not valid') : T('error_title', 'The page did not load')}</h1>
          <p>{loadErr === 'notfound' ? T('notfound_body', 'Ask the company for their join link again.') : T('error_body', 'Check your connection and try again.')}</p>
        </div></main>
      </div>
    );
  }
  if (!company) return <div className="jd" dir={dir}><main className="jd-main"><div className="jd-card jd-skel" aria-busy="true" /></main></div>;

  const initials = String(company.name || '?').split(/\s+/).map(w => Array.from(w)[0] || '').slice(0, 2).join('').toUpperCase();
  const steps = ['start', 'details', 'papers'];
  const stepIndex = step === 'code' ? 0 : steps.indexOf(step);

  return (
    <div className="jd" dir={dir}>
      <header className="jd-top">
        <div className="jd-brand">
          {company.logo ? <img className="jd-logo" src={company.logo} alt="" /> : <span className="jd-logo jd-logo--initials" aria-hidden="true">{initials}</span>}
          <span className="jd-brand-text"><strong>{company.name}</strong><span>{T('top_sub', 'Driver sign up')}</span></span>
        </div>
        <LanguageSwitcher variant="compact" className="jd-lang" />
      </header>
      <main className="jd-main">
        {step !== 'done' && (
          <ol className="jd-steps" aria-label={T('steps', 'Steps')}>
            {[T('s1', 'Your number'), T('s2', 'Vehicle'), T('s3', 'Papers')].map((l, i) => (
              <li key={l} className={i < stepIndex ? 'is-done' : i === stepIndex ? 'is-on' : ''} aria-current={i === stepIndex ? 'step' : undefined}>
                <span className="jd-step-n">{i < stepIndex ? <Check width={14} height={14} /> : i + 1}</span><span>{l}</span>
              </li>
            ))}
          </ol>
        )}

        {company.paused && step === 'start' ? (
          <div className="jd-card jd-center"><span className="jd-badge"><WarningTriangle width={22} height={22} /></span>
            <h1>{T('paused_title', { company: company.name, defaultValue: '{{company}} is not taking new drivers right now' })}</h1>
            <p>{T('paused_body', 'Try again later, or ask the company.')}</p></div>
        ) : step === 'start' ? (
          <form className="jd-card" onSubmit={sendCode}>
            <h1>{T('title', { company: company.name, defaultValue: 'Drive with {{company}}' })}</h1>
            <p className="jd-lead">{T('lead', 'Sign up in a few minutes: your number, your vehicle and photos of your papers. The company checks them and sends your login.')}</p>
            <label className="jd-field"><span>{T('name', 'Full name')}</span>
              <input className="jd-input" value={name} onChange={e => setName(e.target.value)} autoComplete="name" required minLength={2} maxLength={120} />
            </label>
            <div className="jd-field"><span id="jd-phone-l">{T('phone', 'WhatsApp number')}</span>
              <PhoneInput value={phone} onChange={setPhone} phoneCode={phoneCode} onPhoneCodeChange={setPhoneCode} required aria-labelledby="jd-phone-l" />
            </div>
            {err && <p className="jd-err" role="alert"><WarningTriangle width={15} height={15} /> {err}</p>}
            <button type="submit" className="jd-btn primary" disabled={busy || name.trim().length < 2 || phone.replace(/\D/g, '').length < 6}>
              <Whatsapp width={18} height={18} /> {busy ? T('sending', 'Sending…') : T('send_code', 'Send me a code on WhatsApp')}
            </button>
            <p className="jd-note">{T('privacy', { company: company.name, defaultValue: 'Only {{company}} sees what you send here.' })}</p>
          </form>
        ) : step === 'code' ? (
          <form className="jd-card" onSubmit={checkCode}>
            <h1>{T('code_title', 'Enter the code')}</h1>
            <p className="jd-lead">{T('code_lead', { phone: '⁦' + fullPhone + '⁩', defaultValue: 'We sent a 6 digit code on WhatsApp to {{phone}}.' })}</p>
            <input className="jd-input jd-code" dir="ltr" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code}
              onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} aria-label={T('code_title', 'Enter the code')} autoFocus />
            {err && <p className="jd-err" role="alert"><WarningTriangle width={15} height={15} /> {err}</p>}
            <button type="submit" className="jd-btn primary" disabled={busy || code.length !== 6}>{busy ? T('checking', 'Checking…') : T('check', 'Continue')}</button>
            <div className="jd-row-links">
              <button type="button" className="jd-link" onClick={() => { setStep('start'); setErr(''); }}><NavArrowLeft width={15} height={15} /> {T('change_number', 'Change number')}</button>
              <button type="button" className="jd-link" disabled={wait > 0 || busy} onClick={sendCode}>
                <Refresh width={15} height={15} /> {wait > 0 ? T('resend_in', { s: wait, defaultValue: 'New code in {{s}} s' }) : T('resend', 'Send a new code')}
              </button>
            </div>
          </form>
        ) : step === 'details' ? (
          <Details req={req} T={T} t={t} call={call} errText={errText} onSaved={(v) => { setReq(v); setStep('papers'); }} />
        ) : step === 'papers' ? (
          <Papers company={company} req={req} T={T} call={call} errText={errText} onChange={setReq} onBack={() => setStep('details')}
            onSent={(v) => { setReq(v); setStep('done'); }} />
        ) : (
          <div className="jd-card jd-center">
            <span className="jd-badge is-ok"><Check width={24} height={24} /></span>
            <h1>{T('done_title', { company: company.name, defaultValue: 'Sent to {{company}}' })}</h1>
            <p>{T('done_body', 'They check your papers and send your login on WhatsApp. Then download the Traseallo Driver app and sign in.')}</p>
            <button type="button" className="jd-btn" onClick={() => setStep('papers')}><Page width={16} height={16} /> {T('add_more', 'Add or change papers')}</button>
          </div>
        )}
      </main>
    </div>
  );
}

function Details({ req, T, t, call, errText, onSaved }) {
  const [vehicle, setVehicle] = useState(req?.vehicle_type || '');
  const [plate, setPlate] = useState(req?.vehicle_plate || '');
  const [works, setWorks] = useState(req?.works_as || '');
  const [email, setEmail] = useState(req?.email || '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const save = async (e) => {
    e.preventDefault();
    if (!vehicle) { setErr(T('e_vehicle', 'Choose your vehicle.')); return; }
    setBusy(true); setErr('');
    const r = await call('/request', { method: 'PUT', body: { vehicle_type: vehicle, vehicle_plate: plate, works_as: works || null, email } }).catch(() => null);
    setBusy(false);
    if (r?.success) onSaved(r.data); else setErr(errText(r));
  };
  return (
    <form className="jd-card" onSubmit={save}>
      <h1>{T('vehicle_title', 'Your vehicle')}</h1>
      <div className="jd-vehicles" role="radiogroup" aria-label={T('vehicle_title', 'Your vehicle')}>
        {VEHICLES.map(v => (
          <button key={v} type="button" role="radio" aria-checked={vehicle === v} className={`jd-vehicle${vehicle === v ? ' on' : ''}`} onClick={() => setVehicle(v)}>
            <VehicleIcon type={v} size="sm" /><span>{t(`drivers.vehicle.${v}`, { defaultValue: VEHICLE_EN[v] })}</span>
          </button>
        ))}
      </div>
      <label className="jd-field"><span>{T('plate', 'Plate number')}</span><input className="jd-input" dir="ltr" value={plate} onChange={e => setPlate(e.target.value)} maxLength={50} /></label>
      <div className="jd-field"><span id="jd-works-l">{T('works_as', 'You work as')}</span>
        <div className="jd-chips" role="radiogroup" aria-labelledby="jd-works-l">
          {[['employee', T('employee', 'Employee')], ['freelancer', T('freelancer', 'Freelancer')]].map(([k, l]) => (
            <button key={k} type="button" role="radio" aria-checked={works === k} className={`jd-chip${works === k ? ' on' : ''}`} onClick={() => setWorks(k)}>{l}</button>
          ))}
        </div>
      </div>
      <label className="jd-field"><span>{T('email', 'Email (optional)')}</span><input className="jd-input" type="email" dir="ltr" value={email} onChange={e => setEmail(e.target.value)} /></label>
      {err && <p className="jd-err" role="alert"><WarningTriangle width={15} height={15} /> {err}</p>}
      <button type="submit" className="jd-btn primary" disabled={busy}>{busy ? T('saving', 'Saving…') : T('next', 'Next: papers')}</button>
    </form>
  );
}

function Papers({ company, req, T, call, errText, onChange, onBack, onSent }) {
  const country = iso(company.country);
  const label = (type) => ({
    license: T('p_license', 'Driving licence'),
    national_id: country === 'AE' ? T('p_eid', 'Emirates ID') : country === 'SA' ? T('p_iqama', 'ID or iqama') : T('p_id', 'ID card'),
    registration: country === 'SA' ? T('p_istimara', 'Vehicle registration (istimara)') : T('p_registration', 'Vehicle registration'),
    visa: T('p_visa', 'Visa'),
  }[type] || type);
  const have = useMemo(() => new Map((req?.papers || []).map(p => [p.doc_type, p])), [req]);
  const asked = new Set(req?.ask_papers || []);
  const missingRequired = company.papers.filter(p => p.required && !have.has(p.type)).length;
  const [open, setOpen] = useState(() => company.papers.find(p => !have.has(p.type))?.type || null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const send = async () => {
    setBusy(true); setErr('');
    const r = await call('/request', { method: 'PUT', body: { submit: true } }).catch(() => null);
    setBusy(false);
    if (r?.success) onSent(r.data); else setErr(errText(r));
  };
  return (
    <div className="jd-card">
      <h1>{T('papers_title', 'Photos of your papers')}</h1>
      <p className="jd-lead">{T('papers_lead', 'A clear photo of each paper, with its number and end date.')}</p>
      {req?.status === 'needs_papers' && (
        <div className="jd-asked" role="status">
          <strong>{T('asked_title', { company: company.name, defaultValue: '{{company}} asked for:' })}</strong> {[...asked].map(label).join(', ')}
          {req.note_to_driver && <p dir="auto">“{req.note_to_driver}”</p>}
        </div>
      )}
      <ul className="jd-papers">
        {company.papers.map(p => (
          <PaperRow key={p.type} paper={p} label={label(p.type)} saved={have.get(p.type)} asked={asked.has(p.type)} open={open === p.type}
            onOpen={() => setOpen(open === p.type ? null : p.type)} T={T} call={call} errText={errText}
            onSaved={(v) => { onChange(v); setOpen(company.papers.find(x => !v.papers.some(s => s.doc_type === x.type))?.type || null); }} />
        ))}
      </ul>
      {missingRequired > 0 && <p className="jd-note">{T('missing_note', { count: missingRequired, defaultValue: 'Missing papers: {{count}}. You can send now and add them later through this link.' })}</p>}
      {err && <p className="jd-err" role="alert"><WarningTriangle width={15} height={15} /> {err}</p>}
      <div className="jd-actions">
        <button type="button" className="jd-btn" onClick={onBack}><NavArrowLeft width={16} height={16} /> {T('back', 'Back')}</button>
        <button type="button" className="jd-btn primary" disabled={busy || !have.size} onClick={send}>
          {busy ? T('sending', 'Sending…') : T('send', { company: company.name, defaultValue: 'Send to {{company}}' })}
        </button>
      </div>
    </div>
  );
}

function PaperRow({ paper, label, saved, asked, open, onOpen, T, call, errText, onSaved }) {
  const { i18n } = useTranslation();
  const day = (s) => { try { return new Intl.DateTimeFormat(`${i18n.resolvedLanguage || i18n.language}-u-nu-latn`, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${s}T12:00:00Z`)); } catch { return s; } };
  const [file, setFile] = useState(null);
  const [num, setNum] = useState(saved?.doc_number || '');
  const [ends, setEnds] = useState(saved?.expiry_date || '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const today = new Date().toISOString().slice(0, 10);
  const save = async () => {
    if (!file) { setErr(T('e_no_file', 'Add a photo or a PDF of the paper.')); return; }
    if (file.size > 8 * 1024 * 1024) { setErr(T('e_big', 'The file is over 8 MB.')); return; }
    setBusy(true); setErr('');
    const form = new FormData();
    form.append('doc_type', paper.type); form.append('doc_number', num); if (ends) form.append('expiry_date', ends); form.append('file', file);
    const r = await call('/papers', { method: 'POST', form }).catch(() => null);
    setBusy(false);
    if (r?.success) { setFile(null); onSaved(r.data); } else setErr(errText(r));
  };
  return (
    <li className={`jd-paper${saved ? ' is-saved' : ''}${asked ? ' is-asked' : ''}`}>
      <button type="button" className="jd-paper-head" onClick={onOpen} aria-expanded={open}>
        <span className={`jd-paper-icon${saved ? ' is-ok' : ''}`} aria-hidden="true">{saved ? <Check width={16} height={16} /> : <Page width={16} height={16} />}</span>
        <span className="jd-paper-text">
          <strong>{label}</strong>
          <span>{saved ? [saved.doc_number, saved.expiry_date ? T('until', { date: day(saved.expiry_date), defaultValue: 'until {{date}}' }) : ''].filter(Boolean).join(' · ') || T('added', 'Added')
            : paper.required ? T('required', 'Needed') : T('optional', 'If you have one')}</span>
        </span>
        <span className="jd-paper-act">{saved ? T('change', 'Change') : T('add', 'Add')}</span>
      </button>
      {open && (
        <div className="jd-paper-form">
          <label className="jd-file">
            <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={e => setFile(e.target.files?.[0] || null)} />
            <span><Upload width={16} height={16} /> {file ? file.name : T('pick_file', 'Take a photo or choose a file')}</span>
          </label>
          <div className="jd-two">
            <label className="jd-field"><span>{T('number', 'Number')}</span><input className="jd-input" dir="ltr" value={num} onChange={e => setNum(e.target.value)} maxLength={80} /></label>
            <label className="jd-field"><span>{T('ends', 'End date')}</span><input className="jd-input" type="date" min={today} value={ends} onChange={e => setEnds(e.target.value)} /></label>
          </div>
          {err && <p className="jd-err" role="alert"><WarningTriangle width={15} height={15} /> {err}</p>}
          <button type="button" className="jd-btn primary" disabled={busy} onClick={save}>{busy ? T('saving', 'Saving…') : T('save_paper', 'Save this paper')}</button>
        </div>
      )}
    </li>
  );
}
