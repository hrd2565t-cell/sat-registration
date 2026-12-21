import { NextResponse } from "next/server";
import { isAdminRequestAuthorized } from "@/lib/server-auth";
import {
  readServerAffiliationHistory,
  recordServerAffiliationTransfer,
  syncServerAffiliationCorrection,
} from "@/lib/server-affiliation-history";
import type {
  AffiliationChangeMode,
  AffiliationChangeSource,
} from "@/lib/affiliation-history";

const ALLOWED_SOURCES = new Set<AffiliationChangeSource>([
  "claim_approved",
  "application_approved",
  "admin_edit",
  "course_transfer",
]);

export async function GET() {
  try {
    const data = await readServerAffiliationHistory();
    return NextResponse.json(
      { ok: true, data },
      {
        headers: {
          "Cache-Control": "no-store, max-age=0",
        },
      }
    );
  } catch (err) {
    console.error("GET /api/alumni/affiliation-history error:", err);
    return NextResponse.json(
      { ok: false, error: "ไม่สามารถโหลดประวัติการย้ายสังกัดได้" },
      { status: 500 }
    );
  }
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

    const body = (await request.json().catch(() => ({}))) as {
      personnelKey?: unknown;
      fromAffiliation?: unknown;
      fromGroup?: unknown;
      toAffiliation?: unknown;
      toGroup?: unknown;
      yearBE?: unknown;
      source?: unknown;
      reason?: unknown;
      approvedBy?: unknown;
      applicationRef?: unknown;
      courseTitle?: unknown;
      mode?: unknown;
    };

    const personnelKey =
      typeof body.personnelKey === "string" ? body.personnelKey.trim() : "";
    const toAffiliation =
      typeof body.toAffiliation === "string" ? body.toAffiliation.trim() : "";

    if (!personnelKey || personnelKey.length > 100) {
      return NextResponse.json(
        { ok: false, error: "รหัสอ้างอิงบุคลากรไม่ถูกต้อง" },
        { status: 400 }
      );
    }

    if (!toAffiliation || toAffiliation.length > 200) {
      return NextResponse.json(
        { ok: false, error: "กรุณาระบุชื่อสังกัดใหม่ (ไม่เกิน 200 ตัวอักษร)" },
        { status: 400 }
      );
    }

    const toGroup =
      typeof body.toGroup === "string" && body.toGroup.trim()
        ? body.toGroup.trim().slice(0, 120)
        : undefined;
    const fromAffiliation =
      typeof body.fromAffiliation === "string" && body.fromAffiliation.trim()
        ? body.fromAffiliation.trim().slice(0, 200)
        : undefined;
    const fromGroup =
      typeof body.fromGroup === "string" && body.fromGroup.trim()
        ? body.fromGroup.trim().slice(0, 120)
        : undefined;
    const reason =
      typeof body.reason === "string" && body.reason.trim()
        ? body.reason.trim().slice(0, 400)
        : undefined;
    const approvedBy =
      typeof body.approvedBy === "string" && body.approvedBy.trim()
        ? body.approvedBy.trim().slice(0, 120)
        : "ผู้ดูแลระบบ กกท.";
    const applicationRef =
      typeof body.applicationRef === "string" && body.applicationRef.trim()
        ? body.applicationRef.trim().slice(0, 60)
        : undefined;
    const courseTitle =
      typeof body.courseTitle === "string" && body.courseTitle.trim()
        ? body.courseTitle.trim().slice(0, 200)
        : undefined;
    const yearBE =
      typeof body.yearBE === "number" && Number.isFinite(body.yearBE)
        ? Math.round(body.yearBE)
        : undefined;
    const source: AffiliationChangeSource =
      typeof body.source === "string" &&
      ALLOWED_SOURCES.has(body.source as AffiliationChangeSource)
        ? (body.source as AffiliationChangeSource)
        : "admin_edit";
    const mode: AffiliationChangeMode =
      body.mode === "correction" ? "correction" : "transfer";

    const result =
      mode === "correction"
        ? await syncServerAffiliationCorrection({
            personnelKey,
            toAffiliation,
            toGroup,
          })
        : await recordServerAffiliationTransfer({
            personnelKey,
            fromAffiliation,
            fromGroup,
            toAffiliation,
            toGroup,
            yearBE,
            source,
            reason,
            approvedBy,
            applicationRef,
            courseTitle,
          });

    if (!result.ok) {
      return NextResponse.json(
        { ok: false, error: "ไม่สามารถบันทึกประวัติการย้ายสังกัดลงระบบ Cloud ได้" },
        { status: 500 }
      );
    }

    return NextResponse.json({ ok: true, data: result.data });
  } catch (err) {
    console.error("POST /api/alumni/affiliation-history error:", err);
    return NextResponse.json(
      { ok: false, error: "เกิดข้อผิดพลาดในการบันทึกประวัติการย้ายสังกัด" },
      { status: 500 }
    );
  }
}
