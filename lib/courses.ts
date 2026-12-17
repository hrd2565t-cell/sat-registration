import defaultCoursesData from "@/data/courses.json";

export interface TargetGroupQuotas {
  sat: number; // การกีฬาแห่งประเทศไทย
  nationalAssoc: number; // สมาคมกีฬาแห่งประเทศไทย
  provincialAssoc: number; // สมาคมกีฬาแห่งจังหวัด
  nsdf: number; // กองทุนพัฒนาการกีฬาแห่งชาติ
  external: number; // หน่วยงานภายนอก
}

export const TARGET_GROUPS = [
  { key: "sat", label: "การกีฬาแห่งประเทศไทย" },
  { key: "nsdf", label: "กองทุนพัฒนาการกีฬาแห่งชาติ" },
  { key: "nationalAssoc", label: "สมาคมกีฬาแห่งประเทศไทย" },
  { key: "provincialAssoc", label: "สมาคมกีฬาแห่งจังหวัด" },
  { key: "external", label: "หน่วยงานภายนอก" },
] as const;

export type TargetGroupKey = (typeof TARGET_GROUPS)[number]["key"];

export const DEFAULT_TARGET_QUOTAS: TargetGroupQuotas = {
  sat: 5,
  nationalAssoc: 15,
  provincialAssoc: 15,
  nsdf: 0,
  external: 5,
};

/**
 * เกลี่ยสัดส่วน 5 กลุ่มเป้าหมายให้พอดีกับจำนวนที่นั่ง (capacity)
 */
export function balanceQuotasToCapacity(capacity: number): TargetGroupQuotas {
  const cap = Math.max(0, capacity);
  if (cap === 40) {
    return {
      sat: 5,
      nationalAssoc: 15,
      provincialAssoc: 15,
      nsdf: 0,
      external: 5,
    };
  }
  const sat = Math.round(cap * 0.15);
  const ext = Math.max(0, Math.round(cap * 0.15));
  const remaining = Math.max(0, cap - sat - ext);
  const national = Math.ceil(remaining / 2);
  const provincial = remaining - national;
  return {
    sat,
    nationalAssoc: national,
    provincialAssoc: provincial,
    nsdf: 0,
    external: ext,
  };
}

/**
 * ตรวจสอบว่าโควตานี้เป็นค่าดั้งเดิม 50 คนที่ค้างมาจากระบบก่อนหน้าหรือไม่
 * (sat: 10 + national: 15 + provincial: 15 + nsdf: 5 + ext: 5 = 50)
 */
export function isLegacy50Quota(
  q?: TargetGroupQuotas | null
): boolean {
  if (!q) return false;
  return (
    q.sat === 10 &&
    q.nationalAssoc === 15 &&
    q.provincialAssoc === 15 &&
    q.nsdf === 5 &&
    q.external === 5
  );
}

/**
 * รวมผลรวมโควตา 5 กลุ่มเป้าหมาย
 */
export function getTotalTargetQuotas(
  q?: TargetGroupQuotas | null
): number {
  if (!q) return 0;
  return (
    (q.sat || 0) +
    (q.nationalAssoc || 0) +
    (q.provincialAssoc || 0) +
    (q.nsdf || 0) +
    (q.external || 0)
  );
}

/**
 * คืนรายการกลุ่มเป้าหมายที่เปิดรับสำหรับหลักสูตรที่ระบุ (พิจารณาจาก targetQuotas > 0)
 * หากหลักสูตรไม่ได้กำหนดโควตา หรือโควตาทุกกลุ่มเป็น 0 จะคืนทั้ง 5 กลุ่มเป็นค่า fallback
 */
export function getAllowedTargetGroupsForCourse(
  course?: Pick<Course, "targetQuotas"> | null
) {
  const quotas = course?.targetQuotas;
  if (!quotas) return [...TARGET_GROUPS];
  const allowed = TARGET_GROUPS.filter((tg) => (quotas[tg.key] ?? 0) > 0);
  return allowed.length > 0 ? allowed : [...TARGET_GROUPS];
}

/**
 * ตรวจสอบว่าสังกัดหลัก (เช่น label หรือ "สังกัด (หน่วยงานย่อย)")
 * อยู่ในกลุ่มเป้าหมายที่หลักสูตรนี้เปิดรับหรือไม่
 */
export function isAffiliationAllowedForCourse(
  affiliation: string | null | undefined,
  course?: Pick<Course, "targetQuotas"> | null
): boolean {
  const allowed = getAllowedTargetGroupsForCourse(course);
  const resolvedKey = resolveTargetGroupKeyFromAffiliation(affiliation);
  if (resolvedKey) {
    return allowed.some((tg) => tg.key === resolvedKey);
  }
  const normalized = (affiliation ?? "").trim();
  if (!normalized) return false;
  return allowed.some(
    (tg) =>
      normalized === tg.label || normalized.startsWith(`${tg.label} (`)
  );
}

export interface DocumentItemSetting {
  enabled: boolean;
  required: boolean;
  label?: string;
  hint?: string;
  onlyTargetGroups?: TargetGroupKey[];
  policyVersion?: number;
}

export const SAKA_ASSOCIATION_TARGET_GROUPS: TargetGroupKey[] = [
  "nationalAssoc",
  "provincialAssoc",
];

export const SAKA_ASSOCIATION_HINT =
  "สำเนาใบสำคัญแสดงการจดทะเบียนแต่งตั้งคณะกรรมการสมาคมกีฬา (แบบ ส.ฬ. 8) เพื่อยืนยันสถานะการดำรงตำแหน่งในสมาคม (ไฟล์ PDF หรือรูปภาพ)";

export interface CourseDocumentConfig {
  photo: DocumentItemSetting;
  cover: DocumentItemSetting;
  certificate: DocumentItemSetting;
  idcard: DocumentItemSetting;
  saka: DocumentItemSetting;
}

export const DEFAULT_DOCUMENT_CONFIG: CourseDocumentConfig = {
  photo: {
    enabled: true,
    required: true,
    label: "รูปถ่ายหน้าตรง ถ่ายไม่เกิน 6 เดือน",
    hint: "สำหรับพิมพ์บัตรประจำตัว (ไฟล์ JPG/PNG ระบบบีบอัดอัตโนมัติ)",
  },
  cover: {
    enabled: true,
    required: true,
    label: "หนังสือนำส่งจากต้นสังกัดหรือสมาคมกีฬา",
    hint: "ไฟล์ PDF หรือไฟล์รูปภาพ (JPG/PNG)",
  },
  certificate: {
    enabled: true,
    required: false,
    label: "หนังสือรับรองการปฏิบัติหน้าที่ให้กับสมาคม/หน่วยงาน",
    hint: "ไฟล์ PDF หรือไฟล์รูปภาพ (JPG/PNG)",
  },
  idcard: {
    enabled: true,
    required: true,
    label: "สำเนาบัตรประจำตัวประชาชน พร้อมลงนามรับรองสำเนาถูกต้อง",
    hint: "ไฟล์ PDF หรือไฟล์รูปภาพ (JPG/PNG)",
  },
  saka: {
    enabled: false,
    required: false,
    label: "สำเนาใบ ส.ฬ. 8",
    hint: SAKA_ASSOCIATION_HINT,
  },
};

export function isExecutiveManagementCourse(
  course?: Pick<Course, "id" | "title"> | null
): boolean {
  if (!course) return false;
  if (course.id === 1) return true;
  return (
    typeof course.title === "string" &&
    course.title.includes("การเสริมสร้างศักยภาพการบริหารจัดการองค์กีฬาเพื่อความเป็นเลิศ")
  );
}

export function resolveTargetGroupKeyFromAffiliation(
  affiliation?: string | null
): TargetGroupKey | null {
  const raw = (affiliation || "").trim();
  if (!raw) return null;

  for (const tg of TARGET_GROUPS) {
    if (
      raw === tg.label ||
      raw.startsWith(`${tg.label} (`) ||
      raw.startsWith(tg.label)
    ) {
      return tg.key;
    }
  }

  const compact = raw.replace(/[\u200B-\u200D\uFEFF\s]+/g, "");
  if (compact.includes("กองทุนพัฒนาการกีฬาแห่งชาติ") || compact.includes("กองทุน")) {
    return "nsdf";
  }
  if (
    compact.includes("การกีฬาแห่งประเทศไทย") ||
    compact === "กกท" ||
    compact === "กกท."
  ) {
    return "sat";
  }
  if (
    !compact.includes("คนพิการ") &&
    !compact.includes("คนตาบอด") &&
    (compact.includes("สมาคมกีฬาแห่งจังหวัด") || compact.includes("สมาคมกีฬาจังหวัด"))
  ) {
    return "provincialAssoc";
  }
  if (
    compact.includes("สมาคมกีฬา") &&
    (compact.includes("แห่งประเทศไทย") || compact.includes("แห่งชาติ"))
  ) {
    return "nationalAssoc";
  }
  return "external";
}

export function isDocumentApplicableForAffiliation(
  setting: DocumentItemSetting | undefined,
  affiliation?: string | null
): boolean {
  if (!setting?.enabled) return false;
  if (!Array.isArray(setting.onlyTargetGroups) || setting.onlyTargetGroups.length === 0) {
    return true;
  }
  const groupKey = resolveTargetGroupKeyFromAffiliation(affiliation);
  if (!groupKey) return false;
  return setting.onlyTargetGroups.includes(groupKey);
}

export function mergeCourseSakaConfig(
  course: Pick<Course, "id" | "title"> | null | undefined,
  seedSaka: DocumentItemSetting | undefined,
  persistedSaka: DocumentItemSetting | undefined
): DocumentItemSetting {
  const isExecCourse = isExecutiveManagementCourse(course);
  if (
    isExecCourse &&
    !(persistedSaka?.policyVersion && persistedSaka.policyVersion >= 2)
  ) {
    return {
      ...DEFAULT_DOCUMENT_CONFIG.saka,
      enabled: true,
      required: true,
      onlyTargetGroups: [...SAKA_ASSOCIATION_TARGET_GROUPS],
      hint: persistedSaka?.hint || SAKA_ASSOCIATION_HINT,
      policyVersion: 2,
    };
  }
  if (persistedSaka) {
    return {
      ...DEFAULT_DOCUMENT_CONFIG.saka,
      ...(seedSaka || {}),
      ...persistedSaka,
      onlyTargetGroups: persistedSaka.onlyTargetGroups,
    };
  }
  return {
    ...DEFAULT_DOCUMENT_CONFIG.saka,
    ...(seedSaka || {}),
  };
}

export function getCourseDocumentConfig(
  course?: Course | null
): CourseDocumentConfig {
  if (!course) return DEFAULT_DOCUMENT_CONFIG;
  if (course.documentConfig) {
    return {
      photo: {
        ...DEFAULT_DOCUMENT_CONFIG.photo,
        ...(course.documentConfig.photo || {}),
      },
      cover: {
        ...DEFAULT_DOCUMENT_CONFIG.cover,
        ...(course.documentConfig.cover || {}),
      },
      certificate: {
        ...DEFAULT_DOCUMENT_CONFIG.certificate,
        ...(course.documentConfig.certificate || {}),
      },
      idcard: {
        ...DEFAULT_DOCUMENT_CONFIG.idcard,
        ...(course.documentConfig.idcard || {}),
      },
      saka: mergeCourseSakaConfig(course, undefined, course.documentConfig.saka),
    };
  }

  // Smart defaults based on course ID / title if not set yet
  const isCoachCourse =
    course.id === 2 || (typeof course.title === "string" && course.title.includes("ผู้ฝึกสอน"));
  const isExecCourse = isExecutiveManagementCourse(course);
  return {
    ...DEFAULT_DOCUMENT_CONFIG,
    certificate: {
      ...DEFAULT_DOCUMENT_CONFIG.certificate,
      enabled: course.id === 1 || course.id === 2 || course.id === 4,
      required: false,
    },
    idcard: {
      ...DEFAULT_DOCUMENT_CONFIG.idcard,
      enabled: true,
      required: true,
    },
    saka: isExecCourse
      ? {
          ...DEFAULT_DOCUMENT_CONFIG.saka,
          enabled: true,
          required: true,
          onlyTargetGroups: [...SAKA_ASSOCIATION_TARGET_GROUPS],
          hint: SAKA_ASSOCIATION_HINT,
          policyVersion: 2,
        }
      : {
          ...DEFAULT_DOCUMENT_CONFIG.saka,
          enabled: isCoachCourse,
          required: isCoachCourse,
        },
  };
}

export interface CourseAnnouncementFile {
  name: string;
  storagePath?: string;
  dataUrl?: string; // Supabase Storage public URL or Base64 Data URL
  uploadedAt: string;
  fileSize?: string;
}

export const MAX_GUIDELINE_FILES_PER_COURSE = 5;
export const MAX_GUIDELINE_PDF_BYTES = 10 * 1024 * 1024; // 10 MB

export interface CourseGuidelineFile {
  id: string;
  title: string; // ชื่อเอกสารที่แอดมินตั้งให้ผู้สมัครเห็น
  name: string; // ชื่อไฟล์ต้นฉบับ (.pdf)
  storagePath?: string; // guidelines/course-{id}-{fileId}-{name}.pdf
  dataUrl?: string; // /api/guidelines/{courseId}/{fileId} หรือ Base64 Data URL (กรณีออฟไลน์)
  fileSize?: string;
  uploadedAt: string;
}

export function isSafeGuidelineStoragePath(rawPath: string): boolean {
  const normalized = String(rawPath || "").trim().replace(/^\/+/, "");
  if (!normalized || normalized.includes("..") || normalized.includes("\\")) {
    return false;
  }
  return normalized.startsWith("guidelines/");
}

export function isSafeGuidelineFileId(rawId: string): boolean {
  return /^[a-zA-Z0-9_-]{3,64}$/.test(String(rawId || "").trim());
}

export function buildGuidelineFileApiUrl(
  courseId: number,
  fileId: string,
  download = false
): string {
  const safeCourseId = Number.isInteger(courseId) && courseId > 0 ? courseId : 0;
  const base = `/api/guidelines/${safeCourseId}/${encodeURIComponent(fileId)}`;
  return download ? `${base}?download=1` : base;
}

export function sanitizeCourseGuidelinesSummary(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const result: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim().slice(0, 400);
    if (trimmed) {
      result.push(trimmed);
    }
    if (result.length >= 20) break;
  }
  return result;
}

export function sanitizeCourseGuidelineFiles(
  raw: unknown,
  courseId?: number
): CourseGuidelineFile[] {
  if (!Array.isArray(raw)) return [];
  const seenIds = new Set<string>();
  const result: CourseGuidelineFile[] = [];

  for (let i = 0; i < raw.length; i++) {
    const entry = raw[i];
    if (!entry || typeof entry !== "object") continue;
    const src = entry as Partial<CourseGuidelineFile>;
    const rawId = typeof src.id === "string" ? src.id.trim() : "";
    const id = isSafeGuidelineFileId(rawId) ? rawId : `gl-${i + 1}`;
    if (seenIds.has(id)) continue;
    seenIds.add(id);

    const name = String(src.name ?? "").trim().slice(0, 200);
    const title = String(src.title ?? "").trim().slice(0, 140) || name;
    if (!name && !title) continue;

    const rawStoragePath =
      typeof src.storagePath === "string" ? src.storagePath.trim() : "";
    const storagePath =
      rawStoragePath && isSafeGuidelineStoragePath(rawStoragePath)
        ? rawStoragePath.replace(/^\/+/, "")
        : undefined;

    const rawDataUrl =
      typeof src.dataUrl === "string" ? src.dataUrl.trim() : "";
    let dataUrl: string | undefined;
    if (storagePath && typeof courseId === "number" && courseId > 0) {
      dataUrl = buildGuidelineFileApiUrl(courseId, id, false);
    } else if (
      rawDataUrl.startsWith("/api/guidelines/") ||
      rawDataUrl.startsWith("data:application/pdf")
    ) {
      dataUrl =
        rawDataUrl.startsWith("/api/guidelines/") &&
        typeof courseId === "number" &&
        courseId > 0
          ? buildGuidelineFileApiUrl(courseId, id, false)
          : rawDataUrl;
    }

    if (!storagePath && !dataUrl) continue;

    const fileSize =
      typeof src.fileSize === "string" && src.fileSize.trim()
        ? src.fileSize.trim().slice(0, 32)
        : undefined;
    const uploadedAt =
      typeof src.uploadedAt === "string" && src.uploadedAt.trim()
        ? src.uploadedAt.trim()
        : new Date().toISOString();

    result.push({
      id,
      title: title || name,
      name: name || `${title}.pdf`,
      ...(storagePath ? { storagePath } : {}),
      ...(dataUrl ? { dataUrl } : {}),
      ...(fileSize ? { fileSize } : {}),
      uploadedAt,
    });

    if (result.length >= MAX_GUIDELINE_FILES_PER_COURSE) break;
  }

  return result;
}

export function hasCourseGuidelines(
  course?: Pick<Course, "guidelinesSummary" | "guidelineFiles"> | null
): boolean {
  if (!course) return false;
  const hasSummary =
    Array.isArray(course.guidelinesSummary) &&
    course.guidelinesSummary.some((line) => Boolean(line && line.trim()));
  const hasFiles =
    Array.isArray(course.guidelineFiles) && course.guidelineFiles.length > 0;
  return hasSummary || hasFiles;
}

export interface Course {
  id: number;
  image: string;
  imageAlt: string;
  status: "open" | "full" | "completed" | "closed";
  capacity: number;
  seatsLeft?: number;
  title: string;
  shortTitle?: string;
  useCustomSchedule?: boolean;
  registrationDate?: string;
  resultDate?: string;
  date: string;
  location: string;
  seats: string;
  warningMessage?: string;
  targetQuotas?: TargetGroupQuotas;
  courseObjective?: string;
  qualifications?: string[];
  requiredDocuments?: string[];
  evaluationCriteria?: string[];
  satSupport?: string[];
  expensesPolicy?: string;
  guidelinesSummary?: string[];
  guidelineFiles?: CourseGuidelineFile[];
  documentConfig?: CourseDocumentConfig;
  announcementFile?: CourseAnnouncementFile | null;
  budget?: number; // งบประมาณที่จัดสรร (บาท)
  province?: string; // จังหวัดหลักที่จัดอบรม
  fiscalYear?: string; // ปีงบประมาณ เช่น "2570", "2569", "2568"
  isHistorical?: boolean; // จริง = บันทึกประวัติย้อนหลัง ไม่แสดงในหน้าเปิดรับสมัครปกติ
  historicalCompleted?: number; // จำนวนผู้ผ่านการอบรมจริง (สำหรับหลักสูตรประวัติ)
  historicalApplicants?: number; // จำนวนผู้สมัครจริง (สำหรับหลักสูตรประวัติ)
  updatedAt?: string;
}

export function deriveFiscalYearFromDate(
  dateStr: string | null | undefined,
  isHistorical = false
): string {
  if (!dateStr || !dateStr.trim()) return "2570";
  const trimmed = dateStr.trim();
  const hasThaiMonth = THAI_MONTHS.some((m) => trimmed.includes(m.abbr));
  if (!hasThaiMonth) {
    const match = trimmed.match(/25\d{2}/);
    return match ? match[0] : "2570";
  }
  const sessions = parseCourseDateSessions(trimmed);
  const first = sessions[0];
  if (!first) {
    const match = trimmed.match(/25\d{2}/);
    return match ? match[0] : "2570";
  }
  // ปีงบประมาณไทยเริ่ม 1 ต.ค. ถึง 30 ก.ย. (เดือน ต.ค.–ธ.ค. ของปี พ.ศ. Y ถือเป็นปีงบประมาณ Y + 1)
  const startYearBE =
    first.startMonth > first.endMonth ? first.yearBE - 1 : first.yearBE;
  const fy =
    !isHistorical && first.startMonth >= 9 ? startYearBE + 1 : startYearBE;
  return String(fy);
}

export function getCourseFiscalYear(course: Partial<Course> | null | undefined): string {
  if (!course) return "2570";
  if (course.fiscalYear && course.fiscalYear.trim()) {
    return course.fiscalYear.trim();
  }
  if (course.date && course.date.trim()) {
    return deriveFiscalYearFromDate(course.date, course.isHistorical);
  }
  const text = [course.resultDate, course.registrationDate, course.title]
    .filter(Boolean)
    .join(" ");
  const match = text.match(/25\d{2}/);
  if (match) return match[0];
  return "2570";
}

export const DEFAULT_GLOBAL_REGISTRATION_DATE = "9 พ.ย. - 31 ม.ค. 2570";
export const DEFAULT_GLOBAL_RESULT_DATE = "1 ก.พ. 2570";

export const DEFAULT_SAT_SUPPORT: string[] = [
  "ที่พักตลอดระยะเวลาการอบรม (ห้องพักคู่ตามหลักเกณฑ์ระเบียบ กกท.)",
  "อาหารหลัก 3 มื้อ และอาหารว่าง/เครื่องดื่ม 2 มื้อต่อวัน ตลอดช่วงเวลาอบรม",
  "เอกสารคู่มือหลักสูตร กระเป๋าเอกสาร และอุปกรณ์ประกอบการฝึกอบรม/ฝึกปฏิบัติ",
  "วุฒิบัตรรับรองจาก กกท. (เมื่อผ่านเกณฑ์การประเมินตามที่กำหนด)",
];

export const DEFAULT_EXPENSES_POLICY =
  "ค่าเบี้ยเลี้ยง ค่าพาหนะเดินทางไป-กลับ และค่าใช้จ่ายส่วนตัวอื่นๆ นอกเหนือจากที่ กกท. ให้การสนับสนุน ให้เบิกจ่ายจากหน่วยงานต้นสังกัดตามระเบียบ หรือรับผิดชอบชำระด้วยตนเอง";

export const DEFAULT_COURSE_ID = 2;

export const courses: Course[] = defaultCoursesData as Course[];

export function getCourseById(
  id: string | number | null | undefined,
  courseList: Course[] = courses
): Course | undefined {
  if (id === null || id === undefined || id === "") return undefined;
  const numericId = Number(id);
  if (Number.isNaN(numericId)) return undefined;
  return courseList.find((course) => course.id === numericId);
}

export function getDefaultCourse(courseList: Course[] = courses): Course {
  return (
    courseList.find((course) => course.id === DEFAULT_COURSE_ID) ??
    courseList[0]
  );
}

/**
 * สกัดชื่อย่อ / Keyword ของหลักสูตรสำหรับแสดงผลใน Dropdown ตัวกรอง, แผนภูมิ หรือป้ายกำกับ
 * เพื่อความกระชับ สะอาดตา และไม่ยาวเกินไป
 *
 * การทำงาน:
 * 1. หากหลักสูตรมี shortTitle ที่ระบุไว้ จะใช้ค่านั้นก่อน
 * 2. หากไม่มี shortTitle หรือถูกล้างออก จะตรวจหา Keyword สำคัญโดยอัตโนมัติ:
 *    - "ผู้ฝึกสอน", "ผู้ตัดสิน", "วิทยาศาสตร์การกีฬา", "การจัดการ", "จิตวิทยา"
 * 3. หากเป็นชื่อใหม่ที่ไม่มีในกลุ่มข้างต้น จะทำการตัดคำฟุ่มเฟือยอัตโนมัติ:
 *    - ตัดคำนำหน้า: "หลักสูตร", "โครงการ", "การอบรม", "อบรม"
 *    - ตัดข้อความในวงเล็บกลม/เหลี่ยม: เช่น (National Coach), [ขั้นต้น]
 *    - ตัดช่องว่างส่วนเกิน และจำกัดความยาวให้พอดี (สูงสุด 20 ตัวอักษร)
 */
export function getCourseKeyword(
  courseOrTitle:
    | Course
    | { title: string; shortTitle?: string }
    | string
    | null
    | undefined
): string {
  if (!courseOrTitle) return "";

  if (typeof courseOrTitle === "object") {
    if (courseOrTitle.shortTitle && courseOrTitle.shortTitle.trim()) {
      return courseOrTitle.shortTitle.trim();
    }
  }

  const rawTitle =
    typeof courseOrTitle === "string" ? courseOrTitle : courseOrTitle.title;
  if (!rawTitle) return "";

  // 1. ตรวจสอบ Keyword หลักที่มักพบใน กกท.
  if (rawTitle.includes("ผู้ฝึกสอน")) return "ผู้ฝึกสอน";
  if (rawTitle.includes("ผู้ตัดสิน")) return "ผู้ตัดสิน";
  if (rawTitle.includes("วิทยาศาสตร์การกีฬา")) return "วิทยาศาสตร์การกีฬา";
  if (rawTitle.includes("จิตวิทยา")) return "จิตวิทยา";
  if (rawTitle.includes("การจัดการ")) return "การจัดการ";

  // 2. Fallback: คัดลอกและทำความสะอาดข้อความอัตโนมัติ
  let cleaned = rawTitle
    .replace(/\s*\([^)]*\)/g, "") // ตัดเนื้อหาในวงเล็บกลม (...)
    .replace(/\s*\[[^\]]*\]/g, "") // ตัดเนื้อหาในวงเล็บเหลี่ยม [...]
    .replace(
      /^(?:หลักสูตร|โครงการฝึกอบรม|การฝึกอบรม|ฝึกอบรม|การอบรม|อบรม|โครงการ)\s*/,
      ""
    ) // ตัดคำนำหน้า
    .trim();

  if (cleaned.length > 20) {
    cleaned = cleaned.slice(0, 18).trim() + "…";
  }

  return cleaned || rawTitle;
}

export const THAI_MONTHS = [
  { index: 0, abbr: "ม.ค.", full: "มกราคม", maxDays: 31 },
  { index: 1, abbr: "ก.พ.", full: "กุมภาพันธ์", maxDays: 29 },
  { index: 2, abbr: "มี.ค.", full: "มีนาคม", maxDays: 31 },
  { index: 3, abbr: "เม.ย.", full: "เมษายน", maxDays: 30 },
  { index: 4, abbr: "พ.ค.", full: "พฤษภาคม", maxDays: 31 },
  { index: 5, abbr: "มิ.ย.", full: "มิถุนายน", maxDays: 30 },
  { index: 6, abbr: "ก.ค.", full: "กรกฎาคม", maxDays: 31 },
  { index: 7, abbr: "ส.ค.", full: "สิงหาคม", maxDays: 31 },
  { index: 8, abbr: "ก.ย.", full: "กันยายน", maxDays: 30 },
  { index: 9, abbr: "ต.ค.", full: "ตุลาคม", maxDays: 31 },
  { index: 10, abbr: "พ.ย.", full: "พฤศจิกายน", maxDays: 30 },
  { index: 11, abbr: "ธ.ค.", full: "ธันวาคม", maxDays: 31 },
] as const;

export const THAI_MONTH_INDEX_MAP: Record<string, number> = {
  "ม.ค.": 0,
  "ก.พ.": 1,
  "มี.ค.": 2,
  "เม.ย.": 3,
  "พ.ค.": 4,
  "มิ.ย.": 5,
  "ก.ค.": 6,
  "ส.ค.": 7,
  "ก.ย.": 8,
  "ต.ค.": 9,
  "พ.ย.": 10,
  "ธ.ค.": 11,
};

export interface CourseDateFields {
  startDay: number;
  startMonth: number; // 0-11
  endDay: number;
  endMonth: number; // 0-11
  yearBE: number; // e.g. 2570
}

export function getDaysInMonth(monthIndex: number, yearBE = 2570): number {
  const yearCE = yearBE > 2400 ? yearBE - 543 : yearBE;
  return new Date(yearCE, monthIndex + 1, 0).getDate();
}

export function parseCourseDateFields(
  dateStr: string | null | undefined
): CourseDateFields {
  const fallback: CourseDateFields = {
    startDay: 15,
    startMonth: 4, // พ.ค.
    endDay: 19,
    endMonth: 4,
    yearBE: 2570,
  };
  if (!dateStr) return fallback;
  const s = dateStr.trim();

  // รูปแบบ 1: ภายในเดือนเดียวกัน เช่น "15-20 พ.ค. 2570" หรือ "1 - 5 พ.ย. 2570"
  const m1 = s.match(/^(\d{1,2})\s*-\s*(\d{1,2})\s+([ก-๙\.]+)\s+(\d{4})$/);
  if (m1) {
    const month = THAI_MONTH_INDEX_MAP[m1[3]];
    if (month !== undefined) {
      return {
        startDay: parseInt(m1[1], 10),
        startMonth: month,
        endDay: parseInt(m1[2], 10),
        endMonth: month,
        yearBE: parseInt(m1[4], 10),
      };
    }
  }

  // รูปแบบ 2: ข้ามเดือนและระบุปี พ.ศ. ทั้งฝั่งเริ่มและฝั่งจบ เช่น "9 พ.ย. 2569 - 7 พ.ค. 2570"
  const m2WithYears = s.match(
    /^(\d{1,2})\s+([ก-๙\.]+)\s+(\d{2,4})\s*-\s*(\d{1,2})\s+([ก-๙\.]+)\s+(\d{4})$/
  );
  if (m2WithYears) {
    const startMonth = THAI_MONTH_INDEX_MAP[m2WithYears[2]];
    const endMonth = THAI_MONTH_INDEX_MAP[m2WithYears[5]];
    if (startMonth !== undefined && endMonth !== undefined) {
      return {
        startDay: parseInt(m2WithYears[1], 10),
        startMonth,
        endDay: parseInt(m2WithYears[4], 10),
        endMonth,
        yearBE: parseInt(m2WithYears[6], 10),
      };
    }
  }

  // รูปแบบ 3: ข้ามเดือน เช่น "28 พ.ค. - 2 มิ.ย. 2570"
  const m2 = s.match(
    /^(\d{1,2})\s+([ก-๙\.]+)\s*-\s*(\d{1,2})\s+([ก-๙\.]+)\s+(\d{4})$/
  );
  if (m2) {
    const startMonth = THAI_MONTH_INDEX_MAP[m2[2]];
    const endMonth = THAI_MONTH_INDEX_MAP[m2[4]];
    if (startMonth !== undefined && endMonth !== undefined) {
      return {
        startDay: parseInt(m2[1], 10),
        startMonth,
        endDay: parseInt(m2[3], 10),
        endMonth,
        yearBE: parseInt(m2[5], 10),
      };
    }
  }

  // รูปแบบ 4: วันเดียว เช่น "15 พ.ค. 2570"
  const m3 = s.match(/^(\d{1,2})\s+([ก-๙\.]+)\s+(\d{4})$/);
  if (m3) {
    const month = THAI_MONTH_INDEX_MAP[m3[2]];
    if (month !== undefined) {
      const day = parseInt(m3[1], 10);
      return {
        startDay: day,
        startMonth: month,
        endDay: day,
        endMonth: month,
        yearBE: parseInt(m3[3], 10),
      };
    }
  }

  return fallback;
}

export function formatCourseDateFields(
  fields: CourseDateFields,
  includeYear = true
): string {
  const startMonthAbbr = THAI_MONTHS[fields.startMonth]?.abbr ?? "พ.ค.";
  const endMonthAbbr = THAI_MONTHS[fields.endMonth]?.abbr ?? startMonthAbbr;
  const yearSuffix = includeYear ? ` ${fields.yearBE}` : "";

  if (fields.startMonth === fields.endMonth) {
    if (fields.startDay === fields.endDay) {
      return `${fields.startDay} ${startMonthAbbr}${yearSuffix}`;
    }
    return `${fields.startDay}-${fields.endDay} ${startMonthAbbr}${yearSuffix}`;
  }
  if (fields.startMonth > fields.endMonth && includeYear) {
    return `${fields.startDay} ${startMonthAbbr} ${fields.yearBE - 1} - ${fields.endDay} ${endMonthAbbr} ${fields.yearBE}`;
  }
  return `${fields.startDay} ${startMonthAbbr} - ${fields.endDay} ${endMonthAbbr}${yearSuffix}`;
}

/**
 * แยกข้อความช่วงวันที่แบบหลายช่วง (คั่นด้วย "," หรือ "/") ออกเป็นรายการ CourseDateFields[]
 * เช่น "10-11 พ.ค., 18-22 พ.ค. 2570" -> [ช่วงที่ 1 (2 วัน), ช่วงที่ 2 (5 วัน)]
 */
export function parseCourseDateSessions(
  dateStr: string | null | undefined
): CourseDateFields[] {
  const fallback: CourseDateFields = {
    startDay: 15,
    startMonth: 4,
    endDay: 19,
    endMonth: 4,
    yearBE: 2570,
  };
  if (!dateStr || !dateStr.trim()) return [fallback];

  const yearMatches = dateStr.match(/\b(25\d{2})\b/g);
  const defaultYearBE = yearMatches
    ? parseInt(yearMatches[yearMatches.length - 1], 10)
    : 2570;

  const segments = dateStr
    .split(/[,/&]/)
    .map((seg) => seg.trim())
    .filter(Boolean);

  if (segments.length === 0) return [fallback];

  const sessions = segments.map((seg) => {
    const cleaned = seg.replace(/^ช่วงที่\s*\d+\s*:\s*/, "").trim();
    const withYear = /\b25\d{2}\b/.test(cleaned)
      ? cleaned
      : `${cleaned} ${defaultYearBE}`;
    return parseCourseDateFields(withYear);
  });

  return sessions.length > 0 ? sessions : [fallback];
}

/**
 * รวมรายการช่วงวันที่หลายช่วงเป็นข้อความมาตรฐาน กกท.
 * เช่น 1 ช่วง -> "15-19 พ.ค. 2570"
 * เช่น 2 ช่วง -> "10-11 พ.ค., 18-22 พ.ค. 2570"
 */
export function formatCourseDateSessions(
  sessions: CourseDateFields[]
): string {
  if (!sessions || sessions.length === 0) {
    return "15-19 พ.ค. 2570";
  }
  if (sessions.length === 1) {
    return formatCourseDateFields(sessions[0], true);
  }

  return sessions
    .map((s, idx) => {
      const isLast = idx === sessions.length - 1;
      return formatCourseDateFields(s, isLast);
    })
    .join(", ");
}

/**
 * คำนวณ Timestamp (ms) ของวันเริ่มการอบรมช่วงแรกสุดของหลักสูตร
 */
export function getCourseEarliestStartTime(course: Course): number {
  const sessions = parseCourseDateSessions(course.date);
  if (!sessions || sessions.length === 0) return Infinity;
  const first = sessions[0];
  const startYearBE =
    first.startMonth > first.endMonth ? first.yearBE - 1 : first.yearBE;
  const yearCE = startYearBE - 543;
  return new Date(yearCE, first.startMonth, first.startDay).getTime();
}

/**
 * จัดเรียงหลักสูตรตามลำดับเวลาเริ่มจัดอบรมจริง (เร็วที่สุด -> ช้าที่สุด)
 */
export function sortCoursesChronologically(courseList: Course[]): Course[] {
  return [...courseList].sort(
    (a, b) => getCourseEarliestStartTime(a) - getCourseEarliestStartTime(b)
  );
}

/**
 * คำนวณค่าเริ่มต้นของ "ช่วงวันเปิดรับสมัคร" และ "วันประกาศผลผู้มีสิทธิ์เข้าอบรม"
 * อัตโนมัติจากวันเริ่มการอบรมช่วงแรก
 */
export function computeDefaultCourseScheduleFields(
  trainingSessions: CourseDateFields[]
): { regFields: CourseDateFields; resultFields: CourseDateFields } {
  const first = trainingSessions[0] ?? {
    startDay: 15,
    startMonth: 4,
    endDay: 19,
    endMonth: 4,
    yearBE: 2570,
  };
  const startYearBE =
    first.startMonth > first.endMonth ? first.yearBE - 1 : first.yearBE;
  const yearCE = startYearBE - 543;
  const trainStart = new Date(yearCE, first.startMonth, first.startDay);

  // เปิดรับสมัคร: ล่วงหน้า 30 วัน ถึง 14 วันก่อนวันเริ่มอบรม
  const regStart = new Date(
    trainStart.getFullYear(),
    trainStart.getMonth(),
    trainStart.getDate() - 30
  );
  const regEnd = new Date(
    trainStart.getFullYear(),
    trainStart.getMonth(),
    trainStart.getDate() - 14
  );

  // วันประกาศผลรายชื่อผู้มีสิทธิ์เข้าอบรม: ล่วงหน้า 7 วันก่อนวันเริ่มอบรม
  const resDate = new Date(
    trainStart.getFullYear(),
    trainStart.getMonth(),
    trainStart.getDate() - 7
  );

  return {
    regFields: {
      startDay: regStart.getDate(),
      startMonth: regStart.getMonth(),
      endDay: regEnd.getDate(),
      endMonth: regEnd.getMonth(),
      yearBE: regEnd.getFullYear() + 543,
    },
    resultFields: {
      startDay: resDate.getDate(),
      startMonth: resDate.getMonth(),
      endDay: resDate.getDate(),
      endMonth: resDate.getMonth(),
      yearBE: resDate.getFullYear() + 543,
    },
  };
}

export function computeDefaultCourseSchedule(trainingDateStr: string): {
  registrationDate: string;
  resultDate: string;
} {
  const sessions = parseCourseDateSessions(trainingDateStr);
  const { regFields, resultFields } =
    computeDefaultCourseScheduleFields(sessions);
  return {
    registrationDate: formatCourseDateFields(regFields, true),
    resultDate: formatCourseDateFields(resultFields, true),
  };
}

function normalizeScheduleDateRange(dateStr: string): string {
  const trimmed = dateStr.trim();
  if (!trimmed) return trimmed;
  const hasThaiMonth = THAI_MONTHS.some((m) => trimmed.includes(m.abbr));
  if (!hasThaiMonth || !/\b25\d{2}\b/.test(trimmed)) return trimmed;
  return formatCourseDateFields(parseCourseDateFields(trimmed), true);
}

export function getGlobalCourseSchedule(
  courseList: Course[] = courses
): {
  registrationDate: string;
  resultDate: string;
} {
  const activeOnly = courseList.filter((c) => !c.isHistorical);
  const pool = activeOnly.length > 0 ? activeOnly : courseList;
  const sharedCourse =
    pool.find((c) => !c.useCustomSchedule && c.registrationDate?.trim()) ??
    pool.find((c) => c.registrationDate?.trim());

  return {
    registrationDate: normalizeScheduleDateRange(
      sharedCourse?.registrationDate?.trim() ||
        DEFAULT_GLOBAL_REGISTRATION_DATE
    ),
    resultDate: normalizeScheduleDateRange(
      sharedCourse?.resultDate?.trim() || DEFAULT_GLOBAL_RESULT_DATE
    ),
  };
}

export function getCourseScheduleDates(
  course: Pick<
    Course,
    "date" | "registrationDate" | "resultDate" | "useCustomSchedule"
  >,
  courseList?: Course[]
): {
  registrationDate: string;
  resultDate: string;
  trainingDate: string;
  isCustom: boolean;
} {
  const isCustom = Boolean(course.useCustomSchedule);
  if (isCustom && course.registrationDate?.trim() && course.resultDate?.trim()) {
    return {
      registrationDate: normalizeScheduleDateRange(course.registrationDate),
      resultDate: normalizeScheduleDateRange(course.resultDate),
      trainingDate: course.date,
      isCustom: true,
    };
  }

  const globalSched = getGlobalCourseSchedule(courseList);
  return {
    registrationDate: globalSched.registrationDate,
    resultDate: globalSched.resultDate,
    trainingDate: course.date,
    isCustom: false,
  };
}

export interface ParsedDateRange {
  start: Date;
  end: Date;
}

/**
 * แปลงข้อความช่วงวันที่แบบไทย单ช่วง เช่น "15-20 พ.ค. 2570" หรือ "28 พ.ค. - 2 มิ.ย. 2570"
 */
function parseSingleThaiDateRange(
  dateStr: string | null | undefined
): ParsedDateRange | null {
  if (!dateStr) return null;
  const s = dateStr.trim();

  // รูปแบบ 1: ภายในเดือนเดียวกัน เช่น "15-20 พ.ค. 2570"
  const m1 = s.match(
    /^(\d{1,2})\s*-\s*(\d{1,2})\s+([ก-๙\.]+)\s+(\d{4})$/
  );
  if (m1) {
    const startDay = parseInt(m1[1], 10);
    const endDay = parseInt(m1[2], 10);
    const month = THAI_MONTH_INDEX_MAP[m1[3]];
    if (month === undefined) return null;
    const yearBE = parseInt(m1[4], 10);
    const yearCE = yearBE > 2400 ? yearBE - 543 : yearBE;
    return {
      start: new Date(yearCE, month, startDay, 0, 0, 0),
      end: new Date(yearCE, month, endDay, 23, 59, 59),
    };
  }

  // รูปแบบ 2: ข้ามเดือนและระบุปี พ.ศ. ทั้งฝั่งเริ่มและฝั่งจบ เช่น "9 พ.ย. 2569 - 7 พ.ค. 2570"
  const m2WithYears = s.match(
    /^(\d{1,2})\s+([ก-๙\.]+)\s+(\d{2,4})\s*-\s*(\d{1,2})\s+([ก-๙\.]+)\s+(\d{4})$/
  );
  if (m2WithYears) {
    const startDay = parseInt(m2WithYears[1], 10);
    const startMonth = THAI_MONTH_INDEX_MAP[m2WithYears[2]];
    const rawStartYear = parseInt(m2WithYears[3], 10);
    const startYearBE = rawStartYear < 100 ? rawStartYear + 2500 : rawStartYear;
    const endDay = parseInt(m2WithYears[4], 10);
    const endMonth = THAI_MONTH_INDEX_MAP[m2WithYears[5]];
    const endYearBE = parseInt(m2WithYears[6], 10);
    if (startMonth === undefined || endMonth === undefined) return null;
    const startYearCE = startYearBE > 2400 ? startYearBE - 543 : startYearBE;
    const endYearCE = endYearBE > 2400 ? endYearBE - 543 : endYearBE;
    return {
      start: new Date(startYearCE, startMonth, startDay, 0, 0, 0),
      end: new Date(endYearCE, endMonth, endDay, 23, 59, 59),
    };
  }

  // รูปแบบ 3: ข้ามเดือน เช่น "28 พ.ค. - 2 มิ.ย. 2570"
  const m2 = s.match(
    /^(\d{1,2})\s+([ก-๙\.]+)\s*-\s*(\d{1,2})\s+([ก-๙\.]+)\s+(\d{4})$/
  );
  if (m2) {
    const startDay = parseInt(m2[1], 10);
    const startMonth = THAI_MONTH_INDEX_MAP[m2[2]];
    const endDay = parseInt(m2[3], 10);
    const endMonth = THAI_MONTH_INDEX_MAP[m2[4]];
    if (startMonth === undefined || endMonth === undefined) return null;
    const yearBE = parseInt(m2[5], 10);
    const yearCE = yearBE > 2400 ? yearBE - 543 : yearBE;
    const startYearCE = startMonth > endMonth ? yearCE - 1 : yearCE;
    return {
      start: new Date(startYearCE, startMonth, startDay, 0, 0, 0),
      end: new Date(yearCE, endMonth, endDay, 23, 59, 59),
    };
  }

  // รูปแบบ 3: วันเดียว เช่น "15 พ.ค. 2570"
  const m3 = s.match(/^(\d{1,2})\s+([ก-๙\.]+)\s+(\d{4})$/);
  if (m3) {
    const day = parseInt(m3[1], 10);
    const month = THAI_MONTH_INDEX_MAP[m3[2]];
    if (month === undefined) return null;
    const yearBE = parseInt(m3[3], 10);
    const yearCE = yearBE > 2400 ? yearBE - 543 : yearBE;
    return {
      start: new Date(yearCE, month, day, 0, 0, 0),
      end: new Date(yearCE, month, day, 23, 59, 59),
    };
  }

  return null;
}

/**
 * แปลงข้อความช่วงวันที่แบบไทย (รองรับทั้งแบบช่วงเดียวและหลายช่วง เช่น "10-11 พ.ค., 18-22 พ.ค. 2570")
 * เป็นรายการ ParsedDateRange[] เพื่อนำไปคำนวณการซ้อนทับกันของเวลาอย่างแม่นยำรายช่วง
 */
export function parseThaiDateRanges(
  dateStr: string | null | undefined
): ParsedDateRange[] {
  if (!dateStr || !dateStr.trim()) return [];

  const yearMatches = dateStr.match(/\b(25\d{2})\b/g);
  const defaultYearBE = yearMatches
    ? parseInt(yearMatches[yearMatches.length - 1], 10)
    : 2570;

  const segments = dateStr
    .split(/[,/&]/)
    .map((seg) => seg.trim())
    .filter(Boolean);

  const results: ParsedDateRange[] = [];
  for (const seg of segments) {
    const cleaned = seg.replace(/^ช่วงที่\s*\d+\s*:\s*/, "").trim();
    const withYear = /\b25\d{2}\b/.test(cleaned)
      ? cleaned
      : `${cleaned} ${defaultYearBE}`;
    const parsed = parseSingleThaiDateRange(withYear);
    if (parsed) {
      results.push(parsed);
    }
  }
  return results;
}

export function parseThaiDateRange(
  dateStr: string | null | undefined
): ParsedDateRange | null {
  const ranges = parseThaiDateRanges(dateStr);
  return ranges[0] ?? null;
}

/**
 * ตรวจสอบว่าช่วงวันที่ของหลักสูตร 2 รายการ มีการซ้อนทับกันหรือไม่ (รองรับหลายช่วงการอบรม)
 */
export function isCourseDateOverlapping(
  dateStr1: string | null | undefined,
  dateStr2: string | null | undefined
): boolean {
  const ranges1 = parseThaiDateRanges(dateStr1);
  const ranges2 = parseThaiDateRanges(dateStr2);
  if (ranges1.length === 0 || ranges2.length === 0) return false;
  return ranges1.some((r1) =>
    ranges2.some((r2) => r1.start <= r2.end && r1.end >= r2.start)
  );
}

/**
 * ระบุ TargetGroupKey จากข้อความสังกัดของผู้สมัคร
 */
export function getTargetGroupKey(
  affiliation: string | undefined | null
): TargetGroupKey {
  if (!affiliation) return "external";
  if (affiliation.includes("กองทุน")) return "nsdf";
  if (
    affiliation.includes("สมาคมกีฬาแห่งจังหวัด") ||
    affiliation.includes("สมาคมกีฬาจังหวัด")
  ) {
    return "provincialAssoc";
  }
  if (affiliation.includes("สมาคมกีฬาแห่งประเทศไทย")) return "nationalAssoc";
  if (
    affiliation.includes("การกีฬาแห่งประเทศไทย") ||
    affiliation.includes("กกท")
  ) {
    return "sat";
  }
  return "external";
}



