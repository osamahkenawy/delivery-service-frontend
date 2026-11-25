/**
 * Driver positions for the live map: GET /drivers/live-locations (on-duty drivers with their current order)
 * plus the offline drivers from GET /drivers, kept fresh by the socket's driver:location events and a poll.
 *
 * The driver app posts its position to a route that only tells tracking pages, so the poll is what moves
 * app drivers on this map: every 15 s, or 10 s while the socket is down.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import api from '../../lib/api';
import { connectSocket } from '../../lib/socketClient';

const POLL_CONNECTED_MS = 15000;
const POLL_DISCONNECTED_MS = 10000;

export default function useLiveDrivers(tenantId, { onOrdersChanged } = {}) {
  const [byId, setById] = useState({});
  const [offlineCount, setOfflineCount] = useState(0);
  const [connected, setConnected] = useState(false);
  const [lastUpdate, setLastUpdate] = useState(null);
  const [fetchFailed, setFetchFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [geofenceAlert, setGeofenceAlert] = useState(null);
  // /drivers is heavy, so offline drivers are only re-listed when the offline count or the set of on duty
  // drivers changes (one signing off while another signs on keeps the count but changes who is offline)
  const offlineRef = useRef({ key: '', list: [] });
  const ordersChangedRef = useRef(onOrdersChanged);
  ordersChangedRef.current = onOrdersChanged;
  // One request at a time: socket events come in bursts (an auto assign of 100 orders sends 100)
  const inFlight = useRef(false);
  const again = useRef(false);

  const refresh = useCallback(async () => {
    if (inFlight.current) { again.current = true; return; }
    inFlight.current = true;
    try {
      const res = await api.get('/drivers/live-locations');
      if (!res?.success) { setFetchFailed(true); return; }
      const next = {};
      (res.data || []).forEach(d => { next[d.id] = d; });
      const offCount = Number(res.offline_count) || 0;
      const offKey = `${offCount}:${Object.keys(next).sort().join(',')}`;
      if (offKey !== offlineRef.current.key) {
        try {
          const off = offCount > 0 ? await api.get('/drivers?status=offline&is_active=1&limit=200') : { success: true, data: [] };
          if (off?.success) {
            offlineRef.current = {
              key: offKey,
              list: (off.data || []).map(d => ({
                id: d.id, full_name: d.full_name, phone: d.phone, vehicle_type: d.vehicle_type, status: 'offline',
                zone_id: d.zone_id, zone_name: d.zone_name, zone_ids: d.zone_ids, last_ping: d.last_ping, last_lat: null, last_lng: null,
              })),
            };
          }
        } catch { /* totals still use offline_count; listed again on the next poll */ }
      }
      offlineRef.current.list.forEach(d => { if (!next[d.id]) next[d.id] = d; });
      setById(next);
      setOfflineCount(offCount);
      setLastUpdate(new Date());
      setFetchFailed(false);
    } catch {
      setFetchFailed(true); // last known positions stay on the map
    } finally {
      inFlight.current = false;
      setLoaded(true);
      if (again.current) { again.current = false; refresh(); }
    }
  }, []);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, connected ? POLL_CONNECTED_MS : POLL_DISCONNECTED_MS);
    return () => clearInterval(timer);
  }, [refresh, connected]);

  useEffect(() => {
    if (!tenantId) return undefined;
    const socket = connectSocket(tenantId);
    let alertTimer = null;
    let eventTimer = null;
    const lastArrival = {};
    const onConnect = () => setConnected(true);
    const onDisconnect = () => setConnected(false);
    const onLocation = (data) => {
      if (!data || data.driver_id == null) return;
      setById(prev => {
        // A driver we have not listed yet (new, or just came online) is picked up by the next poll
        if (!prev[data.driver_id]) return prev;
        const d = { ...prev[data.driver_id] };
        // Status-only events (the server marking a silent driver offline) carry no coordinates
        if (data.lat != null && data.lng != null) {
          d.last_lat = data.lat; d.last_lng = data.lng;
          d.speed = data.speed; d.heading = data.heading;
          d.last_ping = data.timestamp || new Date().toISOString();
        }
        if (data.status) d.status = data.status;
        return { ...prev, [data.driver_id]: d };
      });
      setLastUpdate(new Date());
    };
    // The server sends an arrival on every location post inside the radius: show each one once a minute
    const onGeofence = (data) => {
      const key = `${data?.orderId}:${data?.type}:${data?.stopNumber ?? ''}`;
      if (Date.now() - (lastArrival[key] || 0) < 60000) return;
      lastArrival[key] = Date.now();
      setGeofenceAlert(data);
      refresh();
      clearTimeout(alertTimer);
      alertTimer = setTimeout(() => setGeofenceAlert(null), 6000);
    };
    // Order events arrive one per order: refresh once after a burst settles
    const onOrderEvent = () => {
      clearTimeout(eventTimer);
      eventTimer = setTimeout(() => { refresh(); ordersChangedRef.current?.(); }, 400);
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('driver:location', onLocation);
    socket.on('order:geofence-arrival', onGeofence);
    socket.on('order:status-changed', onOrderEvent);
    socket.on('order:driver-assigned', onOrderEvent);
    if (socket.connected) setConnected(true);
    return () => {
      clearTimeout(alertTimer);
      clearTimeout(eventTimer);
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('driver:location', onLocation);
      socket.off('order:geofence-arrival', onGeofence);
      socket.off('order:status-changed', onOrderEvent);
      socket.off('order:driver-assigned', onOrderEvent);
    };
  }, [tenantId, refresh]);

  return { byId, offlineCount, connected, lastUpdate, fetchFailed, loaded, geofenceAlert, refresh };
}
