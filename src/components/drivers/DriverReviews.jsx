/**
 * DriverReviews — the driver drawer's Reviews tab (release 1.9a, D50): the customers' average and count (the average of
 * every rated order, recalculated on each new rating), the last 30 days, the star spread and the latest reviews with their
 * quick tags, comment, order and who gave it (the customer from the tracking link, or the team).
 * GET /api/drivers/:id/ratings. Styles: DriversList.css (drv-rv-*).
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StarSolid, Star, ChatBubble } from 'iconoir-react';
import api from '../../lib/api';
import { formatServerDate } from '../../lib/dates';
import { RatingStars } from './DriversList';

const TAG_EN = {
  on_time: 'On time', friendly: 'Friendly', careful: 'Careful with the parcel',
  late: 'Late', rude: 'Rude', damaged: 'Parcel damaged', no_call: 'Did not call',
};
const GOOD = new Set(['on_time', 'friendly', 'careful']);

export default function DriverReviews({ driverId }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage || i18n.language;
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [all, setAll] = useState(false);

  useEffect(() => {
    let live = true;
    setData(null); setError(false); setAll(false);
    api.get(`/drivers/${driverId}/ratings`)
      .then(r => { if (!live) return; if (r?.success) setData(r); else setError(true); })
      .catch(() => { if (live) setError(true); });
    return () => { live = false; };
  }, [driverId]);

  if (error) return <p className="drl-rv-empty">{t('drivers.reviews.load_failed', 'Reviews did not load. Try again in a moment.')}</p>;
  if (!data) return <div className="drl-rv-skel" aria-busy="true"><div className="skeleton-pulse" /><div className="skeleton-pulse" /></div>;

  const total = data.total_ratings || 0;
  if (!total) {
    return (
      <div className="drl-rv-none">
        <span className="drl-rv-none-icon" aria-hidden="true"><StarSolid width={22} height={22} /></span>
        <b>{t('drivers.reviews.none_title', 'No reviews yet')}</b>
        <span>{t('drivers.reviews.none_body', 'Customers rate the driver from their tracking link once the order is delivered. The rating shows here and on the Drivers list.')}</span>
      </div>
    );
  }
  const list = all ? data.ratings : data.ratings.slice(0, 10);
  const max = Math.max(1, ...Object.values(data.distribution || {}));
  return (
    <div className="drl-rv">
      <div className="drl-rv-sum">
        <div className="drl-rv-avg">
          <b>{Number(data.average).toFixed(1)}</b>
          <RatingStars rating={{ avg: data.average, count: total }} size={15} showCount={false} bare />
          <span>{t('drivers.reviews.from', { count: total, n: total.toLocaleString('en-US'), defaultValue: 'From {{n}} rated orders' })}</span>
          {data.average_30d != null && (
            <span className="drl-rv-30">{t('drivers.reviews.last_30', { avg: Number(data.average_30d).toFixed(1), n: data.count_30d, defaultValue: 'Last 30 days: {{avg}} from {{n}}' })}</span>
          )}
        </div>
        <ol className="drl-rv-bars" aria-label={t('drivers.reviews.spread', 'Stars given')}>
          {[5, 4, 3, 2, 1].map(s => {
            const n = data.distribution?.[s] || 0;
            return (
              <li key={s}>
                <span className="drl-rv-bar-k">{s}<StarSolid width={11} height={11} aria-hidden="true" /></span>
                <span className="drl-rv-bar"><span className={s <= 2 ? 'is-low' : ''} style={{ width: `${(n / max) * 100}%` }} /></span>
                <span className="drl-rv-bar-n">{n}</span>
              </li>
            );
          })}
        </ol>
      </div>
      <ul className="drl-rv-list">
        {list.map(r => (
          <li key={r.order_id}>
            <div className="drl-rv-row">
              <span className="drl-stars" aria-label={t('drivers.reviews.stars_aria', { n: r.rating, defaultValue: '{{n}} of 5 stars' })}>
                {[1, 2, 3, 4, 5].map(i => (i <= r.rating ? <StarSolid key={i} width={13} height={13} className="on" /> : <Star key={i} width={13} height={13} />))}
              </span>
              <span className="drl-rv-meta">
                {[r.order_number, r.rated_at ? formatServerDate(r.rated_at, { day: 'numeric', month: 'short' }, lang) : '',
                  r.source === 'team' ? t('drivers.reviews.by_team', 'Added by the team') : t('drivers.reviews.by_customer', 'Customer')].filter(Boolean).join(' · ')}
              </span>
            </div>
            {r.tags?.length > 0 && (
              <div className="drl-rv-tags">
                {r.tags.map(k => <span key={k} className={`drl-chip ${GOOD.has(k) ? 'is-ok' : 'is-bad'}`}>{t(`drivers.reviews.tag.${k}`, TAG_EN[k] || k)}</span>)}
              </div>
            )}
            {r.comment && <p className="drl-rv-comment" dir="auto"><ChatBubble width={13} height={13} aria-hidden="true" /> {r.comment}</p>}
          </li>
        ))}
      </ul>
      {!all && data.ratings.length > 10 && (
        <button type="button" className="drl-rv-more" onClick={() => setAll(true)}>
          {t('drivers.reviews.show_all', { n: data.ratings.length, defaultValue: 'Show all {{n}}' })}
        </button>
      )}
    </div>
  );
}
