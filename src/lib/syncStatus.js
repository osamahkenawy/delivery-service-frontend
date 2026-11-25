/*
 * "Live · synced 12s ago" in the top bar. Anything that refreshes data from the
 * API reports here; the shell's own heartbeat (the sidebar counts) keeps it
 * moving on every page.
 */
import { useSyncExternalStore } from 'react';

let state = { lastSync: null, failing: false };
const listeners = new Set();
const emit = () => listeners.forEach(listener => listener());

export function markSynced(at = Date.now()) {
  state = { lastSync: at, failing: false };
  emit();
}

export function markSyncFailed() {
  if (state.failing) return;
  state = { ...state, failing: true };
  emit();
}

const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** { lastSync: ms | null, failing: boolean } */
export function useSyncStatus() {
  return useSyncExternalStore(subscribe, () => state);
}
