"use client";

import { useSyncExternalStore } from "react";
import {
  adminCourseOptions,
  adminUser,
  type AiVerdict,
  type ApplicantStatus,
} from "@/lib/admin-data";
import {
  courses,
  getCourseFiscalYear,
  isCourseDateOverlapping,
  type Course,
} from "@/lib/courses";
import { getCoursesSnapshot, syncCourseSeatsWithApprovedCounts, cachedReviewsByCourseId } from "@/lib/courses-store";
import {
  isSupabaseConfigured,
  getSupabaseClient,
} from "@/lib/supabase/client";
import {
  backfillDocumentToSupabase,
  deleteApplicationFromSupabase,
  fetchApplicationsFromSupabase,
  syncApplicationDocumentsToSupabase,
  syncApplicationToSupabase,
  syncRankingsToSupabase,
  syncReviewToSupabase,
} from "@/lib/supabase/sync";
import { buildAffiliationChangeAuditNote } from "@/lib/affiliation-helpers";
import { getDocumentFromStorage } from "@/lib/document-storage";

export type ApplicantDocumentKind =
  | "photo"
  | "cover"
  | "certificate"
  | "idcard"
  | "saka";

export interface ApplicantDocument {
  id: string;
  kind: ApplicantDocumentKind;
  name: string;
  size: string;
  dataUrl?: string;
  type?: string;
  storagePath?: string;
}

export function isArchivedDocument(
  doc: Pick<ApplicantDocument, "size"> | null | undefined
): boolean {
  return Boolean(doc?.size && doc.size.includes("เก็บถาวรแล้ว"));
}

/**
 * แปลงข้อความขนาดไฟล์ (เช่น "40 KB", "1.5 MB", "500 Bytes") ให้เป็นจำนวน Bytes
 */
export function parseDocumentSizeToBytes(sizeStr: string | number | null | undefined): number {
  if (typeof sizeStr === "number") {
    if (sizeStr < 1000) return Math.round(sizeStr * 1024 * 1024);
    return Math.round(sizeStr);
  }
  if (!sizeStr) return 0;
  const match = String(sizeStr).match(/([\d.]+)\s*(bytes?|kb|mb|gb)?/i);
  if (!match) return 0;
  const val = parseFloat(match[1]);
  if (!Number.isFinite(val)) return 0;
  const unit = (match[2] || "bytes").toLowerCase();
  if (unit.startsWith("gb")) return Math.round(val * 1024 * 1024 * 1024);
  if (unit.startsWith("mb")) return Math.round(val * 1024 * 1024);
  if (unit.startsWith("kb")) return Math.round(val * 1024);
  return Math.round(val);
}

/**
 * คำนวณขนาดไฟล์รวมของเอกสารทั้งหมดในหน่วย MB สำหรับเก็บใน fileSize
 */
export function computeTotalFileSizeMB(documents: ApplicantDocument[] | undefined | null): number | null {
  if (!documents || documents.length === 0) return null;
  let totalBytes = 0;
  for (const doc of documents) {
    totalBytes += parseDocumentSizeToBytes(doc.size);
  }
  if (totalBytes <= 0) return null;
  return Math.round((totalBytes / (1024 * 1024)) * 100) / 100;
}

/**
 * จัดรูปแบบขนาดไฟล์รวมทั้งหมดของผู้สมัครให้แสดงผลได้อย่างถูกต้อง (เช่น "247 KB" หรือ "2.5 MB")
 */
export function formatApplicantTotalFileSize(applicant: ApplicantRecord | null | undefined): string {
  if (!applicant) return "ไม่มีไฟล์";

  if (applicant.documents && applicant.documents.length > 0) {
    let totalBytes = 0;
    for (const doc of applicant.documents) {
      totalBytes += parseDocumentSizeToBytes(doc.size);
    }
    if (totalBytes > 0) {
      if (totalBytes < 1024 * 1024) {
        return `${Math.max(1, Math.round(totalBytes / 1024))} KB`;
      }
      return `${(totalBytes / (1024 * 1024)).toFixed(1)} MB`;
    }
  }

  if (applicant.fileSize && applicant.fileSize > 0) {
    // ป้องกันกรณีข้อมูลเดิมที่เคยบันทึกตัวเลข KB ไว้โดยตรง (เช่น 247)
    if (applicant.fileSize >= 10) {
      return `${Math.round(applicant.fileSize)} KB`;
    }
    const bytes = applicant.fileSize * 1024 * 1024;
    if (bytes < 1024 * 1024) {
      return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    }
    return `${applicant.fileSize.toFixed(1)} MB`;
  }

  return "ไม่มีไฟล์";
}

export interface ReviewNote {
  id: string;
  at: string;
  author: string;
  kind: "created" | "note" | "approved" | "rejected" | "reserve" | "action_required";
  text: string;
}

export interface ApplicantRecord {
  id: number;
  ref: string;
  receiptNo: string;
  name: string;
  idCard: string;
  email: string;
  phone: string;
  affiliation: string;
  position: string;
  courseId: number;
  course: string;
  courseTitle: string;
  submittedAt: string;
  updatedAt: string;
  fileSize: number | null;
  documents: ApplicantDocument[];
  ai: AiVerdict;
  status: ApplicantStatus;
  reserveOrder?: number;
  candidateOrder?: number;
  reviewReason?: string;
  requestedDocKinds?: ApplicantDocumentKind[];
  reviewedAt?: string;
  reviewedBy?: string;
  notes: ReviewNote[];
}

export interface NewApplicationInput {
  name: string;
  idCard: string;
  email: string;
  phone: string;
  affiliation: string;
  position: string;
  courseId: number;
  documents: ApplicantDocument[];
}

interface ApplicationsState {
  applications: ApplicantRecord[];
  revision: number;
}

const STORAGE_KEY = "sat-applications-v3";
const LEGACY_APP_KEYS = ["sat-applications-v2", "sat-applications-v1"];
const SEED_REVIEWER = adminUser.name;

export function isDemoApplication(app: Partial<ApplicantRecord> | null | undefined): boolean {
  if (!app) return false;
  // กรองเฉพาะข้อมูลตัวอย่าง (Demo) "นาย สมชาย สิงห์" (1100912345678) เท่านั้น ไม่บล็อกตามรหัส ref
  if (
    app.name === "นาย สมชาย สิงห์" ||
    app.name === "[Demo] นาย สมชาย สิงห์" ||
    app.idCard === "1100912345678"
  ) {
    return true;
  }
  return false;
}

function padRef(value: number) {
  return `SAT-${String(value).padStart(5, "0")}`;
}

function buildSeedApplications(): ApplicantRecord[] {
  return [];
}

const INITIAL_STATE: ApplicationsState = {
  applications: buildSeedApplications(),
  revision: 0,
};

let state: ApplicationsState = INITIAL_STATE;
let hydrateStarted = false;
let hasLoadedFromCloud = false;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((listener) => listener());
}

function persist() {
  if (typeof window === "undefined") return;
  try {
    const safeState = {
      ...state,
      applications: state.applications.map((app) => ({
        ...app,
        documents: app.documents.map((doc) => ({
          id: doc.id,
          kind: doc.kind,
          name: doc.name,
          size: doc.size,
          type: doc.type,
          storagePath: doc.storagePath,
          // เก็บ dataUrl ของรูปถ่ายหน้าตรง (ขนาดบีบอัด ~10-50KB) ไว้ใน localStorage ด้วยเพื่อแสดงผลทันที
          dataUrl:
            doc.kind === "photo" && doc.dataUrl && doc.dataUrl.length < 300_000
              ? doc.dataUrl
              : undefined,
        })),
      })),
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(safeState));
  } catch (error) {
    console.warn("Storage quota exceeded or unavailable:", error);
  }
}

export function syncCourseSeats() {
  const counts: Record<number, number> = {};
  for (const app of state.applications) {
    if (app.status === "approved") {
      counts[app.courseId] = (counts[app.courseId] || 0) + 1;
    }
  }
  syncCourseSeatsWithApprovedCounts(counts);
}

let appsRealtimeSubscribed = false;
let lastAppsFetchAt = 0;

export async function refreshApplicationsFromCloud(): Promise<void> {
  if (!isSupabaseConfigured()) {
    if (!hasLoadedFromCloud) {
      hasLoadedFromCloud = true;
      emit();
    }
    return;
  }
  const now = Date.now();
  if (now - lastAppsFetchAt < 1500) return;
  lastAppsFetchAt = now;

  try {
    const cloudApps = await fetchApplicationsFromSupabase();
    if (cloudApps) {
      const validCloudApps = cloudApps
        .filter((a) => !isDemoApplication(a))
        .map((cloudApp) => {
          const matchingLocal = state.applications.find(
            (l) =>
              l.ref === cloudApp.ref ||
              (l.idCard === cloudApp.idCard && l.courseId === cloudApp.courseId)
          );
          if (!matchingLocal) return cloudApp;

          // ยึดฐานข้อมูลกลาง Cloud เป็นหลักเมื่อมี storagePath/dataUrl หรือถูกเก็บถาวรแล้ว (ห้ามแคชเก่าในเครื่องมาทับ)
          const mergedDocs = cloudApp.documents.map((cDoc) => {
            if (cDoc.dataUrl || cDoc.storagePath || isArchivedDocument(cDoc)) {
              return cDoc;
            }
            const localDoc = matchingLocal.documents.find(
              (lDoc) =>
                lDoc.kind === cDoc.kind &&
                lDoc.name === cDoc.name &&
                lDoc.dataUrl?.startsWith("data:")
            );
            return localDoc
              ? { ...cDoc, dataUrl: localDoc.dataUrl }
              : cDoc;
          });

          const localReviewedAtMs = matchingLocal.reviewedAt
            ? Date.parse(matchingLocal.reviewedAt)
            : 0;
          const cloudReviewedAtMs = cloudApp.reviewedAt
            ? Date.parse(cloudApp.reviewedAt)
            : 0;

          // ป้องกันไม่ให้สถานะ pending เก่าจาก Cloud มาทับสถานะที่แอดมินเพิ่งตัดสินใจบนเครื่อง
          const shouldKeepLocalReview =
            matchingLocal.status !== "pending" &&
            (cloudApp.status === "pending" || localReviewedAtMs >= cloudReviewedAtMs);

          const finalStatus = shouldKeepLocalReview
            ? matchingLocal.status
            : cloudApp.status;
          const finalReviewedBy = shouldKeepLocalReview
            ? matchingLocal.reviewedBy
            : cloudApp.reviewedBy;
          const finalReviewedAt = shouldKeepLocalReview
            ? matchingLocal.reviewedAt
            : cloudApp.reviewedAt;
          const finalReviewReason = shouldKeepLocalReview
            ? matchingLocal.reviewReason
            : cloudApp.reviewReason;
          const finalReserveOrder = shouldKeepLocalReview
            ? matchingLocal.reserveOrder
            : cloudApp.reserveOrder;

          // รวม notes ระหว่างเครื่องกับ Cloud เพื่อไม่ให้โน้ตที่เพิ่งพิมพ์หาย
          const localNotes = matchingLocal.notes || [];
          const cloudNotes = cloudApp.notes || [];
          const notesMap = new Map<string, ApplicantRecord["notes"][number]>();
          for (const n of [...cloudNotes, ...localNotes]) {
            if (!n || !n.text) continue;
            const key = n.id || `${n.at}-${n.text}`;
            notesMap.set(key, n);
          }
          const finalNotes = Array.from(notesMap.values());

          return {
            ...cloudApp,
            status: finalStatus,
            reviewedBy: finalReviewedBy,
            reviewedAt: finalReviewedAt,
            reviewReason: finalReviewReason,
            reserveOrder: finalReserveOrder,
            candidateOrder: matchingLocal.candidateOrder ?? cloudApp.candidateOrder,
            notes: finalNotes,
            documents: mergedDocs,
          };
        });
      const cloudRefs = new Set(validCloudApps.map((a) => a.ref));
      const cloudKeySet = new Set(
        validCloudApps.map((a) => `${a.idCard}-${a.courseId}`)
      );
      // คงเฉพาะใบสมัครที่เพิ่งยื่นภายใน 2 นาทีและกำลังอัปโหลดขึ้น Cloud เท่านั้น
      // นอกนั้นยึดฐานข้อมูลกลาง Supabase เป็น Single Source of Truth เพื่อให้ทุกเครื่องแสดงผลตรงกัน
      const pendingUploadLocalOnly = state.applications.filter((a) => {
        if (isDemoApplication(a)) return false;
        if (cloudRefs.has(a.ref) || cloudKeySet.has(`${a.idCard}-${a.courseId}`)) {
          return false;
        }
        const ageMs = Date.now() - Date.parse(a.submittedAt || "");
        return Number.isFinite(ageMs) && ageMs >= 0 && ageMs < 120_000;
      });
      state = {
        applications: [...pendingUploadLocalOnly, ...validCloudApps],
        revision: state.revision + 1,
      };
      persist();
      emit();
      syncCourseSeats();

      // หากบน Cloud มีเอกสารที่ยังไม่มีไฟล์จริงแนบ (และไม่ได้ถูกเก็บถาวรลง Google Drive แล้ว)
      // แต่เครื่องปัจจุบันมีไฟล์อยู่ใน IndexedDB ให้อัปโหลดขึ้น Supabase Storage อัตโนมัติ
      if (typeof window !== "undefined") {
        for (const app of validCloudApps) {
          for (const doc of app.documents) {
            if (!doc.dataUrl && !isArchivedDocument(doc)) {
              void getDocumentFromStorage(doc.id, doc.name).then((stored) => {
                if (stored?.dataUrl) {
                  void backfillDocumentToSupabase(app.ref, doc, stored.dataUrl);
                }
              });
            }
          }
        }
      }
    }
  } catch (err) {
    console.warn("Failed to refresh applications from cloud:", err);
  } finally {
    if (!hasLoadedFromCloud) {
      hasLoadedFromCloud = true;
      emit();
    }
  }
}

function subscribeToApplicationsRealtime() {
  if (appsRealtimeSubscribed || typeof window === "undefined" || !isSupabaseConfigured()) return;
  const supabase = getSupabaseClient();
  if (!supabase) return;

  try {
    appsRealtimeSubscribed = true;
    supabase
      .channel("sat-applications-realtime-channel")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "applications" },
        () => {
          lastAppsFetchAt = 0;
          void refreshApplicationsFromCloud();
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "courses" },
        () => {
          lastAppsFetchAt = 0;
          void refreshApplicationsFromCloud();
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "application_documents" },
        () => {
          lastAppsFetchAt = 0;
          void refreshApplicationsFromCloud();
        }
      )
      .subscribe();

    const handleFocusOrVisible = () => {
      if (document.visibilityState === "visible") {
        void refreshApplicationsFromCloud();
      }
    };
    window.addEventListener("focus", handleFocusOrVisible);
    document.addEventListener("visibilitychange", handleFocusOrVisible);
  } catch (err) {
    console.warn("Failed to subscribe to applications realtime:", err);
  }
}

function hydrate() {
  if (hydrateStarted || typeof window === "undefined") return;
  hydrateStarted = true;

  try {
    for (const legacyKey of LEGACY_APP_KEYS) {
      try {
        window.localStorage.removeItem(legacyKey);
      } catch {}
    }

    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ApplicationsState>;
      if (
        Array.isArray(parsed.applications) &&
        parsed.applications.every(
          (item) =>
            typeof item === "object" &&
            item !== null &&
            typeof (item as ApplicantRecord).ref === "string"
        )
      ) {
        const filtered = (parsed.applications as ApplicantRecord[]).filter(
          (item) => !isDemoApplication(item)
        );
        state = {
          applications: filtered,
          revision: state.revision + 1,
        };
      }
    }
  } catch {
    state = { applications: buildSeedApplications(), revision: state.revision + 1 };
  }

  emit();
  syncCourseSeats();

  // ดึงข้อมูลจาก Supabase Cloud เสมอ และเปิดรับการอัปเดตแบบ Realtime ข้ามเครื่อง
  void refreshApplicationsFromCloud();
  subscribeToApplicationsRealtime();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  hydrate();

  const handleStorage = (event: StorageEvent) => {
    if (event.key !== STORAGE_KEY) return;
    hydrateStarted = false;
    hydrate();
  };

  window.addEventListener("storage", handleStorage);

  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", handleStorage);
  };
}

function getSnapshot() {
  return state;
}

function getServerSnapshot() {
  return INITIAL_STATE;
}

export function useApplications() {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

function getCloudLoadedSnapshot() {
  return hasLoadedFromCloud;
}

function getServerCloudLoadedSnapshot() {
  return false;
}

export function useApplicationsCloudLoaded(): boolean {
  return useSyncExternalStore(
    subscribe,
    getCloudLoadedSnapshot,
    getServerCloudLoadedSnapshot
  );
}

export function useApplication(ref: string | null | undefined) {
  const { applications } = useApplications();
  if (!ref) return undefined;
  return applications.find((item) => item.ref === ref);
}

export function usePendingCount() {
  const { applications } = useApplications();
  return applications.filter((item) => item.status === "pending").length;
}

export function getApplicationByRef(ref: string | null | undefined): ApplicantRecord | undefined {
  if (!ref) return undefined;
  const cleanRef = ref.trim();
  const inMemory = state.applications.find(
    (item) => (item.ref === cleanRef || item.receiptNo === cleanRef) && !isDemoApplication(item)
  );
  if (inMemory) return inMemory;

  // รองรับกรณีรหัสเดิม SAT-00001 ที่ถูกย้ายไปเป็น SAT-00004 (คุณศาสตรา เอื้อเฟื้อ)
  if (cleanRef === "SAT-00001" || cleanRef === "SAT-00001-70") {
    const migrated = state.applications.find((item) => item.ref === "SAT-00004");
    if (migrated) return migrated;
  }

  if (typeof window !== "undefined") {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<ApplicationsState>;
        if (Array.isArray(parsed.applications)) {
          const foundLocal = (parsed.applications as ApplicantRecord[]).find(
            (item) => (item.ref === cleanRef || item.receiptNo === cleanRef) && !isDemoApplication(item)
          );
          if (foundLocal) return foundLocal;
        }
      }
    } catch {
      // ignore
    }
  }
  return undefined;
}

export interface ApplicationOverrideMeta {
  id?: number;
  ref?: string;
  receiptNo?: string;
  submittedAt?: string;
  updatedAt?: string;
  skipCloudSync?: boolean;
}

export function createApplication(
  input: NewApplicationInput,
  overrideMeta?: ApplicationOverrideMeta
): ApplicantRecord {
  const cleanIdCard = input.idCard.replace(/\D/g, "");
  const courseOption =
    adminCourseOptions.find((item) => item.id === input.courseId) ??
    adminCourseOptions[0];
  const course = getCoursesSnapshot().find(
    (item) => item.id === input.courseId
  );
  const now = overrideMeta?.updatedAt || new Date().toISOString();

  // ตรวจสอบว่าเคยมีใบสมัครของหลักสูตรนี้อยู่แล้วหรือไม่
  // หากมีอยู่แล้ว ให้อัปเดตข้อมูลด้วยข้อมูลใหม่ล่าสุดที่ผู้สมัครกรอก (ไม่แสดงข้อมูลเก่าหรือข้อมูลเดโม)
  const existingIndex = state.applications.findIndex(
    (item) =>
      (overrideMeta?.ref && item.ref === overrideMeta.ref) ||
      (item.idCard === cleanIdCard && item.courseId === input.courseId)
  );

  if (existingIndex >= 0) {
    const existing = state.applications[existingIndex];
    if (existing.status !== "rejected" || overrideMeta?.ref) {
      const fileSize = computeTotalFileSizeMB(input.documents);

      const updatedRecord: ApplicantRecord = {
        ...existing,
        id: overrideMeta?.id ?? existing.id,
        ref: overrideMeta?.ref ?? existing.ref,
        receiptNo: overrideMeta?.receiptNo ?? existing.receiptNo,
        name: input.name.trim() || existing.name,
        email: input.email.trim() || existing.email,
        phone: input.phone.trim() || existing.phone,
        affiliation: input.affiliation,
        position: input.position.trim(),
        documents: input.documents.length > 0 ? input.documents : existing.documents,
        fileSize: fileSize !== null ? fileSize : existing.fileSize,
        status: existing.status === "rejected" ? "pending" : existing.status,
        reviewReason: existing.status === "rejected" ? undefined : existing.reviewReason,
        submittedAt: overrideMeta?.submittedAt ?? existing.submittedAt,
        updatedAt: now,
      };

      const updatedApps = [...state.applications];
      updatedApps[existingIndex] = updatedRecord;
      state = {
        applications: updatedApps,
        revision: state.revision + 1,
      };
      persist();
      emit();
      syncCourseSeats();

      if (isSupabaseConfigured() && !overrideMeta?.skipCloudSync) {
        syncApplicationToSupabase(updatedRecord);
      }
      return updatedRecord;
    }
  }

  const numericRefs = state.applications
    .map((item) => Number(item.ref.replace(/\D/g, "")))
    .filter((value) => Number.isFinite(value));
  // เริ่มต้นรหัสอย่างน้อยที่ 5 (SAT-00005) เพื่อไม่ให้ชนกับรหัส 00001-00004 ในฐานข้อมูล Supabase
  const nextRef = Math.max(4, ...numericRefs) + 1;
  const ref = overrideMeta?.ref || padRef(nextRef);
  const id =
    overrideMeta?.id ??
    Math.max(10, ...state.applications.map((item) => item.id)) + 1;
  const fileSize = computeTotalFileSizeMB(input.documents);

  const fySuffix = getCourseFiscalYear(course).slice(-2) || "70";

  const record: ApplicantRecord = {
    id,
    ref,
    receiptNo: overrideMeta?.receiptNo || `${ref}-${fySuffix}`,
    name: input.name.trim() || "ผู้สมัครไม่ระบุชื่อ",
    idCard: input.idCard.replace(/\D/g, ""),
    email: input.email.trim(),
    phone: input.phone.trim(),
    affiliation: input.affiliation,
    position: input.position.trim(),
    courseId: input.courseId,
    course: course?.shortTitle ?? courseOption?.label ?? "หลักสูตรอบรม",
    courseTitle: course?.title ?? courseOption?.title ?? "หลักสูตรอบรม กกท.",
    submittedAt: overrideMeta?.submittedAt || now,
    updatedAt: now,
    fileSize,
    documents: input.documents,
    ai: {
      tone: "review",
      line1: "รอการตรวจสอบ",
      line2: "อยู่ระหว่างตรวจเอกสารโดยเจ้าหน้าที่",
    },
    status: "pending",
    notes: [
      {
        id: `${ref}-created`,
        at: overrideMeta?.submittedAt || now,
        author: "ระบบรับสมัคร",
        kind: "created",
        text: "ได้รับข้อมูลการสมัครและเอกสารเรียบร้อยแล้ว",
      },
    ],
  };

  state = {
    applications: [record, ...state.applications.filter((a) => a.ref !== record.ref)],
    revision: state.revision + 1,
  };
  persist();
  emit();
  syncCourseSeats();

  if (isSupabaseConfigured() && !overrideMeta?.skipCloudSync) {
    syncApplicationToSupabase(record);
  }

  return record;
}

/**
 * ลงทะเบียนใบสมัครผ่าน Server API เพื่อออกรหัส SAT-XXXXX แบบ Atomic
 * แล้วรออัปโหลดไฟล์แนบทุกชิ้นขึ้น Supabase Storage จนเสร็จก่อนเปลี่ยนหน้า
 */
export async function createAndSyncApplication(
  input: NewApplicationInput,
  options?: { onStageChange?: (stage: string) => void }
): Promise<{
  record: ApplicantRecord;
  syncedToCloud: boolean;
  failedDocs: number;
}> {
  const cleanId = input.idCard.replace(/\D/g, "");
  const course = getCoursesSnapshot().find((item) => item.id === input.courseId);
  const courseOption =
    adminCourseOptions.find((item) => item.id === input.courseId) ??
    adminCourseOptions[0];
  const fileSize = computeTotalFileSizeMB(input.documents);
  const fiscalYearSuffix = getCourseFiscalYear(course).slice(-2) || "70";

  options?.onStageChange?.("กำลังลงทะเบียนใบสมัครและออกรหัสอ้างอิง...");

  let apiRes: Response | null = null;
  try {
    apiRes = await fetch("/api/applications/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: input.name,
        idCard: cleanId,
        email: input.email,
        phone: input.phone,
        affiliation: input.affiliation,
        position: input.position,
        courseId: input.courseId,
        course: course?.shortTitle ?? courseOption?.label,
        courseTitle: course?.title ?? courseOption?.title,
        fileSize,
        fiscalYearSuffix,
      }),
    });
  } catch (networkErr) {
    console.warn("Atomic register API unreachable, using local fallback:", networkErr);
    const record = createApplication({ ...input, idCard: cleanId });
    return { record, syncedToCloud: false, failedDocs: 0 };
  }

  const data = (await apiRes.json().catch(() => ({}))) as {
    ok?: boolean;
    offline?: boolean;
    error?: string;
    id?: number;
    ref?: string;
    receiptNo?: string;
    submittedAt?: string;
    updatedAt?: string;
  };

  if (apiRes.status === 503 || data.offline) {
    const record = createApplication({ ...input, idCard: cleanId });
    return { record, syncedToCloud: false, failedDocs: 0 };
  }

  if (!apiRes.ok || !data.ok || !data.ref) {
    throw new Error(
      data.error || "ไม่สามารถบันทึกข้อมูลใบสมัครได้ กรุณาตรวจสอบและลองใหม่อีกครั้ง"
    );
  }

  const record = createApplication(
    { ...input, idCard: cleanId },
    {
      id: data.id,
      ref: data.ref,
      receiptNo: data.receiptNo,
      submittedAt: data.submittedAt,
      updatedAt: data.updatedAt,
      skipCloudSync: true,
    }
  );

  let failedDocs = 0;
  if (record.documents.length > 0 && isSupabaseConfigured()) {
    options?.onStageChange?.(
      `กำลังอัปโหลดเอกสารแนบขึ้นระบบ (0/${record.documents.length})...`
    );
    const uploadResult = await syncApplicationDocumentsToSupabase(
      record.ref,
      record.documents,
      (completed, total) => {
        options?.onStageChange?.(
          `กำลังอัปโหลดเอกสารแนบขึ้นระบบ (${completed}/${total})...`
        );
      }
    );
    failedDocs = uploadResult.failedCount;
  }

  return { record, syncedToCloud: true, failedDocs };
}

function dispatchStatusUpdateEmail(
  app: ApplicantRecord,
  status: "approved" | "action_required" | "rejected" | "reserve",
  reasonText: string
) {
  if (typeof window === "undefined" || !app.email || !app.email.includes("@")) {
    return;
  }
  const course = getCoursesSnapshot().find((c) => c.id === app.courseId);
  void fetch("/api/send-email", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    keepalive: true,
    body: JSON.stringify({
      to: app.email,
      applicantName: app.name,
      receiptNo: app.receiptNo,
      ref: app.ref,
      courseTitle: course?.title || app.courseTitle,
      courseDate: course?.date,
      courseLocation: course?.location,
      idCard: app.idCard,
      affiliation: app.affiliation,
      statusUpdate: {
        status,
        reason: reasonText,
      },
    }),
  }).catch(() => {});
}

export function reviewApplication(
  ref: string,
  status: Exclude<ApplicantStatus, "pending">,
  reason: string,
  reviewer: string = SEED_REVIEWER,
  customReserveOrder?: number,
  requestedDocKinds?: ApplicantDocumentKind[],
  options?: {
    syncAlumniProfile?: boolean;
    alumniSyncMode?: "transfer" | "correction";
  }
) {
  const now = new Date().toISOString();
  const normalizedRequestedKinds =
    status === "action_required" &&
    Array.isArray(requestedDocKinds) &&
    requestedDocKinds.length > 0
      ? Array.from(new Set(requestedDocKinds))
      : undefined;

  state = {
    applications: state.applications.map((item) => {
      if (item.ref !== ref) return item;

      let reserveOrder = item.reserveOrder;
      if (status === "reserve") {
        const courseReserves = state.applications.filter(
          (a) => a.courseId === item.courseId && a.status === "reserve" && a.ref !== ref
        );
        reserveOrder =
          customReserveOrder ??
          (Math.max(0, ...courseReserves.map((a) => a.reserveOrder ?? 0)) + 1);
      } else {
        reserveOrder = undefined;
      }

      const noteText =
        status === "approved"
          ? reason.trim() || "อนุมัติคุณสมบัติและเอกสารครบถ้วน (ตัวจริง)"
          : status === "reserve"
            ? reason.trim() || `ผ่านการตรวจสอบคุณสมบัติ จัดให้อยู่ในบัญชีรายชื่อสำรอง ลำดับที่ ${reserveOrder}`
            : status === "action_required"
              ? reason.trim() || "เจ้าหน้าที่ขอให้แนบเอกสารเพิ่มเติมประกอบการพิจารณา"
              : reason.trim() || "ไม่ผ่านการตรวจสอบคุณสมบัติ";

      return {
        ...item,
        status,
        reserveOrder,
        reviewReason:
          status === "rejected" || status === "action_required"
            ? noteText
            : undefined,
        requestedDocKinds: normalizedRequestedKinds,
        reviewedAt: now,
        reviewedBy: reviewer,
        updatedAt: now,
        notes: [
          ...item.notes,
          {
            id: `${ref}-${status}-${Date.now()}`,
            at: now,
            author: reviewer,
            kind: status,
            text: noteText,
          },
        ],
      };
    }),
    revision: state.revision + 1,
  };
  persist();
  emit();
  syncCourseSeats();

  const updatedApp = state.applications.find((a) => a.ref === ref);
  const noteText =
    status === "approved"
      ? reason.trim() || "อนุมัติคุณสมบัติและเอกสารครบถ้วน"
      : status === "reserve"
        ? reason.trim() || "ผ่านการตรวจสอบคุณสมบัติ (บัญชีสำรอง)"
        : status === "action_required"
          ? reason.trim() || "ขอเอกสารเพิ่มเติมประกอบการพิจารณา"
          : reason.trim() || "ไม่ผ่านการตรวจสอบคุณสมบัติ";

  if (updatedApp) {
    dispatchStatusUpdateEmail(updatedApp, status, noteText);
  }

  if (isSupabaseConfigured()) {
    void syncReviewToSupabase(ref, status, noteText, reviewer, now, {
      courseId: updatedApp?.courseId,
      notes: updatedApp?.notes,
      reserveOrder: updatedApp?.reserveOrder,
      ai: updatedApp?.ai,
      requestedDocKinds: updatedApp?.requestedDocKinds,
      syncAlumniProfile:
        status === "approved" ? Boolean(options?.syncAlumniProfile) : false,
      alumniSyncMode:
        options?.alumniSyncMode === "correction" ? "correction" : "transfer",
    });
  }
}

/**
 * ฟังก์ชันสำหรับผู้สมัครส่งเอกสารเพิ่มเติมกลับเข้ามาในระบบ
 * จะอัปโหลดไฟล์แนบขึ้น Cloud ให้เรียบร้อยก่อน แล้วเปลี่ยนสถานะกลับเป็น pending เพื่อรอเจ้าหน้าที่ตรวจรอบใหม่
 */
export async function resubmitApplicantDocuments(
  ref: string,
  updatedDocs: ApplicantDocument[],
  applicantMessage?: string,
  replacedKinds?: ApplicantDocumentKind[]
): Promise<{ ok: boolean; failedDocs: number }> {
  const now = new Date().toISOString();
  const noteMsg =
    applicantMessage?.trim() ||
    "ผู้สมัครได้แนบเอกสารเพิ่มเติมและส่งเข้าสู่ระบบเรียบร้อยแล้ว";
  const nextFileSize = computeTotalFileSizeMB(updatedDocs);

  state = {
    applications: state.applications.map((item) => {
      if (item.ref !== ref) return item;
      return {
        ...item,
        status: "pending" as const,
        documents: updatedDocs,
        fileSize: nextFileSize ?? item.fileSize,
        reviewReason: undefined,
        requestedDocKinds: undefined,
        updatedAt: now,
        notes: [
          ...item.notes,
          {
            id: `${ref}-resubmit-${Date.now()}`,
            at: now,
            author: "ผู้สมัคร",
            kind: "note" as const,
            text: noteMsg,
          },
        ],
      };
    }),
    revision: state.revision + 1,
  };
  persist();
  emit();

  if (isSupabaseConfigured()) {
    const app = state.applications.find((a) => a.ref === ref);
    if (app) {
      const uploadRes = await syncApplicationDocumentsToSupabase(
        app.ref,
        updatedDocs,
        undefined,
        replacedKinds && replacedKinds.length > 0
          ? { forceUploadKinds: replacedKinds }
          : undefined
      );

      // Safe Replace: เมื่ออัปโหลดไฟล์ใหม่ขึ้น Storage/DB สำเร็จแล้ว จึงลบแถวและไฟล์เก่าของ kind นั้นทิ้ง
      if (
        uploadRes.failedCount === 0 &&
        replacedKinds &&
        replacedKinds.length > 0 &&
        typeof window !== "undefined"
      ) {
        const keepByKind = replacedKinds
          .map((kind) => ({
            kind,
            keepDocId: uploadRes.insertedIdsByKind[kind] || "",
          }))
          .filter((item) => Boolean(item.keepDocId));

        if (keepByKind.length > 0) {
          try {
            await fetch("/api/applications/replace-documents", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              credentials: "same-origin",
              body: JSON.stringify({
                ref: app.ref,
                idCard: app.idCard,
                keepByKind,
              }),
            });
          } catch (replaceErr) {
            console.warn("Safe replace cleanup warning:", replaceErr);
          }
        }
      }

      await syncReviewToSupabase(ref, "pending", noteMsg, "ผู้สมัคร", now, {
        courseId: app.courseId,
        notes: app.notes,
        reserveOrder: app.reserveOrder,
        ai: app.ai,
        requestedDocKinds: [],
      });
      return { ok: true, failedDocs: uploadRes.failedCount };
    }
  }

  return { ok: true, failedDocs: 0 };
}

export function promoteReserveToApproved(
  ref: string,
  reviewer: string = SEED_REVIEWER
) {
  const now = new Date().toISOString();
  const target = state.applications.find((item) => item.ref === ref);
  if (!target) return;

  const formerOrder = target.reserveOrder ?? 1;
  const shiftedReserveRefs: string[] = [];

  state = {
    applications: state.applications.map((item) => {
      if (item.ref === ref) {
        return {
          ...item,
          status: "approved" as const,
          reserveOrder: undefined,
          reviewedAt: now,
          reviewedBy: reviewer,
          updatedAt: now,
          notes: [
            ...item.notes,
            {
              id: `${ref}-promoted-${Date.now()}`,
              at: now,
              author: reviewer,
              kind: "approved" as const,
              text: `เลื่อนลำดับจากรายชื่อสำรอง (เดิมลำดับที่ ${formerOrder}) เป็นผู้มีสิทธิ์เข้ารับการอบรมตัวจริง`,
            },
          ],
        };
      }
      if (
        item.courseId === target.courseId &&
        item.status === "reserve" &&
        item.reserveOrder &&
        item.reserveOrder > formerOrder
      ) {
        shiftedReserveRefs.push(item.ref);
        return {
          ...item,
          reserveOrder: item.reserveOrder - 1,
          updatedAt: now,
        };
      }
      return item;
    }),
    revision: state.revision + 1,
  };
  persist();
  emit();
  syncCourseSeats();

  const promotedApp = state.applications.find((a) => a.ref === ref);
  const promotedText = `เลื่อนลำดับจากรายชื่อสำรอง (เดิมลำดับที่ ${formerOrder}) เป็นตัวจริง`;
  if (promotedApp) {
    dispatchStatusUpdateEmail(promotedApp, "approved", promotedText);
  }

  if (isSupabaseConfigured()) {
    void syncReviewToSupabase(
      ref,
      "approved",
      promotedText,
      reviewer,
      now,
      {
        courseId: promotedApp?.courseId,
        notes: promotedApp?.notes,
        reserveOrder: undefined,
        ai: promotedApp?.ai,
      }
    );
    for (const shiftedRef of shiftedReserveRefs) {
      const shiftedApp = state.applications.find((a) => a.ref === shiftedRef);
      if (shiftedApp) {
        void syncReviewToSupabase(
          shiftedRef,
          "reserve",
          `ปรับลำดับรายชื่อสำรองเป็นลำดับที่ ${shiftedApp.reserveOrder}`,
          reviewer,
          now,
          {
            courseId: shiftedApp.courseId,
            notes: shiftedApp.notes,
            reserveOrder: shiftedApp.reserveOrder,
            ai: shiftedApp.ai,
          }
        );
      }
    }
  }
}

export function updateApplicantRankings(
  rankings: { ref: string; candidateOrder: number }[]
) {
  const rankingMap = new Map(rankings.map((r) => [r.ref, r.candidateOrder]));
  const now = new Date().toISOString();

  state = {
    applications: state.applications.map((app) => {
      if (rankingMap.has(app.ref)) {
        const newOrder = rankingMap.get(app.ref);
        return {
          ...app,
          candidateOrder: newOrder,
          updatedAt: now,
        };
      }
      return app;
    }),
    revision: state.revision + 1,
  };
  persist();
  emit();

  if (isSupabaseConfigured()) {
    const payloadWithCourse = rankings.map((r) => {
      const app = state.applications.find((a) => a.ref === r.ref);
      return {
        ...r,
        courseId: app?.courseId,
      };
    });
    void syncRankingsToSupabase(payloadWithCourse);
  }
}

export async function updateApplicationProfile(
  ref: string,
  updates: { affiliation: string; position: string },
  editor: string = SEED_REVIEWER
): Promise<{ ok: boolean; error?: string; unchanged?: boolean }> {
  const cleanAffiliation = String(updates.affiliation ?? "").trim();
  const cleanPosition = String(updates.position ?? "").trim();

  if (!cleanAffiliation) {
    return { ok: false, error: "กรุณาระบุข้อมูลสังกัด" };
  }
  if (!cleanPosition) {
    return { ok: false, error: "กรุณาระบุตำแหน่ง" };
  }

  const current = state.applications.find((a) => a.ref === ref);
  let now = new Date().toISOString();
  let appendedNote: ApplicantRecord["notes"][number] | null = null;

  if (isSupabaseConfigured()) {
    try {
      const res = await fetch("/api/admin/update-applicant-profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          ref,
          affiliation: cleanAffiliation,
          position: cleanPosition,
          editor,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        unchanged?: boolean;
        error?: string;
        updatedAt?: string;
        note?: ApplicantRecord["notes"][number];
      };
      if (!res.ok || !data.ok) {
        return {
          ok: false,
          error: data.error || "ไม่สามารถบันทึกการแก้ไขข้อมูลได้",
        };
      }
      if (data.unchanged) {
        return { ok: true, unchanged: true };
      }
      if (data.updatedAt) now = data.updatedAt;
      if (data.note) appendedNote = data.note;
    } catch {
      return {
        ok: false,
        error: "ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์เพื่อบันทึกข้อมูลได้ กรุณาลองใหม่อีกครั้ง",
      };
    }
  } else if (current) {
    const auditText = buildAffiliationChangeAuditNote(
      { affiliation: current.affiliation || "", position: current.position || "" },
      { affiliation: cleanAffiliation, position: cleanPosition }
    );
    if (!auditText) {
      return { ok: true, unchanged: true };
    }
    appendedNote = {
      id: `${ref}-note-${Date.now()}`,
      at: now,
      author: editor,
      kind: "note",
      text: auditText,
    };
  }

  state = {
    applications: state.applications.map((item) =>
      item.ref === ref
        ? {
            ...item,
            affiliation: cleanAffiliation,
            position: cleanPosition,
            updatedAt: now,
            notes: appendedNote
              ? [...item.notes, appendedNote]
              : item.notes,
          }
        : item
    ),
    revision: state.revision + 1,
  };
  persist();
  emit();
  return { ok: true };
}

export function addApplicationNote(
  ref: string,
  text: string,
  author: string = SEED_REVIEWER
) {
  const trimmed = text.trim();
  if (!trimmed) return;

  const now = new Date().toISOString();
  state = {
    applications: state.applications.map((item) =>
      item.ref === ref
        ? {
            ...item,
            updatedAt: now,
            notes: [
              ...item.notes,
              {
                id: `${ref}-note-${Date.now()}`,
                at: now,
                author,
                kind: "note" as const,
                text: trimmed,
              },
            ],
          }
        : item
    ),
    revision: state.revision + 1,
  };
  persist();
  emit();

  if (isSupabaseConfigured()) {
    const updatedApp = state.applications.find((a) => a.ref === ref);
    if (updatedApp) {
      void syncReviewToSupabase(
        ref,
        updatedApp.status,
        updatedApp.reviewReason || trimmed,
        updatedApp.reviewedBy || author,
        now,
        {
          courseId: updatedApp.courseId,
          notes: updatedApp.notes,
          reserveOrder: updatedApp.reserveOrder,
          ai: updatedApp.ai,
        }
      );
    }
  }
}

/**
 * ลบใบสมัครออกจากระบบอย่างสมบูรณ์ ทั้ง State ภายในเครื่องและฐานข้อมูล Supabase
 */
export async function deleteApplication(ref: string): Promise<boolean> {
  const target = state.applications.find((item) => item.ref === ref);
  const targetCourseId = target?.courseId;

  // 1. นำออกจาก in-memory state ทันที
  state = {
    applications: state.applications.filter((item) => item.ref !== ref),
    revision: state.revision + 1,
  };

  // 2. เคลียร์ออกจาก localStorage & แจ้งเตือนทุก component
  persist();
  emit();
  syncCourseSeats();

  // 3. เคลียร์แคชรีวิวของหลักสูตร
  if (targetCourseId) {
    const existingCached = cachedReviewsByCourseId.get(targetCourseId);
    if (existingCached && ref in existingCached) {
      const nextCached = { ...existingCached };
      delete nextCached[ref];
      cachedReviewsByCourseId.set(targetCourseId, nextCached);
    }
  }

  // 4. เคลียร์แคชเอกสารใน sessionStorage
  if (typeof window !== "undefined" && target) {
    try {
      for (const doc of target.documents) {
        sessionStorage.removeItem(`sat-doc-${doc.id}`);
      }
    } catch {
      // ignore
    }
  }

  // 5. ส่งคำสั่งลบไปยัง Supabase ผ่าน Server API (Service Role)
  try {
    await deleteApplicationFromSupabase(ref, targetCourseId);
  } catch (err) {
    console.warn("Failed to delete application from Supabase:", err);
  }

  return true;
}

export function resetDemoData() {
  state = {
    applications: buildSeedApplications(),
    revision: state.revision + 1,
  };
  if (typeof window !== "undefined") {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore unavailable storage.
    }
  }
  emit();
  syncCourseSeats();
}

export function getApplicationByIdCard(
  applications: ApplicantRecord[],
  idCard: string
) {
  const digits = idCard.replace(/\D/g, "");
  return [...applications]
    .filter((item) => item.idCard === digits)
    .sort(
      (left, right) =>
        Date.parse(right.submittedAt) - Date.parse(left.submittedAt)
    )[0];
}

/**
 * ดึงรายการใบสมัครทั้งหมดของเลขบัตรประชาชนนี้ (เรียงจากล่าสุดไปเก่าสุด)
 * รองรับกรณีผู้สมัครลงทะเบียนหลายหลักสูตร
 */
export function getApplicationsByIdCard(
  applications: ApplicantRecord[],
  idCard: string
): ApplicantRecord[] {
  const digits = idCard.replace(/\D/g, "");
  if (!digits) return [];
  const inMemory = applications.filter(
    (item) => item.idCard.replace(/\D/g, "") === digits && !isDemoApplication(item)
  );
  if (inMemory.length > 0) {
    return [...inMemory].sort(
      (left, right) =>
        Date.parse(right.submittedAt) - Date.parse(left.submittedAt)
    );
  }

  // Fallback ตรวจสอบใน localStorage โดยตรงกรณีที่ข้อมูลกำลังโหลด
  if (typeof window !== "undefined") {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<ApplicationsState>;
        if (Array.isArray(parsed.applications)) {
          return (parsed.applications as ApplicantRecord[])
            .filter(
              (item) =>
                item.idCard?.replace(/\D/g, "") === digits &&
                !isDemoApplication(item)
            )
            .sort(
              (left, right) =>
                Date.parse(right.submittedAt) - Date.parse(left.submittedAt)
            );
        }
      }
    } catch {
      // ignore
    }
  }

  return [];
}

export interface RegistrationEligibility {
  allowed: boolean;
  reason?: "duplicate_course" | "date_conflict";
  existingRecord?: ApplicantRecord;
  conflictingCourse?: Course;
}

/**
 * ตรวจสอบคุณสมบัติในการสมัครตามนโยบาย กกท.:
 * 1. ผู้สมัครสามารถสมัครได้มากกว่า 1 หลักสูตร
 * 2. ห้ามสมัครซ้ำในหลักสูตรเดิม (ยกเว้นเคยถูกปฏิเสธ)
 * 3. ช่วงเวลาการจัดอบรมของแต่ละหลักสูตรที่สมัครต้องไม่ซ้อนทับกัน
 */
export function checkRegistrationEligibility(
  idCard: string,
  targetCourseId: number,
  applications: ApplicantRecord[],
  courseList: Course[] = courses
): RegistrationEligibility {
  const digits = idCard.replace(/\D/g, "");
  if (!digits || digits.length !== 13) {
    return { allowed: true };
  }

  const userApplications = applications.filter(
    (app) => app.idCard === digits && app.status !== "rejected"
  );

  // 1. ตรวจสอบการสมัครซ้ำในหลักสูตรเดียวกัน
  const duplicate = userApplications.find(
    (app) => app.courseId === targetCourseId
  );
  if (duplicate) {
    return {
      allowed: false,
      reason: "duplicate_course",
      existingRecord: duplicate,
    };
  }

  // 2. ตรวจสอบการซ้อนทับของวันอบรมกับหลักสูตรอื่นที่เคยสมัคร
  const targetCourse = courseList.find((c) => c.id === targetCourseId);
  if (targetCourse) {
    for (const app of userApplications) {
      const existingCourse = courseList.find((c) => c.id === app.courseId);
      const existingDate = existingCourse?.date;
      if (
        existingDate &&
        isCourseDateOverlapping(targetCourse.date, existingDate)
      ) {
        return {
          allowed: false,
          reason: "date_conflict",
          existingRecord: app,
          conflictingCourse: existingCourse,
        };
      }
    }
  }

  return { allowed: true };
}

export function getLatestApplication(applications: ApplicantRecord[]) {
  return [...applications].sort(
    (left, right) =>
      Date.parse(right.submittedAt) - Date.parse(left.submittedAt)
  )[0];
}

export function formatThaiDate(value: string, withTime = false) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return new Intl.DateTimeFormat("th-TH", {
    timeZone: "Asia/Bangkok",
    day: "numeric",
    month: "short",
    year: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
  }).format(date);
}

export function formatThaiDateTime(value: string) {
  return formatThaiDate(value, true);
}

export function getDocumentLabel(kind: ApplicantDocumentKind) {
  if (kind === "photo") return "รูปถ่ายหน้าตรง";
  if (kind === "cover") return "หนังสือนำส่งจากต้นสังกัด/สมาคมกีฬา";
  if (kind === "certificate") return "หนังสือรับรองการปฏิบัติหน้าที่";
  if (kind === "idcard") return "สำเนาบัตรประจำตัวประชาชน";
  return "สำเนาใบ ส.ฬ. 8";
}
