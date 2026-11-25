/* Drivers › a driver › Statement: the driver's statement of account (components/driver-statement), Nov 19 2026 */
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import api from '../lib/api';
import DriverAccountStatement from '../components/driver-statement/DriverAccountStatement';

export default function DriverStatement() {
  const { id } = useParams();
  const { t } = useTranslation();
  const [driver, setDriver] = useState(null);

  useEffect(() => {
    let live = true;
    api.get(`/drivers/${id}`).then((r) => { if (live && r?.success) setDriver(r.data); }).catch(() => {});
    return () => { live = false; };
  }, [id]);

  const who = driver ? [driver.phone, driver.email].filter(Boolean).join(' · ') : '';

  return (
    <div style={{ padding: '24px 28px', maxWidth: 1240, margin: '0 auto' }}>
      <div style={{ marginBottom: 16 }}>
        <Link to={`/drivers/${id}`} style={{ color: '#1B2A4A', fontWeight: 700, fontSize: 13, textDecoration: 'none' }}>
          {driver ? t('driverStatement.back_to', { name: driver.full_name, defaultValue: 'Back to {{name}}' }) : t('driverStatement.back', 'Back to the driver')}
        </Link>
        <h1 style={{ margin: '6px 0 2px', fontSize: 24, fontWeight: 800, color: '#0f172a' }}>
          {t('driverStatement.title', 'Driver statement of account')}{driver ? ` · ${driver.full_name}` : ''}
        </h1>
        {who && <p style={{ margin: 0, color: '#64748b', fontSize: 13.5 }}>{who}</p>}
      </div>
      <DriverAccountStatement driverId={id} />
    </div>
  );
}
