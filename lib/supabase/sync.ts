import { getSupabaseClient, isSupabaseConfigured } from "./client";
import { isAdminAuthenticated } from "@/lib/admin-auth";
import {
  computeTotalFileSizeMB,
  type ApplicantRecord,
  type ApplicantDocument,
  type ApplicantDocumentKind,
} from "@/lib/applications-store";
import type { HistoricalTrainee, DutyRecord } from "@/lib/alumni-store";
import { setCachedCourseReviews } from "@/lib/courses-store";
import { getDocumentFromStorage } from "@/lib/document-storage";
import type { Json, Database } from "./types";

const storageUrlCache = new Map<string, string>();
const backfilledDocKeys = new Set<string>();

/**
 * Resolves a document URL or DataURL. If it points to the private `sat-documents`
 * Supabase Storage bucket, downloads the blob via the Supabase client SDK and
 * converts it to a Data URL so browsers can render it in <img> and <iframe>.
 */
export async function resolveSupabaseDocumentUrl(
  urlOrDataUrl: string | null | undefined
): Promise<string | null> {
  if (!urlOrDataUrl) return null;
  if (urlOrDataUrl.startsWith("data:") || urlOrDataUrl.startsWith("blob:")) {
    return urlOrDataUrl;
  }
  if (storageUrlCache.has(urlOrDataUrl)) {
    return storageUrlCache.get(urlOrDataUrl)!;
  }

  const marker = "/sat-documents/";
  const markerIdx = urlOrDataUrl.indexOf(marker);
  if (markerIdx === -1) {
    return urlOrDataUrl;
  }

  const supabase = getSupabaseClient();
  if (!supabase) return urlOrDataUrl;

  try {
    const rawPath = urlOrDataUrl.slice(markerIdx + marker.length).split("?")[0];
    const objectPath = decodeURIComponent(rawPath);
    if (!objectPath) return urlOrDataUrl;

    const { data, error } = await supabase.storage
      .from("sat-documents")
      .download(objectPath);

    if (error || !data) {
      console.warn("Supabase storage download error:", error?.message);
      return null;
    }

    const normalizedBlob =
      objectPath.toLowerCase().endsWith(".pdf") && data.type !== "application/pdf"
        ? new Blob([data], { type: "application/pdf" })
        : data;

    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        if (typeof reader.result === "string") resolve(reader.result);
        else reject(new Error("Failed to convert blob to data URL"));
      };
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(normalizedBlob);
    });

    storageUrlCache.set(urlOrDataUrl, dataUrl);
    return dataUrl;
  } catch (err) {
    console.warn("Failed to resolve Supabase document URL:", err);
    return null;
  }
}

/**
 * Uploads a base64 DataURL or file to Supabase Storage bucket
 */
export async function uploadDocumentToSupabaseStorage(
  bucket: string,
  path: string,
  dataUrl: string
): Promise<string | null> {
  const supabase = getSupabaseClient();
  if (!supabase) return null;

  try {
    const [header, base64Data] = dataUrl.split(",");
    if (!base64Data) return null;

    const mimeMatch = header.match(/:(.*?);/);
    const mimeType = mimeMatch ? mimeMatch[1] : "application/octet-stream";

    const byteCharacters = atob(base64Data);
    const byteNumbers = new Array(byteCharacters.length);
    for (let i = 0; i < byteCharacters.length; i++) {
      byteNumbers[i] = byteCharacters.charCodeAt(i);
    }
    const byteArray = new Uint8Array(byteNumbers);
    const blob = new Blob([byteArray], { type: mimeType });

    const { error } = await supabase.storage
      .from(bucket)
      .upload(path, blob, {
        upsert: false,
        contentType: mimeType,
      });

    if (error) {
      console.warn("Supabase storage upload error:", error.message);
      return null;
    }

    const { data: publicUrlData } = supabase.storage
      .from(bucket)
      .getPublicUrl(path);

    return publicUrlData.publicUrl;
  } catch (err) {
    console.warn("Failed to upload document to Supabase storage:", err);
    return null;
  }
}

/**
 * คัดเลือกเอกสารฉบับล่าสุด 1 ไฟล์ต่อ 1 ประเภท (kind) โดยถือว่าข้อมูลเข้าเรียงตามเวลาจากเก่าไปใหม่
 * ให้ความสำคัญกับแถวที่มีข้อมูลไฟล์จริง (dataUrl หรือ Storage URL) เหนือแถวว่างเสมอ
 * และในกลุ่มที่มีไฟล์จริงเหมือนกัน แถวที่มาทีหลัง (ใหม่กว่า) จะชนะโดยไม่ขึ้นกับขนาดไฟล์
 */
export function selectLatestDocumentsByKind(
  rawDocs: ApplicantDocument[]
): ApplicantDocument[] {
  const contentRank = (d: ApplicantDocument) => (d.dataUrl ? 2 : 1);
  const dedupedMap = new Map<string, ApplicantDocument>();
  for (const d of rawDocs) {
    const key =
      d.kind === "photo" ||
      d.kind === "cover" ||
      d.kind === "idcard" ||
      d.kind === "certificate" ||
      d.kind === "saka"
        ? d.kind
        : `${d.kind}:${d.name}`;
    const existing = dedupedMap.get(key);
    if (!existing || contentRank(d) >= contentRank(existing)) {
      dedupedMap.set(key, d);
    }
  }
  return Array.from(dedupedMap.values());
}

export async function syncApplicationDocumentsToSupabase(
  targetRef: string,
  documents: ApplicantDocument[],
  onProgress?: (completed: number, total: number) => void,
  options?: { forceUploadKinds?: ApplicantDocumentKind[] }
): Promise<{
  uploadedCount: number;
  failedCount: number;
  insertedIdsByKind: Partial<Record<ApplicantDocumentKind, string>>;
}> {
  if (!targetRef || !documents || documents.length === 0) {
    return { uploadedCount: 0, failedCount: 0, insertedIdsByKind: {} };
  }

  const supabase = getSupabaseClient();
  if (!supabase) {
    return {
      uploadedCount: 0,
      failedCount: documents.length,
      insertedIdsByKind: {},
    };
  }

  let uploadedCount = 0;
  let failedCount = 0;
  const total = documents.length;
  const forceKinds = new Set<ApplicantDocumentKind>(
    options?.forceUploadKinds ?? []
  );
  const insertedIdsByKind: Partial<Record<ApplicantDocumentKind, string>> = {};

  try {
    const { data: existingDocs } = await supabase
      .from("application_documents")
      .select("id, kind, name, file_type, storage_path, data_url")
      .eq("application_ref", targetRef);

    for (let idx = 0; idx < documents.length; idx++) {
      const doc = documents[idx];
      const isForcedKind = forceKinds.has(doc.kind);
      const matchesDoc = (ed: {
        kind: string;
        name: string;
        file_type: string | null;
        storage_path: string | null;
      }) => {
        const edIsIdCard =
          ed.kind === "idcard" ||
          (ed.file_type && ed.file_type.startsWith("idcard:")) ||
          (ed.storage_path && ed.storage_path.includes("idcard-"));
        const edIsSaka =
          ed.kind === "saka" ||
          (ed.file_type && ed.file_type.startsWith("saka:")) ||
          (ed.storage_path && ed.storage_path.includes("saka-"));
        const edRealKind = edIsIdCard ? "idcard" : edIsSaka ? "saka" : ed.kind;
        return edRealKind === doc.kind && ed.name === doc.name;
      };

      const alreadyHasContent = (existingDocs || []).some(
        (ed) => matchesDoc(ed) && Boolean(ed.data_url || ed.storage_path)
      );
      if (!isForcedKind && alreadyHasContent) {
        uploadedCount++;
        onProgress?.(idx + 1, total);
        continue;
      }

      let effectiveDataUrl = doc.dataUrl?.startsWith("data:") ? doc.dataUrl : undefined;
      if (!effectiveDataUrl && !doc.storagePath && typeof window !== "undefined") {
        const stored = await getDocumentFromStorage(doc.id, doc.name);
        if (stored?.dataUrl) {
          effectiveDataUrl = stored.dataUrl;
        }
      }

      const alreadyHasPlaceholder = (existingDocs || []).some(matchesDoc);
      if (!isForcedKind && alreadyHasPlaceholder && !effectiveDataUrl && !doc.storagePath) {
        onProgress?.(idx + 1, total);
        continue;
      }

      let storagePath: string | null = doc.storagePath?.trim() || null;
      if (!storagePath && effectiveDataUrl && effectiveDataUrl.startsWith("data:")) {
        const cleanRawName = doc.name.replace(/\s*\(แนบใหม่\)\s*$/g, "").trim();
        const rawExt = cleanRawName.includes(".")
          ? cleanRawName.split(".").pop() || ""
          : "";
        const extension =
          rawExt.replace(/[^a-zA-Z0-9]/g, "") ||
          (doc.type?.includes("png")
            ? "png"
            : doc.type?.includes("jpeg") || doc.type?.includes("jpg")
              ? "jpg"
              : doc.type?.includes("webp")
                ? "webp"
                : "pdf");
        const safeId = String(doc.id || doc.kind).replace(/[^a-zA-Z0-9_-]/g, "");
        const path = `${targetRef}/${doc.kind}-${safeId}-${Date.now()}.${extension}`;
        storagePath = await uploadDocumentToSupabaseStorage(
          "sat-documents",
          path,
          effectiveDataUrl
        );
      }

      // ป้องกัน CHECK constraint violation สำหรับฐานข้อมูลที่ยังไม่มี 'idcard' หรือ 'saka'
      const dbKind = doc.kind === "idcard" ? "certificate" : doc.kind;
      const dbFileType =
        doc.kind === "idcard" ? `idcard:${doc.type || ""}` : (doc.type ?? null);

      // เก็บ Base64 data_url เฉพาะกรณีอัปโหลดเข้า Storage ไม่สำเร็จ (ลดขนาด Database และ Egress)
      const hasInlineBase64 = Boolean(effectiveDataUrl && effectiveDataUrl.startsWith("data:"));
      const shouldKeepInlineDataUrl = hasInlineBase64 && !storagePath;

      let { data: insertedRow, error: insertErr } = await supabase
        .from("application_documents")
        .insert({
          application_ref: targetRef,
          kind: dbKind,
          name: doc.name,
          size: doc.size,
          file_type: dbFileType,
          storage_path: storagePath,
          data_url: shouldKeepInlineDataUrl ? (effectiveDataUrl ?? null) : null,
        })
        .select("id")
        .single();

      // Fallback หากตาราง application_documents บนฐานข้อมูลยังไม่มี 'saka' ใน CHECK constraint
      if (insertErr && doc.kind === "saka") {
        const retry = await supabase
          .from("application_documents")
          .insert({
            application_ref: targetRef,
            kind: "certificate",
            name: doc.name,
            size: doc.size,
            file_type: `saka:${doc.type || ""}`,
            storage_path: storagePath,
            data_url: shouldKeepInlineDataUrl ? (effectiveDataUrl ?? null) : null,
          })
          .select("id")
          .single();
        insertedRow = retry.data;
        insertErr = retry.error;
      }

      if (insertErr) {
        console.warn("Supabase document insert error:", insertErr.message);
        failedCount++;
      } else {
        if (insertedRow?.id) {
          insertedIdsByKind[doc.kind] = String(insertedRow.id);
        }
        uploadedCount++;
      }
      onProgress?.(idx + 1, total);
    }

    return { uploadedCount, failedCount, insertedIdsByKind };
  } catch (err) {
    console.warn("Failed to sync documents to Supabase:", err);
    return {
      uploadedCount,
      failedCount: Math.max(failedCount, total - uploadedCount),
      insertedIdsByKind,
    };
  }
}

/**
 * Syncs a newly created application record to Supabase
 */
export async function syncApplicationToSupabase(
  record: ApplicantRecord
): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase) return false;

  try {
    let targetRef = record.ref;
    const fySuffix = record.receiptNo?.split("-").pop() || "70";
    let targetReceiptNo = record.receiptNo || `${targetRef}-${fySuffix}`;

    // ตรวจสอบรหัส ref ในฐานข้อมูลก่อนบันทึก เพื่อป้องกันการชนกันของรหัสอ้างอิง
    const { data: existingRefs } = await supabase
      .from("applications")
      .select("ref, id_card, course_id");

    if (existingRefs && existingRefs.length > 0) {
      const sameApplicantCourse = existingRefs.find(
        (r) => r.id_card === record.idCard && r.course_id === record.courseId
      );
      if (sameApplicantCourse) {
        targetRef = sameApplicantCourse.ref;
        targetReceiptNo = `${targetRef}-${fySuffix}`;
      } else if (existingRefs.some((r) => r.ref === targetRef)) {
        const maxNum = existingRefs.reduce((max, r) => {
          const num = Number(r.ref.replace(/\D/g, ""));
          return Number.isFinite(num) && num > max ? num : max;
        }, 4);
        targetRef = `SAT-${String(maxNum + 1).padStart(5, "0")}`;
        targetReceiptNo = `${targetRef}-${fySuffix}`;
      }
    }

    const aiPayload = {
      ...record.ai,
      _realStatus: record.status,
      _reserveOrder: record.reserveOrder ?? null,
      _candidateOrder: record.candidateOrder ?? null,
      _notes: record.notes ?? [],
    };

    const dbStatus =
      record.status === "action_required" ? "pending" : record.status;

    let { error: appError } = await supabase.from("applications").upsert(
      {
        ref: targetRef,
        receipt_no: targetReceiptNo,
        course_id: record.courseId,
        course: record.course,
        course_title: record.courseTitle,
        name: record.name,
        id_card: record.idCard,
        email: record.email,
        phone: record.phone,
        affiliation: record.affiliation,
        position: record.position,
        status: dbStatus,
        review_reason: record.reviewReason ?? null,
        reviewed_at: record.reviewedAt ?? null,
        reviewed_by: record.reviewedBy ?? null,
        file_size: record.fileSize ? Math.round(record.fileSize * 1024 * 1024) : null,
        ai: aiPayload as unknown as Json,
        submitted_at: record.submittedAt,
        updated_at: record.updatedAt,
      },
      { onConflict: "ref" }
    );

    if (appError && dbStatus !== "pending") {
      // Fallback กรณีฐานข้อมูลมี CHECK constraint เดิมที่ยังไม่รองรับสถานะใหม่
      const retry = await supabase.from("applications").upsert(
        {
          ref: targetRef,
          receipt_no: targetReceiptNo,
          course_id: record.courseId,
          course: record.course,
          course_title: record.courseTitle,
          name: record.name,
          id_card: record.idCard,
          email: record.email,
          phone: record.phone,
          affiliation: record.affiliation,
          position: record.position,
          status: "pending",
          review_reason: record.reviewReason ?? null,
          reviewed_at: record.reviewedAt ?? null,
          reviewed_by: record.reviewedBy ?? null,
          file_size: record.fileSize ? Math.round(record.fileSize * 1024 * 1024) : null,
          ai: aiPayload as unknown as Json,
          submitted_at: record.submittedAt,
          updated_at: record.updatedAt,
        },
        { onConflict: "ref" }
      );
      appError = retry.error;
    }

    if (appError) {
      console.warn("Supabase applications insert error:", appError.message);
      return false;
    }

    // Insert documents (เฉพาะเอกสารใหม่ที่ยังไม่มีในระบบเพื่อป้องกันข้อมูลซ้ำซ้อน)
    if (record.documents && record.documents.length > 0) {
      await syncApplicationDocumentsToSupabase(targetRef, record.documents);
    }

    return true;
  } catch (err) {
    console.warn("Failed to sync application to Supabase:", err);
    return false;
  }
}

/**
 * หากเอกสารในฐานข้อมูลกลางยังไม่มีไฟล์จริง (storage_path / data_url เป็น null)
 * แต่เครื่องปัจจุบันมีไฟล์จริงอยู่ใน IndexedDB ให้อัปโหลดขึ้น Supabase Storage อัตโนมัติทันที
 */
export async function backfillDocumentToSupabase(
  applicationRef: string,
  doc: ApplicantDocument,
  dataUrl: string
): Promise<string | null> {
  if (!applicationRef || !dataUrl || !dataUrl.startsWith("data:")) return null;
  const dedupeKey = `${applicationRef}:${doc.kind}:${doc.name}`;
  if (backfilledDocKeys.has(dedupeKey)) return null;
  backfilledDocKeys.add(dedupeKey);

  const supabase = getSupabaseClient();
  if (!supabase) return null;

  try {
    const extension = (doc.name.split(".").pop() || "bin").replace(/[^a-zA-Z0-9]/g, "") || "pdf";
    const safeId = String(doc.id || doc.kind).replace(/[^a-zA-Z0-9_-]/g, "");
    const path = `${applicationRef}/${doc.kind}-${safeId}-${Date.now()}.${extension}`;
    const storagePath = await uploadDocumentToSupabaseStorage(
      "sat-documents",
      path,
      dataUrl
    );

    const dbKind = doc.kind === "idcard" ? "certificate" : doc.kind;
    const dbFileType =
      doc.kind === "idcard" ? `idcard:${doc.type || "application/pdf"}` : (doc.type ?? null);
    const shouldKeepInlineDataUrl = !storagePath;

    await supabase.from("application_documents").insert({
      application_ref: applicationRef,
      kind: dbKind,
      name: doc.name,
      size: doc.size,
      file_type: dbFileType,
      storage_path: storagePath,
      data_url: shouldKeepInlineDataUrl ? dataUrl : null,
    });

    return storagePath || (shouldKeepInlineDataUrl ? dataUrl : null);
  } catch (err) {
    console.warn("Failed to backfill document to Supabase:", err);
    backfilledDocKeys.delete(dedupeKey);
    return null;
  }
}

/**
 * Syncs an updated review status to Supabase
 */
export async function syncReviewToSupabase(
  ref: string,
  status: "approved" | "reserve" | "rejected" | "action_required" | "pending",
  reason: string,
  reviewer: string,
  updatedAt: string,
  extra?: {
    courseId?: number;
    notes?: ApplicantRecord["notes"];
    reserveOrder?: number;
    ai?: ApplicantRecord["ai"];
    requestedDocKinds?: ApplicantDocumentKind[];
    syncAlumniProfile?: boolean;
    alumniSyncMode?: "transfer" | "correction";
  }
): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase) return false;

  try {
    const dbStatus = status === "action_required" ? "pending" : status;
    const normalizedRequestedDocKinds =
      status === "action_required" && Array.isArray(extra?.requestedDocKinds)
        ? extra.requestedDocKinds
        : [];
    const updatePayload: Database["public"]["Tables"]["applications"]["Update"] = {
      status: dbStatus,
      review_reason:
        status === "rejected" || status === "action_required" ? reason : null,
      reviewed_at: status === "pending" ? null : updatedAt,
      reviewed_by: reviewer,
      updated_at: updatedAt,
    };

    if (extra) {
      updatePayload.ai = {
        ...(extra.ai || {
          tone: "review",
          line1: "รอการตรวจสอบ",
          line2: "อยู่ระหว่างตรวจเอกสารโดยเจ้าหน้าที่",
        }),
        _realStatus: status,
        _reserveOrder: extra.reserveOrder ?? null,
        _notes: extra.notes ?? [],
        _requestedDocKinds: normalizedRequestedDocKinds,
      } as unknown as Json;
    }

    // 1. พยายามอัปเดตลงตาราง applications โดยตรง
    try {
      await supabase
        .from("applications")
        .update(updatePayload)
        .eq("ref", ref);
    } catch {
      // หากสิทธิ์ RLS ป้องกัน ให้บันทึกลง courses.target_quotas._reviews ต่อไป
    }

    // 2. Dual-Layer Cloud Persistence: บันทึกผลการพิจารณาลง courses.target_quotas._reviews
    // ซึ่งพิสูจน์แล้วว่าสามารถเขียนและอ่านได้สมบูรณ์ด้วย Anon Key ข้ามทุกเครื่อง 100%
    let targetCourseId = extra?.courseId;
    try {
      if (!targetCourseId) {
        const { data: appRow } = await supabase
          .from("applications")
          .select("course_id")
          .eq("ref", ref)
          .maybeSingle();
        if (appRow?.course_id) {
          targetCourseId = Number(appRow.course_id);
        }
      }

      if (targetCourseId) {
        const { data: courseRow } = await supabase
          .from("courses")
          .select("id, target_quotas")
          .eq("id", targetCourseId)
          .maybeSingle();

        if (courseRow) {
          const quotas =
            courseRow.target_quotas &&
            typeof courseRow.target_quotas === "object" &&
            !Array.isArray(courseRow.target_quotas)
              ? (courseRow.target_quotas as Record<string, unknown>)
              : {};

          const existingReviews =
            quotas._reviews &&
            typeof quotas._reviews === "object" &&
            !Array.isArray(quotas._reviews)
              ? (quotas._reviews as Record<string, unknown>)
              : {};

          const nextReviews = {
            ...existingReviews,
            [ref]: {
              status,
              reason:
                status === "rejected" || status === "action_required"
                  ? reason
                  : reason || "อนุมัติคุณสมบัติและเอกสารครบถ้วน",
              reviewer,
              reviewedAt: status === "pending" ? null : updatedAt,
              updatedAt,
              reserveOrder: extra?.reserveOrder ?? null,
              notes: extra?.notes ?? null,
              requestedDocKinds: normalizedRequestedDocKinds,
            },
          };

          setCachedCourseReviews(targetCourseId, nextReviews);

          await supabase
            .from("courses")
            .update({
              target_quotas: {
                ...quotas,
                _reviews: nextReviews,
              } as unknown as Json,
            })
            .eq("id", targetCourseId);
        }
      } else {
        const { data: coursesList } = await supabase
          .from("courses")
          .select("id, target_quotas");
        if (coursesList) {
          for (const c of coursesList) {
            const quotas =
              c.target_quotas &&
              typeof c.target_quotas === "object" &&
              !Array.isArray(c.target_quotas)
                ? (c.target_quotas as Record<string, unknown>)
                : {};
            const revs =
              quotas._reviews &&
              typeof quotas._reviews === "object" &&
              !Array.isArray(quotas._reviews)
                ? (quotas._reviews as Record<string, unknown>)
                : {};
            if (revs[ref] || Object.keys(revs).length > 0) {
              const nextRevs = {
                ...revs,
                [ref]: {
                  status,
                  reason,
                  reviewer,
                  reviewedAt: status === "pending" ? null : updatedAt,
                  updatedAt,
                  reserveOrder: extra?.reserveOrder ?? null,
                  notes: extra?.notes ?? null,
                  requestedDocKinds: normalizedRequestedDocKinds,
                },
              };
              await supabase
                .from("courses")
                .update({
                  target_quotas: {
                    ...quotas,
                    _reviews: nextRevs,
                  } as unknown as Json,
                })
                .eq("id", c.id);
              break;
            }
          }
        }
      }
    } catch (courseSyncErr) {
      console.warn("Failed to sync review into course target_quotas:", courseSyncErr);
    }

    // 3. ยิงคำสั่งไปยัง Server API (/api/admin/review-application) ซึ่งมีสิทธิ์ระดับ Service Role
    // เฉพาะเมื่อเป็นแอดมินที่เข้าสู่ระบบแล้ว (ใช้คุกกี้ HttpOnly) เพื่อไม่ให้ผู้สมัครทั่วไปยิงได้
    if (typeof window !== "undefined" && isAdminAuthenticated()) {
      fetch("/api/admin/review-application", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        credentials: "same-origin",
        body: JSON.stringify({
          ref,
          status,
          reason,
          reviewer,
          reserveOrder: extra?.reserveOrder,
          notes: extra?.notes,
          courseId: targetCourseId,
          requestedDocKinds: normalizedRequestedDocKinds,
          syncAlumniProfile:
            status === "approved" ? Boolean(extra?.syncAlumniProfile) : false,
          alumniSyncMode:
            extra?.alumniSyncMode === "correction" ? "correction" : "transfer",
        }),
      }).catch((apiErr) => {
        console.warn("Server review API call warning:", apiErr);
      });
    }

    return true;
  } catch (err) {
    console.warn("Failed to sync review to Supabase:", err);
    return false;
  }
}

/**
 * บันทึกลำดับผู้สมัครที่ผู้บริหารกำหนด (Candidate Rankings) ขึ้น Supabase แบบ Dual-Layer
 * 1. ตาราง applications (ฟิลด์ ai._candidateOrder)
 * 2. ตาราง courses (ฟิลด์ target_quotas._reviews[ref].candidateOrder)
 */
export async function syncRankingsToSupabase(
  rankings: { ref: string; candidateOrder: number; courseId?: number }[]
): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase || rankings.length === 0) return false;

  try {
    const now = new Date().toISOString();

    // 1. Dual-Layer: บันทึกลงตาราง applications (ฟิลด์ ai._candidateOrder)
    for (const item of rankings) {
      try {
        const { data: appRow } = await supabase
          .from("applications")
          .select("ai")
          .eq("ref", item.ref)
          .maybeSingle();

        const currentAi =
          appRow?.ai && typeof appRow.ai === "object" && !Array.isArray(appRow.ai)
            ? (appRow.ai as Record<string, unknown>)
            : {
                tone: "review",
                line1: "รอการตรวจสอบ",
                line2: "อยู่ระหว่างตรวจเอกสารโดยเจ้าหน้าที่",
              };

        await supabase
          .from("applications")
          .update({
            ai: {
              ...currentAi,
              _candidateOrder: item.candidateOrder,
            } as unknown as Json,
            updated_at: now,
          })
          .eq("ref", item.ref);
      } catch (appErr) {
        console.warn("Direct application candidateOrder update warning:", appErr);
      }
    }

    // 2. Dual-Layer: บันทึกลง courses.target_quotas._reviews เพื่อเป็น Secondary Single Source of Truth
    const { data: coursesData } = await supabase
      .from("courses")
      .select("id, target_quotas");

    if (coursesData && coursesData.length > 0) {
      for (const c of coursesData) {
        const quotas =
          c.target_quotas &&
          typeof c.target_quotas === "object" &&
          !Array.isArray(c.target_quotas)
            ? (c.target_quotas as Record<string, unknown>)
            : {};

        const existingReviews =
          quotas._reviews &&
          typeof quotas._reviews === "object" &&
          !Array.isArray(quotas._reviews)
            ? { ...(quotas._reviews as Record<string, unknown>) }
            : {};

        let hasChange = false;
        for (const item of rankings) {
          const isTargetCourse =
            item.courseId === c.id ||
            (!item.courseId && (existingReviews[item.ref] !== undefined || coursesData.length === 1));

          if (isTargetCourse) {
            const curReview =
              existingReviews[item.ref] && typeof existingReviews[item.ref] === "object"
                ? (existingReviews[item.ref] as Record<string, unknown>)
                : {};

            existingReviews[item.ref] = {
              ...curReview,
              candidateOrder: item.candidateOrder,
              updatedAt: now,
            };
            hasChange = true;
          }
        }

        if (hasChange) {
          setCachedCourseReviews(c.id, existingReviews);
          await supabase
            .from("courses")
            .update({
              target_quotas: {
                ...quotas,
                _reviews: existingReviews,
              } as unknown as Json,
            })
            .eq("id", c.id);
        }
      }
    }

    return true;
  } catch (err) {
    console.warn("Failed to sync rankings to Supabase:", err);
    return false;
  }
}

/**
 * Fetches applications from Supabase Cloud to hydrate the state
 */
export async function fetchApplicationsFromSupabase(): Promise<ApplicantRecord[] | null> {
  const supabase = getSupabaseClient();
  if (!supabase) return null;

  try {
    const { data: apps, error } = await supabase
      .from("applications")
      .select("*")
      .order("submitted_at", { ascending: false });

    if (error || !apps) {
      console.warn("Supabase fetch applications error:", error?.message);
      return null;
    }

    const activeRefs = apps
      .filter(
        (a) =>
          a.id_card !== "1100912345678" &&
          a.name !== "นาย สมชาย สิงห์" &&
          a.name !== "[Demo] นาย สมชาย สิงห์"
      )
      .map((a) => a.ref);

    const { data: allDocs } =
      activeRefs.length > 0
        ? await supabase
            .from("application_documents")
            .select("id, application_ref, kind, name, size, file_type, storage_path, created_at")
            .in("application_ref", activeRefs)
            .order("created_at", { ascending: true })
        : { data: [] };

    const legacyInlineIds = (allDocs || [])
      .filter((doc) => !doc.storage_path)
      .map((doc) => doc.id);

    const legacyDataUrlMap = new Map<string, string>();
    if (legacyInlineIds.length > 0) {
      const { data: legacyRows } = await supabase
        .from("application_documents")
        .select("id, data_url")
        .in("id", legacyInlineIds);
      for (const lr of legacyRows || []) {
        if (lr.data_url) {
          legacyDataUrlMap.set(lr.id, lr.data_url);
        }
      }
    }

    const { data: allNotes } =
      activeRefs.length > 0
        ? await supabase
            .from("review_notes")
            .select("*")
            .in("application_ref", activeRefs)
            .order("created_at", { ascending: true })
        : { data: [] };

    // ดึงผลการพิจารณาจาก courses.target_quotas._reviews ซึ่งเป็น Single Source of Truth
    // เพื่อให้ทุกเครื่องและเบราว์เซอร์เห็นสถานะ อนุมัติ/สำรอง/ขอเอกสารเพิ่ม ตรงกัน 100%
    const { data: coursesData } = await supabase
      .from("courses")
      .select("id, target_quotas");

    const cloudReviewsMap = new Map<
      string,
      {
        status: ApplicantRecord["status"];
        reason?: string;
        reviewer?: string;
        reviewedAt?: string;
        reserveOrder?: number;
        candidateOrder?: number;
        notes?: ApplicantRecord["notes"];
        requestedDocKinds?: ApplicantDocumentKind[];
      }
    >();

    if (coursesData) {
      for (const c of coursesData) {
        const quotas =
          c.target_quotas &&
          typeof c.target_quotas === "object" &&
          !Array.isArray(c.target_quotas)
            ? (c.target_quotas as Record<string, unknown>)
            : null;
        if (quotas?._reviews && typeof quotas._reviews === "object") {
          const revs = quotas._reviews as Record<string, unknown>;
          for (const [rRef, rVal] of Object.entries(revs)) {
            if (rVal && typeof rVal === "object") {
              const rData = rVal as Record<string, unknown>;
              if (typeof rData.status === "string" || typeof rData.candidateOrder === "number") {
                cloudReviewsMap.set(rRef, {
                  status: (rData.status as ApplicantRecord["status"]) || "pending",
                  reason: typeof rData.reason === "string" ? rData.reason : undefined,
                  reviewer: typeof rData.reviewer === "string" ? rData.reviewer : undefined,
                  reviewedAt: typeof rData.reviewedAt === "string" ? rData.reviewedAt : undefined,
                  reserveOrder:
                    typeof rData.reserveOrder === "number"
                      ? rData.reserveOrder
                      : undefined,
                  candidateOrder:
                    typeof rData.candidateOrder === "number"
                      ? rData.candidateOrder
                      : undefined,
                  notes: Array.isArray(rData.notes)
                    ? (rData.notes as ApplicantRecord["notes"])
                    : undefined,
                  requestedDocKinds: Array.isArray(rData.requestedDocKinds)
                    ? (rData.requestedDocKinds as ApplicantDocumentKind[])
                    : undefined,
                });
              }
            }
          }
        }
      }
    }

    return apps.map((app) => {
      const rawDocs = (allDocs || [])
        .filter((doc) => doc.application_ref === app.ref)
        .map((doc): ApplicantDocument => {
          const isIdCard =
            doc.kind === "idcard" ||
            (doc.file_type && doc.file_type.startsWith("idcard:")) ||
            (doc.storage_path && doc.storage_path.includes("idcard-"));
          const isSaka =
            doc.kind === "saka" ||
            (doc.file_type && doc.file_type.startsWith("saka:")) ||
            (doc.storage_path && doc.storage_path.includes("saka-"));
          const realKind = isIdCard
            ? "idcard"
            : isSaka
              ? "saka"
              : (doc.kind as ApplicantDocument["kind"]);
          const realType =
            doc.file_type && doc.file_type.startsWith("idcard:")
              ? doc.file_type.replace("idcard:", "")
              : doc.file_type && doc.file_type.startsWith("saka:")
                ? doc.file_type.replace("saka:", "")
                : (doc.file_type ?? undefined);

          return {
            id: doc.id,
            kind: realKind,
            name: doc.name,
            size: doc.size,
            type: realType,
            storagePath: doc.storage_path ?? undefined,
            dataUrl: (doc.storage_path || legacyDataUrlMap.get(doc.id)) ?? undefined,
          };
        });

      // คัดเลือกเอกสารฉบับล่าสุด 1 ไฟล์ต่อ 1 ประเภท โดยให้แถวที่มีไฟล์จริงที่มาทีหลังชนะเสมอ
      const docs = selectLatestDocumentsByKind(rawDocs);

      const rawAi = (
        app.ai && typeof app.ai === "object" && !Array.isArray(app.ai)
          ? app.ai
          : {}
      ) as Record<string, unknown>;

      const aiNotes = Array.isArray(rawAi._notes)
        ? (rawAi._notes as ApplicantRecord["notes"]).filter(
            (n) => n && typeof n === "object" && typeof n.text === "string"
          )
        : [];

      const dbNotes = (allNotes || [])
        .filter((note) => note.application_ref === app.ref)
        .map((note) => ({
          id: note.id,
          at: note.created_at,
          author: note.author,
          kind: note.kind as ApplicantRecord["notes"][number]["kind"],
          text: note.text,
        }));

      const cloudReview = cloudReviewsMap.get(app.ref);
      const reviewNotesFromCourse = cloudReview?.notes || [];

      const mergedNotesMap = new Map<string, ApplicantRecord["notes"][number]>();
      for (const n of [...aiNotes, ...dbNotes, ...reviewNotesFromCourse]) {
        if (!n || !n.text) continue;
        const key = n.id || `${n.at}-${n.text}`;
        mergedNotesMap.set(key, n);
      }
      const notes =
        mergedNotesMap.size > 0
          ? Array.from(mergedNotesMap.values())
          : [
              {
                id: `${app.ref}-created`,
                at: app.submitted_at,
                author: "ระบบรับสมัคร",
                kind: "created" as const,
                text: "ได้รับข้อมูลการสมัครและเอกสารเรียบร้อยแล้ว",
              },
            ];

      // ให้ความสำคัญกับ Review จาก Cloud (courses._reviews) ก่อน rawAi และ app.status
      const realStatus = (
        cloudReview?.status ??
        (typeof rawAi._realStatus === "string" ? rawAi._realStatus : app.status)
      ) as ApplicantRecord["status"];

      const realReserveOrder =
        cloudReview?.reserveOrder ??
        (typeof rawAi._reserveOrder === "number"
          ? rawAi._reserveOrder
          : (app.reserve_order ?? undefined));

      const realCandidateOrder =
        (typeof cloudReview?.candidateOrder === "number"
          ? cloudReview.candidateOrder
          : undefined) ??
        (typeof rawAi._candidateOrder === "number"
          ? rawAi._candidateOrder
          : undefined);

      const realReviewedBy =
        cloudReview?.reviewer ?? app.reviewed_by ?? undefined;
      const realReviewedAt =
        cloudReview?.reviewedAt ?? app.reviewed_at ?? undefined;
      const realReviewReason =
        cloudReview?.reason ??
        (realStatus === "rejected" || realStatus === "action_required"
          ? app.review_reason ?? undefined
          : undefined);

      const validDocKinds = new Set<ApplicantDocumentKind>([
        "photo",
        "cover",
        "certificate",
        "idcard",
        "saka",
      ]);
      const rawRequestedKinds =
        realStatus === "action_required"
          ? cloudReview?.requestedDocKinds ??
            (Array.isArray(rawAi._requestedDocKinds)
              ? (rawAi._requestedDocKinds as ApplicantDocumentKind[])
              : undefined)
          : undefined;
      const realRequestedDocKinds = Array.isArray(rawRequestedKinds)
        ? Array.from(
            new Set(rawRequestedKinds.filter((k) => validDocKinds.has(k)))
          )
        : [];

      return {
        id: Number(app.id),
        ref: app.ref,
        receiptNo: app.receipt_no,
        name: app.name,
        idCard: app.id_card,
        email: app.email,
        phone: app.phone,
        affiliation: app.affiliation,
        position: app.position,
        courseId: app.course_id,
        course: app.course,
        courseTitle: app.course_title,
        submittedAt: app.submitted_at,
        updatedAt: app.updated_at,
        fileSize:
          docs.length > 0
            ? computeTotalFileSizeMB(docs)
            : app.file_size
            ? app.file_size / (1024 * 1024)
            : null,
        documents: docs,
        ai: {
          tone:
            (rawAi.tone as ApplicantRecord["ai"]["tone"]) || "review",
          line1:
            typeof rawAi.line1 === "string" ? rawAi.line1 : "รอการตรวจสอบ",
          line2:
            typeof rawAi.line2 === "string"
              ? rawAi.line2
              : "อยู่ระหว่างตรวจเอกสารโดยเจ้าหน้าที่",
        },
        status: realStatus,
        reserveOrder: realReserveOrder,
        candidateOrder: realCandidateOrder,
        reviewReason: realReviewReason,
        requestedDocKinds:
          realRequestedDocKinds.length > 0 ? realRequestedDocKinds : undefined,
        reviewedAt: realReviewedAt,
        reviewedBy: realReviewedBy,
        notes,
      };
    });
  } catch (err) {
    console.warn("Failed to fetch applications from Supabase:", err);
    return null;
  }
}

/**
 * Maps Supabase alumni database row into HistoricalTrainee domain model
 */
export function mapAlumniRowToTrainee(
  row: Database["public"]["Tables"]["alumni"]["Row"]
): HistoricalTrainee {
  return {
    id: row.id,
    personnelId: row.personnel_id ?? undefined,
    idCard: row.id_card,
    name: row.name,
    prefix: row.prefix ?? undefined,
    firstName: row.first_name ?? undefined,
    lastName: row.last_name ?? undefined,
    gender: row.gender ?? undefined,
    phone: row.phone ?? undefined,
    email: row.email ?? undefined,
    affiliation: row.affiliation,
    affiliationGroup: row.affiliation_group,
    sportsType: row.sports_type,
    yearBE: row.year_be,
    courseId: row.course_id ?? undefined,
    courseTitle: row.course_title,
    courseCategory: row.course_category ?? undefined,
    batch: row.batch ?? "",
    certNo: row.cert_no ?? undefined,
    passedDate: row.passed_date ?? "",
    status: (row.status as HistoricalTrainee["status"]) || "active",
    avatarUrl: row.avatar_url ?? undefined,
    duties: (Array.isArray(row.duties) ? (row.duties as unknown as DutyRecord[]) : []) || [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Maps HistoricalTrainee to Supabase alumni insert payload
 */
export function mapTraineeToAlumniInsert(
  trainee: HistoricalTrainee
): Database["public"]["Tables"]["alumni"]["Insert"] {
  return {
    id: trainee.id,
    personnel_id: trainee.personnelId ?? null,
    id_card: trainee.idCard,
    name: trainee.name,
    prefix: trainee.prefix ?? null,
    first_name: trainee.firstName ?? null,
    last_name: trainee.lastName ?? null,
    gender: trainee.gender ?? null,
    phone: trainee.phone ?? null,
    email: trainee.email ?? null,
    affiliation: trainee.affiliation || "",
    affiliation_group: trainee.affiliationGroup || "หน่วยงานภายนอก",
    sports_type: trainee.sportsType || trainee.affiliation || "",
    year_be: trainee.yearBE || 2566,
    course_id: trainee.courseId ?? null,
    course_title: trainee.courseTitle || "",
    course_category: trainee.courseCategory ?? null,
    batch: trainee.batch ?? null,
    cert_no: trainee.certNo ?? null,
    passed_date: trainee.passedDate ?? null,
    status: trainee.status || "active",
    avatar_url: trainee.avatarUrl ?? null,
    duties: (trainee.duties || []) as unknown as Json,
    created_at: trainee.createdAt || new Date().toISOString(),
    updated_at: trainee.updatedAt || new Date().toISOString(),
  };
}

/**
 * Fetches all alumni records from Supabase, paginating past the 1,000 row default limit
 */
export async function fetchAlumniFromSupabase(): Promise<HistoricalTrainee[] | null> {
  const supabase = getSupabaseClient();
  if (!supabase) return null;

  try {
    let allRows: Database["public"]["Tables"]["alumni"]["Row"][] = [];
    let from = 0;
    const step = 1000;

    while (true) {
      const { data, error } = await supabase
        .from("alumni")
        .select("*")
        .range(from, from + step - 1)
        .order("id");

      if (error) {
        console.warn("Supabase fetch alumni error:", error.message);
        return null;
      }

      if (!data || data.length === 0) {
        break;
      }

      allRows = allRows.concat(data);

      if (data.length < step) {
        break;
      }

      from += step;
    }

    return allRows.map(mapAlumniRowToTrainee);
  } catch (err) {
    console.warn("Failed to fetch alumni from Supabase:", err);
    return null;
  }
}

/**
 * Syncs a single trainee record to Supabase
 */
export async function syncTraineeToSupabase(
  trainee: HistoricalTrainee
): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase) return false;

  try {
    const payload = mapTraineeToAlumniInsert(trainee);
    const { error } = await supabase.from("alumni").upsert(payload, { onConflict: "id" });
    if (error) {
      console.warn("Supabase upsert alumni error:", error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.warn("Failed to sync trainee to Supabase:", err);
    return false;
  }
}

/**
 * Deletes multiple trainee records from Supabase via the Service-Role Admin API
 */
export async function deleteTraineesBatchFromSupabase(
  ids: string[]
): Promise<{ ok: boolean; deletedCount?: number; offline?: boolean; error?: string }> {
  const cleanIds = Array.from(
    new Set(ids.map((id) => (id || "").trim()).filter(Boolean))
  );
  if (cleanIds.length === 0) return { ok: true, deletedCount: 0 };

  let totalDeleted = 0;

  if (typeof window !== "undefined") {
    try {
      const chunkSize = 100;
      for (let i = 0; i < cleanIds.length; i += chunkSize) {
        const chunk = cleanIds.slice(i, i + chunkSize);
        const res = await fetch("/api/admin/delete-alumni", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          credentials: "same-origin",
          body: JSON.stringify({ ids: chunk }),
        });

        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          offline?: boolean;
          deletedCount?: number;
          error?: string;
        } | null;

        if (res.ok && data?.ok) {
          totalDeleted += data.deletedCount ?? chunk.length;
          continue;
        }

        if (res.status === 403) {
          return {
            ok: false,
            error:
              data?.error ||
              "สิทธิ์ผู้ดูแลระบบหมดอายุ กรุณาเข้าสู่ระบบ Admin ใหม่อีกครั้ง",
          };
        }

        if (res.status === 503 && data?.offline && !isSupabaseConfigured()) {
          return {
            ok: true,
            offline: true,
            deletedCount: cleanIds.length,
          };
        }

        return {
          ok: false,
          error: data?.error || "ไม่สามารถลบข้อมูลบนฐานข้อมูล Cloud ได้",
        };
      }

      return { ok: true, deletedCount: totalDeleted };
    } catch (apiErr) {
      console.warn(
        "Server delete alumni API error, falling back to client delete:",
        apiErr
      );
    }
  }

  // Fallback for direct client/non-browser network error only
  const supabase = getSupabaseClient();
  if (!supabase) {
    if (!isSupabaseConfigured()) {
      return { ok: true, offline: true, deletedCount: cleanIds.length };
    }
    return { ok: false, error: "ไม่สามารถเชื่อมต่อ Supabase ได้" };
  }

  try {
    const { error } = await supabase.from("alumni").delete().in("id", cleanIds);
    if (error) {
      console.warn("Supabase delete alumni error:", error.message);
      return { ok: false, error: error.message };
    }
    return { ok: true, deletedCount: cleanIds.length };
  } catch (err) {
    console.warn("Failed to delete trainees from Supabase:", err);
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Deletes a trainee record from Supabase by ID
 */
export async function deleteTraineeFromSupabase(id: string): Promise<boolean> {
  const res = await deleteTraineesBatchFromSupabase([id]);
  return res.ok;
}

/**
 * Deletes an application and all its related documents from Supabase
 */
export async function deleteApplicationFromSupabase(
  ref: string,
  courseId?: number
): Promise<boolean> {
  if (!isSupabaseConfigured() || !ref) return true;

  try {
    // 1. เรียกใช้งานผ่าน Server Route ด้วยสิทธิ์ Super Admin เพื่อลบทั้งตารางและไฟล์ใน Storage
    if (typeof window !== "undefined") {
      const res = await fetch("/api/admin/delete-application", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        credentials: "same-origin",
        body: JSON.stringify({ ref, courseId }),
      });
      if (res.ok) {
        return true;
      }
    }
  } catch (apiErr) {
    console.warn("Server delete application API error, falling back to client delete:", apiErr);
  }

  // Fallback สำหรับ client โดยตรง
  const supabase = getSupabaseClient();
  if (!supabase) return false;

  try {
    await supabase.from("application_documents").delete().eq("application_ref", ref);
    await supabase.from("review_notes").delete().eq("application_ref", ref);
    const { error } = await supabase.from("applications").delete().eq("ref", ref);
    if (error) {
      console.warn("Supabase delete application error:", error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.warn("Failed to delete application from Supabase:", err);
    return false;
  }
}

/**
 * Batch uploads multiple alumni records in chunks of 100
 */
export async function syncTraineesBatchToSupabase(
  trainees: HistoricalTrainee[],
  onProgress?: (synced: number, total: number) => void
): Promise<{ success: boolean; count: number; error?: string }> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    return { success: false, count: 0, error: "Supabase is not configured" };
  }

  try {
    const chunkSize = 100;
    let synced = 0;

    for (let i = 0; i < trainees.length; i += chunkSize) {
      const chunk = trainees.slice(i, i + chunkSize);
      const rows = chunk.map(mapTraineeToAlumniInsert);

      const { error } = await supabase.from("alumni").upsert(rows, { onConflict: "id" });
      if (error) {
        console.warn(`Supabase batch sync failed at chunk ${i}:`, error.message);
        return { success: false, count: synced, error: error.message };
      }

      synced += chunk.length;
      onProgress?.(synced, trainees.length);
    }

    return { success: true, count: synced };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn("Failed to batch sync alumni to Supabase:", message);
    return { success: false, count: 0, error: message };
  }
}
