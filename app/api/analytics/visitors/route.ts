import { NextResponse } from "next/server";
import {
  getBangkokDateKey,
  incrementVisitorStats,
  isBotUserAgent,
  readVisitorStats,
  toPublicVisitorSnapshot,
} from "@/lib/server-visitors";

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_HITS = 30;
const ipHits = new Map<string, { count: number; resetAt: number }>();

function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return request.headers.get("x-real-ip")?.trim() || "local";
}

function isBurstThrottled(ip: string, now: number): boolean {
  if (ipHits.size > 1000) {
    for (const [k, entry] of ipHits.entries()) {
      if (now >= entry.resetAt) {
        ipHits.delete(k);
      }
    }
  }
  const existing = ipHits.get(ip);
  if (!existing || now >= existing.resetAt) {
    ipHits.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return false;
  }
  if (existing.count >= RATE_LIMIT_MAX_HITS) {
    return true;
  }
  existing.count += 1;
  return false;
}

export async function GET() {
  try {
    const stats = await readVisitorStats();
    return NextResponse.json(
      { ok: true, ...toPublicVisitorSnapshot(stats) },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return NextResponse.json(
      {
        ok: false,
        offline: true,
        todayVisits: 0,
        totalVisits: 0,
        dateKey: getBangkokDateKey(),
        updatedAt: new Date().toISOString(),
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }
}

export async function POST(request: Request) {
  try {
    const ua = request.headers.get("user-agent");
    const ip = getClientIp(request);
    if (isBotUserAgent(ua) || isBurstThrottled(ip, Date.now())) {
      const stats = await readVisitorStats();
      return NextResponse.json(
        { ok: true, counted: false, ...toPublicVisitorSnapshot(stats) },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    const snapshot = await incrementVisitorStats();
    return NextResponse.json(
      { ok: true, counted: true, ...snapshot },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return NextResponse.json(
      {
        ok: false,
        counted: false,
        offline: true,
        todayVisits: 0,
        totalVisits: 0,
        dateKey: getBangkokDateKey(),
        updatedAt: new Date().toISOString(),
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }
}
