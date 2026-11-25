import { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Mail, Search, Refresh, Xmark, ArrowUp, ArrowDown,
  Eye, Archive, Trash, CheckCircle, Clock, ChatLines, Phone, SendMail
} from 'iconoir-react';
import './SuperAdminModern.css';

import { useConfirm } from './components';
const API = import.meta.env.VITE_API_URL || '/api';

const statusColors = { new: '#3b82f6', read: '#f59e0b', replied: '#10b981', archived: '#6b7280' };
const statusBg     = { new: '#eff6ff', read: '#fffbeb', replied: '#ecfdf5', archived: '#f3f4f6' };
const statusIcons  = { new: Mail, read: Eye, replied: CheckCircle, archived: Archive };

// POST /public/contact stores the optional "Company:" / "Service:" lines at the top of the message
const splitMessage = (message) => {
  const text = String(message || '');
  const m = text.match(/^((?:(?:Company|Service): [^\n]*\n)+)\n([\s\S]*)$/);
  if (!m) return { extras: [], body: text };
  const extras = m[1].trim().split('\n').map(line => {
    const i = line.indexOf(': ');
    return [line.slice(0, i), line.slice(i + 2)];
  });
  return { extras, body: m[2] };
};

const iconBtn = { padding: '7px 9px' };

const SuperAdminLandingContacts = () => {
  const askConfirm = useConfirm();
  const [contacts, setContacts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sortBy, setSortBy] = useState('created_at');
  const [sortDir, setSortDir] = useState('desc');
  const [selected, setSelected] = useState(null);
  const [updating, setUpdating] = useState(false);

  const headers = useCallback(() => ({
    Authorization: `Bearer ${localStorage.getItem('superAdminToken')}`,
    'Content-Type': 'application/json',
  }), []);

  const fetchContacts = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fetch(`${API}/super-admin/landing-contacts`, { headers: headers() });
      const d = await r.json();
      setContacts(d.contacts || []);
    } catch { setContacts([]); }
    setLoading(false);
  }, [headers]);

  useEffect(() => { fetchContacts(); }, [fetchContacts]);

  const stats = useMemo(() => {
    const total = contacts.length;
    const newCount = contacts.filter(c => (c.status || 'new') === 'new').length;
    const read = contacts.filter(c => c.status === 'read').length;
    const replied = contacts.filter(c => c.status === 'replied').length;
    const archived = contacts.filter(c => c.status === 'archived').length;
    return { total, new: newCount, read, replied, archived };
  }, [contacts]);

  const filtered = useMemo(() => {
    let list = [...contacts];
    if (search) {
      const q = search.toLowerCase();
      list = list.filter(c =>
        `${c.first_name || ''} ${c.last_name || ''}`.toLowerCase().includes(q) ||
        (c.email || '').toLowerCase().includes(q) ||
        (c.phone || '').toLowerCase().includes(q) ||
        (c.subject || '').toLowerCase().includes(q) ||
        (c.message || '').toLowerCase().includes(q)
      );
    }
    if (statusFilter !== 'all') list = list.filter(c => (c.status || 'new') === statusFilter);
    list.sort((a, b) => {
      const av = a[sortBy] || '', bv = b[sortBy] || '';
      return sortDir === 'asc' ? (av > bv ? 1 : -1) : (av < bv ? 1 : -1);
    });
    return list;
  }, [contacts, search, statusFilter, sortBy, sortDir]);

  const updateStatus = async (id, status) => {
    setUpdating(true);
    try {
      const r = await fetch(`${API}/super-admin/landing-contacts/${id}`, {
        method: 'PUT', headers: headers(), body: JSON.stringify({ status }),
      });
      if (r.ok) {
        setContacts(prev => prev.map(c => c.id === id ? { ...c, status } : c));
        setSelected(prev => prev?.id === id ? { ...prev, status } : prev);
      }
    } catch {}
    setUpdating(false);
  };

  const openContact = (c) => {
    setSelected(c);
    if ((c.status || 'new') === 'new') updateStatus(c.id, 'read');
  };

  useEffect(() => {
    if (!selected) return;
    const onKey = (e) => { if (e.key === 'Escape') setSelected(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected]);

  const deleteContact = async (id) => {
    if (!(await askConfirm({ title: 'Delete contact?', message: 'Delete this contact submission permanently?', danger: true, confirmLabel: 'Delete' }))) return;
    try {
      await fetch(`${API}/super-admin/landing-contacts/${id}`, {
        method: 'DELETE', headers: headers(),
      });
      setContacts(prev => prev.filter(c => c.id !== id));
      if (selected?.id === id) setSelected(null);
    } catch {}
  };

  if (loading) return (
    <div className="sa-modern-page">
      <div className="sa-skeleton-grid">
        {[...Array(4)].map((_, i) => <div key={i} className="sa-skeleton-card" />)}
      </div>
    </div>
  );

  return (
    <div className="sa-modern-page">
      {/* Page Header */}
      <div className="sa-page-header-row">
        <div>
          <h1 className="sa-page-title">Landing Contacts</h1>
          <p className="sa-page-subtitle">Messages submitted via the landing page contact form</p>
        </div>
        <div className="sa-header-actions">
          <button className="sa-btn sa-btn-outline" onClick={fetchContacts}><Refresh size={16} /> Refresh</button>
        </div>
      </div>

      {/* Stats Bar */}
      <div className="sa-stats-bar">
        <button className={`sa-stat-chip ${statusFilter === 'all' ? 'active' : ''}`} onClick={() => setStatusFilter('all')}>
          <Mail size={18} /> <span className="sa-stat-number">{stats.total}</span> <span className="sa-stat-label">Total</span>
        </button>
        <button className={`sa-stat-chip ${statusFilter === 'new' ? 'active' : ''}`} onClick={() => setStatusFilter('new')} style={{ '--chip-color': '#3b82f6' }}>
          <Clock size={18} /> <span className="sa-stat-number">{stats.new}</span> <span className="sa-stat-label">New</span>
        </button>
        <button className={`sa-stat-chip amber ${statusFilter === 'read' ? 'active' : ''}`} onClick={() => setStatusFilter('read')}>
          <Eye size={18} /> <span className="sa-stat-number">{stats.read}</span> <span className="sa-stat-label">Read</span>
        </button>
        <button className={`sa-stat-chip green ${statusFilter === 'replied' ? 'active' : ''}`} onClick={() => setStatusFilter('replied')}>
          <CheckCircle size={18} /> <span className="sa-stat-number">{stats.replied}</span> <span className="sa-stat-label">Replied</span>
        </button>
        <button className={`sa-stat-chip ${statusFilter === 'archived' ? 'active' : ''}`} onClick={() => setStatusFilter('archived')}>
          <Archive size={18} /> <span className="sa-stat-number">{stats.archived}</span> <span className="sa-stat-label">Archived</span>
        </button>
      </div>

      {/* Toolbar */}
      <div className="sa-toolbar">
        <div className="sa-search-box">
          <Search size={18} />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search by name, email, phone, subject…" />
          {search && <button className="sa-search-clear" onClick={() => setSearch('')}><Xmark size={16} /></button>}
        </div>
        <div className="sa-toolbar-right">
          <select className="sa-select" value={sortBy} onChange={e => setSortBy(e.target.value)}>
            <option value="created_at">Date</option>
            <option value="first_name">Name</option>
            <option value="email">Email</option>
            <option value="phone">Phone</option>
            <option value="status">Status</option>
          </select>
          <button className="sa-sort-toggle" onClick={() => setSortDir(d => d === 'asc' ? 'desc' : 'asc')}>
            {sortDir === 'asc' ? <ArrowUp size={16} /> : <ArrowDown size={16} />}
          </button>
        </div>
      </div>

      {/* Content */}
      {filtered.length === 0 ? (
        <div className="sa-empty">
          <Mail size={48} />
          <h3>No contact submissions</h3>
          <p>{search || statusFilter !== 'all' ? 'Try adjusting your filters' : 'No messages have been submitted yet'}</p>
        </div>
      ) : (
        <div className="sa-table-wrapper" style={{ overflowX: 'auto' }}>
          <table className="sa-modern-table sa-contacts-table">
            <thead>
              <tr>
                <th style={{ width: 50 }}>#</th>
                <th>Name</th>
                <th>Email</th>
                <th>Phone</th>
                <th>Details</th>
                <th>Status</th>
                <th>Date</th>
                <th style={{ width: 170 }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((c, idx) => {
                const effectiveStatus = c.status || 'new';
                const StatusIcon = statusIcons[effectiveStatus] || Mail;
                const { body } = splitMessage(c.message);
                return (
                  <tr key={c.id} style={{ background: selected?.id === c.id ? 'rgba(36,64,102,0.04)' : undefined }}>
                    <td style={{ color: '#6b7280', fontSize: 13 }}>{idx + 1}</td>
                    <td>
                      <button
                        onClick={() => openContact(c)}
                        style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontWeight: effectiveStatus === 'new' ? 700 : 400, color: '#1a2f4d', textAlign: 'left' }}
                      >
                        {c.first_name} {c.last_name || ''}
                      </button>
                    </td>
                    <td style={{ fontSize: 13, color: '#475569' }}>{c.email || '—'}</td>
                    <td style={{ fontSize: 13, color: '#475569' }}>
                      {c.phone ? (
                        <a href={`tel:${c.phone}`} style={{ color: '#244066', textDecoration: 'none', fontWeight: 600 }}>
                          {c.phone}
                        </a>
                      ) : '—'}
                    </td>
                    <td style={{ fontSize: 13, color: '#475569', maxWidth: 230 }}>
                      <div style={{ fontWeight: 600, color: '#334155', marginBottom: 2 }}>{c.subject || 'General inquiry'}</div>
                      <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {body || '—'}
                      </div>
                    </td>
                    <td>
                      <span style={{
                        display: 'inline-flex', alignItems: 'center', gap: 4, padding: '4px 10px', borderRadius: 20,
                        fontSize: 12, fontWeight: 600, color: statusColors[effectiveStatus], background: statusBg[effectiveStatus],
                      }}>
                        <StatusIcon size={14} /> {effectiveStatus}
                      </span>
                    </td>
                    <td style={{ fontSize: 13, color: '#6b7280', whiteSpace: 'nowrap' }}>
                      {c.created_at ? new Date(c.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—'}
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 4 }}>
                        <button className="sa-btn-sm sa-btn-outline" style={iconBtn} onClick={() => openContact(c)} title="View message" aria-label="View message">
                          <Eye size={14} />
                        </button>
                        {effectiveStatus !== 'replied' && (
                          <button className="sa-btn-sm sa-btn-primary" style={iconBtn} onClick={() => updateStatus(c.id, 'replied')} disabled={updating} title="Mark Replied" aria-label="Mark Replied">
                            <CheckCircle size={14} />
                          </button>
                        )}
                        {effectiveStatus !== 'archived' && (
                          <button className="sa-btn-sm sa-btn-outline" style={iconBtn} onClick={() => updateStatus(c.id, 'archived')} disabled={updating} title="Archive" aria-label="Archive">
                            <Archive size={14} />
                          </button>
                        )}
                        <button className="sa-btn-sm sa-btn-outline" onClick={() => deleteContact(c.id)} style={{ ...iconBtn, color: '#ef4444' }} title="Delete" aria-label="Delete">
                          <Trash size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Message Modal */}
      {selected && (() => {
        const status = selected.status || 'new';
        const StatusIcon = statusIcons[status] || Mail;
        const { extras, body } = splitMessage(selected.message);
        const fullName = `${selected.first_name || ''} ${selected.last_name || ''}`.trim();
        const replySubject = `Re: ${selected.subject || 'Your message to Traseallo'}`;
        const label = { fontSize: 12, color: '#64748b', textTransform: 'uppercase', letterSpacing: 0.4, marginBottom: 2 };
        const link = { color: '#244066', fontWeight: 600, textDecoration: 'none', wordBreak: 'break-all' };
        return (
          <div className="sa-modal-overlay" onClick={e => e.target === e.currentTarget && setSelected(null)}>
            <div className="sa-modal-card" style={{ maxWidth: 620 }} role="dialog" aria-modal="true" aria-labelledby="contact-modal-title">
              <div className="sa-modal-head">
                <h3 id="contact-modal-title">
                  <ChatLines size={18} style={{ verticalAlign: 'middle', marginRight: 6 }} />
                  {fullName || 'Message'}
                </h3>
                <button className="sa-modal-close" onClick={() => setSelected(null)} aria-label="Close">
                  <Xmark size={18} />
                </button>
              </div>
              <div className="sa-modal-body">
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 16 }}>
                  <span style={{
                    display: 'inline-flex', alignItems: 'center', gap: 4, padding: '4px 10px', borderRadius: 20,
                    fontSize: 12, fontWeight: 600, color: statusColors[status], background: statusBg[status],
                  }}>
                    <StatusIcon size={14} /> {status}
                  </span>
                  <span style={{ fontSize: 13, color: '#6b7280' }}>
                    {selected.created_at ? new Date(selected.created_at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }) : '—'}
                  </span>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 14, marginBottom: 18 }}>
                  <div>
                    <div style={label}>Email</div>
                    {selected.email ? <a href={`mailto:${selected.email}`} style={link}>{selected.email}</a> : '—'}
                  </div>
                  <div>
                    <div style={label}>Phone</div>
                    {selected.phone ? <a href={`tel:${selected.phone}`} style={link}>{selected.phone}</a> : '—'}
                  </div>
                  {extras.map(([k, v]) => (
                    <div key={k}>
                      <div style={label}>{k}</div>
                      <div style={{ color: '#334155', fontWeight: 600 }}>{v}</div>
                    </div>
                  ))}
                </div>

                <div style={label}>Subject</div>
                <p style={{ fontWeight: 600, color: '#1a2f4d', margin: '0 0 12px' }}>{selected.subject || 'General inquiry'}</p>
                <div style={label}>Message</div>
                <div style={{
                  background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 10, padding: '12px 14px',
                  color: '#334155', lineHeight: 1.6, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere',
                  maxHeight: '40vh', overflowY: 'auto',
                }}>
                  {body || '—'}
                </div>

                {selected.notes && (
                  <p style={{ color: '#64748b', fontSize: 14, margin: '12px 0 0' }}><strong>Internal notes:</strong> {selected.notes}</p>
                )}
                <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginTop: 14, fontSize: 12, color: '#94a3b8' }}>
                  <span>Source: {selected.source || 'landing_page'}</span>
                  <span>IP: {selected.ip_address || '—'}</span>
                </div>
              </div>
              <div className="sa-modal-foot" style={{ flexWrap: 'wrap' }}>
                {status !== 'archived' && (
                  <button className="sa-btn sa-btn-outline" onClick={() => updateStatus(selected.id, 'archived')} disabled={updating}>
                    <Archive size={16} /> Archive
                  </button>
                )}
                {selected.phone && (
                  <a className="sa-btn sa-btn-outline" href={`tel:${selected.phone}`}>
                    <Phone size={16} /> Call
                  </a>
                )}
                {selected.email && (
                  <a className="sa-btn sa-btn-outline" href={`mailto:${selected.email}?subject=${encodeURIComponent(replySubject)}`}>
                    <SendMail size={16} /> Reply by email
                  </a>
                )}
                {status !== 'replied' && (
                  <button className="sa-btn sa-btn-primary" onClick={() => updateStatus(selected.id, 'replied')} disabled={updating}>
                    <CheckCircle size={16} /> Mark replied
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};

export default SuperAdminLandingContacts;
