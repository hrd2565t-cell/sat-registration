import { NextResponse } from "next/server";
import type { DutyRecord, HistoricalTrainee } from "@/lib/alumni-store";
import {
  buildTraineesForTransfer,
  getTodayBangkokISO,
  type AlumniTransferItemPayload,
  type AlumniTransferOptions,
} from "@/lib/alumni-transfer";
import {
  getPersonnelHistoryKey,
  normalizeAffiliationKey,
} from "@/lib/affiliation-history";
import { recordServerAffiliationTransfer } from "@/lib/server-affiliation-history";
import { isAdminRequestAuthorized } from "@/lib/server-auth";
import { getSupabaseAdminClient } from "@/lib/supabase/service";
import type { Database, Json } from "@/lib/supabase/types";

type AlumniRow = Database["public"]["Tables"]["alumni"]["Row"];
type AlumniInsert = Database["public"]["Tables"]["alumni"]["Insert"];

function mapRowToTrainee(row: AlumniRow): HistoricalTrainee {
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
    duties: Array.isArray(row.duties) ? (row.duties as unknown as DutyRecord[]) : [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapTraineeToInsert(trainee: HistoricalTrainee): AlumniInsert {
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
    year_be: trainee.yearBE,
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

export async function POST(request: Request) {
  try {
    const isAuth = await isAdminRequestAuthorized(request);
    if (!isAuth) {
      return NextResponse.json(
        { ok: false, error: "ไม่ได้รับอนุญาต (ต้องเป็นผู้ดูแลระบบ)" },
        { status: 403 }
      );
    }

    const supabase = getSupabaseAdminClient();
    if (!supabase) {
      return NextResponse.json(
        { ok: false, offline: true, error: "ยังไม่ได้เชื่อมต่อฐานข้อมูล Supabase" },
        { status: 503 }
      );
    }

    const rawBody = (await request.json().catch(() => null)) as {
      courseId?: unknown;
      courseTitle?: unknown;
      yearBE?: unknown;
      courseCategory?: unknown;
      batch?: unknown;
      passedDate?: unknown;
      items?: unknown;
    } | null;

    if (!rawBody || typeof rawBody !== "object") {
      return NextResponse.json(
        { ok: false, error: "รูปแบบข้อมูลคำขอไม่ถูกต้อง" },
        { status: 400 }
      );
    }

    const courseId = Number(rawBody.courseId);
    const courseTitle =
      typeof rawBody.courseTitle === "string" ? rawBody.courseTitle.trim() : "";
    const yearBE = Number(rawBody.yearBE);
    const courseCategory =
      typeof rawBody.courseCategory === "string" && rawBody.courseCategory.trim()
        ? rawBody.courseCategory.trim().slice(0, 100)
        : "อื่นๆ";
    const batch =
      typeof rawBody.batch === "string" && rawBody.batch.trim()
        ? rawBody.batch.trim().slice(0, 100)
        : `รุ่นปี พ.ศ. ${yearBE}`;
    const rawPassedDate =
      typeof rawBody.passedDate === "string" ? rawBody.passedDate.trim() : "";
    const passedDate = /^\d{4}-\d{2}-\d{2}$/.test(rawPassedDate)
      ? rawPassedDate
      : getTodayBangkokISO();

    if (!Number.isInteger(courseId) || courseId <= 0) {
      return NextResponse.json(
        { ok: false, error: "รหัสหลักสูตรไม่ถูกต้อง" },
        { status: 400 }
      );
    }
    if (!courseTitle || courseTitle.length > 300) {
      return NextResponse.json(
        { ok: false, error: "กรุณาระบุชื่อหลักสูตรให้ถูกต้อง (ไม่เกิน 300 ตัวอักษร)" },
        { status: 400 }
      );
    }
    if (!Number.isInteger(yearBE) || yearBE < 2540 || yearBE > 2650) {
      return NextResponse.json(
        { ok: false, error: "ปีงบประมาณ พ.ศ. ต้องอยู่ระหว่าง 2540 – 2650" },
        { status: 400 }
      );
    }

    if (!Array.isArray(rawBody.items) || rawBody.items.length === 0) {
      return NextResponse.json(
        { ok: false, error: "กรุณาเลือกผู้ผ่านการอบรมอย่างน้อย 1 รายการ" },
        { status: 400 }
      );
    }
    if (rawBody.items.length > 500) {
      return NextResponse.json(
        { ok: false, error: "โอนข้อมูลได้สูงสุดครั้งละไม่เกิน 500 รายการ" },
        { status: 400 }
      );
    }

    const sanitizedItems: AlumniTransferItemPayload[] = [];
    for (const rawItem of rawBody.items) {
      if (!rawItem || typeof rawItem !== "object") {
        return NextResponse.json(
          { ok: false, error: "พบรายการผู้ผ่านการอบรมที่ไม่ถูกต้อง" },
          { status: 400 }
        );
      }
      const item = rawItem as Record<string, unknown>;
      const ref = typeof item.ref === "string" ? item.ref.trim() : "";
      const name = typeof item.name === "string" ? item.name.trim() : "";
      const idCard = typeof item.idCard === "string" ? item.idCard.trim() : "";
      const phone = typeof item.phone === "string" ? item.phone.trim() : "";
      const email = typeof item.email === "string" ? item.email.trim() : "";
      const affiliation =
        typeof item.affiliation === "string" ? item.affiliation.trim() : "";
      const position = typeof item.position === "string" ? item.position.trim() : "";
      const candidateOrder =
        typeof item.candidateOrder === "number" && Number.isFinite(item.candidateOrder)
          ? item.candidateOrder
          : undefined;

      if (!ref || !name) {
        return NextResponse.json(
          { ok: false, error: "ข้อมูลผู้ผ่านการอบรมไม่ครบถ้วน (ขาดรหัสอ้างอิงหรือชื่อ-นามสกุล)" },
          { status: 400 }
        );
      }

      sanitizedItems.push({
        ref,
        name,
        idCard,
        phone,
        email,
        affiliation,
        position,
        candidateOrder,
      });
    }

    // Fetch existing alumni rows in 1,000-row paginated chunks from Supabase
    const allRows: AlumniRow[] = [];
    let from = 0;
    const step = 1000;

    while (true) {
      const { data, error } = await supabase
        .from("alumni")
        .select("*")
        .range(from, from + step - 1)
        .order("id");

      if (error) {
        return NextResponse.json(
          {
            ok: false,
            error: `ไม่สามารถอ่านฐานข้อมูลทำเนียบ /alumni ได้: ${error.message}`,
          },
          { status: 500 }
        );
      }

      if (!data || data.length === 0) break;
      allRows.push(...data);
      if (data.length < step) break;
      from += step;
    }

    const existingTrainees = allRows.map(mapRowToTrainee);
    const options: AlumniTransferOptions = {
      courseId,
      courseTitle,
      yearBE,
      courseCategory,
      batch,
      passedDate,
    };

    const { toInsert, skippedCount, newPersonCount, returningPersonCount } =
      buildTraineesForTransfer(sanitizedItems, existingTrainees, options);

    if (toInsert.length > 0) {
      const chunkSize = 100;
      for (let i = 0; i < toInsert.length; i += chunkSize) {
        const chunk = toInsert.slice(i, i + chunkSize).map(mapTraineeToInsert);
        const { error: upsertError } = await supabase
          .from("alumni")
          .upsert(chunk, { onConflict: "id" });

        if (upsertError) {
          return NextResponse.json(
            {
              ok: false,
              error: `เกิดข้อผิดพลาดระหว่างบันทึกข้อมูลขึ้น Supabase (ชุดที่ ${Math.floor(i / chunkSize) + 1}): ${upsertError.message}`,
            },
            { status: 500 }
          );
        }
      }

      // บันทึกประวัติการย้ายสังกัดอัตโนมัติ (แบบ non-fatal) หากศิษย์เก่ากลับมาอบรมหลักสูตรใหม่ในสังกัดใหม่
      try {
        const priorByPid = new Map<string, HistoricalTrainee>();
        const priorByIdCard = new Map<string, HistoricalTrainee>();
        for (const prev of existingTrainees) {
          const pid = prev.personnelId?.trim();
          if (pid) {
            const cur = priorByPid.get(pid);
            if (!cur || prev.yearBE >= cur.yearBE) priorByPid.set(pid, prev);
          }
          const cleanPrevId = (prev.idCard || "").replace(/\D/g, "");
          if (cleanPrevId.length === 13) {
            const cur = priorByIdCard.get(cleanPrevId);
            if (!cur || prev.yearBE >= cur.yearBE) priorByIdCard.set(cleanPrevId, prev);
          }
        }

        for (const inserted of toInsert) {
          const pid = inserted.personnelId?.trim();
          const cleanId = (inserted.idCard || "").replace(/\D/g, "");
          const prior =
            (pid ? priorByPid.get(pid) : undefined) ||
            (cleanId.length === 13 ? priorByIdCard.get(cleanId) : undefined);
          if (!prior) continue;

          const affDiff =
            normalizeAffiliationKey(prior.affiliation) !==
            normalizeAffiliationKey(inserted.affiliation);
          const groupDiff =
            normalizeAffiliationKey(prior.affiliationGroup) !==
            normalizeAffiliationKey(inserted.affiliationGroup);
          if (!affDiff && !groupDiff) continue;

          const personnelKey = getPersonnelHistoryKey(prior) || getPersonnelHistoryKey(inserted);
          if (!personnelKey || !inserted.affiliation.trim()) continue;

          await recordServerAffiliationTransfer({
            personnelKey,
            fromAffiliation: prior.affiliation,
            fromGroup: prior.affiliationGroup,
            toAffiliation: inserted.affiliation,
            toGroup: inserted.affiliationGroup,
            yearBE: inserted.yearBE,
            source: "course_transfer",
            courseTitle: inserted.courseTitle,
            reason: `พบการเปลี่ยนสังกัดเมื่อโอนรายชื่อผู้ผ่านการอบรมหลักสูตร ${inserted.courseTitle} (พ.ศ. ${inserted.yearBE})`,
            approvedBy: "ระบบโอนรายชื่อ กกท.",
          });
        }
      } catch (histErr) {
        console.warn("transfer-alumni affiliation history warning:", histErr);
      }
    }

    return NextResponse.json({
      ok: true,
      transferredCount: toInsert.length,
      skippedCount,
      newPersonCount,
      returningPersonCount,
      insertedTrainees: toInsert,
    });
  } catch (err) {
    console.error("POST /api/admin/transfer-alumni error:", err);
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : "เกิดข้อผิดพลาดในการโอนรายชื่อเข้าทำเนียบ /alumni",
      },
      { status: 500 }
    );
  }
}
