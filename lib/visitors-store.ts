"use client";

import { useSyncExternalStore } from "react";

export interface VisitorClientState {
  todayVisits: number;
  totalVisits: number;
  dateKey: string;
  loaded: boolean;
}

const STORAGE_KEY = "sat-visitor-counted-day";
const INITIAL_STATE: VisitorClientState = {
  todayVisits: 0,
  totalVisits: 0,
  dateKey: "",
  loaded: false,
};

let state: VisitorClientState = INITIAL_STATE;
const listeners = new Set<() => void>();
let inFlightRefresh: Promise<void> | null = null;
let inFlightTrack: Promise<void> | null = null;
let visibilityBound = false;
let lastRefreshAt = 0;

function emit() {
  listeners.forEach((listener) => listener());
}

export function getClientBangkokDateKey(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function applySnapshot(data: {
  todayVisits?: unknown;
  totalVisits?: unknown;
  dateKey?: unknown;
}) {
  const todayVisits =
    typeof data.todayVisits === "number" && Number.isFinite(data.todayVisits)
      ? Math.max(0, Math.floor(data.todayVisits))
      : state.todayVisits;
  const totalVisits =
    typeof data.totalVisits === "number" && Number.isFinite(data.totalVisits)
      ? Math.max(0, Math.floor(data.totalVisits))
      : state.totalVisits;
  const dateKey =
    typeof data.dateKey === "string" && data.dateKey
      ? data.dateKey
      : state.dateKey;

  if (
    state.loaded &&
    state.todayVisits === todayVisits &&
    state.totalVisits === totalVisits &&
    state.dateKey === dateKey
  ) {
    return;
  }

  state = {
    todayVisits,
    totalVisits,
    dateKey,
    loaded: true,
  };
  emit();
}

function ensureVisibilityListener() {
  if (typeof document === "undefined" || visibilityBound) return;
  visibilityBound = true;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      if (Date.now() - lastRefreshAt >= 30_000) {
        void refreshVisitorStats();
      }
    }
  });
}

export async function refreshVisitorStats(): Promise<void> {
  if (typeof window === "undefined") return;
  ensureVisibilityListener();
  if (inFlightRefresh) return inFlightRefresh;

  inFlightRefresh = (async () => {
    try {
      lastRefreshAt = Date.now();
      const res = await fetch("/api/analytics/visitors", {
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        todayVisits?: number;
        totalVisits?: number;
        dateKey?: string;
      };
      applySnapshot(data);
    } catch {
      // Ignore transient network errors
    } finally {
      inFlightRefresh = null;
    }
  })();

  return inFlightRefresh;
}

export async function trackAndFetchVisitorStats(
  pathname?: string
): Promise<void> {
  if (typeof window === "undefined") return;
  ensureVisibilityListener();

  if (pathname && (pathname.startsWith("/admin") || pathname.startsWith("/print"))) {
    await refreshVisitorStats();
    return;
  }

  const todayKey = getClientBangkokDateKey();
  let alreadyCountedToday = false;
  try {
    alreadyCountedToday = window.localStorage.getItem(STORAGE_KEY) === todayKey;
  } catch {
    alreadyCountedToday = false;
  }

  if (alreadyCountedToday) {
    await refreshVisitorStats();
    return;
  }

  if (inFlightTrack) return inFlightTrack;

  inFlightTrack = (async () => {
    try {
      lastRefreshAt = Date.now();
      const res = await fetch("/api/analytics/visitors", {
        method: "POST",
        keepalive: true,
        cache: "no-store",
      });
      if (!res.ok) {
        await refreshVisitorStats();
        return;
      }
      const data = (await res.json()) as {
        ok?: boolean;
        todayVisits?: number;
        totalVisits?: number;
        dateKey?: string;
      };
      applySnapshot(data);
      if (data.ok) {
        try {
          window.localStorage.setItem(STORAGE_KEY, data.dateKey || todayKey);
        } catch {
          // Ignore private mode storage restriction
        }
      }
    } catch {
      // Ignore transient network errors
    } finally {
      inFlightTrack = null;
    }
  })();

  return inFlightTrack;
}

function subscribe(callback: () => void): () => void {
  listeners.add(callback);
  return () => listeners.delete(callback);
}

function getSnapshot(): VisitorClientState {
  return state;
}

function getServerSnapshot(): VisitorClientState {
  return INITIAL_STATE;
}

export function useVisitorStats(): VisitorClientState {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
