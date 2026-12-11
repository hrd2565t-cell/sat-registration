"use client";

import { useSyncExternalStore } from "react";
import { isVersionOutdated } from "./app-version";

export interface AppVersionState {
  currentVersion: string;
  currentBuiltAt: string;
  latestVersion: string;
  latestBuiltAt: string;
  hasUpdate: boolean;
  isChecking: boolean;
  checkedOnce: boolean;
  dismissedVersion: string;
}

const CLIENT_APP_VERSION =
  process.env.NEXT_PUBLIC_APP_VERSION?.trim() || "dev-local";
const CLIENT_APP_BUILT_AT =
  process.env.NEXT_PUBLIC_APP_BUILT_AT?.trim() || "";
const DISMISSED_STORAGE_KEY = "sat-dismissed-app-version";
const MIN_CHECK_INTERVAL_MS = 30_000;

const INITIAL_STATE: AppVersionState = {
  currentVersion: CLIENT_APP_VERSION,
  currentBuiltAt: CLIENT_APP_BUILT_AT,
  latestVersion: CLIENT_APP_VERSION,
  latestBuiltAt: CLIENT_APP_BUILT_AT,
  hasUpdate: false,
  isChecking: false,
  checkedOnce: false,
  dismissedVersion: "",
};

let state: AppVersionState = INITIAL_STATE;
let lastCheckedAt = 0;
let sessionLoaded = false;
let inFlightCheck: Promise<boolean> | null = null;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((listener) => listener());
}

function readDismissedFromSession(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.sessionStorage.getItem(DISMISSED_STORAGE_KEY) || "";
  } catch {
    return "";
  }
}

export async function checkForAppUpdate(force = false): Promise<boolean> {
  if (typeof window === "undefined") return false;

  if (!sessionLoaded) {
    sessionLoaded = true;
    const dismissed = readDismissedFromSession();
    if (dismissed && dismissed !== state.dismissedVersion) {
      state = { ...state, dismissedVersion: dismissed };
      emit();
    }
  }

  const now = Date.now();
  if (!force && lastCheckedAt > 0 && now - lastCheckedAt < MIN_CHECK_INTERVAL_MS) {
    return state.hasUpdate;
  }

  if (inFlightCheck) {
    return inFlightCheck;
  }

  state = { ...state, isChecking: true };
  emit();

  inFlightCheck = (async () => {
    try {
      const res = await fetch(`/api/version?t=${Date.now()}`, {
        method: "GET",
        cache: "no-store",
      });
      if (!res.ok) {
        state = { ...state, isChecking: false, checkedOnce: true };
        emit();
        return state.hasUpdate;
      }

      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        version?: string;
        builtAt?: string;
      } | null;

      lastCheckedAt = Date.now();
      const serverVersion =
        typeof data?.version === "string" && data.version.trim()
          ? data.version.trim()
          : state.latestVersion;
      const serverBuiltAt =
        typeof data?.builtAt === "string" ? data.builtAt.trim() : "";

      const outdated = isVersionOutdated(state.currentVersion, serverVersion);
      state = {
        ...state,
        latestVersion: serverVersion,
        latestBuiltAt: serverBuiltAt || state.latestBuiltAt,
        hasUpdate: outdated,
        isChecking: false,
        checkedOnce: true,
      };
      emit();
      return outdated;
    } catch {
      state = { ...state, isChecking: false, checkedOnce: true };
      emit();
      return state.hasUpdate;
    } finally {
      inFlightCheck = null;
    }
  })();

  return inFlightCheck;
}

export function dismissAppUpdate(version: string): void {
  const clean = (version || "").trim();
  if (typeof window !== "undefined" && clean) {
    try {
      window.sessionStorage.setItem(DISMISSED_STORAGE_KEY, clean);
    } catch {
      // ignore storage errors
    }
  }
  state = {
    ...state,
    dismissedVersion: clean,
  };
  emit();
}

export function applyAppUpdate(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(DISMISSED_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
  window.location.reload();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): AppVersionState {
  return state;
}

function getServerSnapshot(): AppVersionState {
  return INITIAL_STATE;
}

export function useAppVersionState(): AppVersionState {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
