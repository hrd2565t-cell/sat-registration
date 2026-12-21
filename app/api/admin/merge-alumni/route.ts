import { NextResponse } from "next/server";
import { isAdminRequestAuthorized } from "@/lib/server-auth";
import { getSupabaseAdminClient } from "@/lib/supabase/service";
import type { Database } from "@/lib/supabase/types";

interface MergeAlumniBody {
  primaryRecordIds?: string[];
  duplicateRecordIds?: string[];
  targetProfile?: {
    personnelId?: string;
    idCard?: string;
    name?: string;
    prefix?: string;
    firstName?: string;
    lastName?: string;
    phone?: string;
    email?: string;
    affiliationGroup?: string;
    affiliation?: string;
  };
}

export async function POST(request: Request) {
  const isAdmin = await isAdminRequestAuthorized(request);
  if (!isAdmin) {
    return NextResponse.json(
      { ok: false, error: "ไม่ได้รับอนุญาต (ต้องเป็นผู้ดูแลระบบ)" },
      { status: 403 }
    );
  }

  try {
    const body = (await request.json().catch(() => ({}))) as MergeAlumniBody;
    const primaryIds = Array.isArray(body.primaryRecordIds)
      ? Array.from(new Set(body.primaryRecordIds.map((id) => String(id).trim()).filter(Boolean)))
      : [];
    const duplicateIds = Array.isArray(body.duplicateRecordIds)
      ? Array.from(new Set(body.duplicateRecordIds.map((id) => String(id).trim()).filter(Boolean)))
      : [];
    const profile = body.targetProfile;

    if (primaryIds.length === 0 || duplicateIds.length === 0) {
      return NextResponse.json(
        { ok: false, error: "กรุณาระบุรายการประวัติฝั่งหลักและฝั่งซ้ำให้ครบถ้วน" },
        { status: 400 }
      );
    }

    const primarySet = new Set(primaryIds);
    if (duplicateIds.some((id) => primarySet.has(id))) {
      return NextResponse.json(
        { ok: false, error: "พบรายการประวัติซ้อนทับกันระหว่างฝั่งหลักและฝั่งซ้ำ" },
        { status: 400 }
      );
    }

    const personnelId = String(profile?.personnelId || "").trim();
    const name = String(profile?.name || "").trim();
    const affiliationGroup = String(profile?.affiliationGroup || "").trim();
    const affiliation = String(profile?.affiliation || "").trim();

    if (!personnelId || !name) {
      return NextResponse.json(
        { ok: false, error: "ข้อมูลรหัสบุคลากรหรือชื่อ-นามสกุลปลายทางไม่ครบถ้วน" },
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

    const allIds = [...primaryIds, ...duplicateIds];
    const nowIso = new Date().toISOString();
    const cleanIdDigits = String(profile?.idCard || "").replace(/\D/g, "");
    const cleanPhone = String(profile?.phone || "").trim();
    const cleanEmail = String(profile?.email || "").trim();
    const cleanPrefix = String(profile?.prefix || "").trim();
    const cleanFirst = String(profile?.firstName || "").trim();
    const cleanLast = String(profile?.lastName || "").trim();

    const updatePayload: Database["public"]["Tables"]["alumni"]["Update"] = {
      personnel_id: personnelId,
      name,
      ...(cleanPrefix ? { prefix: cleanPrefix } : {}),
      ...(cleanFirst ? { first_name: cleanFirst } : {}),
      ...(cleanLast ? { last_name: cleanLast } : {}),
      ...(affiliationGroup ? { affiliation_group: affiliationGroup } : {}),
      ...(affiliation ? { affiliation, sports_type: affiliation } : {}),
      ...(cleanIdDigits.length === 13 ? { id_card: cleanIdDigits } : {}),
      ...(cleanPhone ? { phone: cleanPhone } : {}),
      ...(cleanEmail ? { email: cleanEmail } : {}),
      updated_at: nowIso,
    };

    const { error: updateErr } = await supabase
      .from("alumni")
      .update(updatePayload)
      .in("id", allIds);

    if (updateErr) {
      return NextResponse.json(
        {
          ok: false,
          error: `ไม่สามารถรวมข้อมูลบนฐานข้อมูล Supabase ได้: ${updateErr.message}`,
        },
        { status: 500 }
      );
    }

    return NextResponse.json({
      ok: true,
      mergedCount: duplicateIds.length,
      totalPersonRecords: allIds.length,
      personnelId,
      timestamp: nowIso,
    });
  } catch (error) {
    console.error("Error in /api/admin/merge-alumni:", error);
    return NextResponse.json(
      {
        ok: false,
        error:
          error instanceof Error
            ? error.message
            : "เกิดข้อผิดพลาดในการรวมโปรไฟล์บุคลากร",
      },
      { status: 500 }
    );
  }
}
