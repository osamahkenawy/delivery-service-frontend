/* Clients › Statement: one merchant's statement of account (components/merchant-statement) */
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import api from '../lib/api';
import MerchantStatement from '../components/merchant-statement/MerchantStatement';

export default function ClientStatement() {
  const { id } = useParams();
  const { t } = useTranslation();
  const [client, setClient] = useState(null);

  useEffect(() => {
    let live = true;
    api.get(`/clients/${id}`).then((r) => { if (live && r?.success) setClient(r.data); }).catch(() => {});
    return () => { live = false; };
  }, [id]);

  const name = client ? (client.company_name || client.full_name) : '';
  const who = client ? [client.company_name && client.full_name ? client.full_name : '', client.phone, client.email].filter(Boolean).join(' · ') : '';

  return (
    <div style={{ padding: '24px 28px', maxWidth: 1240, margin: '0 auto' }}>
      <div style={{ marginBottom: 16 }}>
        <Link to="/clients" style={{ color: '#1B2A4A', fontWeight: 700, fontSize: 13, textDecoration: 'none' }}>{t('merchantStatement.back', 'All merchants')}</Link>
        <h1 style={{ margin: '6px 0 2px', fontSize: 24, fontWeight: 800, color: '#0f172a' }}>
          {t('merchantStatement.title', 'Statement of account')}{name ? ` · ${name}` : ''}
        </h1>
        {who && <p style={{ margin: 0, color: '#64748b', fontSize: 13.5 }}>{who}</p>}
      </div>
      <MerchantStatement base={`/clients/${id}`} />
    </div>
  );
}
