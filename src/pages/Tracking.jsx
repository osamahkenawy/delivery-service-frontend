/**
 * Tracking (Nov 18 2026): the staff page to find any order fast and see where it is right now. Owner: "add tracking page
 * and also in sidebar. the tracking should be catchy and can track the orders in a very nice way and easy". Figma RMbN
 * "Simplify · Tracking" 591:5 (K1 find an order, K2 on its way, K3 delivered, K4 could not deliver, P1 phone);
 * docs/tracking-staff-2026-11. Its own sidebar item under Orders (shell/navConfig.js), module 'shipment-tracking'.
 *   /tracking       the big search box, Today's journey (GET /api/tracking/board) and the picked stage's orders
 *   /tracking/:id   one order (components/tracking/staff/OrderView)
 * ?stage= keeps the picked stage in the address; ?q= (old /shipment-tracking links) searches at once.
 */
import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { History } from 'lucide-react';
import api from '../lib/api';
import { AuthContext } from '../context/AuthContext';
import TrackSearch from '../components/tracking/staff/TrackSearch';
import JourneyBoard from '../components/tracking/staff/JourneyBoard';
import StageList from '../components/tracking/staff/StageList';
import OrderView from '../components/tracking/staff/OrderView';
import { ALL_STAGES, readRecent } from '../components/tracking/staff/journey';
import './Tracking.css';

/** The hero's picture: a shop, a dashed road and the door, with the van on its way (icons only, no photos) */
function HeroArt() {
  const ico = (paths) => <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{paths}</svg>;
  return (
    <div className="trk-hero-art" aria-hidden="true">
      <svg className="trk-hero-road" viewBox="0 0 300 150" preserveAspectRatio="none">
        <path d="M 32 118 C 100 118 112 52 170 58 C 222 64 236 30 270 30" />
      </svg>
      <span className="trk-hero-pin is-shop">{ico(<><path d="m2 7 4.41-4.41A2 2 0 0 1 7.83 2h8.34a2 2 0 0 1 1.42.59L22 7" /><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" /><path d="M2 7h20" /><path d="M15 22v-4a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4" /></>)}</span>
      <span className="trk-hero-pin is-van">{ico(<><path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2" /><path d="M15 18H9" /><path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14" /><circle cx="17" cy="18" r="2" /><circle cx="7" cy="18" r="2" /></>)}</span>
      <span className="trk-hero-pin is-door">{ico(<><path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8" /><path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></>)}</span>
    </div>
  );
}

function TrackingHome({ onOpen }) {
  const { t } = useTranslation();
  const { tenant } = useContext(AuthContext);
  const [sp, setSp] = useSearchParams();
  const stage = ALL_STAGES.includes(sp.get('stage')) ? sp.get('stage') : 'out_for_delivery';
  const q = sp.get('q') || '';
  const [board, setBoard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [updatedAt, setUpdatedAt] = useState(null);
  const [recent] = useState(() => readRecent(tenant?.id));
  const seq = useRef(0);

  const load = useCallback(async () => {
    const mine = ++seq.current;
    setLoading(true);
    try {
      const r = await api.get('/tracking/board', { params: { stage, limit: showAll ? 100 : 30 } });
      if (mine !== seq.current) return;
      if (r?.success) { setBoard(r.data); setFailed(false); setUpdatedAt(Date.now()); } else setFailed(true);
    } catch {
      if (mine === seq.current) setFailed(true);
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, [stage, showAll]);

  useEffect(() => { load(); }, [load]);
  // Every 30 s while the page is in view, and at once when it comes back into view
  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden) load(); }, 30000);
    const onVis = () => { if (!document.hidden) load(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', onVis); };
  }, [load]);

  const pick = (k) => {
    setShowAll(false);
    setSp(prev => { const n = new URLSearchParams(prev); n.set('stage', k); n.delete('q'); return n; }, { replace: true });
  };
  const listReady = board?.stage === stage;

  return (
    <div className="trk trk--home">
      <header className="trk-head">
        <h1>{t('trackPage.title', 'Tracking')}</h1>
        <p>{t('trackPage.subtitle', 'Find any order and see where it is right now')}</p>
      </header>

      <section className="trk-hero" aria-labelledby="trk-hero-title">
        <div className="trk-hero-main">
          <small className="trk-over">{t('trackPage.hero_over', 'Track an order')}</small>
          <h2 id="trk-hero-title">{t('trackPage.hero_title', 'Where is the order?')}</h2>
          <TrackSearch variant="hero" initialQuery={q} autoRun={!!q} onOpen={onOpen} />
          {recent.length > 0 && (
            <div className="trk-recent">
              <span><History size={14} aria-hidden="true" />{t('trackPage.recent', 'Recent')}</span>
              {recent.map(r => (
                <button key={r.id} type="button" className="trk-recent-chip" onClick={() => onOpen(r.id)} dir="ltr">{r.number}</button>
              ))}
            </div>
          )}
        </div>
        <HeroArt />
      </section>

      <JourneyBoard counts={board?.counts} lateBy={board?.late_by_stage} selected={stage} onSelect={pick} updatedAt={updatedAt} loading={loading} />

      <StageList
        stage={stage}
        orders={listReady ? board.orders : []}
        total={board?.counts?.[stage] ?? 0}
        loading={loading && !listReady}
        failed={failed && !board}
        onRetry={load}
        onOpen={onOpen}
        showAll={showAll}
        onShowAll={() => setShowAll(true)}
      />
    </div>
  );
}

export default function Tracking() {
  const { id } = useParams();
  const navigate = useNavigate();
  const open = useCallback((oid, { replace = false } = {}) => navigate(`/tracking/${encodeURIComponent(oid)}`, { replace }), [navigate]);
  if (id) return <OrderView key={id} id={id} onTrack={open} />;
  return <TrackingHome onOpen={open} />;
}
