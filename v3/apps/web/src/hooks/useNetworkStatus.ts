import { useEffect, useState } from "react";
import {
  getNativeNetworkStatus,
  subscribeNativeNetwork,
  type NativeConnectionType,
} from "@/lib/nativeBridge";

type NetworkState = {
  isOnline: boolean;
  connectionType: NativeConnectionType;
};

function readInitialOnline() {
  return typeof navigator === "undefined" ? true : navigator.onLine !== false;
}

function readWebConnectionType(online: boolean): NativeConnectionType {
  if (!online) return "none";
  if (typeof navigator === "undefined") return "unknown";
  const conn = (navigator as Navigator & { connection?: { type?: string } }).connection;
  const type = conn?.type?.toLowerCase();
  if (type === "wifi" || type === "ethernet") return "wifi";
  if (type === "cellular") return "cellular";
  return "unknown";
}

/**
 * Shared singleton subscription so dozens of components don't attach duplicate
 * native Capacitor Network / window listeners.
 */
let currentState: NetworkState = {
  isOnline: readInitialOnline(),
  connectionType: readWebConnectionType(readInitialOnline()),
};
const listeners = new Set<(state: NetworkState) => void>();
let initialized = false;

function broadcast(next: NetworkState) {
  if (
    next.isOnline === currentState.isOnline &&
    next.connectionType === currentState.connectionType
  ) {
    return;
  }
  currentState = next;
  for (const listener of listeners) {
    listener(next);
  }
}

function ensureInitialized() {
  if (initialized || typeof window === "undefined") return;
  initialized = true;

  const onOnline = () =>
    broadcast({ isOnline: true, connectionType: readWebConnectionType(true) });
  const onOffline = () => broadcast({ isOnline: false, connectionType: "none" });

  window.addEventListener("online", onOnline);
  window.addEventListener("offline", onOffline);

  void getNativeNetworkStatus().then((status) => {
    if (status) {
      broadcast({
        isOnline: status.connected,
        connectionType: status.connectionType,
      });
    }
  });

  subscribeNativeNetwork((status) => {
    broadcast({
      isOnline: status.connected,
      connectionType: status.connectionType,
    });
  });
}

export function useConnectionDetails(): NetworkState {
  const [state, setState] = useState<NetworkState>(() => {
    const online = readInitialOnline();
    if (!initialized) {
      currentState = {
        isOnline: online,
        connectionType: readWebConnectionType(online),
      };
    }
    return currentState;
  });

  useEffect(() => {
    ensureInitialized();
    setState(currentState);
    listeners.add(setState);
    return () => {
      listeners.delete(setState);
    };
  }, []);

  return state;
}

export function useNetworkStatus() {
  return useConnectionDetails().isOnline;
}
