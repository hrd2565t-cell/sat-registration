"use client";

import { useSyncExternalStore } from "react";
import {
  sanitizeAffiliationHistoryStoreData,
  type AffiliationChangeMode,
  type AffiliationChangeSource,
  type AffiliationHistoryStoreData,
  type PersonnelAffiliationProfile,
} from "./affiliation-history";

const STORAGE_KEY = "sat-alumni-affiliation-history-v1";

interface StoreSnapshot {
  profiles: Record<string, PersonnelAffiliationProfile>;
  updatedAt: string;
  revision: number;
}

const SERVER_SNAPSHOT: StoreSnapshot = {
  profiles: {},
  updatedAt: "",
  revision: 0,
};

let storeState: StoreSnapshot = SERVER_SNAPSHOT;
let hasLoadedFromCloud = false;
let hydrateStarted = false;
let focusListenersAttached = false;
let refreshInFlight: Promise<void> | null = null;

const listeners = new Set<() => void>();

function emitChange() {
  for (const listener of listeners) {
    listener();
  }
}

function saveCache(data: AffiliationHistoryStoreData) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // ignore storage quota errors
  }
}

function loadCache(): AffiliationHistoryStoreData | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return sanitizeAffiliationHistoryStoreData(JSON.parse(raw));
  } catch {
    return null;
  }
}

function applyStoreData(data: AffiliationHistoryStoreData) {
  const sanitized = sanitizeAffiliationHistoryStoreData(data);
  storeState = {
    profiles: sanitized.profiles,
    updatedAt: sanitized.updatedAt,
    revision: storeState.revision + 1,
  };
  saveCache(sanitized);
  emitChange();
}

export async function refreshAffiliationHistoryFromCloud(): Promise<void> {
  if (typeof window === "undefined") return;
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    try {
      const res = await fetch("/api/alumni/affiliation-history", {
        method: "GET",
        cache: "no-store",
      });
      if (!res.ok) return;
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        data?: AffiliationHistoryStoreData;
      };
      if (json.ok && json.data) {
        hasLoadedFromCloud = true;
        applyStoreData(json.data);
      }
    } catch (err) {
      console.warn("Failed to refresh affiliation history from cloud:", err);
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

function hydrateAffiliationHistory() {
  if (typeof window === "undefined") return;

  if (!hydrateStarted) {
    hydrateStarted = true;
    const cached = loadCache();
    if (cached && Object.keys(cached.profiles).length > 0 && storeState.revision === 0) {
      storeState = {
        profiles: cached.profiles,
        updatedAt: cached.updatedAt,
        revision: 1,
      };
    }
    void refreshAffiliationHistoryFromCloud();
  }

  if (!focusListenersAttached) {
    focusListenersAttached = true;
    const onFocusOrVisible = () => {
      if (document.visibilityState === "visible") {
        void refreshAffiliationHistoryFromCloud();
      }
    };
    window.addEventListener("focus", onFocusOrVisible);
    document.addEventListener("visibilitychange", onFocusOrVisible);
  }
}

export function useAffiliationHistoryStore() {
  hydrateAffiliationHistory();
  const current = useSyncExternalStore(
    (onStoreChange) => {
      listeners.add(onStoreChange);
      return () => {
        listeners.delete(onStoreChange);
      };
    },
    () => storeState,
    () => SERVER_SNAPSHOT
  );

  return {
    profiles: current.profiles,
    updatedAt: current.updatedAt,
    hasLoadedFromCloud,
  };
}

export async function recordAffiliationTransferViaApi(payload: {
  personnelKey: string;
  fromAffiliation?: string;
  fromGroup?: string;
  toAffiliation: string;
  toGroup?: string;
  yearBE?: number;
  source?: AffiliationChangeSource;
  reason?: string;
  approvedBy?: string;
  applicationRef?: string;
  courseTitle?: string;
  mode?: AffiliationChangeMode;
}): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch("/api/alumni/affiliation-history", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify(payload),
    });

    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      data?: AffiliationHistoryStoreData;
      error?: string;
    };

    if (!res.ok || !json.ok) {
      return {
        ok: false,
        error: json.error || "ไม่สามารถบันทึกประวัติการย้ายสังกัดได้",
      };
    }

    if (json.data) {
      hasLoadedFromCloud = true;
      applyStoreData(json.data);
    }

    return { ok: true };
  } catch (err) {
    console.warn("recordAffiliationTransferViaApi error:", err);
    return {
      ok: false,
      error: "เกิดข้อผิดพลาดในการเชื่อมต่อเพื่อบันทึกประวัติการย้ายสังกัด",
    };
  }
}
