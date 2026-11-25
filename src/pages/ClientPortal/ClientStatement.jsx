/* ══════════════════════════════════════════════════════════════
 * ClientStatement.jsx — the merchant's statement of account (components/merchant-statement)
 * ══════════════════════════════════════════════════════════════ */
import { useTranslation } from 'react-i18next';
import { JournalPage } from 'iconoir-react';
import MerchantStatement from '../../components/merchant-statement/MerchantStatement';
import './ClientPages.css';

export default function ClientStatement() {
  const { t } = useTranslation();
  return (
    <div className="cp-page">
      <div className="cp-page-header">
        <div>
          <h1 className="cp-page-title"><JournalPage width={24} height={24} /> {t('merchantStatement.title', 'Statement of account')}</h1>
          <p style={{ margin: '6px 0 0', color: '#64748b', fontSize: 14 }}>{t('merchantStatement.portal.intro', 'Your cash on delivery, our fees and charges, credit notes, payments and payouts, with the balance after each.')}</p>
        </div>
      </div>
      <MerchantStatement base="/client-portal" portal />
    </div>
  );
}
