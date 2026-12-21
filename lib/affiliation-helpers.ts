import {
  TARGET_GROUPS,
  resolveTargetGroupKeyFromAffiliation,
} from "./courses";
import { THAI_PROVINCES } from "./provinces";
import type { AssociationSuggestion } from "@/components/register/association-autocomplete-input";

export const AFFILIATION_GROUP_OPTIONS = [
  "การกีฬาแห่งประเทศไทย",
  "กองทุนพัฒนาการกีฬาแห่งชาติ",
  "สมาคมกีฬาแห่งประเทศไทย",
  "สมาคมกีฬาแห่งจังหวัด",
  "หน่วยงานภายนอก",
] as const;

export type AffiliationGroupOption = (typeof AFFILIATION_GROUP_OPTIONS)[number];

export function isValidAffiliationGroup(
  value: unknown
): value is AffiliationGroupOption {
  return (
    typeof value === "string" &&
    (AFFILIATION_GROUP_OPTIONS as readonly string[]).includes(value.trim())
  );
}

function resolveCanonicalGroupLabel(
  rawText: string
): AffiliationGroupOption | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;
  if (isValidAffiliationGroup(trimmed)) return trimmed;

  const key = resolveTargetGroupKeyFromAffiliation(trimmed);
  if (!key) return null;
  const matched = TARGET_GROUPS.find((tg) => tg.key === key);
  if (matched && isValidAffiliationGroup(matched.label)) {
    return matched.label;
  }
  return null;
}

/**
 * แยกข้อความสังกัดเต็ม (เช่น "สมาคมกีฬาแห่งประเทศไทย (สมาคมกีฬาว่ายน้ำแห่งประเทศไทย)")
 * ออกเป็น กลุ่มหน่วยงานหลัก 5 กลุ่ม และ ชื่อสมาคม/หน่วยงานย่อย
 * โดยคงชื่อเฉพาะ เช่น "สมาคมเพาะกาย กกท." หรือ "สมาคมกีฬาคนพิการจังหวัด..." ตามจริง
 */
export function parseAffiliationString(
  rawAffiliation: string | null | undefined,
  fallbackGroup?: string
): { group: AffiliationGroupOption; subAffiliation: string } {
  const trimmed = String(rawAffiliation ?? "").trim();
  const safeFallback: AffiliationGroupOption = isValidAffiliationGroup(
    fallbackGroup
  )
    ? fallbackGroup
    : "หน่วยงานภายนอก";

  if (!trimmed) {
    return { group: safeFallback, subAffiliation: "" };
  }

  // รูปแบบ "กลุ่มหลัก (ชื่อสมาคม/หน่วยงานย่อย)" — รองรับวงเล็บซ้อนด้านใน
  const wrapperMatch = trimmed.match(/^([^(]+?)\s*\((.+)\)$/);
  if (wrapperMatch) {
    const outerPrefix = wrapperMatch[1].trim();
    const inner = wrapperMatch[2].trim();
    const canonicalOuter = resolveCanonicalGroupLabel(outerPrefix);
    if (canonicalOuter) {
      return {
        group: canonicalOuter,
        subAffiliation: inner,
      };
    }
  }

  // ตรงกับชื่อกลุ่มหลักเป๊ะๆ ไม่มีชื่อย่อย
  if (isValidAffiliationGroup(trimmed)) {
    return { group: trimmed, subAffiliation: "" };
  }

  // ชื่อหน่วยงานล้วน: ยึด fallbackGroup ที่ถูกต้องก่อน เพื่อไม่บังคับแปลงชื่อเฉพาะ (เช่น สมาคมเพาะกาย กกท.)
  const group: AffiliationGroupOption = isValidAffiliationGroup(fallbackGroup)
    ? fallbackGroup
    : resolveCanonicalGroupLabel(trimmed) || "หน่วยงานภายนอก";

  return {
    group,
    subAffiliation: trimmed,
  };
}

/**
 * รวมกลุ่มหน่วยงานหลักและชื่อสมาคม/หน่วยงานย่อยเป็นข้อความสังกัดมาตรฐานสำหรับใบสมัคร
 */
export function formatFullAffiliation(
  group: string,
  subAffiliation: string
): string {
  const g = String(group ?? "").trim();
  const sub = String(subAffiliation ?? "").trim();
  if (g && sub && sub !== g) {
    return `${g} (${sub})`;
  }
  return g || sub;
}

export interface SubAffiliationFieldMeta {
  label: string;
  placeholder: string;
  required: boolean;
  helper: string;
}

export function getSubAffiliationFieldMeta(
  group: string
): SubAffiliationFieldMeta {
  switch (group) {
    case "การกีฬาแห่งประเทศไทย":
      return {
        label: "ระบุสำนัก / ฝ่าย / กอง (สังกัด กกท.)",
        placeholder:
          "เช่น ฝ่ายพัฒนากีฬาเป็นเลิศ, ฝ่ายวิทยาศาสตร์การกีฬา, กองประชาสัมพันธ์",
        required: false,
        helper: "* สำหรับพนักงานหรือลูกจ้าง กกท. ระบุสังกัดฝ่าย/กองที่ปฏิบัติงาน",
      };
    case "กองทุนพัฒนาการกีฬาแห่งชาติ":
      return {
        label: "ระบุกลุ่มงาน / งาน (สังกัดกองทุนฯ)",
        placeholder: "เช่น งานสนับสนุนสวัสดิการกีฬา, งานบริหารการเงินกองทุน",
        required: false,
        helper: "* ระบุส่วนงานที่ปฏิบัติงานในกองทุนพัฒนาการกีฬาแห่งชาติ",
      };
    case "สมาคมกีฬาแห่งประเทศไทย":
      return {
        label: "ระบุชื่อสมาคมกีฬาแห่งประเทศไทย (เฉพาะเจาะจง)",
        placeholder:
          "เช่น สมาคมกีฬาทางน้ำแห่งประเทศไทย, สมาคมกีฬาเทควันโดแห่งประเทศไทย",
        required: true,
        helper:
          "* จำเป็นต้องระบุชื่อสมาคมกีฬาเพื่อการตรวจสอบสิทธิ์และจัดสรรโควตาสัดส่วน",
      };
    case "สมาคมกีฬาแห่งจังหวัด":
      return {
        label: "ระบุชื่อสมาคมกีฬาแห่งจังหวัด (เฉพาะเจาะจง)",
        placeholder:
          "เช่น สมาคมกีฬาแห่งจังหวัดเชียงใหม่, สมาคมกีฬาแห่งจังหวัดขอนแก่น",
        required: true,
        helper:
          "* จำเป็นต้องระบุจังหวัดของสมาคมกีฬาเพื่อการตรวจสอบสิทธิ์และจัดสรรโควตาสัดส่วน",
      };
    case "หน่วยงานภายนอก":
    default:
      return {
        label: "ระบุชื่อหน่วยงาน / องค์กร / สถาบัน",
        placeholder:
          "เช่น กรมพลศึกษา, คณะวิทยาศาสตร์การกีฬา มหาวิทยาลัย..., สโมสร...",
        required: true,
        helper: "* ระบุชื่อองค์กรหรือสถาบันต้นสังกัดของท่าน",
      };
  }
}

export function buildAffiliationSuggestions(
  group: string,
  nationalAssociations: Array<{
    name: string;
    orderNo: number;
    aliases?: string[];
  }>
): AssociationSuggestion[] | null {
  if (group === "สมาคมกีฬาแห่งประเทศไทย") {
    return [...nationalAssociations]
      .sort((a, b) => a.orderNo - b.orderNo)
      .map((assoc) => ({
        value: assoc.name,
        subtitle: `ลำดับ ${assoc.orderNo}`,
        searchTerms: assoc.aliases,
      }));
  }
  if (group === "สมาคมกีฬาแห่งจังหวัด") {
    return THAI_PROVINCES.map((province) => {
      const cleanProvinceName = province.nameTh.replace(/^จังหวัด/, "").trim();
      const assocName =
        cleanProvinceName === "กรุงเทพมหานคร"
          ? "สมาคมกีฬาแห่งจังหวัดกรุงเทพมหานคร"
          : `สมาคมกีฬาแห่งจังหวัด${cleanProvinceName}`;
      return {
        value: assocName,
        subtitle: province.regionNameTh,
        searchTerms: [
          province.nameTh,
          cleanProvinceName,
          province.nameEn,
          province.regionNameTh,
          ...(cleanProvinceName === "กรุงเทพมหานคร"
            ? ["สมาคมกีฬาแห่งกรุงเทพมหานคร", "กทม", "กรุงเทพ"]
            : []),
        ],
      };
    });
  }
  return null;
}

export function buildAffiliationChangeAuditNote(
  prev: { affiliation: string; position: string },
  next: { affiliation: string; position: string }
): string | null {
  const prevAff = String(prev.affiliation ?? "").trim();
  const nextAff = String(next.affiliation ?? "").trim();
  const prevPos = String(prev.position ?? "").trim();
  const nextPos = String(next.position ?? "").trim();

  const parts: string[] = [];
  if (prevAff !== nextAff) {
    parts.push(`สังกัด "${prevAff || "-"}" → "${nextAff || "-"}"`);
  }
  if (prevPos !== nextPos) {
    parts.push(`ตำแหน่ง "${prevPos || "-"}" → "${nextPos || "-"}"`);
  }

  if (parts.length === 0) return null;
  return `แก้ไขข้อมูลผู้สมัคร: ${parts.join(" · ")}`;
}

/**
 * ปิดบังเบอร์โทรศัพท์บางส่วนเพื่อความปลอดภัยตาม PDPA สำหรับแสดงบนหน้าสาธารณะ
 */
export function maskPhoneForPublicDisplay(
  rawPhone: string | null | undefined
): string {
  const raw = String(rawPhone ?? "").trim();
  if (!raw) return "";
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 10) {
    return `${digits.slice(0, 3)}-XXX-${digits.slice(6)}`;
  }
  if (digits.length === 9) {
    return `${digits.slice(0, 2)}-XXX-${digits.slice(5)}`;
  }
  return raw.length > 5 ? `${raw.slice(0, 3)}***${raw.slice(-2)}` : raw;
}

/**
 * ปิดบังอีเมลบางส่วนเพื่อความปลอดภัยตาม PDPA สำหรับแสดงบนหน้าสาธารณะ
 */
export function maskEmailForPublicDisplay(
  rawEmail: string | null | undefined
): string {
  const raw = String(rawEmail ?? "").trim();
  const atIndex = raw.indexOf("@");
  if (atIndex <= 0) return "";
  const local = raw.slice(0, atIndex);
  const domain = raw.slice(atIndex + 1);
  if (!domain) return "";
  if (local.length <= 2) {
    return `${local[0]}***@${domain}`;
  }
  return `${local.slice(0, 2)}***@${domain}`;
}

export interface AlumniSyncDiff {
  hasAnyChange: boolean;
  groupChanged: boolean;
  affiliationChanged: boolean;
  phoneChanged: boolean;
  emailChanged: boolean;
  currentGroup: string;
  currentAffiliation: string;
  nextGroup: AffiliationGroupOption;
  nextAffiliation: string;
  currentPhone: string;
  nextPhone: string;
  currentEmail: string;
  nextEmail: string;
}

/**
 * คำนวณส่วนต่างระหว่างข้อมูลในใบสมัคร (เช่น สมาคมข้อ 3.1, กลุ่มหน่วยงาน, เบอร์โทร, อีเมล)
 * กับข้อมูลล่าสุดของศิษย์เก่าในทำเนียบ กกท. เพื่อแสดงให้เจ้าหน้าที่ยืนยันก่อนอัปเดตตอนอนุมัติ
 */
export function buildAlumniSyncDiffFromApplication(
  applicant: {
    affiliation?: string | null;
    phone?: string | null;
    email?: string | null;
  },
  existingAlumni: {
    affiliation?: string | null;
    affiliationGroup?: string | null;
    phone?: string | null;
    email?: string | null;
  }
): AlumniSyncDiff {
  const parsed = parseAffiliationString(applicant.affiliation);
  const nextGroup = parsed.group;
  const nextAffiliation = parsed.subAffiliation || parsed.group;
  const currentGroup = String(existingAlumni.affiliationGroup ?? "").trim();
  const currentAffiliation = String(existingAlumni.affiliation ?? "").trim();
  const currentPhone = String(existingAlumni.phone ?? "").trim();
  const nextPhone = String(applicant.phone ?? "").trim();
  const currentEmail = String(existingAlumni.email ?? "").trim();
  const nextEmail = String(applicant.email ?? "").trim();

  const groupChanged = Boolean(nextGroup) && nextGroup !== currentGroup;
  const affiliationChanged =
    Boolean(nextAffiliation) && nextAffiliation !== currentAffiliation;
  const nextPhoneDigits = nextPhone.replace(/\D/g, "");
  const currentPhoneDigits = currentPhone.replace(/\D/g, "");
  const phoneChanged =
    nextPhoneDigits.length >= 9 && nextPhoneDigits !== currentPhoneDigits;
  const emailChanged =
    Boolean(nextEmail) && nextEmail.toLowerCase() !== currentEmail.toLowerCase();

  return {
    hasAnyChange:
      groupChanged || affiliationChanged || phoneChanged || emailChanged,
    groupChanged,
    affiliationChanged,
    phoneChanged,
    emailChanged,
    currentGroup,
    currentAffiliation,
    nextGroup,
    nextAffiliation,
    currentPhone,
    nextPhone,
    currentEmail,
    nextEmail,
  };
}


