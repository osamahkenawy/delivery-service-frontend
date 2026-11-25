/*
 * Stacked columns per day (or per week), with the previous period as a dashed line.
 * Same drawing rules as the Home chart: a real axis, values on hover, a table for screen readers.
 *   days:   [{ date: 'YYYY-MM-DD', <part keys>: number, <prevKey>: number|null }]
 *   parts:  [{ key, label, color }] from the bottom up
 */
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { fmtDayMonth, fmtWeekday, niceAxis, groupWeekly } from './format';

const PLOT_H = 220;

export default function ReportChart({ days, parts, prevKey, prevLabel, weekly = false, todayLast = false, valueFmt, axisFmt = String, caption }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage || i18n.language;
  const [hover, setHover] = useState(null);
  const cols = useMemo(() => (weekly ? groupWeekly(days) : days), [days, weekly]);
  const n = cols.length;
  const totalOf = (c) => parts.reduce((s, p) => s + (Number(c[p.key]) || 0), 0);
  const hasPrev = !!prevKey && cols.some(c => c[prevKey] != null);
  const max = Math.max(1, ...cols.map(totalOf), ...(hasPrev ? cols.map(c => Number(c[prevKey]) || 0) : [0]));
  const { top, step } = niceAxis(max);
  const ticks = [4, 3, 2, 1, 0].map(k => k * step);
  const y = (v) => PLOT_H - (v / top) * PLOT_H;
  const every = Math.max(1, Math.ceil(n / 7));
  const isPartial = (i) => i === n - 1 && (weekly ? cols[i].partial || todayLast : todayLast);
  const when = (c) => (weekly
    ? t('rpt.chart.week_of', 'Week of {{date}}', { date: fmtDayMonth(c.date, lang) })
    : `${fmtWeekday(c.date, lang)} ${fmtDayMonth(c.date, lang)}`);
  const xLabel = (c, i) => {
    if (i === n - 1) return todayLast && !weekly ? t('rpt.chart.today', 'Today') : fmtDayMonth(c.date, lang);
    if ((n - 1 - i) % every !== 0 || n - 1 - i < every / 2) return '';
    return fmtDayMonth(c.date, lang);
  };
  const points = hasPrev ? cols.map((c, i) => `${i + 0.5},${y(Number(c[prevKey]) || 0).toFixed(1)}`).join(' ') : '';

  return (
    <div className={`rp-plot${n > 40 ? ' is-dense' : ''}`} style={{ '--n': n }}>
      <div className="rp-plot-area" style={{ height: PLOT_H }} onMouseLeave={() => setHover(null)}>
        {ticks.map(v => (
          <div key={v} className="rp-plot-grid" style={{ top: `${y(v)}px` }}>
            <span className="rp-plot-y">{axisFmt(v)}</span>
          </div>
        ))}
        <div className="rp-plot-bars">
          {cols.map((c, i) => {
            const total = totalOf(c);
            return (
              <div key={c.date} className={`rp-bcol${hover === i ? ' is-hover' : ''}${isPartial(i) ? ' is-partial' : ''}`} onMouseEnter={() => setHover(i)}>
                {total > 0 && (
                  <div className="rp-bar" style={{ height: `${(total / top) * PLOT_H}px` }}>
                    {[...parts].reverse().map(p => {
                      const v = Number(c[p.key]) || 0;
                      return v > 0 ? <span key={p.key} style={{ height: `${(v / top) * PLOT_H}px`, background: p.color }} /> : null;
                    })}
                  </div>
                )}
                {hover === i && (
                  <span className="hm-tip rp-tip" style={{ bottom: `${Math.min((Math.max(total, hasPrev ? Number(c[prevKey]) || 0 : 0) / top) * PLOT_H, PLOT_H) + 8}px` }} role="presentation">
                    <strong>{when(c)}{isPartial(i) && !weekly ? ` · ${t('rpt.chart.so_far', 'so far')}` : ''}</strong>
                    {parts.map(p => (
                      <span key={p.key}><i className="hm-tip-dot" style={{ background: p.color }} />{p.label} · {valueFmt(Number(c[p.key]) || 0)}</span>
                    ))}
                    {hasPrev && c[prevKey] != null && <span><i className="rp-tip-dash" />{prevLabel} · {valueFmt(Number(c[prevKey]) || 0)}</span>}
                  </span>
                )}
              </div>
            );
          })}
        </div>
        {hasPrev && (
          <svg className="rp-plot-prev" viewBox={`0 0 ${n} ${PLOT_H}`} preserveAspectRatio="none" aria-hidden="true">
            <polyline points={points} fill="none" vectorEffect="non-scaling-stroke" />
          </svg>
        )}
      </div>
      <div className="rp-plot-x" aria-hidden="true">
        {cols.map((c, i) => <span key={c.date} className={`rp-plot-xl${i === n - 1 && todayLast && !weekly ? ' is-today' : ''}`}>{xLabel(c, i)}</span>)}
      </div>
      <table className="hm-sr">
        <caption>{caption}</caption>
        <thead><tr><th scope="col">{t('rpt.chart.date', 'Date')}</th>{parts.map(p => <th key={p.key} scope="col">{p.label}</th>)}{hasPrev && <th scope="col">{prevLabel}</th>}</tr></thead>
        <tbody>
          {cols.map(c => (
            <tr key={c.date}><th scope="row">{c.date}</th>{parts.map(p => <td key={p.key}>{valueFmt(Number(c[p.key]) || 0)}</td>)}{hasPrev && <td>{c[prevKey] == null ? '' : valueFmt(Number(c[prevKey]) || 0)}</td>}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Busiest hours: weekdays × two-hour blocks, darker = more orders */
export function Heatmap({ cells, peak, lang }) {
  const { t } = useTranslation();
  const blocks = cells.map(row => Array.from({ length: 12 }, (_, b) => row[b * 2] + row[b * 2 + 1]));
  const max = Math.max(1, ...blocks.flat());
  const day = (i) => {
    const d = new Date(Date.UTC(2026, 9, 26 + i, 12));
    try { return new Intl.DateTimeFormat(lang, { weekday: 'short', timeZone: 'UTC' }).format(d); } catch { return String(i); }
  };
  const hh = (h) => `${String(h).padStart(2, '0')}:00`;
  return (
    <div className="rp-heat">
      <div className="rp-heat-grid" role="table" aria-label={t('rpt.heat.title', 'Busiest hours')}>
        {blocks.map((row, d) => (
          <div key={d} className="rp-heat-row" role="row">
            <span className="rp-heat-day" role="rowheader">{day(d)}</span>
            {row.map((v, b) => (
              <span key={b} role="cell" className="rp-heat-cell" style={{ opacity: v ? Math.max(0.08, v / max) : 0.05 }}
                title={t('rpt.heat.cell', '{{day}} {{from}} to {{to}}: {{count}} orders', { day: day(d), from: hh(b * 2), to: hh((b * 2 + 2) % 24), count: v })} />
            ))}
          </div>
        ))}
        <div className="rp-heat-row rp-heat-hours" aria-hidden="true">
          <span className="rp-heat-day" />
          {Array.from({ length: 12 }, (_, b) => <span key={b} className="rp-heat-hour">{b % 2 === 0 ? String(b * 2).padStart(2, '0') : ''}</span>)}
        </div>
      </div>
      <div className="rp-heat-scale">
        <span>{t('rpt.heat.fewer', 'Fewer')}</span>
        {[0.1, 0.3, 0.5, 0.75, 1].map(o => <i key={o} style={{ opacity: o }} aria-hidden="true" />)}
        <span>{t('rpt.heat.more', 'More')}</span>
        {peak && <span className="rp-heat-peak">{t('rpt.heat.peak', 'Busiest: {{day}} {{from}} to {{to}}', { day: day(peak.weekday), from: hh(peak.hour), to: hh((peak.hour + 2) % 24) })}</span>}
      </div>
    </div>
  );
}
