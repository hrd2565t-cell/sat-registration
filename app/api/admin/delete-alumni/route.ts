import { NextResponse } from "next/server";
import { isAdminRequestAuthorized } from "@/lib/server-auth";
import { getSupabaseAdminClient } from "@/lib/supabase/service";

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
      ids?: unknown;
    } | null;

    if (!rawBody || !Array.isArray(rawBody.ids)) {
      return NextResponse.json(
        { ok: false, error: "กรุณาระบุรายการรหัสประวัติที่ต้องการลบ" },
        { status: 400 }
      );
    }

    const cleanIds = Array.from(
      new Set(
        rawBody.ids
          .filter((item): item is string => typeof item === "string")
          .map((item) => item.trim())
          .filter((item) => item.length > 0 && item.length <= 160)
      )
    );

    if (cleanIds.length === 0) {
      return NextResponse.json(
        { ok: false, error: "ไม่พบรหัสประวัติที่ต้องการลบ" },
        { status: 400 }
      );
    }

    if (cleanIds.length > 100) {
      return NextResponse.json(
        { ok: false, error: "ลบข้อมูลได้สูงสุดครั้งละไม่เกิน 100 รายการ" },
        { status: 400 }
      );
    }

    const { data, error } = await supabase
      .from("alumni")
      .delete()
      .in("id", cleanIds)
      .select("id");

    if (error) {
      return NextResponse.json(
        {
          ok: false,
          error: `ลบข้อมูลบน Supabase ไม่สำเร็จ: ${error.message}`,
        },
        { status: 500 }
      );
    }

    return NextResponse.json({
      ok: true,
      deletedIds: cleanIds,
      deletedCount: data?.length ?? cleanIds.length,
    });
  } catch (err) {
    console.error("POST /api/admin/delete-alumni error:", err);
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : "เกิดข้อผิดพลาดในการลบข้อมูลบุคลากร",
      },
      { status: 500 }
    );
  }
}
