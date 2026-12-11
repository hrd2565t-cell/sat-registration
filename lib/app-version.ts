const THAI_SHORT_MONTHS = [
  "ม.ค.",
  "ก.พ.",
  "มี.ค.",
  "เม.ย.",
  "พ.ค.",
  "มิ.ย.",
  "ก.ค.",
  "ส.ค.",
  "ก.ย.",
  "ต.ค.",
  "พ.ย.",
  "ธ.ค.",
] as const;

export function isVersionOutdated(
  clientVersion: string,
  serverVersion: string
): boolean {
  const client = (clientVersion || "").trim();
  const server = (serverVersion || "").trim();
  if (!client || !server) return false;
  if (client === "dev-local" || server === "dev-local") return false;
  return client !== server;
}

export function formatThaiBuildTime(iso: string): string {
  const trimmed = (iso || "").trim();
  if (!trimmed) return "";
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) return "";

  const bkk = new Date(ms + 7 * 3600 * 1000);
  const day = bkk.getUTCDate();
  const month = THAI_SHORT_MONTHS[bkk.getUTCMonth()] ?? "";
  const year2 = String((bkk.getUTCFullYear() + 543) % 100).padStart(2, "0");
  const hh = String(bkk.getUTCHours()).padStart(2, "0");
  const mm = String(bkk.getUTCMinutes()).padStart(2, "0");
  return `${day} ${month} ${year2} ${hh}:${mm}`;
}

export function shouldSkipVersionNotifier(
  pathname: string | null | undefined
): boolean {
  if (!pathname) return false;
  return pathname === "/print" || pathname.startsWith("/print/");
}
