import { NextResponse } from "next/server";
import { isValidAffiliationGroup } from "@/lib/affiliation-helpers";
import { isAdminRequestAuthorized } from "@/lib/server-auth";
import { sendClaimDecisionEmail } from "@/lib/server-claim-email";
import {
  readServerClaims,
  writeServerClaims,
  type ServerProfileClaim,
} from "@/lib/server-claims";
import {
  recordServerAffiliationTransfer,
  syncServerAffiliationCorrection,
} from "@/lib/server-affiliation-history";
import { getSupabaseAdminClient } from "@/lib/supabase/service";
import { isValidThaiIdCard } from "@/lib/validation";

const MAX_EVIDENCE_DATA_URL_LENGTH = 1_250_000;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_VERIFY_FAILURES = 5;
const LOCKOUT_WINDOW_MS = 10 * 60 * 1000;
const verifyFailures = new Map<string, { count: number; resetAt: number }>();

function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  return realIp || "local";
}

function pruneExpiredFailures(now: number) {
  if (verifyFailures.size <= 500) return;
  for (const [k, entry] of verifyFailures.entries()) {
    if (now >= entry.resetAt) {
      verifyFailures.delete(k);
    }
  }
}

function recordVerifyFailure(rateKey: string, now: number) {
  const existing = verifyFailures.get(rateKey);
  if (!existing || now >= existing.resetAt) {
    verifyFailures.set(rateKey, { count: 1, resetAt: now + LOCKOUT_WINDOW_MS });
  } else {
    verifyFailures.set(rateKey, {
      count: existing.count + 1,
      resetAt: existing.resetAt,
    });
  }
}

function formatThaiIdForQuery(cleanId: string): string {
  return cleanId.replace(
    /(\d{1})(\d{4})(\d{5})(\d{2})(\d{1})/,
    "$1-$2-$3-$4-$5"
  );
}

function isAllowedEvidenceDataUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  return (
    /^data:image\/(jpeg|jpg|png|webp);base64,/i.test(trimmed) ||
    /^data:application\/pdf;base64,/i.test(trimmed)
  );
}

function generateCollisionSafeClaimId(claims: ServerProfileClaim[]): string {
  const yearBE = new Date().getFullYear() + 543;
  const maxSeq = claims.reduce((max, item) => {
    const match = typeof item.id === "string" ? item.id.match(/(\d+)$/) : null;
    const seq = match ? Number(match[1]) : 0;
    return Number.isFinite(seq) && seq > max ? seq : max;
  }, 0);
  return `CLM-${yearBE}-${String(maxSeq + 1).padStart(4, "0")}`;
}

export async function GET(request: Request) {
  const isAdmin = await isAdminRequestAuthorized(request);
  if (!isAdmin) {
    return NextResponse.json(
      { ok: false, error: "ไม่ได้รับอนุญาต (ต้องเป็นผู้ดูแลระบบ)" },
      { status: 403 }
    );
  }

  const claims = await readServerClaims();
  return NextResponse.json({ ok: true, claims });
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as Partial<ServerProfileClaim>;
    const cleanId = String(body.idCard || "").replace(/\D/g, "");
    const cleanPhone = String(body.phone || "").replace(/\D/g, "");
    const cleanEmail = String(body.email || "").trim();
    const traineeName = String(body.traineeName || "").trim();

    if (!traineeName) {
      return NextResponse.json(
        { ok: false, error: "ไม่พบข้อมูลชื่อบุคลากรเจ้าของประวัติ" },
        { status: 400 }
      );
    }

    if (cleanId.length !== 13 || !isValidThaiIdCard(cleanId)) {
      return NextResponse.json(
        {
          ok: false,
          error: "เลขประจำตัวประชาชนไม่ถูกต้องตามหลักการทะเบียนราษฎร์ (โปรดตรวจสอบอีกครั้ง)",
        },
        { status: 400 }
      );
    }

    if (cleanPhone.length < 9 || cleanPhone.length > 10) {
      return NextResponse.json(
        { ok: false, error: "กรุณาระบุหมายเลขโทรศัพท์ 9-10 หลักให้ถูกต้อง" },
        { status: 400 }
      );
    }

    const requestType: "identity_claim" | "affiliation_change" =
      body.requestType === "affiliation_change"
        ? "affiliation_change"
        : "identity_claim";
    const isAffiliationChange = requestType === "affiliation_change";
    const traineeId = String(body.traineeId || "").trim();
    const traineePersonnelId = String(body.traineePersonnelId || "").trim();
    const currentAffiliation = String(body.currentAffiliation || "").trim();
    const currentAffiliationGroup = isValidAffiliationGroup(
      body.currentAffiliationGroup
    )
      ? body.currentAffiliationGroup.trim()
      : undefined;
    const newAffiliation =
      typeof body.newAffiliation === "string" ? body.newAffiliation.trim() : "";
    const newAffiliationGroup = isValidAffiliationGroup(body.newAffiliationGroup)
      ? body.newAffiliationGroup.trim()
      : undefined;

    if (!EMAIL_REGEX.test(cleanEmail)) {
      return NextResponse.json(
        {
          ok: false,
          error: isAffiliationChange
            ? "กรุณาระบุอีเมลที่ถูกต้อง เพื่อรับการแจ้งผลการพิจารณาคำขอแก้ไขสังกัด"
            : "กรุณาระบุอีเมลที่ถูกต้อง เพื่อรับการแจ้งผลและยืนยันการลบเอกสาร PDPA",
        },
        { status: 400 }
      );
    }

    let rawPhoto: string | undefined;
    let rawPhotoName: string | undefined;
    let phoneMatchesRecord: boolean | undefined;

    if (isAffiliationChange) {
      if (!newAffiliationGroup) {
        return NextResponse.json(
          { ok: false, error: "กรุณาเลือกกลุ่มหน่วยงานใหม่ (5 กลุ่มหลัก)" },
          { status: 400 }
        );
      }

      if (!newAffiliation || newAffiliation.length > 200) {
        return NextResponse.json(
          {
            ok: false,
            error: "กรุณาระบุชื่อสมาคม / สังกัด / หน่วยงานใหม่ให้ครบถ้วน (ไม่เกิน 200 ตัวอักษร)",
          },
          { status: 400 }
        );
      }

      if (
        newAffiliation === currentAffiliation &&
        newAffiliationGroup === (currentAffiliationGroup || "")
      ) {
        return NextResponse.json(
          {
            ok: false,
            error: "สังกัดและกลุ่มหน่วยงานใหม่เหมือนกับข้อมูลเดิมในระบบ",
          },
          { status: 400 }
        );
      }

      const now = Date.now();
      pruneExpiredFailures(now);
      const rateKey = `${getClientIp(request)}:${traineePersonnelId || traineeId || cleanId}`;
      const existingFailure = verifyFailures.get(rateKey);
      if (existingFailure && now >= existingFailure.resetAt) {
        verifyFailures.delete(rateKey);
      } else if (
        existingFailure &&
        existingFailure.count >= MAX_VERIFY_FAILURES &&
        now < existingFailure.resetAt
      ) {
        const retryAfterSec = Math.max(
          1,
          Math.ceil((existingFailure.resetAt - now) / 1000)
        );
        const waitMin = Math.max(1, Math.ceil(retryAfterSec / 60));
        return NextResponse.json(
          {
            ok: false,
            retryAfterSec,
            error: `ยืนยันตัวตนผิดพลาดเกินกำหนด กรุณารอ ${waitMin} นาทีแล้วลองใหม่อีกครั้ง`,
          },
          { status: 429 }
        );
      }

      const supabase = getSupabaseAdminClient();
      if (supabase && (traineePersonnelId || traineeId)) {
        const query = supabase
          .from("alumni")
          .select("id, personnel_id, id_card, phone");
        const { data: rows, error: lookupErr } = traineePersonnelId
          ? await query.eq("personnel_id", traineePersonnelId)
          : await query.eq("id", traineeId);

        if (lookupErr) {
          console.warn(
            "POST /api/claims alumni ownership lookup warning:",
            lookupErr.message
          );
        } else if (Array.isArray(rows) && rows.length > 0) {
          const verifiedRows = rows.filter(
            (r) => String(r.id_card || "").replace(/\D/g, "").length === 13
          );
          if (verifiedRows.length > 0) {
            const matchedIdRow = verifiedRows.find(
              (r) => String(r.id_card || "").replace(/\D/g, "") === cleanId
            );
            if (!matchedIdRow) {
              recordVerifyFailure(rateKey, now);
              return NextResponse.json(
                {
                  ok: false,
                  error:
                    "เลขประจำตัวประชาชนไม่ตรงกับข้อมูลเจ้าของประวัติที่ยืนยันตัวตนไว้ในระบบ กรุณาตรวจสอบอีกครั้ง",
                },
                { status: 403 }
              );
            }
            verifyFailures.delete(rateKey);

            const phones = verifiedRows
              .map((r) => String(r.phone || "").replace(/\D/g, ""))
              .filter((p) => p.length >= 9 && p.length <= 10);
            if (phones.length > 0) {
              phoneMatchesRecord = phones.includes(cleanPhone);
            }
          }
        }
      }

      if (
        typeof body.idCardPhotoUrl === "string" &&
        body.idCardPhotoUrl.trim()
      ) {
        if (!isAllowedEvidenceDataUrl(body.idCardPhotoUrl)) {
          return NextResponse.json(
            {
              ok: false,
              error:
                "รองรับเฉพาะไฟล์รูปภาพ (JPG, PNG, WEBP) หรือไฟล์ PDF เท่านั้น",
            },
            { status: 400 }
          );
        }
        if (body.idCardPhotoUrl.length > MAX_EVIDENCE_DATA_URL_LENGTH) {
          return NextResponse.json(
            {
              ok: false,
              error:
                "ขนาดไฟล์เอกสารแนบใหญ่เกินกำหนด กรุณาใช้รูปภาพขนาดเล็กลงแล้วลองใหม่",
            },
            { status: 413 }
          );
        }
        rawPhoto = body.idCardPhotoUrl;
        rawPhotoName =
          typeof body.idCardPhotoName === "string" &&
          body.idCardPhotoName.trim()
            ? body.idCardPhotoName.trim().slice(0, 140)
            : undefined;
      }
    } else {
      if (!isAllowedEvidenceDataUrl(body.idCardPhotoUrl)) {
        return NextResponse.json(
          {
            ok: false,
            error:
              "กรุณาแนบรูปถ่ายบัตรประจำตัวประชาชนหรือเอกสารยืนยันตัวตน (JPG, PNG หรือ PDF)",
          },
          { status: 400 }
        );
      }

      if (body.idCardPhotoUrl.length > MAX_EVIDENCE_DATA_URL_LENGTH) {
        return NextResponse.json(
          {
            ok: false,
            error:
              "ขนาดไฟล์เอกสารแนบใหญ่เกินกำหนด กรุณาใช้รูปภาพขนาดเล็กลงแล้วลองใหม่",
          },
          { status: 413 }
        );
      }

      rawPhoto = body.idCardPhotoUrl;
      rawPhotoName =
        typeof body.idCardPhotoName === "string" && body.idCardPhotoName.trim()
          ? body.idCardPhotoName.trim().slice(0, 140)
          : undefined;
    }

    const claims = await readServerClaims();

    const existingPending = claims.find(
      (c) =>
        c.status === "pending" &&
        ((traineePersonnelId && c.traineePersonnelId === traineePersonnelId) ||
          c.idCard.replace(/\D/g, "") === cleanId)
    );

    if (existingPending) {
      const pendingTypeLabel =
        existingPending.requestType === "affiliation_change"
          ? "คำขอแก้ไขสังกัด"
          : "คำขอยืนยันตัวตน";
      return NextResponse.json(
        {
          ok: false,
          error: `มี${pendingTypeLabel}สำหรับบุคคลนี้อยู่ในคิวรอการตรวจสอบแล้ว (รหัสอ้างอิง: ${existingPending.id})`,
        },
        { status: 409 }
      );
    }

    const newClaim: ServerProfileClaim = {
      id: generateCollisionSafeClaimId(claims),
      ...(isAffiliationChange ? { requestType: "affiliation_change" as const } : {}),
      traineeId,
      traineePersonnelId,
      traineeName,
      currentAffiliation,
      ...(currentAffiliationGroup ? { currentAffiliationGroup } : {}),
      currentCourseTitle: String(body.currentCourseTitle || "").trim(),
      latestYearBE:
        typeof body.latestYearBE === "number" ? body.latestYearBE : undefined,
      totalCoursesCount:
        typeof body.totalCoursesCount === "number"
          ? body.totalCoursesCount
          : undefined,
      claimantName: String(body.claimantName || traineeName).trim(),
      idCard: cleanId,
      phone: String(body.phone || "").trim(),
      email: cleanEmail,
      newAffiliation: newAffiliation || undefined,
      ...(newAffiliationGroup ? { newAffiliationGroup } : {}),
      ...(phoneMatchesRecord !== undefined ? { phoneMatchesRecord } : {}),
      note:
        typeof body.note === "string" && body.note.trim()
          ? body.note.trim()
          : undefined,
      ...(rawPhoto ? { idCardPhotoUrl: rawPhoto } : {}),
      ...(rawPhotoName ? { idCardPhotoName: rawPhotoName } : {}),
      status: "pending",
      submittedAt: new Date().toISOString(),
    };

    const nextClaims = [newClaim, ...claims];
    const saved = await writeServerClaims(nextClaims);
    if (!saved) {
      return NextResponse.json(
        { ok: false, error: "ไม่สามารถบันทึกคำขอลงฐานข้อมูลได้ กรุณาลองใหม่อีกครั้ง" },
        { status: 500 }
      );
    }

    // คืนเฉพาะฟิลด์อ้างอิงที่จำเป็น ไม่เปิดเผยคำร้องหรือข้อมูล PDPA ของบุคคลอื่น
    return NextResponse.json(
      {
        ok: true,
        claim: {
          id: newClaim.id,
          status: newClaim.status,
          submittedAt: newClaim.submittedAt,
          traineeName: newClaim.traineeName,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("Error in POST /api/claims:", err);
    return NextResponse.json(
      { ok: false, error: "เกิดข้อผิดพลาดในการส่งคำขอยืนยันตัวตน" },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  const isAdmin = await isAdminRequestAuthorized(request);
  if (!isAdmin) {
    return NextResponse.json(
      { ok: false, error: "ไม่ได้รับอนุญาต (ต้องเป็นผู้ดูแลระบบ)" },
      { status: 403 }
    );
  }

  try {
    const body = (await request.json().catch(() => ({}))) as {
      claimId?: string;
      action?: "approve" | "reject";
      reason?: string;
      adminName?: string;
    };

    const claimId = String(body.claimId || "").trim();
    const action = body.action;
    const adminName = String(body.adminName || "เจ้าหน้าที่ กกท.").trim();
    const affiliationMode: "transfer" | "correction" =
      (body as { affiliationMode?: unknown }).affiliationMode === "correction"
        ? "correction"
        : "transfer";

    if (!claimId || (action !== "approve" && action !== "reject")) {
      return NextResponse.json(
        { ok: false, error: "ข้อมูลคำขอไม่ครบถ้วน (ต้องระบุ claimId และ action)" },
        { status: 400 }
      );
    }

    const claims = await readServerClaims();
    const target = claims.find((c) => c.id === claimId);
    if (!target) {
      return NextResponse.json(
        { ok: false, error: "ไม่พบข้อมูลคำขอยืนยันตัวตน" },
        { status: 404 }
      );
    }

    const hadEvidencePhoto = Boolean(
      target.idCardPhotoUrl || target.idCardPhotoName
    );
    const now = new Date().toISOString();
    let updatedClaim: ServerProfileClaim = target;
    const nextClaims: ServerProfileClaim[] = claims.map((c) => {
      if (c.id === claimId) {
        const cleaned: ServerProfileClaim = {
          ...c,
          status: action === "approve" ? "approved" : "rejected",
          rejectionReason:
            action === "reject"
              ? String(body.reason || "เอกสารหรือหลักฐานไม่เพียงพอ").trim()
              : undefined,
          reviewedAt: now,
          reviewedBy: adminName,
          photoPurgedAt: c.photoPurgedAt || now,
        };
        delete cleaned.idCardPhotoUrl;
        delete cleaned.idCardPhotoName;
        updatedClaim = cleaned;
        return cleaned;
      }

      // ลบภาพหลักฐานที่อาจหลงเหลือในคำร้องเดิมที่พิจารณาเสร็จไปแล้วตามนโยบาย PDPA
      if (c.status !== "pending" && (c.idCardPhotoUrl || c.idCardPhotoName)) {
        const cleanedLegacy: ServerProfileClaim = {
          ...c,
          photoPurgedAt: c.photoPurgedAt || now,
        };
        delete cleanedLegacy.idCardPhotoUrl;
        delete cleanedLegacy.idCardPhotoName;
        return cleanedLegacy;
      }
      return c;
    });

    const saved = await writeServerClaims(nextClaims);
    if (!saved) {
      return NextResponse.json(
        { ok: false, error: "ไม่สามารถบันทึกผลการพิจารณาลงระบบได้" },
        { status: 500 }
      );
    }

    // อัปเดตตาราง alumni ใน Supabase โดยตรงฝั่ง Server เพื่อไม่ให้พลาดแม้แอดมินเปิด /admin/claims โดยไม่ได้โหลดหน้า /alumni
    let serverUpdatedAlumniCount = 0;
    let affiliationHistoryUpdated = false;
    if (action === "approve") {
      const supabase = getSupabaseAdminClient();
      if (supabase) {
        try {
          const cleanId = String(updatedClaim.idCard || "").replace(/\D/g, "");
          const formattedId =
            cleanId.length === 13 ? formatThaiIdForQuery(cleanId) : "";
          const matchedRowsMap = new Map<
            string,
            {
              id: string;
              personnel_id: string | null;
              affiliation: string;
              affiliation_group: string;
              year_be: number;
            }
          >();

          const collectRows = (
            rows: Array<{
              id: string;
              personnel_id: string | null;
              affiliation: string;
              affiliation_group: string;
              year_be: number;
            }> | null
          ) => {
            for (const row of rows || []) {
              if (row.id) matchedRowsMap.set(row.id, row);
            }
          };

          if (updatedClaim.traineePersonnelId) {
            const { data: byPid } = await supabase
              .from("alumni")
              .select("id, personnel_id, affiliation, affiliation_group, year_be")
              .eq("personnel_id", updatedClaim.traineePersonnelId);
            collectRows(byPid);
          }

          if (cleanId.length === 13) {
            const { data: byIdCard } = await supabase
              .from("alumni")
              .select("id, personnel_id, affiliation, affiliation_group, year_be")
              .in("id_card", [cleanId, formattedId]);
            collectRows(byIdCard);
          }

          if (matchedRowsMap.size === 0 && updatedClaim.traineeId) {
            const { data: byId } = await supabase
              .from("alumni")
              .select("id, personnel_id, affiliation, affiliation_group, year_be")
              .eq("id", updatedClaim.traineeId);
            collectRows(byId);
          }

          const matchedRows = Array.from(matchedRowsMap.values()).sort(
            (a, b) => b.year_be - a.year_be
          );
          const matchedIds = matchedRows.map((r) => r.id);
          const latestRow = matchedRows[0];
          const personnelKey =
            updatedClaim.traineePersonnelId ||
            latestRow?.personnel_id ||
            matchedIds[0] ||
            "";

          if (matchedIds.length > 0) {
            const isAffiliationChange =
              updatedClaim.requestType === "affiliation_change";
            const nextAff = (
              updatedClaim.newAffiliation || updatedClaim.currentAffiliation || ""
            ).trim();
            const hasNewAffDiff = Boolean(
              updatedClaim.newAffiliation &&
                updatedClaim.newAffiliation.trim() &&
                (updatedClaim.newAffiliation.trim() !==
                  (updatedClaim.currentAffiliation || "").trim() ||
                  (updatedClaim.newAffiliationGroup &&
                    updatedClaim.newAffiliationGroup !==
                      (updatedClaim.currentAffiliationGroup || "")))
            );
            const shouldRecordTransfer =
              affiliationMode === "transfer" &&
              (isAffiliationChange || hasNewAffDiff) &&
              Boolean(nextAff) &&
              Boolean(personnelKey);

            // โหมด "transfer" (ค่าเริ่มต้น): ห้ามแก้ทับ affiliation/affiliation_group ของแถวประวัติปีเก่า
            // เพื่อให้ยอดสถิติและความครอบคลุมของสมาคมเดิมในปีก่อนยังคงครบถ้วน
            const alumniUpdatePayload = isAffiliationChange
              ? affiliationMode === "correction"
                ? {
                    ...(nextAff ? { affiliation: nextAff, sports_type: nextAff } : {}),
                    ...(updatedClaim.newAffiliationGroup
                      ? { affiliation_group: updatedClaim.newAffiliationGroup }
                      : {}),
                    ...(updatedClaim.email ? { email: updatedClaim.email } : {}),
                    updated_at: now,
                  }
                : {
                    ...(updatedClaim.email ? { email: updatedClaim.email } : {}),
                    updated_at: now,
                  }
              : affiliationMode === "correction"
                ? {
                    id_card: cleanId,
                    ...(updatedClaim.phone ? { phone: updatedClaim.phone } : {}),
                    ...(updatedClaim.email ? { email: updatedClaim.email } : {}),
                    ...(updatedClaim.newAffiliation
                      ? {
                          affiliation: updatedClaim.newAffiliation,
                          sports_type: updatedClaim.newAffiliation,
                        }
                      : {}),
                    ...(updatedClaim.newAffiliationGroup
                      ? { affiliation_group: updatedClaim.newAffiliationGroup }
                      : {}),
                    status: "active" as const,
                    updated_at: now,
                  }
                : {
                    id_card: cleanId,
                    ...(updatedClaim.phone ? { phone: updatedClaim.phone } : {}),
                    ...(updatedClaim.email ? { email: updatedClaim.email } : {}),
                    status: "active" as const,
                    updated_at: now,
                  };

            const { error: alumniUpErr } = await supabase
              .from("alumni")
              .update(alumniUpdatePayload)
              .in("id", matchedIds);

            if (!alumniUpErr) {
              serverUpdatedAlumniCount = matchedIds.length;
            } else {
              console.warn(
                "PATCH /api/claims alumni update warning:",
                alumniUpErr.message
              );
            }

            if (shouldRecordTransfer) {
              const histRes = await recordServerAffiliationTransfer({
                personnelKey,
                fromAffiliation:
                  updatedClaim.currentAffiliation || latestRow?.affiliation || "",
                fromGroup:
                  updatedClaim.currentAffiliationGroup ||
                  latestRow?.affiliation_group ||
                  undefined,
                toAffiliation: nextAff,
                toGroup: updatedClaim.newAffiliationGroup || undefined,
                source: "claim_approved",
                reason:
                  updatedClaim.note ||
                  (isAffiliationChange
                    ? "ยื่นคำขอเปลี่ยนสังกัดผ่านพาสปอร์ตบุคลากร"
                    : "อัปเดตสังกัดพร้อมคำขอยืนยันตัวตน"),
                approvedBy: adminName,
                nowIso: now,
              });
              affiliationHistoryUpdated = histRes.ok;
            } else if (
              affiliationMode === "correction" &&
              (isAffiliationChange || hasNewAffDiff) &&
              nextAff &&
              personnelKey
            ) {
              const syncRes = await syncServerAffiliationCorrection({
                personnelKey,
                toAffiliation: nextAff,
                toGroup: updatedClaim.newAffiliationGroup || undefined,
                nowIso: now,
              });
              affiliationHistoryUpdated = syncRes.ok;
            }
          }
        } catch (alumniErr) {
          console.warn("PATCH /api/claims direct alumni sync error:", alumniErr);
        }
      }
    }

    const requestOrigin = new URL(request.url).origin;
    const siteUrl = (
      process.env.NEXT_PUBLIC_SITE_URL ||
      (requestOrigin.includes("vercel.app")
        ? "https://www.sat-registration.com"
        : requestOrigin)
    ).replace(/\/+$/, "");

    const emailNotification = updatedClaim.email
      ? await sendClaimDecisionEmail({
          to: updatedClaim.email,
          traineeName: updatedClaim.traineeName,
          claimId: updatedClaim.id,
          idCard: updatedClaim.idCard,
          action,
          requestType: updatedClaim.requestType,
          newAffiliation: updatedClaim.newAffiliation,
          newAffiliationGroup: updatedClaim.newAffiliationGroup,
          hadEvidencePhoto,
          rejectionReason: updatedClaim.rejectionReason,
          photoPurgedAt: updatedClaim.photoPurgedAt || now,
          siteUrl,
        })
      : { attempted: false, sent: false };

    let finalClaims = nextClaims;
    if (emailNotification.sent) {
      const notifiedAt = new Date().toISOString();
      updatedClaim = { ...updatedClaim, emailNotifiedAt: notifiedAt };
      finalClaims = nextClaims.map((c) =>
        c.id === claimId ? updatedClaim : c
      );
      await writeServerClaims(finalClaims);
    }

    return NextResponse.json({
      ok: true,
      claim: updatedClaim,
      claims: finalClaims,
      photoPurged: hadEvidencePhoto,
      serverUpdatedAlumniCount,
      affiliationMode,
      affiliationHistoryUpdated,
      emailNotification,
    });
  } catch (err) {
    console.error("Error in PATCH /api/claims:", err);
    return NextResponse.json(
      { ok: false, error: "เกิดข้อผิดพลาดในการอัปเดตสถานะคำขอ" },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  const isAdmin = await isAdminRequestAuthorized(request);
  if (!isAdmin) {
    return NextResponse.json(
      { ok: false, error: "ไม่ได้รับอนุญาต (ต้องเป็นผู้ดูแลระบบ)" },
      { status: 403 }
    );
  }

  try {
    const url = new URL(request.url);
    let claimId = url.searchParams.get("claimId")?.trim() || "";
    if (!claimId) {
      const body = (await request.json().catch(() => ({}))) as {
        claimId?: string;
      };
      claimId = String(body.claimId || "").trim();
    }

    if (!claimId) {
      return NextResponse.json(
        { ok: false, error: "กรุณาระบุรหัสคำขอที่ต้องการลบ" },
        { status: 400 }
      );
    }

    const claims = await readServerClaims();
    const nextClaims = claims.filter((c) => c.id !== claimId);
    const saved = await writeServerClaims(nextClaims);
    if (!saved) {
      return NextResponse.json(
        { ok: false, error: "ไม่สามารถลบข้อมูลคำขอได้" },
        { status: 500 }
      );
    }

    return NextResponse.json({ ok: true, claims: nextClaims });
  } catch (err) {
    console.error("Error in DELETE /api/claims:", err);
    return NextResponse.json(
      { ok: false, error: "เกิดข้อผิดพลาดในการลบคำขอ" },
      { status: 500 }
    );
  }
}
