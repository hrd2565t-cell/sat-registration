import { NextResponse } from "next/server";
import { buildAffiliationChangeAuditNote } from "@/lib/affiliation-helpers";
import { isAdminRequestAuthorized } from "@/lib/server-auth";
import { getSupabaseAdminClient } from "@/lib/supabase/service";
import type { Json } from "@/lib/supabase/types";

export async function POST(request: Request) {
  const isAdmin = await isAdminRequestAuthorized(request);
  if (!isAdmin) {
    return NextResponse.json(
      { ok: false, error: "ไม่ได้รับอนุญาต (ต้องเป็นผู้ดูแลระบบ)" },
      { status: 403 }
    );
  }

  try {
    const body = (await request.json().catch(() => ({}))) as {
      ref?: string;
      affiliation?: string;
      position?: string;
      editor?: string;
    };

    const ref = String(body.ref ?? "").trim();
    const cleanAffiliation = String(body.affiliation ?? "").trim();
    const cleanPosition = String(body.position ?? "").trim();
    const cleanEditor =
      String(body.editor ?? "กองพัฒนาบุคลากรกีฬา").trim() ||
      "กองพัฒนาบุคลากรกีฬา";

    if (!ref) {
      return NextResponse.json(
        { ok: false, error: "ไม่พบรหัสอ้างอิงใบสมัคร (ref)" },
        { status: 400 }
      );
    }

    if (!cleanAffiliation || cleanAffiliation.length > 240) {
      return NextResponse.json(
        {
          ok: false,
          error: "กรุณาระบุข้อมูลสังกัดให้ถูกต้อง (ไม่เกิน 240 ตัวอักษร)",
        },
        { status: 400 }
      );
    }

    if (!cleanPosition || cleanPosition.length > 160) {
      return NextResponse.json(
        {
          ok: false,
          error: "กรุณาระบุตำแหน่งให้ถูกต้อง (ไม่เกิน 160 ตัวอักษร)",
        },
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

    const { data: current, error: fetchErr } = await supabase
      .from("applications")
      .select("ref, course_id, affiliation, position, ai")
      .eq("ref", ref)
      .maybeSingle();

    if (fetchErr) {
      return NextResponse.json(
        { ok: false, error: `ไม่สามารถดึงข้อมูลใบสมัครได้: ${fetchErr.message}` },
        { status: 500 }
      );
    }

    if (!current) {
      return NextResponse.json(
        { ok: false, error: `ไม่พบใบสมัครรหัส ${ref}` },
        { status: 404 }
      );
    }

    const auditText = buildAffiliationChangeAuditNote(
      {
        affiliation: current.affiliation || "",
        position: current.position || "",
      },
      {
        affiliation: cleanAffiliation,
        position: cleanPosition,
      }
    );

    if (!auditText) {
      return NextResponse.json({
        ok: true,
        unchanged: true,
        ref,
        affiliation: cleanAffiliation,
        position: cleanPosition,
      });
    }

    const nowIso = new Date().toISOString();
    const newNote = {
      id: `${ref}-note-${Date.now()}`,
      at: nowIso,
      author: cleanEditor,
      kind: "note" as const,
      text: auditText,
    };

    const existingAi =
      current.ai && typeof current.ai === "object" && !Array.isArray(current.ai)
        ? (current.ai as Record<string, unknown>)
        : {};
    const existingNotes = Array.isArray(existingAi._notes)
      ? existingAi._notes
      : [];
    const nextNotes = [...existingNotes, newNote];
    const nextAi = {
      ...existingAi,
      _notes: nextNotes,
    } as unknown as Json;

    const { data: updatedRows, error: updateErr } = await supabase
      .from("applications")
      .update({
        affiliation: cleanAffiliation,
        position: cleanPosition,
        updated_at: nowIso,
        ai: nextAi,
      })
      .eq("ref", ref)
      .select("ref");

    if (updateErr || !Array.isArray(updatedRows) || updatedRows.length === 0) {
      return NextResponse.json(
        {
          ok: false,
          error:
            updateErr?.message || "ไม่สามารถบันทึกการแก้ไขข้อมูลลงฐานข้อมูลได้",
        },
        { status: 500 }
      );
    }

    // Best-effort insert audit log into review_notes
    try {
      await supabase.from("review_notes").insert({
        application_ref: ref,
        author: cleanEditor,
        kind: "note",
        text: auditText,
      });
    } catch (noteErr) {
      console.warn("update-applicant-profile review_notes warning:", noteErr);
    }

    // Best-effort dual-layer sync into courses.target_quotas._reviews[ref].notes if present
    if (current.course_id) {
      try {
        const { data: courseRow } = await supabase
          .from("courses")
          .select("id, target_quotas")
          .eq("id", current.course_id)
          .maybeSingle();

        if (
          courseRow?.target_quotas &&
          typeof courseRow.target_quotas === "object" &&
          !Array.isArray(courseRow.target_quotas)
        ) {
          const quotas = courseRow.target_quotas as Record<string, unknown>;
          const reviews =
            quotas._reviews &&
            typeof quotas._reviews === "object" &&
            !Array.isArray(quotas._reviews)
              ? (quotas._reviews as Record<string, unknown>)
              : null;

          if (reviews && reviews[ref] && typeof reviews[ref] === "object") {
            const existingReviewEntry = reviews[ref] as Record<string, unknown>;
            const nextReviews = {
              ...reviews,
              [ref]: {
                ...existingReviewEntry,
                notes: nextNotes,
                updatedAt: nowIso,
              },
            };

            await supabase
              .from("courses")
              .update({
                target_quotas: {
                  ...quotas,
                  _reviews: nextReviews,
                } as unknown as Json,
              })
              .eq("id", current.course_id);
          }
        }
      } catch (courseErr) {
        console.warn(
          "update-applicant-profile dual-layer review note sync warning:",
          courseErr
        );
      }
    }

    return NextResponse.json({
      ok: true,
      ref,
      affiliation: cleanAffiliation,
      position: cleanPosition,
      updatedAt: nowIso,
      note: newNote,
    });
  } catch (error) {
    console.error("Error in /api/admin/update-applicant-profile:", error);
    return NextResponse.json(
      {
        ok: false,
        error:
          error instanceof Error
            ? error.message
            : "เกิดข้อผิดพลาดในการบันทึกข้อมูลผู้สมัคร",
      },
      { status: 500 }
    );
  }
}
