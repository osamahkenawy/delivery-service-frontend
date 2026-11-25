/**
 * Which hub the cash comes out of or goes into (release 2.1c, HUBCASH.md D93): shown only when the company has several
 * hubs; empty until one is picked (the dialogs wait for it when the money moves in cash).
 */
import { useWarehouses } from './WarehousePicker';

/** Whether a cash move has to say its hub: the company has more than one */
export function useHubNeeded() {
  const hubs = useWarehouses();
  return (hubs?.length || 0) > 1;
}

export default function HubPick({ t, value, onChange, disabled = false, className = '' }) {
  const hubs = useWarehouses();
  if (!hubs || hubs.length < 2) return null;
  return (
    <label className={className}>
      {t('hubCash.which_hub', 'Which hub')}
      <select value={value} onChange={e => onChange(e.target.value)} disabled={disabled} aria-invalid={!value}>
        <option value="">{t('driverCash.choose_hub', 'Choose the hub')}</option>
        {hubs.map(h => <option key={h.id} value={h.id}>{h.name}</option>)}
      </select>
    </label>
  );
}
