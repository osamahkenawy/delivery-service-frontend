/**
 * JourneyBoard: Today's journey on the Tracking page (Nov 18 2026; Figma "Simplify · Tracking" K1, Tracking/StageNode).
 * The company's open orders by where they are now (waiting for a driver, going to pick up, picked up, out for delivery)
 * and what finished today (delivered; failed and returned beside them), each a button that lists its orders; under them
 * one bar with the same split and a line of totals. Counts come from GET /api/tracking/board.
 */
import { Fragment, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Clock, UserRound, Package, Truck, CircleCheck, X, Undo2, ChevronRight } from 'lucide-react';
import { STAGES } from './journey';

export const STAGE_LOOK = {
  waiting: { Icon: Clock, tone: 'amber' },
  going_to_pickup: { Icon: UserRound, tone: 'violet' },
  picked_up: { Icon: Package, tone: 'sky' },
  out_for_delivery: { Icon: Truck, tone: 'coral' },
  delivered: { Icon: CircleCheck, tone: 'green' },
  failed: { Icon: X, tone: 'rose' },
  returned: { Icon: Undo2, tone: 'slate' },
};
export const stageName = (t, key) => t(`trackPage.stage.${key}`, {
  waiting: 'Waiting for a driver', going_to_pickup: 'Going to pick up', picked_up: 'Picked up', out_for_delivery: 'Out for delivery',
  delivered: 'Delivered today', failed: 'Failed today', returned: 'Returned today',
}[key] || key);

/** "updated 12 s ago", ticking */
function Updated({ at }) {
  const { t } = useTranslation();
  const [, tick] = useState(0);
  useEffect(() => { const id = setInterval(() => tick(x => x + 1), 5000); return () => clearInterval(id); }, []);
  if (!at) return null;
  const s = Math.max(0, Math.round((Date.now() - at) / 1000));
  const text = s < 60 ? t('trackPage.updated_s', { s, defaultValue: 'updated {{s}} s ago' }) : t('trackPage.updated_m', { m: Math.round(s / 60), defaultValue: 'updated {{m}} min ago' });
  return <span className="trk-live"><i aria-hidden="true" />{t('trackPage.live', 'Live')} · {text}</span>;
}

export default function JourneyBoard({ counts, lateBy, selected, onSelect, updatedAt, loading }) {
  const { t } = useTranslation();
  const c = counts || {};
  const n = (k) => Number(c[k]) || 0;
  const fmt = (v) => Number(v || 0).toLocaleString('en-US'); // the dashboard's numbers (OrdersPage num)
  const hintOf = (k) => {
    const late = Number(lateBy?.[k]) || 0;
    if (late > 0) return { text: t('trackPage.hint_late', { count: late, defaultValue: '{{count}} running late' }), tone: 'late' };
    if (k === 'picked_up' && n('at_warehouse') > 0) return { text: t('trackPage.hint_warehouse', { count: n('at_warehouse'), defaultValue: '{{count}} at the warehouse' }) };
    return null;
  };
  const segs = [...STAGES, 'failed', 'returned'].map(k => ({ k, v: n(k) }));
  const total = segs.reduce((a, s) => a + s.v, 0);
  const delivered = n('delivered');
  const pct = total ? Math.round((delivered / total) * 100) : 0;

  const stageButton = (k) => {
    const { Icon, tone } = STAGE_LOOK[k];
    const hint = hintOf(k);
    const on = selected === k;
    return (
      <button type="button" className={`trk-stage tone-${tone}${on ? ' is-on' : ''}`} onClick={() => onSelect(k)} aria-pressed={on}>
        <span className="trk-stage-tile"><Icon size={20} aria-hidden="true" /></span>
        <span className="trk-stage-count">{loading && !counts ? '·' : fmt(n(k))}</span>
        <span className="trk-stage-label">{stageName(t, k)}</span>
        {hint && <span className={`trk-stage-hint${hint.tone === 'late' ? ' is-late' : ''}`}>{hint.text}</span>}
      </button>
    );
  };

  return (
    <section className="trk-card trk-board" aria-labelledby="trk-board-title">
      <div className="trk-board-head">
        <div>
          <h2 id="trk-board-title">{t('trackPage.board_title', 'Today\'s journey')}</h2>
          <p>{t('trackPage.board_sub', 'Open orders by where they are now, and what finished today. Pick a stage to list its orders.')}</p>
        </div>
        <Updated at={updatedAt} />
      </div>
      <div className="trk-stages">
        <div className="trk-stage-row">
          {STAGES.map((k, i) => (
            <Fragment key={k}>
              {stageButton(k)}
              {i < STAGES.length - 1 && <ChevronRight size={16} className="trk-stage-arrow trk-flip" aria-hidden="true" />}
            </Fragment>
          ))}
        </div>
        <div className="trk-problems">
          {['failed', 'returned'].map(k => {
            const { Icon, tone } = STAGE_LOOK[k];
            const on = selected === k;
            return (
              <button key={k} type="button" className={`trk-problem tone-${tone}${on ? ' is-on' : ''}`} onClick={() => onSelect(k)} aria-pressed={on}>
                <Icon size={16} aria-hidden="true" />
                <b>{fmt(n(k))}</b>
                <span>{stageName(t, k)}</span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="trk-split" role="img" aria-label={t('trackPage.split_aria', { total, defaultValue: 'How today\'s {{total}} orders split by stage' })}>
        {total ? segs.filter(s => s.v > 0).map(s => (
          <i key={s.k} className={`tone-${STAGE_LOOK[s.k].tone}`} style={{ flexGrow: s.v }} title={`${stageName(t, s.k)}: ${s.v}`} />
        )) : <i className="is-empty" />}
      </div>
      <p className="trk-split-line">
        {total
          ? t('trackPage.today_line', { total: fmt(total), delivered: fmt(delivered), pct, failed: fmt(n('failed')), returned: fmt(n('returned')),
            defaultValue: '{{total}} orders today · {{delivered}} delivered ({{pct}}%) · {{failed}} failed · {{returned}} returned' })
          : t('trackPage.today_none', 'No orders today yet.')}
      </p>
    </section>
  );
}
