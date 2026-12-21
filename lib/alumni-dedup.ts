import {
  type HistoricalTrainee,
  getPersonUniqueKey,
  normalizeNameForMatching,
} from "./alumni-store";
import { parseThaiFullName } from "./smart-name-engine";

export type DuplicateConfidence = "high" | "medium" | "low";

export interface DuplicatePersonCluster {
  personKey: string;
  recordIds: string[];
  personnelId: string;
  idCardDigits: string;
  phoneDigits: string;
  email: string;
  name: string;
  prefix: string;
  coreName: string;
  firstName: string;
  lastName: string;
  affiliationGroup: string;
  affiliation: string;
  minYearBE: number;
  maxYearBE: number;
  courses: string[];
  totalCourses: number;
}

export interface DuplicatePersonCandidate {
  pairId: string;
  confidence: DuplicateConfidence;
  reason: string;
  primary: DuplicatePersonCluster;
  duplicate: DuplicatePersonCluster;
}

export interface MissingIdAlumniEntry {
  personKey: string;
  personnelId: string;
  name: string;
  prefix: string;
  affiliationGroup: string;
  affiliation: string;
  latestYearBE: number;
  firstYearBE: number;
  coursesCount: number;
  courses: string[];
  recordIds: string[];
}

export interface AlumniLookupInfo {
  courseCount: number;
  firstYearBE: number;
  latestYearBE: number;
  personnelId?: string;
  courses: string[];
}

export interface AlumniLookupIndex {
  byIdCard: Map<string, AlumniLookupInfo>;
  byName: Map<string, AlumniLookupInfo>;
}

export interface ApplicantCohortMatch {
  status: "new" | "returning" | "returning_by_name";
  matchMethod: "none" | "id_card" | "name_only";
  courseCount: number;
  firstYearBE?: number;
  latestYearBE?: number;
  personnelId?: string;
  courses: string[];
}

const GENERIC_GROUP_NAMES = new Set([
  "การกีฬาแห่งประเทศไทย",
  "กองทุนพัฒนาการกีฬาแห่งชาติ",
  "สมาคมกีฬาแห่งประเทศไทย",
  "สมาคมกีฬาแห่งจังหวัด",
  "หน่วยงานภายนอก",
]);

/**
 * Bounded Levenshtein edit distance for fast fuzzy Thai name comparison.
 */
export function levenshteinDistance(
  a: string,
  b: string,
  maxDist = 3
): number {
  if (a === b) return 0;
  const lenA = a.length;
  const lenB = b.length;
  if (Math.abs(lenA - lenB) > maxDist) return maxDist + 1;
  if (lenA === 0) return lenB;
  if (lenB === 0) return lenA;

  const prev = new Array<number>(lenB + 1);
  const curr = new Array<number>(lenB + 1);
  for (let j = 0; j <= lenB; j++) prev[j] = j;

  for (let i = 1; i <= lenA; i++) {
    curr[0] = i;
    let rowMin = curr[0];
    for (let j = 1; j <= lenB; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const val = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      curr[j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
    for (let j = 0; j <= lenB; j++) prev[j] = curr[j];
  }

  return prev[lenB];
}

function buildPersonClusters(
  trainees: HistoricalTrainee[]
): DuplicatePersonCluster[] {
  const byKey = new Map<string, HistoricalTrainee[]>();
  for (const t of trainees) {
    const key = getPersonUniqueKey(t);
    const list = byKey.get(key);
    if (list) {
      list.push(t);
    } else {
      byKey.set(key, [t]);
    }
  }

  const clusters: DuplicatePersonCluster[] = [];
  for (const [personKey, recs] of byKey.entries()) {
    const sortedDesc = [...recs].sort((a, b) => b.yearBE - a.yearBE);
    const latest = sortedDesc[0];
    const parsed = parseThaiFullName(latest.name, latest.prefix);

    const idRec = sortedDesc.find(
      (r) => String(r.idCard || "").replace(/\D/g, "").length === 13
    );
    const phoneRec = sortedDesc.find((r) => {
      const d = String(r.phone || "").replace(/\D/g, "");
      return d.length >= 9 && d.length <= 10;
    });
    const emailRec = sortedDesc.find((r) => Boolean(r.email && r.email.trim()));
    const pidRec = sortedDesc.find((r) =>
      Boolean(r.personnelId && r.personnelId.trim())
    );
    const affGroupRec = sortedDesc.find((r) =>
      Boolean(r.affiliationGroup && r.affiliationGroup.trim())
    );
    const affRec = sortedDesc.find((r) =>
      Boolean(r.affiliation && r.affiliation.trim())
    );

    const coreName = normalizeNameForMatching(latest.name);
    const firstName = (parsed.firstName || coreName.split(" ")[0] || "").trim();
    const lastName = (parsed.lastName || "").trim();
    const years = sortedDesc.map((r) => r.yearBE);

    clusters.push({
      personKey,
      recordIds: recs.map((r) => r.id),
      personnelId: pidRec?.personnelId?.trim() || "",
      idCardDigits: idRec ? String(idRec.idCard).replace(/\D/g, "") : "",
      phoneDigits: phoneRec ? String(phoneRec.phone).replace(/\D/g, "") : "",
      email: emailRec?.email?.trim() || "",
      name: latest.name,
      prefix: parsed.prefix || latest.prefix || "",
      coreName,
      firstName,
      lastName,
      affiliationGroup: affGroupRec?.affiliationGroup?.trim() || "หน่วยงานภายนอก",
      affiliation: affRec?.affiliation?.trim() || "หน่วยงานภายนอก",
      minYearBE: Math.min(...years),
      maxYearBE: Math.max(...years),
      courses: Array.from(new Set(sortedDesc.map((r) => r.courseTitle))),
      totalCourses: recs.length,
    });
  }

  return clusters;
}

function clusterRank(c: DuplicatePersonCluster): [number, number, number, number] {
  return [
    c.idCardDigits.length === 13 ? 1 : 0,
    c.totalCourses,
    c.maxYearBE,
    c.personnelId ? 1 : 0,
  ];
}

function orderPair(
  a: DuplicatePersonCluster,
  b: DuplicatePersonCluster
): [DuplicatePersonCluster, DuplicatePersonCluster] {
  const rankA = clusterRank(a);
  const rankB = clusterRank(b);
  for (let i = 0; i < rankA.length; i++) {
    if (rankA[i] !== rankB[i]) {
      return rankA[i] > rankB[i] ? [a, b] : [b, a];
    }
  }
  return [a, b];
}

/**
 * Detects probable duplicate person clusters across the alumni registry without modifying data.
 */
export function detectDuplicateAlumniPairs(
  trainees: HistoricalTrainee[]
): DuplicatePersonCandidate[] {
  const clusters = buildPersonClusters(trainees);
  const candidates = new Map<string, DuplicatePersonCandidate>();

  const registerPair = (
    a: DuplicatePersonCluster,
    b: DuplicatePersonCluster,
    confidence: DuplicateConfidence,
    reason: string
  ) => {
    if (a.personKey === b.personKey) return;
    const [k1, k2] =
      a.personKey < b.personKey
        ? [a.personKey, b.personKey]
        : [b.personKey, a.personKey];
    const pairId = `${k1}::${k2}`;
    if (candidates.has(pairId)) {
      const existing = candidates.get(pairId)!;
      const weight = { high: 3, medium: 2, low: 1 };
      if (weight[confidence] <= weight[existing.confidence]) return;
    }
    const [primary, duplicate] = orderPair(a, b);
    candidates.set(pairId, {
      pairId,
      confidence,
      reason,
      primary,
      duplicate,
    });
  };

  // Tier 1: Exact 13-digit citizen ID split across different personnel keys
  const byIdCard = new Map<string, DuplicatePersonCluster[]>();
  // Tier 2: Exact 9-10 digit phone number
  const byPhone = new Map<string, DuplicatePersonCluster[]>();
  // Tier 3: Identical normalized full name split across different keys
  const byCoreName = new Map<string, DuplicatePersonCluster[]>();
  // Tier 4 buckets: First 2 chars of normalized name or lastName for fast fuzzy matching
  const byFuzzyBucket = new Map<string, DuplicatePersonCluster[]>();
  // Tier 5: Same firstName + same specific association (possible surname change)
  const byFirstNameAndAff = new Map<string, DuplicatePersonCluster[]>();

  for (const c of clusters) {
    if (c.idCardDigits.length === 13) {
      const arr = byIdCard.get(c.idCardDigits) || [];
      arr.push(c);
      byIdCard.set(c.idCardDigits, arr);
    }
    if (c.phoneDigits.length >= 9) {
      const arr = byPhone.get(c.phoneDigits) || [];
      arr.push(c);
      byPhone.set(c.phoneDigits, arr);
    }
    if (c.coreName.length >= 4) {
      const arr = byCoreName.get(c.coreName) || [];
      arr.push(c);
      byCoreName.set(c.coreName, arr);
    }
    if (c.coreName.length >= 6) {
      const prefixKey = `p:${c.coreName.slice(0, 2)}`;
      const pArr = byFuzzyBucket.get(prefixKey) || [];
      pArr.push(c);
      byFuzzyBucket.set(prefixKey, pArr);
      if (c.lastName.length >= 3) {
        const lKey = `l:${c.lastName.replace(/\s+/g, "")}`;
        const lArr = byFuzzyBucket.get(lKey) || [];
        lArr.push(c);
        byFuzzyBucket.set(lKey, lArr);
      }
    }
    const cleanAff = c.affiliation.replace(/\s+/g, " ").trim();
    if (
      c.firstName.length >= 3 &&
      cleanAff &&
      !GENERIC_GROUP_NAMES.has(cleanAff)
    ) {
      const fKey = `${c.firstName.toLowerCase()}||${cleanAff.toLowerCase()}`;
      const fArr = byFirstNameAndAff.get(fKey) || [];
      fArr.push(c);
      byFirstNameAndAff.set(fKey, fArr);
    }
  }

  for (const group of byIdCard.values()) {
    if (group.length < 2) continue;
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        registerPair(group[i], group[j], "high", "เลขบัตร 13 หลักตรงกัน");
      }
    }
  }

  for (const group of byPhone.values()) {
    if (group.length < 2 || group.length > 6) continue;
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        registerPair(group[i], group[j], "high", "เบอร์โทรศัพท์ตรงกัน");
      }
    }
  }

  for (const group of byCoreName.values()) {
    if (group.length < 2) continue;
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        registerPair(
          group[i],
          group[j],
          "high",
          "ชื่อ-นามสกุลเดียวกัน (แยกคนละรหัส)"
        );
      }
    }
  }

  for (const group of byFuzzyBucket.values()) {
    if (group.length < 2 || group.length > 180) continue;
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        const a = group[i];
        const b = group[j];
        if (a.coreName === b.coreName) continue;
        const dist = levenshteinDistance(a.coreName, b.coreName, 2);
        if (dist > 0 && dist <= 2) {
          registerPair(
            a,
            b,
            "medium",
            "ชื่อ-นามสกุลคล้ายกันมาก (ต่างกัน 1–2 ตัวอักษร)"
          );
        }
      }
    }
  }

  for (const group of byFirstNameAndAff.values()) {
    if (group.length < 2 || group.length > 10) continue;
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        const a = group[i];
        const b = group[j];
        if (a.lastName && b.lastName && a.lastName !== b.lastName) {
          registerPair(
            a,
            b,
            "low",
            "ชื่อต้นเหมือนกันในสังกัดเดียวกัน (อาจเปลี่ยนนามสกุล)"
          );
        }
      }
    }
  }

  const confidenceOrder: Record<DuplicateConfidence, number> = {
    high: 0,
    medium: 1,
    low: 2,
  };

  return Array.from(candidates.values()).sort((a, b) => {
    const confDiff =
      confidenceOrder[a.confidence] - confidenceOrder[b.confidence];
    if (confDiff !== 0) return confDiff;
    return b.primary.maxYearBE - a.primary.maxYearBE;
  });
}

/**
 * Lists all unique alumni who do not yet have a 13-digit Thai national ID linked,
 * ordered newest fiscal year first.
 */
export function findMissingIdAlumniByYear(
  trainees: HistoricalTrainee[]
): MissingIdAlumniEntry[] {
  const clusters = buildPersonClusters(trainees);
  return clusters
    .filter((c) => c.idCardDigits.length !== 13)
    .map((c) => ({
      personKey: c.personKey,
      personnelId: c.personnelId,
      name: c.name,
      prefix: c.prefix,
      affiliationGroup: c.affiliationGroup,
      affiliation: c.affiliation,
      latestYearBE: c.maxYearBE,
      firstYearBE: c.minYearBE,
      coursesCount: c.totalCourses,
      courses: c.courses,
      recordIds: c.recordIds,
    }))
    .sort((a, b) => {
      if (b.latestYearBE !== a.latestYearBE) {
        return b.latestYearBE - a.latestYearBE;
      }
      return a.name.localeCompare(b.name, "th");
    });
}

/**
 * Precomputes O(1) lookup maps for classifying applicants as new vs returning alumni.
 */
export function buildAlumniLookupIndex(
  trainees: HistoricalTrainee[]
): AlumniLookupIndex {
  const byIdCard = new Map<string, AlumniLookupInfo>();
  const byName = new Map<string, AlumniLookupInfo>();

  const clusters = buildPersonClusters(trainees);
  for (const c of clusters) {
    const info: AlumniLookupInfo = {
      courseCount: c.totalCourses,
      firstYearBE: c.minYearBE,
      latestYearBE: c.maxYearBE,
      personnelId: c.personnelId || undefined,
      courses: c.courses,
    };

    if (c.idCardDigits.length === 13) {
      const existing = byIdCard.get(c.idCardDigits);
      if (!existing || info.courseCount > existing.courseCount) {
        byIdCard.set(c.idCardDigits, info);
      }
    }

    if (c.coreName.length >= 3) {
      const existing = byName.get(c.coreName);
      if (!existing || info.courseCount > existing.courseCount) {
        byName.set(c.coreName, info);
      }
    }
  }

  return { byIdCard, byName };
}

/**
 * Classifies an applicant against the alumni lookup index (exact 13-digit ID first, then name hint).
 */
export function classifyApplicantAgainstAlumni(
  applicant: { idCard?: string | null; name?: string | null },
  index: AlumniLookupIndex
): ApplicantCohortMatch {
  const cleanId = String(applicant.idCard ?? "").replace(/\D/g, "");
  if (cleanId.length === 13) {
    const match = index.byIdCard.get(cleanId);
    if (match) {
      return {
        status: "returning",
        matchMethod: "id_card",
        courseCount: match.courseCount,
        firstYearBE: match.firstYearBE,
        latestYearBE: match.latestYearBE,
        personnelId: match.personnelId,
        courses: match.courses,
      };
    }
  }

  const normName = normalizeNameForMatching(String(applicant.name ?? ""));
  if (normName.length >= 3) {
    const nameMatch = index.byName.get(normName);
    if (nameMatch) {
      return {
        status: "returning_by_name",
        matchMethod: "name_only",
        courseCount: nameMatch.courseCount,
        firstYearBE: nameMatch.firstYearBE,
        latestYearBE: nameMatch.latestYearBE,
        personnelId: nameMatch.personnelId,
        courses: nameMatch.courses,
      };
    }
  }

  return {
    status: "new",
    matchMethod: "none",
    courseCount: 0,
    courses: [],
  };
}
