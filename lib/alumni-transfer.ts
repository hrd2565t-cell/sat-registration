import type { HistoricalTrainee } from "./alumni-store";
import type { ApplicantRecord } from "./applications-store";
import { getCoreNameKey, parseThaiFullName, smartInferAffiliationGroup } from "./smart-name-engine";

export type AlumniTransferMatchStatus = "new" | "returning" | "already_synced";

export interface AlumniTransferCandidate {
  ref: string;
  applicantName: string;
  cleanFullName: string;
  prefix: string;
  firstName: string;
  lastName: string;
  gender?: "male" | "female";
  idCard: string;
  maskedIdCard: string;
  phone: string;
  email: string;
  affiliationGroup: string;
  affiliation: string;
  sportsType: string;
  position: string;
  candidateOrder?: number;
  matchStatus: AlumniTransferMatchStatus;
  existingPersonnelId?: string;
  priorCourseCount: number;
  deterministicId: string;
}

export interface AlumniTransferOptions {
  courseId: number;
  courseTitle: string;
  yearBE: number;
  courseCategory: string;
  batch: string;
  passedDate: string;
}

export interface AlumniTransferItemPayload {
  ref: string;
  name: string;
  idCard: string;
  phone?: string;
  email?: string;
  affiliation: string;
  position?: string;
  candidateOrder?: number;
}

const CANONICAL_AFFILIATION_GROUPS = [
  "การกีฬาแห่งประเทศไทย",
  "กองทุนพัฒนาการกีฬาแห่งชาติ",
  "สมาคมกีฬาแห่งประเทศไทย",
  "สมาคมกีฬาแห่งจังหวัด",
  "หน่วยงานภายนอก",
] as const;

export function buildAlumniTransferId(applicantRef: string, yearBE: number): string {
  const safeRef = (applicantRef || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, "");
  return `trn-app-${safeRef}-${yearBE}`;
}

export function maskCitizenIdForPreview(idCard: string): string {
  const digits = (idCard || "").replace(/\D/g, "");
  if (digits.length !== 13) return "-";
  return `x-xxxx-xxxxx-${digits.slice(10, 12)}-${digits.slice(12)}`;
}

export function inferGenderFromPrefix(prefix: string): "male" | "female" | undefined {
  const clean = (prefix || "").trim();
  if (!clean) return undefined;
  if (
    clean === "นาง" ||
    clean === "นางสาว" ||
    clean === "น.ส." ||
    clean === "แพทย์หญิง" ||
    clean === "คุณหญิง" ||
    clean === "ท่านผู้หญิง" ||
    clean.endsWith("หญิง")
  ) {
    return "female";
  }
  if (
    clean === "นาย" ||
    clean.startsWith("ว่าที่") ||
    clean.startsWith("พล") ||
    clean.startsWith("พัน") ||
    clean.startsWith("ร้อย") ||
    clean.startsWith("จ่า") ||
    clean.startsWith("สิบ") ||
    clean.startsWith("นาวา") ||
    clean.startsWith("เรือ") ||
    /^พ\.?ต\.?[อตท]\.?/.test(clean) ||
    /^ร\.?ต\.?[อตท]\.?/.test(clean)
  ) {
    return "male";
  }
  return undefined;
}

export function parseApplicantAffiliation(rawAffiliation: string): {
  affiliationGroup: string;
  affiliation: string;
  sportsType: string;
} {
  const clean = (rawAffiliation || "")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) {
    return {
      affiliationGroup: "หน่วยงานภายนอก",
      affiliation: "หน่วยงานภายนอก",
      sportsType: "หน่วยงานภายนอก",
    };
  }

  let current = clean;
  let detectedGroup: string | null = null;

  for (let depth = 0; depth < 3; depth++) {
    let matchedInLayer = false;
    for (const group of CANONICAL_AFFILIATION_GROUPS) {
      if (current === group) {
        return {
          affiliationGroup: detectedGroup || group,
          affiliation: group,
          sportsType: group,
        };
      }
      const pattern = new RegExp(`^${group}\\s*\\(([\\s\\S]*)\\)$`);
      const match = current.match(pattern);
      if (match) {
        if (!detectedGroup) {
          detectedGroup = group;
        }
        const inner = match[1].trim();
        if (!inner) {
          return {
            affiliationGroup: detectedGroup,
            affiliation: detectedGroup,
            sportsType: detectedGroup,
          };
        }
        current = inner;
        matchedInLayer = true;
        break;
      }
    }
    if (!matchedInLayer) break;
  }

  if (detectedGroup) {
    return {
      affiliationGroup: detectedGroup,
      affiliation: current,
      sportsType: current,
    };
  }

  const inferred = smartInferAffiliationGroup(current);
  return {
    affiliationGroup: inferred.group,
    affiliation: current,
    sportsType: current,
  };
}

export function inferCourseCategoryForAlumni(
  title: string
): "ผู้บริหารกีฬา" | "ผู้ฝึกสอนกีฬา" | "อื่นๆ" {
  const t = (title || "").trim();
  if (t.includes("ผู้ฝึกสอน") || t.includes("โค้ช")) {
    return "ผู้ฝึกสอนกีฬา";
  }
  if (
    t.includes("บริหาร") ||
    t.includes("ผู้นำ") ||
    t.includes("งบประมาณ") ||
    t.includes("จัดซื้อจัดจ้าง") ||
    t.includes("ธรรมาภิบาล")
  ) {
    return "ผู้บริหารกีฬา";
  }
  return "อื่นๆ";
}

export function getTodayBangkokISO(): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Bangkok",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export function normalizeCourseTitleForCompare(title: string): string {
  return (title || "").trim().replace(/\s+/g, " ").toLowerCase();
}

function findMatchingAlumniRecords(
  cleanId: string,
  coreNameKey: string,
  existingTrainees: HistoricalTrainee[]
): HistoricalTrainee[] {
  return existingTrainees.filter((t) => {
    const tCleanId = t.idCard ? t.idCard.replace(/\D/g, "") : "";
    if (cleanId.length === 13 && tCleanId.length === 13 && tCleanId === cleanId) {
      return true;
    }
    if (coreNameKey.length >= 4 && getCoreNameKey(t.name) === coreNameKey) {
      return true;
    }
    return false;
  });
}

export function buildAlumniTransferPreview(
  approvedApplicants: Pick<
    ApplicantRecord,
    "ref" | "name" | "idCard" | "phone" | "email" | "affiliation" | "position" | "candidateOrder"
  >[],
  existingTrainees: HistoricalTrainee[],
  options: AlumniTransferOptions
): AlumniTransferCandidate[] {
  const sorted = [...approvedApplicants].sort((a, b) => {
    const ordA = a.candidateOrder ?? 999999;
    const ordB = b.candidateOrder ?? 999999;
    if (ordA !== ordB) return ordA - ordB;
    return a.ref.localeCompare(b.ref);
  });

  const normalizedTargetTitle = normalizeCourseTitleForCompare(options.courseTitle);

  return sorted.map((app) => {
    const parsed = parseThaiFullName(app.name);
    const cleanId = (app.idCard || "").replace(/\D/g, "");
    const deterministicId = buildAlumniTransferId(app.ref, options.yearBE);
    const aff = parseApplicantAffiliation(app.affiliation);
    const matchedRecords = findMatchingAlumniRecords(
      cleanId,
      parsed.coreNameKey,
      existingTrainees
    );

    const alreadySynced =
      existingTrainees.some((t) => t.id === deterministicId) ||
      matchedRecords.some(
        (t) =>
          t.yearBE === options.yearBE &&
          ((typeof t.courseId === "number" && t.courseId === options.courseId) ||
            (normalizedTargetTitle.length > 0 &&
              normalizeCourseTitleForCompare(t.courseTitle) === normalizedTargetTitle))
      );

    const existingPersonnelId = matchedRecords.find((r) => Boolean(r.personnelId))?.personnelId;
    const matchStatus: AlumniTransferMatchStatus = alreadySynced
      ? "already_synced"
      : matchedRecords.length > 0
      ? "returning"
      : "new";

    return {
      ref: app.ref,
      applicantName: app.name,
      cleanFullName: parsed.cleanFullName || app.name.trim(),
      prefix: parsed.prefix,
      firstName: parsed.firstName,
      lastName: parsed.lastName,
      gender: inferGenderFromPrefix(parsed.prefix),
      idCard: cleanId,
      maskedIdCard: maskCitizenIdForPreview(cleanId),
      phone: (app.phone || "").trim(),
      email: (app.email || "").trim(),
      affiliationGroup: aff.affiliationGroup,
      affiliation: aff.affiliation,
      sportsType: aff.sportsType,
      position: (app.position || "").trim(),
      candidateOrder: app.candidateOrder,
      matchStatus,
      existingPersonnelId,
      priorCourseCount: matchedRecords.length,
      deterministicId,
    };
  });
}

function computeHighestPersonnelSequence(trainees: HistoricalTrainee[]): number {
  let maxNum = 1965;
  for (const t of trainees) {
    const pId = t.personnelId || t.idCard || "";
    if (pId.startsWith("USR-2026-")) {
      const numPart = parseInt(pId.replace("USR-2026-", ""), 10);
      if (!Number.isNaN(numPart) && numPart > maxNum) {
        maxNum = numPart;
      }
    }
  }
  return maxNum;
}

export function buildTraineesForTransfer(
  selectedItems: AlumniTransferItemPayload[],
  existingTrainees: HistoricalTrainee[],
  options: AlumniTransferOptions
): {
  toInsert: HistoricalTrainee[];
  skippedCount: number;
  newPersonCount: number;
  returningPersonCount: number;
} {
  const normalizedInputs = selectedItems.map((item) => ({
    ref: item.ref.trim(),
    name: item.name.trim(),
    idCard: (item.idCard || "").trim(),
    phone: (item.phone || "").trim(),
    email: (item.email || "").trim(),
    affiliation: (item.affiliation || "").trim(),
    position: (item.position || "").trim(),
    candidateOrder: item.candidateOrder,
  }));

  const previews = buildAlumniTransferPreview(normalizedInputs, existingTrainees, options);
  const now = new Date().toISOString();
  let nextSeq = computeHighestPersonnelSequence(existingTrainees);

  const seenRefs = new Set<string>();
  const batchPersonIdByIdentity = new Map<string, string>();

  const toInsert: HistoricalTrainee[] = [];
  let skippedCount = 0;
  let newPersonCount = 0;
  let returningPersonCount = 0;

  for (const candidate of previews) {
    if (!candidate.ref || seenRefs.has(candidate.ref)) {
      continue;
    }
    seenRefs.add(candidate.ref);

    if (candidate.matchStatus === "already_synced") {
      skippedCount++;
      continue;
    }

    const coreKey = getCoreNameKey(candidate.cleanFullName);
    const idKey = candidate.idCard.length === 13 ? `id:${candidate.idCard}` : "";
    const nameKey = coreKey.length >= 4 ? `name:${coreKey}` : "";

    let assignedPersonnelId =
      candidate.existingPersonnelId ||
      (idKey ? batchPersonIdByIdentity.get(idKey) : undefined) ||
      (nameKey ? batchPersonIdByIdentity.get(nameKey) : undefined);

    if (!assignedPersonnelId) {
      nextSeq += 1;
      assignedPersonnelId = `USR-2026-${String(nextSeq).padStart(4, "0")}`;
      if (candidate.matchStatus === "returning") {
        returningPersonCount++;
      } else {
        newPersonCount++;
      }
    } else if (candidate.matchStatus === "returning") {
      returningPersonCount++;
    } else {
      // Matched another person inside the same batch
      returningPersonCount++;
    }

    if (idKey) batchPersonIdByIdentity.set(idKey, assignedPersonnelId);
    if (nameKey) batchPersonIdByIdentity.set(nameKey, assignedPersonnelId);

    const trainee: HistoricalTrainee = {
      id: candidate.deterministicId,
      personnelId: assignedPersonnelId,
      idCard: candidate.idCard || assignedPersonnelId,
      name: candidate.cleanFullName,
      prefix: candidate.prefix || undefined,
      firstName: candidate.firstName || undefined,
      lastName: candidate.lastName || undefined,
      gender: candidate.gender,
      phone: candidate.phone || undefined,
      email: candidate.email || undefined,
      affiliation: candidate.affiliation,
      affiliationGroup: candidate.affiliationGroup,
      sportsType: candidate.sportsType,
      yearBE: options.yearBE,
      courseId: options.courseId,
      courseTitle: options.courseTitle.trim(),
      courseCategory: options.courseCategory.trim() || "อื่นๆ",
      batch: options.batch.trim() || `รุ่นปี พ.ศ. ${options.yearBE}`,
      passedDate: options.passedDate.trim() || getTodayBangkokISO(),
      status: "active",
      isVerified: candidate.idCard.length === 13,
      verifiedAt: candidate.idCard.length === 13 ? now : undefined,
      duties: [],
      createdAt: now,
      updatedAt: now,
    };

    toInsert.push(trainee);
  }

  return {
    toInsert,
    skippedCount,
    newPersonCount,
    returningPersonCount,
  };
}
