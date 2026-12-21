import type { HistoricalTrainee } from "./alumni-store";

export type AffiliationChangeMode = "transfer" | "correction";

export type AffiliationChangeSource =
  | "claim_approved"
  | "application_approved"
  | "admin_edit"
  | "course_transfer";

export interface AffiliationHistoryEntry {
  id: string;
  fromAffiliation: string;
  fromGroup?: string;
  toAffiliation: string;
  toGroup?: string;
  changedAt: string;
  yearBE: number;
  source: AffiliationChangeSource;
  reason?: string;
  approvedBy?: string;
  applicationRef?: string;
  courseTitle?: string;
}

export interface PersonnelAffiliationProfile {
  personnelKey: string;
  currentAffiliation: string;
  currentAffiliationGroup?: string;
  updatedAt: string;
  history: AffiliationHistoryEntry[];
}

export interface AffiliationHistoryStoreData {
  version: 1;
  updatedAt: string;
  profiles: Record<string, PersonnelAffiliationProfile>;
}

export interface AffiliationTimelineItem {
  id: string;
  yearBE: number;
  affiliation: string;
  affiliationGroup?: string;
  kind: "current_transfer" | "transfer_event" | "historical_course";
  label: string;
  subLabel?: string;
  dateIso?: string;
  source?: AffiliationChangeSource;
  reason?: string;
  courseTitle?: string;
  isCurrent: boolean;
}

export interface ResolvedPersonAffiliation {
  currentAffiliation: string;
  currentAffiliationGroup?: string;
  latestCourseAffiliation: string;
  latestCourseGroup?: string;
  hasTransferred: boolean;
  distinctAffiliations: string[];
  previousAffiliations: string[];
  profile?: PersonnelAffiliationProfile;
}

export interface AppendAffiliationTransferInput {
  personnelKey: string;
  fromAffiliation?: string;
  fromGroup?: string;
  toAffiliation: string;
  toGroup?: string;
  yearBE?: number;
  source: AffiliationChangeSource;
  reason?: string;
  approvedBy?: string;
  applicationRef?: string;
  courseTitle?: string;
  nowIso?: string;
}

const MAX_HISTORY_ENTRIES_PER_PERSON = 50;
const VALID_SOURCES = new Set<AffiliationChangeSource>([
  "claim_approved",
  "application_approved",
  "admin_edit",
  "course_transfer",
]);

export const AFFILIATION_SOURCE_LABELS: Record<AffiliationChangeSource, string> = {
  claim_approved: "อนุมัติคำขอย้ายสังกัด",
  application_approved: "อนุมัติใบสมัครอบรมรอบใหม่",
  admin_edit: "เจ้าหน้าที่บันทึกย้ายสังกัด",
  course_transfer: "โอนรายชื่อผู้ผ่านการอบรม",
};

export function createEmptyAffiliationHistoryStore(): AffiliationHistoryStoreData {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    profiles: {},
  };
}

export function getPersonnelHistoryKey(record: {
  personnelId?: string | null;
  id?: string | null;
}): string {
  const pid = typeof record.personnelId === "string" ? record.personnelId.trim() : "";
  if (pid) return pid;
  return typeof record.id === "string" ? record.id.trim() : "";
}

export function normalizeAffiliationKey(value?: string | null): string {
  return String(value || "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

export function getCurrentThaiYearBE(isoDate?: string): number {
  const baseMs = isoDate ? Date.parse(isoDate) : Date.now();
  const safeMs = Number.isFinite(baseMs) ? baseMs : Date.now();
  // Shift to Bangkok time (UTC+7) so New Year boundary matches Thailand.
  const bkkDate = new Date(safeMs + 7 * 60 * 60 * 1000);
  return bkkDate.getUTCFullYear() + 543;
}

function sanitizeOptionalString(value: unknown, maxLen: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, maxLen);
}

/**
 * Validates and strips unexpected fields so no PDPA/PII fields can ever enter
 * the affiliation history JSON store.
 */
export function sanitizeAffiliationHistoryStoreData(
  raw: unknown
): AffiliationHistoryStoreData {
  const nowIso = new Date().toISOString();
  if (!raw || typeof raw !== "object") {
    return { version: 1, updatedAt: nowIso, profiles: {} };
  }

  const obj = raw as { updatedAt?: unknown; profiles?: unknown };
  const rawProfiles =
    obj.profiles && typeof obj.profiles === "object" && !Array.isArray(obj.profiles)
      ? (obj.profiles as Record<string, unknown>)
      : {};

  const profiles: Record<string, PersonnelAffiliationProfile> = {};

  for (const [rawKey, rawVal] of Object.entries(rawProfiles)) {
    const key = rawKey.trim().slice(0, 100);
    if (!key || !rawVal || typeof rawVal !== "object") continue;

    const p = rawVal as Partial<PersonnelAffiliationProfile>;
    const currentAffiliation = sanitizeOptionalString(p.currentAffiliation, 200);
    if (!currentAffiliation) continue;

    const currentAffiliationGroup = sanitizeOptionalString(
      p.currentAffiliationGroup,
      120
    );
    const updatedAt =
      typeof p.updatedAt === "string" && Number.isFinite(Date.parse(p.updatedAt))
        ? p.updatedAt
        : nowIso;

    const rawHistory = Array.isArray(p.history) ? p.history : [];
    const history: AffiliationHistoryEntry[] = [];
    for (const h of rawHistory.slice(0, MAX_HISTORY_ENTRIES_PER_PERSON)) {
      if (!h || typeof h !== "object") continue;
      const entry = h as Partial<AffiliationHistoryEntry>;
      const toAffiliation = sanitizeOptionalString(entry.toAffiliation, 200);
      const fromAffiliation =
        typeof entry.fromAffiliation === "string"
          ? entry.fromAffiliation.trim().slice(0, 200)
          : "";
      if (!toAffiliation) continue;

      const source: AffiliationChangeSource =
        entry.source && VALID_SOURCES.has(entry.source)
          ? entry.source
          : "admin_edit";
      const changedAt =
        typeof entry.changedAt === "string" &&
        Number.isFinite(Date.parse(entry.changedAt))
          ? entry.changedAt
          : updatedAt;
      const yearBE =
        typeof entry.yearBE === "number" &&
        Number.isFinite(entry.yearBE) &&
        entry.yearBE >= 2500 &&
        entry.yearBE <= 2700
          ? Math.round(entry.yearBE)
          : getCurrentThaiYearBE(changedAt);

      const id =
        sanitizeOptionalString(entry.id, 120) ||
        `aff-${yearBE}-${history.length + 1}`;

      history.push({
        id,
        fromAffiliation,
        ...(sanitizeOptionalString(entry.fromGroup, 120)
          ? { fromGroup: sanitizeOptionalString(entry.fromGroup, 120) }
          : {}),
        toAffiliation,
        ...(sanitizeOptionalString(entry.toGroup, 120)
          ? { toGroup: sanitizeOptionalString(entry.toGroup, 120) }
          : {}),
        changedAt,
        yearBE,
        source,
        ...(sanitizeOptionalString(entry.reason, 400)
          ? { reason: sanitizeOptionalString(entry.reason, 400) }
          : {}),
        ...(sanitizeOptionalString(entry.approvedBy, 120)
          ? { approvedBy: sanitizeOptionalString(entry.approvedBy, 120) }
          : {}),
        ...(sanitizeOptionalString(entry.applicationRef, 60)
          ? { applicationRef: sanitizeOptionalString(entry.applicationRef, 60) }
          : {}),
        ...(sanitizeOptionalString(entry.courseTitle, 200)
          ? { courseTitle: sanitizeOptionalString(entry.courseTitle, 200) }
          : {}),
      });
    }

    profiles[key] = {
      personnelKey: sanitizeOptionalString(p.personnelKey, 100) || key,
      currentAffiliation,
      ...(currentAffiliationGroup ? { currentAffiliationGroup } : {}),
      updatedAt,
      history,
    };
  }

  return {
    version: 1,
    updatedAt:
      typeof obj.updatedAt === "string" && Number.isFinite(Date.parse(obj.updatedAt))
        ? obj.updatedAt
        : nowIso,
    profiles,
  };
}

export function appendAffiliationTransferToStoreData(
  data: AffiliationHistoryStoreData,
  input: AppendAffiliationTransferInput
): AffiliationHistoryStoreData {
  const personnelKey = input.personnelKey.trim().slice(0, 100);
  const toAffiliation = input.toAffiliation.trim().slice(0, 200);
  if (!personnelKey || !toAffiliation) return data;

  const toGroup = sanitizeOptionalString(input.toGroup, 120);
  const nowIso =
    input.nowIso && Number.isFinite(Date.parse(input.nowIso))
      ? input.nowIso
      : new Date().toISOString();
  const yearBE =
    typeof input.yearBE === "number" &&
    Number.isFinite(input.yearBE) &&
    input.yearBE >= 2500 &&
    input.yearBE <= 2700
      ? Math.round(input.yearBE)
      : getCurrentThaiYearBE(nowIso);

  const existing = data.profiles[personnelKey];
  const fromAffiliation = (
    existing?.currentAffiliation ||
    input.fromAffiliation ||
    ""
  )
    .trim()
    .slice(0, 200);
  const fromGroup = sanitizeOptionalString(
    existing?.currentAffiliationGroup || input.fromGroup,
    120
  );

  const sameAff =
    normalizeAffiliationKey(fromAffiliation) ===
    normalizeAffiliationKey(toAffiliation);
  const sameGroup =
    !toGroup ||
    normalizeAffiliationKey(fromGroup) === normalizeAffiliationKey(toGroup);

  // Idempotent when already matching the stored current profile.
  if (existing && sameAff && sameGroup) {
    return data;
  }

  const nextHistory = existing ? [...existing.history] : [];
  const shouldAddEntry = Boolean(fromAffiliation) && (!sameAff || !sameGroup);

  if (shouldAddEntry) {
    const newEntry: AffiliationHistoryEntry = {
      id: `tr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      fromAffiliation,
      ...(fromGroup ? { fromGroup } : {}),
      toAffiliation,
      ...(toGroup ? { toGroup } : {}),
      changedAt: nowIso,
      yearBE,
      source: VALID_SOURCES.has(input.source) ? input.source : "admin_edit",
      ...(sanitizeOptionalString(input.reason, 400)
        ? { reason: sanitizeOptionalString(input.reason, 400) }
        : {}),
      ...(sanitizeOptionalString(input.approvedBy, 120)
        ? { approvedBy: sanitizeOptionalString(input.approvedBy, 120) }
        : {}),
      ...(sanitizeOptionalString(input.applicationRef, 60)
        ? { applicationRef: sanitizeOptionalString(input.applicationRef, 60) }
        : {}),
      ...(sanitizeOptionalString(input.courseTitle, 200)
        ? { courseTitle: sanitizeOptionalString(input.courseTitle, 200) }
        : {}),
    };
    nextHistory.unshift(newEntry);
  }

  const nextProfile: PersonnelAffiliationProfile = {
    personnelKey,
    currentAffiliation: toAffiliation,
    ...(toGroup
      ? { currentAffiliationGroup: toGroup }
      : existing?.currentAffiliationGroup
      ? { currentAffiliationGroup: existing.currentAffiliationGroup }
      : {}),
    updatedAt: nowIso,
    history: nextHistory.slice(0, MAX_HISTORY_ENTRIES_PER_PERSON),
  };

  return {
    version: 1,
    updatedAt: nowIso,
    profiles: {
      ...data.profiles,
      [personnelKey]: nextProfile,
    },
  };
}

/**
 * In "correction" mode (fixing a typo in historical rows), update the stored
 * current affiliation ONLY if a profile already exists — without adding a fake transfer event.
 */
export function syncCorrectionInHistoryStoreData(
  data: AffiliationHistoryStoreData,
  input: {
    personnelKey: string;
    toAffiliation: string;
    toGroup?: string;
    nowIso?: string;
  }
): AffiliationHistoryStoreData {
  const personnelKey = input.personnelKey.trim().slice(0, 100);
  const toAffiliation = input.toAffiliation.trim().slice(0, 200);
  if (!personnelKey || !toAffiliation) return data;

  const existing = data.profiles[personnelKey];
  if (!existing) return data;

  const toGroup = sanitizeOptionalString(input.toGroup, 120);
  const nowIso =
    input.nowIso && Number.isFinite(Date.parse(input.nowIso))
      ? input.nowIso
      : new Date().toISOString();

  return {
    version: 1,
    updatedAt: nowIso,
    profiles: {
      ...data.profiles,
      [personnelKey]: {
        ...existing,
        currentAffiliation: toAffiliation,
        ...(toGroup
          ? { currentAffiliationGroup: toGroup }
          : existing.currentAffiliationGroup
          ? { currentAffiliationGroup: existing.currentAffiliationGroup }
          : {}),
        updatedAt: nowIso,
      },
    },
  };
}

export function findProfileForRecords(
  records: Array<{ personnelId?: string | null; id?: string | null }>,
  profiles: Record<string, PersonnelAffiliationProfile>
): PersonnelAffiliationProfile | undefined {
  if (!profiles || records.length === 0) return undefined;
  for (const r of records) {
    const pid = typeof r.personnelId === "string" ? r.personnelId.trim() : "";
    if (pid && profiles[pid]) return profiles[pid];
  }
  for (const r of records) {
    const id = typeof r.id === "string" ? r.id.trim() : "";
    if (id && profiles[id]) return profiles[id];
  }
  return undefined;
}

function sortRecordsNewestFirst(records: HistoricalTrainee[]): HistoricalTrainee[] {
  return [...records].sort((a, b) => {
    if (b.yearBE !== a.yearBE) return b.yearBE - a.yearBE;
    return String(b.passedDate || "").localeCompare(String(a.passedDate || ""));
  });
}

function pushUniqueAffiliation(list: string[], seen: Set<string>, raw?: string | null) {
  const trimmed = (raw || "").trim();
  if (!trimmed) return;
  const key = normalizeAffiliationKey(trimmed);
  if (!key || seen.has(key)) return;
  seen.add(key);
  list.push(trimmed);
}

export function resolveCurrentAffiliationForPerson(
  records: HistoricalTrainee[],
  profiles: Record<string, PersonnelAffiliationProfile>
): ResolvedPersonAffiliation {
  const sorted = sortRecordsNewestFirst(records);
  const latest = sorted[0];
  const latestCourseAffiliation = (latest?.affiliation || "").trim();
  const latestCourseGroup = latest?.affiliationGroup?.trim() || undefined;
  const profile = findProfileForRecords(sorted, profiles);

  let useProfile = false;
  if (profile?.currentAffiliation) {
    const historyYears = profile.history.map((h) => h.yearBE);
    const profileLatestYearBE = Math.max(
      getCurrentThaiYearBE(profile.updatedAt),
      ...historyYears
    );
    if (!latest || profileLatestYearBE >= latest.yearBE) {
      useProfile = true;
    }
  }

  const currentAffiliation = useProfile
    ? profile!.currentAffiliation
    : latestCourseAffiliation;
  const currentAffiliationGroup = useProfile
    ? profile!.currentAffiliationGroup || latestCourseGroup
    : latestCourseGroup;

  const distinctAffiliations: string[] = [];
  const seen = new Set<string>();
  pushUniqueAffiliation(distinctAffiliations, seen, currentAffiliation);

  if (profile) {
    for (const h of profile.history) {
      pushUniqueAffiliation(distinctAffiliations, seen, h.toAffiliation);
      pushUniqueAffiliation(distinctAffiliations, seen, h.fromAffiliation);
    }
  }
  for (const r of sorted) {
    pushUniqueAffiliation(distinctAffiliations, seen, r.affiliation);
  }

  const previousAffiliations = distinctAffiliations.slice(1);
  const hasTransferred =
    distinctAffiliations.length > 1 || (profile?.history.length ?? 0) > 0;

  return {
    currentAffiliation,
    currentAffiliationGroup,
    latestCourseAffiliation,
    latestCourseGroup,
    hasTransferred,
    distinctAffiliations,
    previousAffiliations,
    profile,
  };
}

export function buildUnifiedAffiliationTimeline(
  records: HistoricalTrainee[],
  profile?: PersonnelAffiliationProfile
): AffiliationTimelineItem[] {
  const sorted = sortRecordsNewestFirst(records);
  const items: AffiliationTimelineItem[] = [];

  if (profile && profile.history.length > 0) {
    for (const h of profile.history) {
      items.push({
        id: `event-${h.id}`,
        yearBE: h.yearBE,
        affiliation: h.toAffiliation,
        affiliationGroup: h.toGroup,
        kind: "transfer_event",
        label: `ย้ายสังกัด: ${h.fromAffiliation || "-"} → ${h.toAffiliation}`,
        subLabel: AFFILIATION_SOURCE_LABELS[h.source] || "บันทึกการย้ายสังกัด",
        dateIso: h.changedAt,
        source: h.source,
        reason: h.reason,
        courseTitle: h.courseTitle,
        isCurrent: false,
      });
    }
  }

  const latestCourse = sorted[0];
  const latestProfileAff = profile?.currentAffiliation;
  if (latestProfileAff) {
    const firstEventMatches =
      items.length > 0 &&
      normalizeAffiliationKey(items[0].affiliation) ===
        normalizeAffiliationKey(latestProfileAff);
    const latestCourseMatches =
      latestCourse &&
      normalizeAffiliationKey(latestCourse.affiliation) ===
        normalizeAffiliationKey(latestProfileAff);

    if (!firstEventMatches && !latestCourseMatches) {
      items.unshift({
        id: `current-${profile.personnelKey}`,
        yearBE: getCurrentThaiYearBE(profile.updatedAt),
        affiliation: latestProfileAff,
        affiliationGroup: profile.currentAffiliationGroup,
        kind: "current_transfer",
        label: `สังกัดปัจจุบัน: ${latestProfileAff}`,
        subLabel: "อัปเดตล่าสุดในระบบ",
        dateIso: profile.updatedAt,
        isCurrent: false,
      });
    }
  }

  for (const r of sorted) {
    items.push({
      id: `course-${r.id}`,
      yearBE: r.yearBE,
      affiliation: r.affiliation,
      affiliationGroup: r.affiliationGroup,
      kind: "historical_course",
      label: r.affiliation || "-",
      subLabel: `สังกัด ณ ปีที่อบรมหลักสูตร ${r.courseTitle} (พ.ศ. ${r.yearBE})`,
      dateIso: r.passedDate || r.createdAt,
      courseTitle: r.courseTitle,
      isCurrent: false,
    });
  }

  // Sort newest yearBE first, keeping current/transfer events ahead of same-year historical courses.
  items.sort((a, b) => {
    if (b.yearBE !== a.yearBE) return b.yearBE - a.yearBE;
    const rank = (kind: AffiliationTimelineItem["kind"]) =>
      kind === "current_transfer" ? 0 : kind === "transfer_event" ? 1 : 2;
    const rDiff = rank(a.kind) - rank(b.kind);
    if (rDiff !== 0) return rDiff;
    return String(b.dateIso || "").localeCompare(String(a.dateIso || ""));
  });

  if (items.length > 0) {
    items[0] = { ...items[0], isCurrent: true };
  }

  return items;
}

function simpleNameKey(name: string): string {
  return String(name || "")
    .replace(/^(นาย|นางสาว|นาง|ดร\.|ผศ\.|รศ\.|ศ\.|ว่าที่\s*ร\.ต\.หญิง|ว่าที่\s*ร\.ต\.|ว่าที่ร้อยตรี)\s*/g, "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

export function countTransferredPersonnel(
  trainees: HistoricalTrainee[],
  profiles: Record<string, PersonnelAffiliationProfile>
): number {
  const grouped = new Map<string, HistoricalTrainee[]>();

  for (const t of trainees) {
    const cleanId = (t.idCard || "").replace(/\D/g, "");
    const key =
      (t.personnelId && t.personnelId.trim()) ||
      (cleanId.length === 13 ? cleanId : simpleNameKey(t.name));
    if (!key) continue;
    const list = grouped.get(key);
    if (list) {
      list.push(t);
    } else {
      grouped.set(key, [t]);
    }
  }

  let count = 0;
  for (const group of grouped.values()) {
    if (resolveCurrentAffiliationForPerson(group, profiles).hasTransferred) {
      count++;
    }
  }
  return count;
}
