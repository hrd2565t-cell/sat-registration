import { NextResponse } from "next/server";
import { isAdminRequestAuthorized } from "@/lib/server-auth";
import { getSupabaseAdminClient } from "@/lib/supabase/service";
import {
  isSafeGuidelineStoragePath,
  sanitizeCourseGuidelineFiles,
} from "@/lib/courses";

export async function DELETE(request: Request) {
  try {
    const isAuth = await isAdminRequestAuthorized(request);
    if (!isAuth) {
      return NextResponse.json(
        { ok: false, error: "ไม่ได้รับอนุญาต (ต้องเป็นผู้ดูแลระบบ)" },
        { status: 403 }
      );
    }

    const body = (await request.json().catch(() => ({}))) as {
      storagePaths?: unknown[];
    };
    const rawPaths = Array.isArray(body.storagePaths) ? body.storagePaths : [];
    const candidatePaths = Array.from(
      new Set(
        rawPaths
          .filter((p): p is string => typeof p === "string")
          .map((p) => p.trim().replace(/^\/+/, ""))
          .filter((p) => isSafeGuidelineStoragePath(p))
      )
    );

    if (candidatePaths.length === 0) {
      return NextResponse.json({ ok: true, deletedCount: 0, skippedCount: 0 });
    }

    const supabase = getSupabaseAdminClient();
    if (!supabase) {
      return NextResponse.json({
        ok: true,
        deletedCount: 0,
        skippedCount: candidatePaths.length,
      });
    }

    // Fail-Closed: ตรวจสอบว่าไม่มีหลักสูตรใดยังอ้างอิง storagePath เหล่านี้อยู่ก่อนลบจริง
    const { data: courseRows, error: refErr } = await supabase
      .from("courses")
      .select("id, target_quotas");

    if (refErr || !courseRows) {
      console.warn(
        "Skipped guideline storage cleanup because reference check failed:",
        refErr?.message
      );
      return NextResponse.json({
        ok: true,
        deletedCount: 0,
        skippedCount: candidatePaths.length,
      });
    }

    const activePaths = new Set<string>();
    for (const row of courseRows) {
      const tq = row.target_quotas as Record<string, unknown> | null;
      const meta = tq?._metadata as Record<string, unknown> | null;
      const files = sanitizeCourseGuidelineFiles(meta?.guidelineFiles, row.id);
      for (const f of files) {
        if (f.storagePath) {
          activePaths.add(f.storagePath.trim().replace(/^\/+/, ""));
        }
      }
    }

    const safeToDelete = candidatePaths.filter((p) => !activePaths.has(p));
    const skippedCount = candidatePaths.length - safeToDelete.length;

    if (safeToDelete.length === 0) {
      return NextResponse.json({ ok: true, deletedCount: 0, skippedCount });
    }

    const { error: removeErr } = await supabase.storage
      .from("sat-documents")
      .remove(safeToDelete);

    if (removeErr) {
      console.warn("Guideline storage remove warning:", removeErr.message);
      return NextResponse.json({
        ok: true,
        deletedCount: 0,
        skippedCount: candidatePaths.length,
      });
    }

    return NextResponse.json({
      ok: true,
      deletedCount: safeToDelete.length,
      skippedCount,
    });
  } catch (err) {
    console.warn("Unexpected error during guideline storage cleanup:", err);
    return NextResponse.json(
      { ok: false, error: "ไม่สามารถลบไฟล์หลักเกณฑ์ได้" },
      { status: 500 }
    );
  }
}
