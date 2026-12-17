import { NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase/service";
import { getSupabaseClient } from "@/lib/supabase/client";
import {
  isSafeGuidelineFileId,
  isSafeGuidelineStoragePath,
  sanitizeCourseGuidelineFiles,
} from "@/lib/courses";

export async function GET(
  request: Request,
  context: { params: Promise<{ courseId: string; fileId: string }> }
) {
  try {
    const { courseId, fileId } = await context.params;
    const numericCourseId = Number(courseId);
    if (!Number.isInteger(numericCourseId) || numericCourseId <= 0) {
      return NextResponse.json({ error: "Invalid courseId" }, { status: 400 });
    }
    if (!isSafeGuidelineFileId(fileId)) {
      return NextResponse.json({ error: "Invalid fileId" }, { status: 400 });
    }

    const { searchParams } = new URL(request.url);
    const isDownload = searchParams.get("download") === "1";

    const supabase = getSupabaseAdminClient() || getSupabaseClient();
    if (!supabase) {
      return new NextResponse("Supabase client is not configured", { status: 500 });
    }

    // ค้นหาข้อมูล guidelineFiles จากฐานข้อมูลหลักสูตรเท่านั้น (ห้ามรับ path จาก query string)
    const { data: courseRow, error: courseError } = await supabase
      .from("courses")
      .select("id, target_quotas")
      .eq("id", numericCourseId)
      .maybeSingle();

    if (courseError) {
      console.warn("Failed to fetch course guideline:", courseError.message);
    }

    const targetQuotas = courseRow?.target_quotas as Record<string, unknown> | null;
    const metadata = targetQuotas?._metadata as Record<string, unknown> | null;
    const guidelineFiles = sanitizeCourseGuidelineFiles(
      metadata?.guidelineFiles,
      numericCourseId
    );

    const targetFile = guidelineFiles.find((f) => f.id === fileId);
    if (!targetFile) {
      return NextResponse.json(
        { error: "Guideline PDF not found for this course" },
        { status: 404 }
      );
    }

    const fileName = targetFile.name || `guideline-course-${numericCourseId}.pdf`;
    const encodedFilename = encodeURIComponent(fileName);
    const disposition = isDownload ? "attachment" : "inline";

    if (targetFile.dataUrl?.startsWith("data:application/pdf")) {
      const base64Part = targetFile.dataUrl.split(",")[1];
      if (base64Part) {
        const buffer = Buffer.from(base64Part, "base64");
        return new NextResponse(buffer, {
          status: 200,
          headers: {
            "Content-Type": "application/pdf",
            "Content-Disposition": `${disposition}; filename*=UTF-8''${encodedFilename}`,
            "Content-Length": String(buffer.length),
            "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400",
          },
        });
      }
    }

    const storagePath = targetFile.storagePath?.trim().replace(/^\/+/, "");
    if (!storagePath || !isSafeGuidelineStoragePath(storagePath)) {
      return NextResponse.json(
        { error: "Invalid guideline storage path" },
        { status: 400 }
      );
    }

    const { data: fileBlob, error: downloadError } = await supabase.storage
      .from("sat-documents")
      .download(storagePath);

    if (downloadError || !fileBlob) {
      console.warn(
        "Failed to download guideline from Supabase storage:",
        downloadError?.message
      );
      return NextResponse.json(
        {
          error: "File not found in storage",
          details: downloadError?.message,
        },
        { status: 404 }
      );
    }

    const arrayBuffer = await fileBlob.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    return new NextResponse(buffer, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${disposition}; filename*=UTF-8''${encodedFilename}`,
        "Content-Length": String(buffer.length),
        "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400",
      },
    });
  } catch (err) {
    console.error("API guideline handler error:", err);
    return new NextResponse("Internal Server Error", { status: 500 });
  }
}
