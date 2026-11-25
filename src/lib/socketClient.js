import { io } from 'socket.io-client';

const API_BASE = (import.meta.env.VITE_API_URL || '/api').replace('/api', '');

// Singleton socket connection
let socket = null;
// The sign-in token the open connection was made with. The server lets a socket into the company and
// user rooms only for the login in its token, so the connection follows the stored token.
let connectedToken = null;

const storedToken = () => {
  try { return localStorage.getItem('crm_token'); } catch { return null; } // storage blocked: no rooms, the pages poll
};

export function getSocket() {
  if (!socket) {
    socket = io(API_BASE, {
      autoConnect: false,
      // A function, so every connect and reconnect sends the token stored at that moment
      auth: (cb) => {
        connectedToken = storedToken();
        cb(connectedToken ? { token: `Bearer ${connectedToken}` } : {});
      },
      transports: ['polling', 'websocket'],   // polling first — more reliable through HTTPS proxy
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      timeout: 20000,
    });
  } else if (socket.connected && connectedToken !== storedToken()) {
    // Signed out and in again without a page reload: reconnect with the new token, so the page leaves
    // the old login's rooms and can join the new login's
    socket.disconnect().connect();
  }
  return socket;
}

// The company room is joined again after every reconnect (a network blip used to leave the page
// connected but outside its room, so no live events arrived)
let roomTenantId = null;
let rejoinBound = false;

export function connectSocket(tenantId) {
  const s = getSocket();
  if (tenantId && roomTenantId && String(tenantId) !== String(roomTenantId) && s.connected) s.disconnect();
  if (tenantId) roomTenantId = tenantId;
  if (!rejoinBound) {
    rejoinBound = true;
    s.on('connect', () => { if (roomTenantId) s.emit('join-tenant', roomTenantId); });
  }
  if (!s.connected) s.connect();
  else if (tenantId) s.emit('join-tenant', tenantId);
  return s;
}

export function disconnectSocket() {
  roomTenantId = null;
  if (socket?.connected) socket.disconnect();
}
