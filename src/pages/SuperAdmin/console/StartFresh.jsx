/**
 * StartFresh: a company starts fresh (owner, Nov 23 2026, for Velora: "remove drivers and shippers and orders and anything
 * related to finance; keep the integration as is, the zones and the users"). Company › More actions › Start fresh.
 * What goes is chosen (owner, same day: "in admin i want to be able to choose which data i should remove and which i should
 * keep"): the orders and every money record always go; the drivers and the shippers each go only when ticked.
 * GET /super-admin/console/companies/:id/start-fresh?remove=orders,drivers shows what goes and stays; POST with the company
 * name and remove does it (lib/company-reset.js: a full backup on the server first, then one transaction).
 */
import { useEffect, useRef, useState } from 'react';
import { RotateCcw, ShieldCheck, Plug, Store, Lock } from 'lucide-react';
import { api, Btn, n0 } from './kit';
import './start-fresh.css';

// The same reading of a name as the server (lib/company-name.js): case, punctuation and "&" or "و" for "and" don't matter
const keyOf = (s) => String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/(^|\s)و(\s)/g, '$1 and $2').normalize('NFKD').replace(/\p{M}+/gu, '').replace(/[^\p{L}\p{N}]+/gu, '');
const plural = (n, one, many) => `${n0(n)} ${Number(n) === 1 ? one : many}`;
const stay = (n) => (Number(n) === 1 ? 'stays' : 'stay');
const PART_NAME = { orders: 'orders and money', drivers: 'drivers', shippers: 'shippers' };

export default function StartFreshDialog({ company, onClose, onDone }) {
  const [pick, setPick] = useState({ drivers: false, shippers: false });
  const [preview, setPreview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [details, setDetails] = useState(false);
  const asked = useRef(0);
  const remove = ['orders', ...['drivers', 'shippers'].filter((x) => pick[x])];

  useEffect(() => {
    const n = ++asked.current;
    setLoading(true); setError('');
    api(`/console/companies/${company.id}/start-fresh?remove=${remove.join(',')}`)
      .then((r) => { if (n === asked.current) setPreview(r.data); })
      .catch((e) => { if (n === asked.current) setError(e.message); })
      .finally(() => { if (n === asked.current) setLoading(false); });
  }, [company.id, pick.drivers, pick.shippers]); // eslint-disable-line react-hooks/exhaustive-deps

  // The company page reloads only when the dialog closes, so the result (the backup file) stays on screen until then
  const close = () => { if (busy) return; if (result) onDone?.(); onClose(); };
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  const ready = keyOf(typed) && keyOf(typed) === keyOf(company.name) && preview && !loading;
  const run = async () => {
    if (!ready || busy) return;
    setBusy(true); setError('');
    try {
      const r = await api(`/console/companies/${company.id}/start-fresh`, { method: 'POST', body: { confirm: typed, remove } });
      setResult(r.data);
    } catch (e) { setError(e.message || 'Nothing was removed. Try again.'); }
    setBusy(false);
  };
  const c = preview?.counts || {};
  const s = preview?.stays || {};
  const o = preview?.options || { drivers: {}, shippers: {} };
  const toggle = (k) => { if (!busy) setPick((p) => ({ ...p, [k]: !p[k] })); };
  const keptParts = (list) => ['drivers', 'shippers'].filter((x) => !list.includes(x));

  const kept = [
    s.drivers ? `${plural(s.drivers, 'driver', 'drivers')}, with their logins, papers, zones and accounting cash accounts` : null,
    s.shippers ? `${plural(s.shippers, 'shipper', 'shippers')}, with their logins, prices, senders and accounting contacts` : null,
    `${plural(s.staff_users, 'staff login', 'staff logins')}, ${plural(s.zones, 'zone', 'zones')}, ${plural(s.hubs, 'hub', 'hubs')}, ${plural(s.price_rules, 'price rule', 'price rules')}, ${plural(s.integrations, 'integration', 'integrations')}, the settings, branding and plan`,
  ].filter(Boolean);

  return (
    <div className="sx-dialog-bg" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="sx-dialog sf-dialog" role="dialog" aria-modal="true" aria-labelledby="sf-title">
        {result ? (<>
          <h3 id="sf-title"><ShieldCheck size={20} aria-hidden="true" /> {company.name} started fresh</h3>
          <p>{n0(result.rows)} rows removed: {(result.remove || ['orders', 'drivers', 'shippers']).map((x) => PART_NAME[x]).join(', ')}.
            {result.remove && keptParts(result.remove).length > 0 && ` The ${keptParts(result.remove).join(' and ')} stayed.`}</p>
          <div className="sf-box">
            <b>Backup on the server</b>
            <code>{result.backup}</code>
            <small>Everything removed is in it. Restoring it puts every row back.</small>
          </div>
          {result.stores_paused?.length > 0 && (
            <div className="sf-box warn">
              <b><Store size={16} aria-hidden="true" /> {result.stores_paused.length === 1 ? 'A store was paused' : `${result.stores_paused.length} stores were paused`}</b>
              <small>{result.stores_paused.map((x) => x.name || x.provider).join(', ')} brought orders for a shipper that is gone. Connect it to the new shipper, then turn it on again.</small>
            </div>
          )}
          <div className="sx-dialog-actions"><Btn variant="primary" onClick={close} autoFocus>Done</Btn></div>
        </>) : (<>
          <h3 id="sf-title"><RotateCcw size={20} aria-hidden="true" /> Start {company.name} fresh?</h3>
          <p>Choose what goes. A full backup is saved on the server first.</p>

          <fieldset className="sf-choices" disabled={busy}>
            <legend className="sf-sr">What goes</legend>
            <label className="sf-choice is-fixed">
              <input type="checkbox" checked readOnly disabled />
              <span>
                <b>Orders and money <Lock size={13} aria-hidden="true" /></b>
                <small>{preview ? `${plural(c.orders, 'order', 'orders')}, ${plural(c.invoices, 'invoice', 'invoices')}, and every pay line, payout, closing and wallet movement. ` : ''}Always goes: every money line hangs on an order.</small>
              </span>
            </label>
            <label className={`sf-choice${pick.drivers ? ' is-on' : ''}`}>
              <input type="checkbox" checked={pick.drivers} onChange={() => toggle('drivers')} />
              <span>
                <b>Drivers</b>
                <small>{pick.drivers
                  ? `${plural(o.drivers.drivers, 'driver', 'drivers')} and ${plural(o.drivers.logins, 'driver login', 'driver logins')} go, with their papers, zones and join link.`
                  : `Kept: ${plural(o.drivers.drivers, 'driver', 'drivers')} ${stay(o.drivers.drivers)}, with their logins. Their pay history goes with the money.`}</small>
              </span>
            </label>
            <label className={`sf-choice${pick.shippers ? ' is-on' : ''}`}>
              <input type="checkbox" checked={pick.shippers} onChange={() => toggle('shippers')} />
              <span>
                <b>Shippers</b>
                <small>{pick.shippers
                  ? `${plural(o.shippers.shippers, 'shipper', 'shippers')} and ${plural(o.shippers.logins, 'shipper login', 'shipper logins')} go, with their senders, saved addresses and own prices.`
                  : `Kept: ${plural(o.shippers.shippers, 'shipper', 'shippers')} ${stay(o.shippers.shippers)}, with their logins and prices. Their payouts and invoices go with the money.`}</small>
              </span>
            </label>
          </fieldset>

          {!preview && !error && <p className="sf-muted">Counting…</p>}
          {preview && (<>
            <div className={`sf-goes${loading ? ' is-loading' : ''}`} aria-label="What goes" aria-busy={loading}>
              {[['Orders', c.orders], ['Invoices', c.invoices], pick.drivers && ['Drivers', c.drivers], pick.shippers && ['Shippers', c.shippers],
                (pick.drivers || pick.shippers) && ['Logins', c.logins]].filter(Boolean).map(([label, v]) => (
                <div key={label}><b>{n0(v)}</b><span>{label}</span></div>
              ))}
            </div>
            <button type="button" className="sf-link" onClick={() => setDetails((v) => !v)} aria-expanded={details}>
              {details ? 'Hide the list' : `${n0(preview.rows)} rows in all: see the list`}
            </button>
            {details && (
              <ul className="sf-list">{preview.goes.map((g) => <li key={g.table}><span>{g.label}</span><b>{n0(g.rows)}</b></li>)}</ul>
            )}
            <div className="sf-box stay">
              <b>Stays as it is</b>
              {kept.map((x) => <small key={x}>{x}.</small>)}
            </div>
            <div className="sf-box stay">
              <b><Plug size={16} aria-hidden="true" /> Integrations stay connected</b>
              <small>Zoho Books and QuickBooks start again from now: only new work goes there. Nothing is deleted in them.
                {pick.shippers ? ' A store connected for one shipper is paused.' : ' Shippers keep their contacts there and their store connections.'}</small>
            </div>
          </>)}
          <label className="sx-field">Type {company.name} to confirm
            <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={company.name} autoComplete="off" disabled={busy || !preview}
              onKeyDown={(e) => { if (e.key === 'Enter') run(); }} />
          </label>
          {error && <p className="sf-error" role="alert">{error}</p>}
          <div className="sx-dialog-actions">
            <Btn onClick={close} disabled={busy}>Cancel</Btn>
            <Btn variant="danger" onClick={run} disabled={!ready || busy}>{busy ? 'Saving the backup and removing…' : 'Start fresh'}</Btn>
          </div>
        </>)}
      </div>
    </div>
  );
}
