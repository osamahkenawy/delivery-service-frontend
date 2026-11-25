/**
 * AI-4 (Figma RMbN "AI-3 and AI-4 · attachments" C6): "Match with Traseallo AI" in the column step of Upload orders and of
 * Operations › Import. Sends the headers and the first 5 rows (POST /ai/import-columns) and applies the match: a field the
 * AI matched takes that column, a column the AI gave to another field leaves its old field, the rest stays as it was.
 * The person checks the columns before going on. Shown only when the company has Traseallo AI on (import_columns).
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2, CircleCheck, TriangleAlert } from 'lucide-react';
import ClaudeMark from './ClaudeMark';
import { aiStatus, aiFeatureOn, aiMatchColumns } from '../../lib/aiAssistant';
import './FillFromMessage.css';

const ERRORS = { limit: 'err_limit', daily_limit: 'err_daily', person_limit: 'err_person', paused: 'err_paused', busy: 'err_busy', timeout: 'err_timeout', refused: 'err_refused', off: 'off', not_configured: 'unavailable' };

/** The small "AI" tag beside a column the AI matched */
export function AiTag({ title }) {
  return <span className="aif-tag" title={title}><ClaudeMark size={9} />AI</span>;
}

export default function AiColumnMatch({ headers, rows, fields, mapping, onApply }) {
  const { t } = useTranslation();
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null); // { added, total } | { error }
  useEffect(() => { let live = true; aiStatus().then((s) => { if (live) setOn(aiFeatureOn(s, 'import_columns')); }); return () => { live = false; }; }, []);
  useEffect(() => { setDone(null); }, [headers]);
  if (!on || !headers?.length) return null;

  const run = async () => {
    if (busy) return;
    setBusy(true); setDone(null);
    const r = await aiMatchColumns({ headers, rows, fields: fields.map((f) => ({ key: f.key, label: f.label, hint: f.hint || '', required: !!f.required })) });
    setBusy(false);
    if (!r?.success) { setDone({ error: r?.message && !ERRORS[r?.code] ? r.message : t(`aiPanel.${ERRORS[r?.code] || 'error'}`) }); return; }
    const ai = r.data?.mapping || {};
    const taken = new Set(Object.values(ai));
    const next = {};
    for (const [k, h] of Object.entries(mapping || {})) if (h && !taken.has(h) && !ai[k]) next[k] = h;
    Object.assign(next, ai);
    const before = new Set(Object.entries(mapping || {}).filter(([, h]) => h).map(([k, h]) => `${k}=${h}`));
    const changed = Object.entries(ai).filter(([k, h]) => !before.has(`${k}=${h}`)).map(([k]) => k);
    onApply(next, new Set(changed));
    setDone({ added: changed.length, unsure: (r.data?.unsure || []).length });
  };

  return (
    <div className="aif aicm">
      <button type="button" className="aif-open" onClick={run} disabled={busy}>
        {busy ? <Loader2 size={15} className="aif-spin" aria-hidden="true" /> : <ClaudeMark size={15} />}
        {busy ? t('aiImport.matching', 'Matching the columns') : t('aiImport.match', 'Match with Traseallo AI')}
      </button>
      {done?.error && <p className="aif-line warn" role="alert"><TriangleAlert size={15} aria-hidden="true" />{done.error}</p>}
      {done && !done.error && (
        <p className="aif-line ok" role="status"><CircleCheck size={15} aria-hidden="true" />
          {done.added > 0 ? t('aiImport.matched', { count: done.added, defaultValue: `Traseallo AI matched ${done.added} more columns. Check them before you go on.` })
            : t('aiImport.nothing_new', 'Traseallo AI found nothing to change. Check the columns before you go on.')}
        </p>
      )}
    </div>
  );
}
