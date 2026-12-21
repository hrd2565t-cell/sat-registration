import { NextResponse } from "next/server";
import { parseAffiliationString } from "@/lib/affiliation-helpers";
import { getSupabaseAdminClient } from "@/lib/supabase/service";
import { isAdminRequestAuthorized } from "@/lib/server-auth";
import type { Database, Json } from "@/lib/supabase/types";

function formatThaiIdForAlumniQuery(cleanId: string): string {
  return cleanId.replace(
    /(\d{1})(\d{4})(\d{5})(\d{2})(\d{1})/,
    "$1-$2-$3-$4-$5"
  );
}

export async function POST(request: Request) {
  try {
    const isAuth = await isAdminRequestAuthorized(request);

    if (!isAuth) {
      return NextResponse.json(
        { ok: false, error: "ไม่ได้รับอนุญาต (ต้องเป็นผู้ดูแลระบบ)" },
        { status: 403 }
      );
    }

    const body = await request.json();
    const {
      ref,
      status,
      reason,
      reviewer = "กองพัฒนาบุคลากรกีฬา",
      reserveOrder,
      notes,
      courseId,
      requestedDocKinds,
      syncAlumniProfile = false,
    } = body as {
      ref: string;
      status: "approved" | "reserve" | "rejected" | "action_required" | "pending";
      reason: string;
      reviewer?: string;
      reserveOrder?: number;
      notes?: Array<{ id: string; at: string; author: string; kind: string; text: string }>;
      courseId?: number;
      requestedDocKinds?: string[];
      syncAlumniProfile?: boolean;
    };

    if (!ref || !status) {
      return NextResponse.json(
        { ok: false, error: "ข้อมูลไม่ครบถ้วน (ต้องระบุ ref และ status)" },
        { status: 400 }
      );
    }

    const supabase = getSupabaseAdminClient();
    if (!supabase) {
      return NextResponse.json(
        { ok: false, error: "ไม่พบการตั้งค่าการเชื่อมต่อ Supabase" },
        { status: 500 }
      );
    }

    const nowIso = new Date().toISOString();
    const dbStatus = status === "action_required" ? "pending" : status;
    const normalizedRequestedDocKinds =
      status === "action_required" && Array.isArray(requestedDocKinds)
        ? requestedDocKinds.filter((k) => typeof k === "string")
        : [];

    // 1. อัปเดตตาราง applications โดยตรง
    const updatePayload: Database["public"]["Tables"]["applications"]["Update"] = {
      status: dbStatus,
      review_reason: status === "rejected" || status === "action_required" ? reason : null,
      reviewed_at: status === "pending" ? null : nowIso,
      reviewed_by: reviewer,
      updated_at: nowIso,
      ai: {
        tone: status === "approved" ? "pass" : status === "rejected" ? "fail" : "review",
        line1: status === "approved" ? "ผ่านการตรวจสอบ" : status === "rejected" ? "ไม่ผ่านการตรวจสอบ" : "รอการตรวจสอบ",
        line2: reason || "อยู่ระหว่างตรวจเอกสารโดยเจ้าหน้าที่",
        _realStatus: status,
        _reserveOrder: reserveOrder ?? null,
        _notes: notes ?? [],
        _requestedDocKinds: normalizedRequestedDocKinds,
      } as unknown as Json,
    };

    let directAppUpdateSuccess = false;
    try {
      const { data, error } = await supabase
        .from("applications")
        .update(updatePayload)
        .eq("ref", ref)
        .select("ref");

      if (!error && Array.isArray(data) && data.length > 0) {
        directAppUpdateSuccess = true;
      }
    } catch (e) {
      console.warn("Server direct app update error:", e);
    }

    // 2. บันทึกลงตาราง review_notes
    if (status !== "pending") {
      try {
        await supabase.from("review_notes").insert({
          application_ref: ref,
          author: reviewer,
          kind: status,
          text: reason || (status === "approved" ? "อนุมัติคุณสมบัติและเอกสารครบถ้วน" : "บันทึกผลการพิจารณา"),
        });
      } catch (noteErr) {
        console.warn("Server review_notes insert warning:", noteErr);
      }
    }

    // 3. ดึงข้อมูลใบสมัครที่จำเป็นสำหรับอัปเดต Dual-Layer _reviews และการซิงก์สังกัดเข้าทำเนียบศิษย์เก่า
    let targetCourseId = courseId;
    let appRowForSync: {
      course_id: number;
      id_card: string;
      affiliation: string;
      phone: string;
      email: string;
    } | null = null;

    if (!targetCourseId || (status === "approved" && syncAlumniProfile)) {
      const { data: appRow } = await supabase
        .from("applications")
        .select("course_id, id_card, affiliation, phone, email")
        .eq("ref", ref)
        .maybeSingle();
      if (appRow) {
        appRowForSync = appRow;
        if (!targetCourseId && appRow.course_id) {
          targetCourseId = Number(appRow.course_id);
        }
      }
    }

    let courseReviewsUpdated = false;
    if (targetCourseId) {
      try {
        const { data: courseRow } = await supabase
          .from("courses")
          .select("id, seats, seats_left, target_quotas")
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
              reason: reason || (status === "approved" ? "อนุมัติคุณสมบัติและเอกสารครบถ้วน" : ""),
              reviewer,
              reviewedAt: status === "pending" ? null : nowIso,
              updatedAt: nowIso,
              reserveOrder: reserveOrder ?? null,
              notes: notes ?? null,
              requestedDocKinds: normalizedRequestedDocKinds,
            },
          };

          // คำนวณจำนวนคนที่อนุมัติแล้วคงเหลือ
          let approvedTotal = 0;
          for (const k of Object.keys(nextReviews)) {
            const rev = nextReviews[k] as { status?: string };
            if (rev && rev.status === "approved") {
              approvedTotal++;
            }
          }

          const parsedCap = Number(courseRow.seats?.match(/\d+/)?.[0]);
          const cap = Number.isFinite(parsedCap) && parsedCap > 0 ? parsedCap : 40;
          const newSeatsLeft = Math.max(0, cap - approvedTotal);

          const existingMeta =
            quotas._metadata && typeof quotas._metadata === "object"
              ? { ...(quotas._metadata as Record<string, unknown>) }
              : {};
          existingMeta.seatsLeft = newSeatsLeft;

          const { error: courseUpErr } = await supabase
            .from("courses")
            .update({
              seats_left: newSeatsLeft,
              target_quotas: {
                ...quotas,
                _metadata: existingMeta,
                _reviews: nextReviews,
              } as unknown as Json,
            })
            .eq("id", targetCourseId);

          if (!courseUpErr) {
            courseReviewsUpdated = true;
          }
        }
      } catch (courseErr) {
        console.warn("Server course reviews update error:", courseErr);
      }
    }

    // 4. อัปเดตสังกัด (ข้อ 3.1), กลุ่มหน่วยงาน, เบอร์โทร และอีเมลเข้าทำเนียบศิษย์เก่าเฉพาะเมื่อแอดมินอนุมัติและยืนยันเท่านั้น
    // บังคับจับคู่ด้วยเลขบัตรประชาชน 13 หลักตรงกัน 100% เท่านั้น (ไม่จับคู่ด้วยชื่อ และไม่เปลี่ยน status เดิม)
    let alumniSyncedCount = 0;
    if (status === "approved" && syncAlumniProfile && appRowForSync) {
      try {
        const cleanId = String(appRowForSync.id_card || "").replace(/\D/g, "");
        if (cleanId.length === 13) {
          const formattedId = formatThaiIdForAlumniQuery(cleanId);
          const { data: byIdRows, error: findErr } = await supabase
            .from("alumni")
            .select("id, personnel_id")
            .in("id_card", [cleanId, formattedId]);

          if (!findErr && Array.isArray(byIdRows) && byIdRows.length > 0) {
            const matchedIdSet = new Set<string>();
            const personnelIds = new Set<string>();

            for (const row of byIdRows) {
              if (row.id) matchedIdSet.add(row.id);
              if (row.personnel_id && row.personnel_id.trim()) {
                personnelIds.add(row.personnel_id.trim());
              }
            }

            if (personnelIds.size > 0) {
              const { data: byPidRows } = await supabase
                .from("alumni")
                .select("id")
                .in("personnel_id", Array.from(personnelIds));
              for (const row of byPidRows || []) {
                if (row.id) matchedIdSet.add(row.id);
              }
            }

            const matchedIds = Array.from(matchedIdSet);
            if (matchedIds.length > 0) {
              const parsed = parseAffiliationString(appRowForSync.affiliation);
              const nextGroup = parsed.group;
              const nextAffiliation = parsed.subAffiliation || parsed.group;
              const cleanPhone = String(appRowForSync.phone || "").trim();
              const cleanEmail = String(appRowForSync.email || "").trim();

              const { error: alumniUpErr } = await supabase
                .from("alumni")
                .update({
                  affiliation: nextAffiliation,
                  sports_type: nextAffiliation,
                  affiliation_group: nextGroup,
                  ...(cleanPhone.replace(/\D/g, "").length >= 9
                    ? { phone: cleanPhone }
                    : {}),
                  ...(cleanEmail ? { email: cleanEmail } : {}),
                  updated_at: nowIso,
                })
                .in("id", matchedIds);

              if (!alumniUpErr) {
                alumniSyncedCount = matchedIds.length;
              } else {
                console.warn(
                  "Server alumni sync on approval warning:",
                  alumniUpErr.message
                );
              }
            }
          }
        }
      } catch (alumniSyncErr) {
        console.warn("Server alumni sync on approval error:", alumniSyncErr);
      }
    }

    return NextResponse.json({
      ok: true,
      ref,
      status,
      directAppUpdateSuccess,
      courseReviewsUpdated,
      alumniSyncedCount,
      timestamp: nowIso,
      message: `บันทึกสถานะ "${status}" ของผู้สมัคร ${ref} สำเร็จ`,
    });
  } catch (error) {
    console.error("Error in /api/admin/review-application:", error);
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "เกิดข้อผิดพลาดในการประมวลผล",
      },
      { status: 500 }
    );
  }
}
