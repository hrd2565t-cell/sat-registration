import type { DutyRecord, HistoricalTrainee } from "./alumni-store";

export type DutyActiveMode = "submitted" | "verified";

export interface YearlyActiveComparisonRow {
  yearBE: number;
  totalRecords: number;
  uniquePersons: number;
  activeRecords: number;
  activePersons: number;
  dutiesCount: number;
  verifiedDutiesCount: number;
  activeRatePercent: number;
  isTopActiveYear: boolean;
}

const THAI_PREFIX_STRIP_REGEX =
  /^(นาย|นางสาว|นาง|ดร\.|ผศ\.|รศ\.|ศ\.|ว่าที่\s*ร\.ต\.หญิง|ว่าที่\s*ร\.ต\.|ว่าที่ร้อยตรี)\s*/g;

export function getEvaluationPersonKey(t: HistoricalTrainee): string {
  const pid = typeof t.personnelId === "string" ? t.personnelId.trim() : "";
  if (pid) return pid;

  const cleanId = (t.idCard || "").replace(/\D/g, "");
  if (cleanId.length === 13) return cleanId;

  const normName = String(t.name || "")
    .replace(THAI_PREFIX_STRIP_REGEX, "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
  return normName ? `name:${normName}` : t.id;
}

export function hasQualifyingDuty(
  duties: DutyRecord[] | undefined,
  mode: DutyActiveMode = "submitted"
): boolean {
  if (!Array.isArray(duties) || duties.length === 0) return false;
  if (mode === "verified") {
    return duties.some((d) => Boolean(d?.verified));
  }
  return true;
}

/**
 * Collects unique person keys across the full alumni dataset that have at least
 * one qualifying duty report (submitted or verified), so a person who reported
 * a duty via their passport is credited consistently across all their courses/years.
 */
export function buildDutyActivePersonSet(
  allTrainees: HistoricalTrainee[],
  mode: DutyActiveMode = "submitted"
): Set<string> {
  const set = new Set<string>();
  for (const t of allTrainees) {
    if (hasQualifyingDuty(t.duties, mode)) {
      const key = getEvaluationPersonKey(t);
      if (key) set.add(key);
    }
  }
  return set;
}

export function isTraineeDutyActive(
  t: HistoricalTrainee,
  activePersonSet?: Set<string>,
  mode: DutyActiveMode = "submitted"
): boolean {
  if (hasQualifyingDuty(t.duties, mode)) return true;
  if (!activePersonSet) return false;
  return activePersonSet.has(getEvaluationPersonKey(t));
}

export function buildYearlyActiveComparison(
  allTrainees: HistoricalTrainee[],
  mode: DutyActiveMode = "submitted"
): YearlyActiveComparisonRow[] {
  const activePersonSet = buildDutyActivePersonSet(allTrainees, mode);

  interface YearBucket {
    totalRecords: number;
    uniquePersons: Set<string>;
    activeRecords: number;
    activePersons: Set<string>;
    dutiesCount: number;
    verifiedDutiesCount: number;
  }

  const map = new Map<number, YearBucket>();

  for (const t of allTrainees) {
    const yearBE = Number(t.yearBE);
    if (!Number.isFinite(yearBE)) continue;

    let bucket = map.get(yearBE);
    if (!bucket) {
      bucket = {
        totalRecords: 0,
        uniquePersons: new Set<string>(),
        activeRecords: 0,
        activePersons: new Set<string>(),
        dutiesCount: 0,
        verifiedDutiesCount: 0,
      };
      map.set(yearBE, bucket);
    }

    const pKey = getEvaluationPersonKey(t);
    bucket.totalRecords += 1;
    if (pKey) bucket.uniquePersons.add(pKey);

    if (isTraineeDutyActive(t, activePersonSet, mode)) {
      bucket.activeRecords += 1;
      if (pKey) bucket.activePersons.add(pKey);
    }

    const duties = Array.isArray(t.duties) ? t.duties : [];
    bucket.dutiesCount += duties.length;
    for (const d of duties) {
      if (d?.verified) bucket.verifiedDutiesCount += 1;
    }
  }

  const rows: YearlyActiveComparisonRow[] = Array.from(map.entries())
    .map(([yearBE, b]) => ({
      yearBE,
      totalRecords: b.totalRecords,
      uniquePersons: b.uniquePersons.size,
      activeRecords: b.activeRecords,
      activePersons: b.activePersons.size,
      dutiesCount: b.dutiesCount,
      verifiedDutiesCount: b.verifiedDutiesCount,
      activeRatePercent:
        b.totalRecords > 0
          ? Math.round((b.activeRecords / b.totalRecords) * 100)
          : 0,
      isTopActiveYear: false,
    }))
    .sort((a, b) => b.yearBE - a.yearBE);

  const maxRate = Math.max(0, ...rows.map((r) => r.activeRatePercent));
  if (maxRate > 0) {
    for (const row of rows) {
      if (row.activeRatePercent === maxRate) {
        row.isTopActiveYear = true;
      }
    }
  }

  return rows;
}
