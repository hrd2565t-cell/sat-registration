import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { getSupabaseAdminClient } from "./supabase/service";

export interface VisitorStatsPayload {
  totalVisits: number;
  dailyCounts: Record<string, number>;
  updatedAt: string;
}

export interface PublicVisitorSnapshot {
  todayVisits: number;
  totalVisits: number;
  dateKey: string;
  updatedAt: string;
}

const BUCKET = "sat-documents";
const STORAGE_PATH = "_private/visitor-stats.json";
const LOCAL_FALLBACK_PATH = path.join(os.tmpdir(), "sat-visitor-stats.json");
const MAX_RETAINED_DAYS = 90;

const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const BOT_UA_PATTERN =
  /(bot|crawl|spider|slurp|mediapartners|facebookexternalhit|whatsapp|line-poker|lighthouse|headless|phantom|puppeteer|playwright|curl|wget|python-requests|vercel-screenshot|uptime|pingdom)/i;

let writeQueue: Promise<unknown> = Promise.resolve();

export function getBangkokDateKey(date: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function isBotUserAgent(ua: string | null | undefined): boolean {
  if (!ua || typeof ua !== "string") return false;
  return BOT_UA_PATTERN.test(ua);
}

export function pruneDailyCounts(
  dailyCounts: Record<string, number>,
  maxDays: number = MAX_RETAINED_DAYS
): Record<string, number> {
  const validEntries: Array<[string, number]> = [];
  for (const [key, val] of Object.entries(dailyCounts || {})) {
    if (!DATE_KEY_PATTERN.test(key)) continue;
    const n = typeof val === "number" ? Math.floor(val) : 0;
    if (!Number.isFinite(n) || n <= 0) continue;
    validEntries.push([key, n]);
  }
  validEntries.sort((a, b) => b[0].localeCompare(a[0]));
  const kept = validEntries.slice(0, Math.max(1, maxDays));
  const result: Record<string, number> = {};
  for (const [key, n] of kept) {
    result[key] = n;
  }
  return result;
}

export function normalizeVisitorStats(raw: unknown): VisitorStatsPayload {
  const nowIso = new Date().toISOString();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { totalVisits: 0, dailyCounts: {}, updatedAt: nowIso };
  }
  const obj = raw as {
    totalVisits?: unknown;
    dailyCounts?: unknown;
    updatedAt?: unknown;
  };
  const dailySource =
    obj.dailyCounts &&
    typeof obj.dailyCounts === "object" &&
    !Array.isArray(obj.dailyCounts)
      ? (obj.dailyCounts as Record<string, number>)
      : {};
  const dailyCounts = pruneDailyCounts(dailySource, MAX_RETAINED_DAYS);
  const dailySum = Object.values(dailyCounts).reduce((acc, n) => acc + n, 0);
  const rawTotal =
    typeof obj.totalVisits === "number" && Number.isFinite(obj.totalVisits)
      ? Math.max(0, Math.floor(obj.totalVisits))
      : 0;
  const totalVisits = Math.max(rawTotal, dailySum);
  const updatedAt =
    typeof obj.updatedAt === "string" && obj.updatedAt.trim()
      ? obj.updatedAt
      : nowIso;

  return { totalVisits, dailyCounts, updatedAt };
}

export function toPublicVisitorSnapshot(
  stats: VisitorStatsPayload,
  dateKey: string = getBangkokDateKey()
): PublicVisitorSnapshot {
  const todayVisits = Math.max(0, stats.dailyCounts[dateKey] || 0);
  return {
    todayVisits,
    totalVisits: Math.max(todayVisits, stats.totalVisits),
    dateKey,
    updatedAt: stats.updatedAt,
  };
}

async function readLocalFallbackStats(): Promise<VisitorStatsPayload> {
  try {
    const text = await fs.readFile(LOCAL_FALLBACK_PATH, "utf8");
    return normalizeVisitorStats(JSON.parse(text));
  } catch {
    return normalizeVisitorStats(null);
  }
}

async function writeLocalFallbackStats(
  payload: VisitorStatsPayload
): Promise<boolean> {
  try {
    await fs.writeFile(LOCAL_FALLBACK_PATH, JSON.stringify(payload), "utf8");
    return true;
  } catch {
    return false;
  }
}

export async function readVisitorStats(): Promise<VisitorStatsPayload> {
  const supabase = getSupabaseAdminClient();
  if (!supabase) {
    return readLocalFallbackStats();
  }

  try {
    const { data, error } = await supabase.storage
      .from(BUCKET)
      .download(STORAGE_PATH);

    if (error || !data) {
      return normalizeVisitorStats(null);
    }

    const text = await data.text();
    if (!text) return normalizeVisitorStats(null);
    return normalizeVisitorStats(JSON.parse(text));
  } catch {
    return normalizeVisitorStats(null);
  }
}

export async function incrementVisitorStats(): Promise<PublicVisitorSnapshot> {
  const task = writeQueue.then(async (): Promise<PublicVisitorSnapshot> => {
    const current = await readVisitorStats();
    const dateKey = getBangkokDateKey();
    const nextDaily = pruneDailyCounts(
      {
        ...current.dailyCounts,
        [dateKey]: (current.dailyCounts[dateKey] || 0) + 1,
      },
      MAX_RETAINED_DAYS
    );
    const nextPayload: VisitorStatsPayload = {
      totalVisits: current.totalVisits + 1,
      dailyCounts: nextDaily,
      updatedAt: new Date().toISOString(),
    };

    const supabase = getSupabaseAdminClient();
    if (!supabase) {
      await writeLocalFallbackStats(nextPayload);
      return toPublicVisitorSnapshot(nextPayload, dateKey);
    }

    try {
      const blob = new Blob([JSON.stringify(nextPayload)], {
        type: "application/json",
      });
      await supabase.storage.from(BUCKET).upload(STORAGE_PATH, blob, {
        upsert: true,
        cacheControl: "0",
        contentType: "application/json",
      });
    } catch {
      // Keep non-fatal fallback if cloud storage temporarily rejects
    }

    return toPublicVisitorSnapshot(nextPayload, dateKey);
  });

  writeQueue = task.catch(() => {});
  return task;
}
