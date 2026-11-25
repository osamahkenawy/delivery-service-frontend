/**
 * Dispatch v2 header (docs/dispatch-v2-2026-11/SPEC.md, Figma RMbN 122:870): replaces the dark "Dispatch Board" banner.
 * Start side: "Dispatch" and one muted line (the company's day, open and closed today, Live while the map's socket is up).
 * End side: the warehouse switcher (the shell has none, so it stays here), the city filter (CityFilter, Nov 16 2026), Map | Board | List, Scan (barcode, QR code,
 * Scan to receive here), More (run sheet, export, print, control room), Import and the coral New order.
 * Wraps on narrow screens. Props are plain values and callbacks; Dispatch.jsx owns the state.
 */
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Map as MapIcon, ViewGrid, List as ListIcon, ScanBarcode, QrCode, MoreHoriz, Upload, Plus, Building, NavArrowDown, Search,
} from 'iconoir-react';
import { useOutside } from './DispatchFilters';
import CityFilter from '../CityFilter';

function Menu({ label, icon, items, className = '', buttonClass = 'dv-btn', iconOnly = false }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useOutside(open, setOpen, ref);
  return (
    <div className={`dv-menu ${className}`} ref={ref}>
      <button type="button" className={buttonClass} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(o => !o)}
        aria-label={iconOnly ? label : undefined} title={iconOnly ? label : undefined}>
        {icon}{!iconOnly && <span>{label}</span>}
      </button>
      {open && (
        <div className="dv-menu-list" role="menu">
          {items.filter(Boolean).map(it => (
            <button key={it.key} type="button" role="menuitem" onClick={() => { setOpen(false); it.onClick(); }}>
              {it.icon}<span>{it.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function DispatchHeader({
  title, line, live = false,
  view, onView,
  showSwitcher = false, warehouses = [], whId = '', limited = false, onWarehouse,
  city = '', onCity,
  onScan, onReceive, more = [], onImport, onNewOrder,
}) {
  const { t } = useTranslation();
  const views = [
    { key: 'map', icon: <MapIcon width={15} height={15} aria-hidden="true" />, label: t('dispatch.view.map', 'Map') },
    { key: 'board', icon: <ViewGrid width={15} height={15} aria-hidden="true" />, label: t('dispatch.view.board', 'Board') },
    { key: 'list', icon: <ListIcon width={15} height={15} aria-hidden="true" />, label: t('dispatch.list.view', 'List') },
  ];
  const scanItems = [
    { key: 'barcode', icon: <ScanBarcode width={16} height={16} aria-hidden="true" />, label: t('dispatch.v2.scan_barcode', 'Scan a barcode'), onClick: () => onScan('barcode') },
    { key: 'qr', icon: <QrCode width={16} height={16} aria-hidden="true" />, label: t('dispatch.v2.scan_qr', 'Scan a QR code'), onClick: () => onScan('qr') },
    onReceive ? { key: 'receive', icon: <Building width={16} height={16} aria-hidden="true" />, label: t('hub.scan', 'Scan to receive here'), onClick: onReceive } : null,
  ];
  return (
    <header className="dv-head">
      <div className="dv-head-start">
        <h1 className="dv-title">{title}</h1>
        <p className="dv-line">
          <span>{line}</span>
          {live && <span className="dv-live"><i aria-hidden="true" />{t('liveMap.room.top.live', 'Live')}</span>}
        </p>
      </div>
      <div className="dv-head-end">
        {showSwitcher && (
          <label className="dv-wh" title={t('dispatch.wh.title', 'Warehouse')}>
            <Building width={15} height={15} aria-hidden="true" />
            <span className="dv-wh-label">{t('dispatch.wh.title', 'Warehouse')}</span>
            <select value={whId} onChange={e => onWarehouse(e.target.value)} aria-label={t('dispatch.wh.title', 'Warehouse')}>
              <option value="">{limited ? t('dispatch.wh.all_mine', 'All my warehouses') : t('dispatch.wh.all', 'All warehouses')}</option>
              {warehouses.map(w => (
                <option key={w.id} value={w.id}>
                  {w.name}{w.now_count ? ` · ${t('dispatch.wh.waiting', { count: w.now_count, defaultValue: '{{count}} waiting' })}` : ''}
                </option>
              ))}
            </select>
            <NavArrowDown width={14} height={14} aria-hidden="true" />
          </label>
        )}
        {onCity && <CityFilter value={city} onChange={onCity} />}
        <div className="dv-views" role="group" aria-label={t('dispatch.v2.views', 'Views')}>
          {views.map(v => (
            <button key={v.key} type="button" className={view === v.key ? 'on' : ''} aria-pressed={view === v.key} onClick={() => onView(v.key)}>
              {v.icon}<span>{v.label}</span>
            </button>
          ))}
        </div>
        <Menu className="dv-scan" label={t('dispatch.v2.scan', 'Scan')} icon={<Search width={16} height={16} aria-hidden="true" />} items={scanItems} />
        {more.length > 0 && (
          <Menu className="dv-more" label={t('dispatch.more', 'More')} icon={<MoreHoriz width={18} height={18} aria-hidden="true" />}
            items={more} buttonClass="dv-btn dv-btn-icon" iconOnly />
        )}
        <button type="button" className="dv-btn" onClick={onImport}>
          <Upload width={16} height={16} aria-hidden="true" /><span>{t('dispatch.import', 'Import')}</span>
        </button>
        <button type="button" className="dv-btn dv-btn-primary" onClick={onNewOrder}>
          <Plus width={16} height={16} aria-hidden="true" /><span>{t('dispatch.new_order', 'New order')}</span>
        </button>
      </div>
    </header>
  );
}
