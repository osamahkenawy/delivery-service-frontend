/*
 * Pieces shared by the company's Support pages and the super admin Tickets pages: status and
 * priority tags, the thread (messages, files, history) and the file picker. `side` is 'tenant' or
 * 'support': it picks the wording ("Waiting for your reply" or "Waiting on customer") and which
 * messages count as "ours".
 */
import { useEffect, useRef, useState } from 'react';
import { Attachment, Xmark, Page, Lock, Clock, RefreshDouble, Check, MediaImage } from 'iconoir-react';
import { fmtServerDateTime } from '../../lib/dates';
import {
  statusLabel, priorityLabel, categoryLabel, fetchFileUrl, openFile, isImage, formatBytes, pickFiles,
  FILE_ACCEPT, MAX_FILES, MAX_FILE_MB,
} from '../../lib/supportTickets';
import './support.css';

const SUPPORT_STATUS_EN = { open: 'Open', in_progress: 'In progress', waiting: 'Waiting on customer', resolved: 'Resolved', closed: 'Closed' };
export const sideStatus = (t, status, side) => (side === 'support'
  ? t(`supportDesk.status.${status}`, SUPPORT_STATUS_EN[status] || status)
  : statusLabel(t, status));

export function StatusPill({ status, side = 'tenant', t }) {
  return <span className={`st-pill st-pill--${status}`}>{sideStatus(t, status, side)}</span>;
}

export function PriorityTag({ priority, t }) {
  return (
    <span className={`st-prio st-prio--${priority}`}>
      <span className="st-prio-dot" aria-hidden="true" />{priorityLabel(t, priority)}
    </span>
  );
}

export const CategoryTag = ({ category, t }) => <span className="st-cat">{categoryLabel(t, category)}</span>;

const initials = (name = '') => String(name).trim().split(/\s+/).slice(0, 2).map(w => w.charAt(0)).join('').toUpperCase() || '?';

/** A ticket's files: image thumbnails (open in the page's viewer) and chips for the rest */
export function TicketFiles({ files, pathFor, token, t }) {
  const [thumbs, setThumbs] = useState({});
  const [viewer, setViewer] = useState(null); // { url, name }
  const [failed, setFailed] = useState(null);
  const urls = useRef([]);
  const key = (files || []).map(f => f.id).join(',');

  useEffect(() => {
    let alive = true;
    (async () => {
      for (const f of files || []) {
        if (!isImage(f.mime_type) || thumbs[f.id]) continue;
        // eslint-disable-next-line no-await-in-loop
        const url = await fetchFileUrl(pathFor(f), token());
        if (!alive) { if (url) URL.revokeObjectURL(url); return; }
        if (url) { urls.current.push(url); setThumbs(prev => ({ ...prev, [f.id]: url })); }
      }
    })();
    return () => { alive = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => urls.current.forEach(u => URL.revokeObjectURL(u)), []);
  useEffect(() => {
    if (!viewer) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setViewer(null); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [viewer]);

  if (!files?.length) return null;
  const open = async (f) => {
    setFailed(null);
    if (isImage(f.mime_type) && thumbs[f.id]) { setViewer({ url: thumbs[f.id], name: f.original_name }); return; }
    if (!(await openFile(pathFor(f), token(), f))) setFailed(f.id);
  };
  return (
    <div className="st-files">
      {files.map(f => (isImage(f.mime_type) ? (
        <button key={f.id} type="button" className={`st-thumb${f.is_internal ? ' is-internal' : ''}`} onClick={() => open(f)}
          aria-label={t('support.file_open', 'Open {{name}}', { name: f.original_name })} title={f.original_name}>
          {thumbs[f.id] ? <img src={thumbs[f.id]} alt="" /> : <MediaImage width={22} height={22} aria-hidden="true" />}
        </button>
      ) : (
        <button key={f.id} type="button" className={`st-file${f.is_internal ? ' is-internal' : ''}`} onClick={() => open(f)}
          aria-label={t('support.file_open', 'Open {{name}}', { name: f.original_name })}>
          <Page width={16} height={16} aria-hidden="true" />
          <span className="st-file-name">{f.original_name}</span>
          <span className="st-file-size">{formatBytes(f.size_bytes)}</span>
        </button>
      )))}
      {failed && <p className="st-file-error" role="alert">{t('support.file_failed', 'Couldn’t open the file. Try again.')}</p>}
      {viewer && (
        <div className="st-viewer" role="dialog" aria-modal="true" aria-label={viewer.name} onClick={() => setViewer(null)}>
          <button type="button" className="st-viewer-close" onClick={() => setViewer(null)} aria-label={t('support.close', 'Close')}>
            <Xmark width={22} height={22} aria-hidden="true" />
          </button>
          <img src={viewer.url} alt={viewer.name} onClick={e => e.stopPropagation()} />
          <p className="st-viewer-name">{viewer.name}</p>
        </div>
      )}
    </div>
  );
}

/** Add and remove files before sending (checked against the server's limits first) */
export function FilePicker({ files, onChange, t, disabled, onError }) {
  const input = useRef(null);
  const add = (list) => {
    const { ok, error, name } = pickFiles(files, Array.from(list || []));
    onChange(ok);
    if (error) onError?.(error, name);
  };
  return (
    <div className="st-picker">
      <div className="st-picker-row">
        <button type="button" className="st-btn st-btn--light" onClick={() => input.current?.click()} disabled={disabled || files.length >= MAX_FILES}>
          <Attachment width={16} height={16} aria-hidden="true" /> {t('support.form.add_files', 'Add files')}
        </button>
        <span className="st-picker-hint">
          {t('support.form.files_hint', 'Up to {{max}} files, {{mb}} MB each: images, PDF, CSV, TXT, XLSX or DOCX.', { max: MAX_FILES, mb: MAX_FILE_MB })}
        </span>
      </div>
      <input ref={input} type="file" multiple accept={FILE_ACCEPT} hidden
        onChange={e => { add(e.target.files); e.target.value = ''; }} />
      {files.length > 0 && (
        <ul className="st-picked">
          {files.map((f, i) => (
            <li key={`${f.name}-${f.size}`}>
              <Attachment width={14} height={14} aria-hidden="true" />
              <span className="st-file-name">{f.name}</span>
              <span className="st-file-size">{formatBytes(f.size)}</span>
              <button type="button" className="st-x" disabled={disabled} onClick={() => onChange(files.filter((_, j) => j !== i))}
                aria-label={t('support.form.remove_file', 'Remove {{name}}', { name: f.name })}>
                <Xmark width={14} height={14} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Drop files anywhere on `ref`'s element */
export function useFileDrop(ref, onFiles, enabled = true) {
  const [over, setOver] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return undefined;
    const onOver = (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); setOver(true); } };
    const onLeave = (e) => { if (!el.contains(e.relatedTarget)) setOver(false); };
    const onDrop = (e) => { if (e.dataTransfer?.files?.length) { e.preventDefault(); onFiles(e.dataTransfer.files); } setOver(false); };
    el.addEventListener('dragover', onOver);
    el.addEventListener('dragleave', onLeave);
    el.addEventListener('drop', onDrop);
    return () => { el.removeEventListener('dragover', onOver); el.removeEventListener('dragleave', onLeave); el.removeEventListener('drop', onDrop); };
  }, [ref, onFiles, enabled]);
  return over;
}

const EVENT_ICON = { status: Check, reopened: RefreshDouble, priority: Clock, category: Clock, assignee: Clock };

/** Messages and history. items: buildThread(...) */
export function Thread({ items, t, lang, side, pathFor, token, eventText }) {
  return (
    <ol className="st-thread">
      {items.map(item => {
        if (item.kind === 'event') {
          const Icon = EVENT_ICON[item.event] || Clock;
          return (
            <li key={item.id} className="st-event">
              <Icon width={14} height={14} aria-hidden="true" />
              <span>{eventText(item)}</span>
              <time>{fmtServerDateTime(item.created_at, lang)}</time>
            </li>
          );
        }
        const fromSupport = item.sender_type === 'support';
        const ours = side === 'support' ? fromSupport : (item.sender_type === 'tenant');
        const internal = !!item.is_internal;
        const who = fromSupport && side === 'tenant'
          ? (item.sender_name ? `${item.sender_name} · ${t('support.team', 'Traseallo Support')}` : t('support.team', 'Traseallo Support'))
          : (item.mine ? t('support.you', 'You') : (item.sender_name || t('support.someone', 'Someone')));
        const roleTag = side === 'support'
          ? (fromSupport ? t('supportDesk.support_team', 'Support') : item.sender_type === 'driver' ? t('supportDesk.driver', 'Driver') : t('supportDesk.customer', 'Customer'))
          : null;
        return (
          <li key={item.id} className={`st-msg${fromSupport ? ' is-support' : ''}${ours ? ' is-ours' : ''}${internal ? ' is-internal' : ''}`}>
            <div className={`st-avatar${fromSupport ? ' is-support' : ''}`} aria-hidden="true">{initials(item.sender_name || (fromSupport ? 'T S' : ''))}</div>
            <div className="st-msg-card">
              <div className="st-msg-head">
                <strong>{who}</strong>
                {roleTag && <span className="st-role">{roleTag}</span>}
                {internal && <span className="st-internal-tag"><Lock width={12} height={12} aria-hidden="true" /> {t('supportDesk.internal_badge', 'Internal note')}</span>}
                <time>{fmtServerDateTime(item.created_at, lang)}</time>
              </div>
              {item.message && <div className="st-msg-body" dir="auto">{item.message}</div>}
              <TicketFiles files={item.attachments} pathFor={pathFor} token={token} t={t} />
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export { categoryLabel, priorityLabel };
