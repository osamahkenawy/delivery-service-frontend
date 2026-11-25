/*
 * "Orders — last 7 days": stacked columns per company day — delivered (navy)
 * under created-but-not-delivered (navy/200) — on a real axis, with today in
 * coral and marked. 30 columns on the 30-day range.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { fmtNumber, fmtWeekday, fmtDayMonth, niceAxis } from './format';

const PLOT_H = 170; // px from the top gridline to the zero line

export default function OrdersChart({ days }) {
  const { t, i18n } = useTranslation();
  const [hover, setHover] = useState(null);
  const lang = i18n.resolvedLanguage || i18n.language;
  const n = days.length;
  const { top, step } = niceAxis(Math.max(...days.map(d => d.created)));
  const ticks = [4, 3, 2, 1, 0].map(k => k * step);
  const wide = n > 7;

  const label = (d, i) => {
    if (!wide) return fmtWeekday(d.date, lang);
    return (n - 1 - i) % 5 === 0 ? fmtDayMonth(d.date, lang) : '';
  };
  const describe = (d) => t('home.chart.tooltip', '{{date}}: {{created}} created · {{delivered}} delivered', {
    date: `${fmtWeekday(d.date, lang)} ${fmtDayMonth(d.date, lang)}`,
    created: fmtNumber(d.created),
    delivered: fmtNumber(d.delivered),
  });

  return (
    <div className={`hm-plot${wide ? ' is-wide' : ''}`} style={{ '--n': n }}>
      <div className="hm-plot-area" onMouseLeave={() => setHover(null)}>
        {ticks.map((v) => (
          <div key={v} className="hm-plot-grid" style={{ top: `${PLOT_H - (v / top) * PLOT_H}px` }}>
            <span className="hm-plot-y">{fmtNumber(v)}</span>
          </div>
        ))}
        <div className="hm-plot-bars">
          {days.map((d, i) => {
            const isToday = i === n - 1;
            const total = (d.created / top) * PLOT_H;
            const done = Math.min(d.delivered, d.created);
            const doneH = (done / top) * PLOT_H;
            const restH = Math.max(0, total - doneH);
            return (
              <div
                key={d.date}
                className={`hm-col${isToday ? ' is-today' : ''}${hover === i ? ' is-hover' : ''}`}
                onMouseEnter={() => setHover(i)}
                title={describe(d)}
              >
                {d.created > 0 && (
                  <div className="hm-bar" style={{ height: `${total}px` }}>
                    {restH > 0 && <span className="hm-bar-rest" style={{ height: `${restH}px` }} />}
                    {doneH > 0 && <span className="hm-bar-done" style={{ height: `${doneH}px` }} />}
                  </div>
                )}
                {isToday && (
                  <span className="hm-today" style={{ bottom: `${Math.min(total + 6, PLOT_H - 2)}px` }}>
                    {t('home.chart.today', 'Today')}
                  </span>
                )}
                {hover === i && (
                  <span className="hm-tip" style={{ bottom: `${Math.min(total, PLOT_H) + 8}px` }} role="presentation">
                    <strong>{fmtWeekday(d.date, lang)} {fmtDayMonth(d.date, lang)}</strong>
                    <span><i className="hm-tip-dot is-done" />{t('home.chart.delivered', 'Delivered')} · {fmtNumber(d.delivered)}</span>
                    <span><i className="hm-tip-dot" />{t('home.chart.created', 'Created')} · {fmtNumber(d.created)}</span>
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>
      <div className="hm-plot-x" aria-hidden="true">
        {days.map((d, i) => (
          <span key={d.date} className={`hm-plot-xl${i === n - 1 ? ' is-today' : ''}`}>{label(d, i)}</span>
        ))}
      </div>
      <table className="hm-sr">
        <caption>{t('home.chart.delivered', 'Delivered')} / {t('home.chart.created', 'Created')}</caption>
        <tbody>
          {days.map(d => (
            <tr key={d.date}><th scope="row">{d.date}</th><td>{d.created}</td><td>{d.delivered}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
