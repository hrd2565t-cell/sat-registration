"use client";

import Image from "next/image";
import Link from "next/link";
import { Suspense, useEffect, useState, useSyncExternalStore } from "react";
import { useSearchParams } from "next/navigation";
import QRCode from "qrcode";
import { Header } from "@/components/layout/header";
import { Breadcrumb } from "@/components/ui/breadcrumb";
import { Card } from "@/components/ui/card";
import { DownloadIcon } from "@/components/ui/icons";
import { CopyButton } from "@/components/ui/copy-button";
import { StatusTracker } from "@/components/status/status-tracker";
import { getCourseById, getDefaultCourse } from "@/lib/courses";
import { useCourses } from "@/lib/courses-store";
import {
  getApplicationByRef,
  getLatestApplication,
  useApplications,
  useApplicationsCloudLoaded,
} from "@/lib/applications-store";
import { getDocumentFromStorage } from "@/lib/document-storage";
import { resolveSupabaseDocumentUrl } from "@/lib/supabase/sync";

const emptySubscribe = () => () => {};

function useMounted() {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
}

function ReceiptRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex gap-2">
      <dt className="w-[82px] shrink-0 font-medium text-[#4b5563]">{label}</dt>
      <dd className="min-w-0 flex-1 text-[#1f2937]">{value}</dd>
    </div>
  );
}

function SuccessIcon() {
  return (
    <svg
      className="h-[30px] w-[30px] shrink-0 text-[#2f9e57]"
      viewBox="0 0 20 20"
      fill="currentColor"
      aria-hidden="true"
    >
      <path
        fillRule="evenodd"
        d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z"
        clipRule="evenodd"
      />
    </svg>
  );
}

const headerActions = (
  <>
    <Link
      href="/status"
      className="inline-flex h-7 items-center whitespace-nowrap rounded-[4px] border border-white/80 px-3 text-[12px] font-medium text-white transition-colors hover:bg-white/10"
    >
      ตรวจสอบสถานะ
    </Link>
    <Link
      href="/admin"
      className="inline-flex h-7 items-center whitespace-nowrap rounded-[4px] bg-white px-3 text-[12px] font-semibold text-[#183875] transition-colors hover:bg-[#f1f5f9]"
    >
      เข้าสู่ระบบ (Admin)
    </Link>
  </>
);

function ReceiptFallback() {
  return (
    <div className="min-h-screen bg-[#F3F7FA]">
      <Header variant="dark" rightSlot={headerActions} />
      <main className="mx-auto w-full max-w-[520px] px-5 pb-10 pt-16 text-center">
        <div className="rounded-lg border border-[#e3e6ea] bg-white px-6 py-10 shadow-2xs">
          <div className="mx-auto mb-3 h-7 w-7 animate-spin rounded-full border-2 border-[#1e3a8a] border-t-transparent" />
          <p className="text-[14px] font-semibold text-[#111827]">
            กำลังโหลดข้อมูลใบสมัคร...
          </p>
        </div>
      </main>
    </div>
  );
}

export default function ReceiptPage() {
  return (
    <Suspense fallback={<ReceiptFallback />}>
      <ReceiptContent />
    </Suspense>
  );
}

function ReceiptContent() {
  const searchParams = useSearchParams();
  const { applications } = useApplications();
  const cloudLoaded = useApplicationsCloudLoaded();
  const { courses } = useCourses();
  const mounted = useMounted();
  const ref = searchParams.get("ref");
  const courseParam = searchParams.get("course");
  const justSubmitted = searchParams.get("submitted") === "1";
  const record = ref
    ? applications.find((item) => item.ref === ref || item.receiptNo === ref) ??
      getApplicationByRef(ref)
    : getLatestApplication(applications);
  const course =
    (record ? getCourseById(record.courseId, courses) : undefined) ??
    getCourseById(courseParam, courses) ??
    getDefaultCourse(courses);

  const photoDoc =
    record?.documents?.find(
      (d) => d.kind === "photo" && d.dataUrl?.startsWith("data:")
    ) ??
    record?.documents?.find((d) => d.kind === "photo" && Boolean(d.dataUrl)) ??
    record?.documents?.find((d) => d.kind === "photo");
  const photoKey = photoDoc
    ? `${photoDoc.id ?? ""}:${photoDoc.name ?? ""}:${photoDoc.dataUrl ?? ""}`
    : "";
  const inlinePhotoDataUrl = photoDoc?.dataUrl?.startsWith("data:")
    ? photoDoc.dataUrl
    : null;
  const [loadedPhoto, setLoadedPhoto] = useState<{ key: string; url: string } | null>(null);
  const resolvedAsyncPhotoUrl =
    loadedPhoto && loadedPhoto.key === photoKey ? loadedPhoto.url : null;
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [resendingEmail, setResendingEmail] = useState(false);
  const [resendStatus, setResendStatus] = useState<"idle" | "sent" | "error">("idle");
  const [cooldownSec, setCooldownSec] = useState(0);
  const [showSubmitPopup, setShowSubmitPopup] = useState(false);

  useEffect(() => {
    if (!mounted || !record?.ref || !justSubmitted || typeof window === "undefined") {
      return;
    }
    const seenKey = `sat-receipt-popup-seen-${record.ref}`;
    try {
      if (sessionStorage.getItem(seenKey) === "1") return;
      sessionStorage.setItem(seenKey, "1");
    } catch {
      // Ignore sessionStorage restrictions
    }
    const timer = window.setTimeout(() => setShowSubmitPopup(true), 0);
    return () => window.clearTimeout(timer);
  }, [mounted, record?.ref, justSubmitted]);

  useEffect(() => {
    if (!showSubmitPopup) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setShowSubmitPopup(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [showSubmitPopup]);

  useEffect(() => {
    if (cooldownSec <= 0) return;
    const timer = setTimeout(() => {
      setCooldownSec((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearTimeout(timer);
  }, [cooldownSec]);

  const handleResendEmail = async () => {
    if (!record || !record.email || resendingEmail || cooldownSec > 0) return;
    setResendingEmail(true);
    setResendStatus("idle");
    try {
      const res = await fetch("/api/send-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          to: record.email,
          applicantName: record.name,
          receiptNo: record.receiptNo,
          ref: record.ref,
          courseTitle: course?.title || record.courseTitle,
          courseDate: course.date,
          courseLocation: course.location,
          idCard: record.idCard,
          affiliation: record.affiliation,
        }),
      });
      if (res.ok) {
        setResendStatus("sent");
        setCooldownSec(60);
      } else if (res.status === 429) {
        const errData = (await res.json().catch(() => ({}))) as { retryAfterSec?: number };
        setCooldownSec(errData.retryAfterSec || 60);
        setResendStatus("sent");
      } else {
        setResendStatus("error");
      }
    } catch {
      setResendStatus("error");
    } finally {
      setResendingEmail(false);
    }
  };

  useEffect(() => {
    if (!record?.ref) return;
    const qrOrigin =
      typeof window !== "undefined" && !window.location.origin.includes("vercel.app")
        ? window.location.origin
        : "https://www.sat-registration.com";
    const targetUrl = `${qrOrigin}/status?ref=${encodeURIComponent(record.ref)}`;
    QRCode.toDataURL(targetUrl, {
      width: 160,
      margin: 1,
      color: {
        dark: "#16265E",
        light: "#FFFFFF",
      },
    })
      .then((url) => setQrDataUrl(url))
      .catch(() => setQrDataUrl(""));
  }, [record?.ref]);

  useEffect(() => {
    let active = true;
    if (!photoDoc || inlinePhotoDataUrl) {
      return;
    }
    const targetKey = photoKey;
    const docId = photoDoc.id;
    const docName = photoDoc.name;
    const docDataUrl = photoDoc.dataUrl;

    (async () => {
      if (typeof window !== "undefined") {
        const cached = sessionStorage.getItem(`sat-doc-${docId}`);
        if (active && cached) {
          setLoadedPhoto({ key: targetKey, url: cached });
          return;
        }
      }
      if (docId) {
        const localDoc = await getDocumentFromStorage(docId, docName);
        if (active && localDoc?.dataUrl) {
          setLoadedPhoto({ key: targetKey, url: localDoc.dataUrl });
          return;
        }
      }
      if (docDataUrl) {
        const resolved = await resolveSupabaseDocumentUrl(docDataUrl);
        if (active && resolved) {
          setLoadedPhoto({ key: targetKey, url: resolved });
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [photoDoc, photoKey, inlinePhotoDataUrl]);

  if (!record && (!mounted || !cloudLoaded)) {
    return <ReceiptFallback />;
  }

  if (!record) {
    return (
      <div className="min-h-screen bg-[#F3F7FA]">
        <Header variant="dark" rightSlot={headerActions} />
        <main className="mx-auto w-full max-w-[520px] px-5 pb-10 pt-16 text-center">
          <p className="text-[18px] font-semibold text-[#111827]">
            ไม่พบข้อมูลใบสมัคร
          </p>
          <p className="mt-1.5 text-[12px] leading-relaxed text-[#4b5563]">
            กรุณาตรวจสอบลิงก์หรือกลับไปเริ่มสมัครใหม่ ข้อมูลอาจถูกลบออกจากเครื่องนี้
          </p>
          <Link
            href={`/register?course=${course.id}`}
            className="mt-4 inline-flex h-9 items-center rounded-[5px] bg-[#1e3a8a] px-4 text-[12px] font-semibold text-white transition-colors hover:bg-[#1e40af]"
          >
            กลับไปหน้าสมัคร
          </Link>
        </main>
      </div>
    );
  }

  const steps = [
    { label: "1. เลือกหลักสูตร", href: `/?course=${record.courseId}` },
    {
      label: "2. กรอกข้อมูลและส่งเอกสาร",
      href: `/register?course=${record.courseId}`,
    },
    { label: "3. ส่งข้อมูลสมัคร" },
  ];
  const reviewed = record.status !== "pending";
  const headline =
    record.status === "approved"
      ? "การสมัครได้รับอนุมัติแล้ว!"
      : record.status === "rejected"
        ? "ผลการตรวจสอบ: ไม่ผ่าน"
        : "ส่งข้อมูลการสมัครแล้ว!";
  const subtitle =
    record.status === "approved"
      ? "คุณผ่านการตรวจสอบคุณสมบัติแล้ว กรุณาดาวน์โหลดใบยืนยันและเตรียมตัวเข้ารับการอบรม"
      : record.status === "rejected"
        ? "เอกสารหรือคุณสมบัติยังไม่ผ่านเกณฑ์ กรุณาตรวจสอบเหตุผลและยื่นสมัครใหม่"
        : "อยู่ระหว่างการตรวจสอบคุณสมบัติและเอกสารโดยเจ้าหน้าที่ (3-5 วันทำการ)";

  const photoSrc =
    inlinePhotoDataUrl ||
    resolvedAsyncPhotoUrl ||
    "/assets/avatar-placeholder.svg";

  return (
    <div className="min-h-screen bg-[#F3F7FA]">
      <Header variant="dark" rightSlot={headerActions} />

      <div className="mx-auto max-w-[1160px] px-5">
        <div className="flex justify-end py-2.5">
          <Breadcrumb
            variant="check"
            steps={steps}
            currentStep={3}
            completedSteps={[1, 2]}
          />
        </div>
      </div>

      <main className="mx-auto w-full max-w-[520px] px-5 pb-10 pt-7">
        <div className="flex flex-col items-center text-center">
          <div className="flex items-center justify-center gap-2.5">
            <SuccessIcon />
            <h1 className="text-[21px] font-bold leading-tight text-[#111827] sm:text-[23px]">
              {headline}
            </h1>
          </div>
          <p className="mt-1.5 text-[12px] leading-relaxed text-[#4b5563]">
            {subtitle}
          </p>
        </div>

        <StatusTracker
          className="mt-4"
          steps={[
            { label: "ส่งข้อมูลแล้ว", state: "done" },
            {
              label: "กำลังตรวจสอบคุณสมบัติ",
              state: reviewed ? "done" : "active",
            },
            {
              label:
                record.status === "rejected"
                  ? "ประกาศผล: ไม่ผ่าน"
                  : "ประกาศผลการสมัคร",
              state: reviewed ? "done" : "pending",
            },
          ]}
        />

        <Card
          padding="none"
          radius="md"
          className="mt-4 w-full shadow-[0_1px_3px_rgba(16,24,40,0.06)]"
        >
          <div className="flex flex-col sm:flex-row">
            <div className="min-w-0 flex-1 p-3">
              <div className="flex items-center justify-between gap-2 rounded-[4px] bg-[#1a3f83] px-2.5 py-[5px] text-[12px] font-semibold leading-snug text-white">
                <span>รหัสอ้างอิงการสมัคร: {record.receiptNo}</span>
                <CopyButton
                  text={record.receiptNo}
                  label="คัดลอก"
                  size="xs"
                  variant="ghost"
                  className="bg-white/10 text-white hover:bg-white/25 hover:text-white"
                />
              </div>

              <dl className="mt-2 space-y-[3px] text-[12.5px] leading-[1.6]">
                <ReceiptRow label="ชื่อ - นามสกุล" value={record.name} />
                <div className="flex items-center justify-between gap-1 py-0.5">
                  <div className="flex min-w-0 items-center gap-2">
                    <dt className="w-[82px] shrink-0 font-medium text-[#4b5563]">เลขบัตร ปชช.</dt>
                    <dd className="min-w-0 truncate font-mono text-[12px] font-semibold text-[#1e3a8a]">
                      {record.idCard.replace(/(\d{1})(\d{4})(\d{5})(\d{2})(\d{1})/, "$1-$2-$3-$4-$5")}
                    </dd>
                  </div>
                  <CopyButton
                    text={record.idCard}
                    label="คัดลอก"
                    size="xs"
                    variant="badge"
                    title="คัดลอกเลขบัตรประชาชน 13 หลักเพื่อใช้ตรวจสอบสถานะ"
                  />
                </div>
                <ReceiptRow label="หลักสูตร" value={course?.title || record.courseTitle} />
                <ReceiptRow
                  label="วันที่อบรม"
                  value={`วันที่ ${course.date}`}
                />
                <ReceiptRow
                  label="สถานที่อบรม"
                  value={`ณ ${course.location}`}
                />
                <ReceiptRow label="สังกัด" value={record.affiliation} />
                <ReceiptRow label="ตำแหน่ง" value={record.position} />
                {record.email && (
                  <ReceiptRow label="อีเมลแจ้งผล" value={record.email} />
                )}
              </dl>
            </div>

            <div className="relative flex flex-col items-center border-t border-dashed border-[#cfd5de] p-3 sm:w-[122px] sm:shrink-0 sm:border-l sm:border-t-0">
              <span className="absolute -left-[7px] -top-[7px] hidden h-3.5 w-3.5 rounded-full bg-[#F3F7FA] sm:block" />
              <span className="absolute -bottom-[7px] -left-[7px] hidden h-3.5 w-3.5 rounded-full bg-[#F3F7FA] sm:block" />

              <div className="relative h-[68px] w-[72px] overflow-hidden rounded-[4px] border border-[#cbd5e1] bg-[#e2e8f0]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={photoSrc}
                  alt="รูปถ่ายผู้สมัคร"
                  className="h-full w-full object-cover"
                />
              </div>
              <Link
                href={`/status?ref=${encodeURIComponent(record.ref)}`}
                title="สแกนหรือคลิกเพื่อตรวจสอบสถานะการสมัคร"
                className="group mt-3 flex flex-col items-center rounded-md p-1 transition hover:bg-[#eff6ff]"
              >
                {qrDataUrl ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={qrDataUrl}
                    alt="QR Code สำหรับตรวจสอบสถานะการสมัคร"
                    className="h-[64px] w-[64px] rounded-[4px] border border-[#cbd5e1] bg-white p-0.5 object-contain shadow-2xs transition group-hover:border-[#1e3a8a] group-hover:scale-105"
                  />
                ) : (
                  <Image
                    src="/assets/qr-receipt.png"
                    alt="QR Code สำหรับตรวจสอบสถานะ"
                    width={58}
                    height={59}
                    className="h-[58px] w-[58px] object-contain"
                  />
                )}
                <span className="mt-1 text-center text-[9.5px] font-medium leading-snug text-[#1e3a8a] underline-offset-2 group-hover:underline">
                  สแกน/คลิก เช็คสถานะ
                </span>
              </Link>
            </div>
          </div>
        </Card>

        {record.email && (
          <div className="mt-3 flex flex-col items-start justify-between gap-2.5 rounded-lg border border-[#bfdbfe] bg-[#eff6ff] p-3 text-[11px] text-[#1e40af] sm:flex-row sm:items-center">
            <div className="flex items-start gap-2 min-w-0">
              <span className="mt-0.5 shrink-0">✉️</span>
              <div className="space-y-0.5 leading-relaxed">
                <p className="font-bold text-[#16265E]">
                  การกีฬาแห่งประเทศไทย ได้รับข้อมูลการสมัครของท่านเรียบร้อยแล้ว
                </p>
                <p>
                  ระบบกำลังส่งสำเนาใบสมัครไปยัง <strong>{record.email}</strong> กรุณารออีเมลตอบกลับประมาณ{" "}
                  <strong>1–2 นาที</strong> (หากไม่พบในกล่องขาเข้า โปรดตรวจสอบใน{" "}
                  <strong>กล่องจดหมายขยะ / Spam</strong> หรือ <strong>Junk Mail</strong>)
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleResendEmail}
              disabled={resendingEmail || cooldownSec > 0}
              className="inline-flex h-7 shrink-0 items-center gap-1 rounded bg-[#1e40af] px-2.5 text-[10.5px] font-medium text-white transition hover:bg-[#1e3a8a] disabled:opacity-50"
            >
              {resendingEmail ? (
                <span>กำลังส่ง...</span>
              ) : cooldownSec > 0 ? (
                <span>✓ ส่งซ้ำแล้ว (รอ {cooldownSec} วิ)</span>
              ) : resendStatus === "sent" ? (
                <span>✓ ส่งซ้ำเรียบร้อย</span>
              ) : resendStatus === "error" ? (
                <span>⚠️ ส่งไม่สำเร็จ ลองใหม่</span>
              ) : (
                <span>กดส่งอีเมลอีกครั้ง</span>
              )}
            </button>
          </div>
        )}

        <p className="mt-3 text-center text-[11px] font-medium leading-relaxed text-[#dc2626]">
          * กรุณาเก็บรหัสอ้างอิงหรือดาวน์โหลดเอกสารไว้
          เพื่อใช้เป็นหลักฐานในการติดตามผล
        </p>
        <p className="mx-auto mt-1.5 max-w-[470px] text-center text-[11.5px] leading-relaxed text-[#4b5563]">
          คุณสามารถกลับมาเช็คสถานะการสมัครได้ที่หน้าเว็บไซต์ ตรวจสอบสถานะ
          โดยใช้หมายเลขบัตรประชาชน 13 หลัก
        </p>

        <div className="mt-4 flex flex-col items-center justify-center gap-2.5 sm:flex-row">
          {record.status !== "rejected" && (
            <a
              href={`/print/receipt?ref=${encodeURIComponent(record.ref)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-8 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-[4px] bg-[#1e3a8a] px-3 text-[11px] font-semibold text-white transition-colors hover:bg-[#1e40af] sm:w-auto"
            >
              <DownloadIcon className="h-3.5 w-3.5 shrink-0" />
              พิมพ์ / ดาวน์โหลดใบสมัคร (A4 PDF)
            </a>
          )}
          {record.status === "approved" && (
            <a
              href={`/print/pass?ref=${encodeURIComponent(record.ref)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-8 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-[4px] bg-[#059669] px-3 text-[11px] font-semibold text-white transition-colors hover:bg-[#047857] sm:w-auto"
            >
              <DownloadIcon className="h-3.5 w-3.5 shrink-0" />
              พิมพ์ใบยืนยันการเข้าร่วม (Pass PDF)
            </a>
          )}
          <Link
            href={`/status?ref=${encodeURIComponent(record.ref)}`}
            className="inline-flex h-8 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-[4px] border border-[#16265E] bg-white px-3 text-[11px] font-medium text-[#16265E] transition-colors hover:bg-[#eff6ff] sm:w-auto"
          >
            <svg
              className="h-3.5 w-3.5 shrink-0"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M10 19l-7-7 7-7M3 12h18"
              />
            </svg>
            ตรวจสอบสถานะการสมัคร
          </Link>
        </div>

        {/* Next Step Navigation Links */}
        <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
          <Link
            href="/courses"
            className="inline-flex h-8 items-center justify-center gap-1.5 rounded-[5px] bg-[#16265E] px-3.5 text-[11px] font-semibold text-white shadow-xs transition-colors hover:bg-[#1e3a8a]"
          >
            <span>🎓 สมัครหลักสูตรอื่นเพิ่มเติม</span>
            <span>→</span>
          </Link>
          <Link
            href="/"
            className="inline-flex h-8 items-center justify-center gap-1.5 rounded-[5px] border border-[#d1d5db] bg-white px-3 text-[11px] font-medium text-[#4b5563] transition-colors hover:bg-[#f9fafb]"
          >
            <span>🏠 กลับสู่หน้าแรก</span>
          </Link>
        </div>

        <p className="mt-5 text-center text-[10.5px] text-[#6b7280]">
          ข้อมูลส่วนบุคคลของท่านจะถูกเก็บรักษาความลับตามกฎหมาย PDPA
        </p>
      </main>

      {showSubmitPopup && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center p-4">
          <button
            type="button"
            aria-label="ปิดหน้าต่างแจ้งเตือน"
            onClick={() => setShowSubmitPopup(false)}
            className="absolute inset-0 bg-[#0f172a]/60 backdrop-blur-[2px]"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="receipt-submit-popup-title"
            className="relative w-full max-w-[440px] rounded-2xl border border-[#e2e8f0] bg-white p-5 shadow-2xl animate-in zoom-in-95 sm:p-6"
          >
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#dcfce7] text-[#16a34a]">
              <svg
                className="h-6 w-6"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2.5"
                  d="M5 13l4 4L19 7"
                />
              </svg>
            </div>

            <h2
              id="receipt-submit-popup-title"
              className="mt-3.5 text-center text-[16px] font-bold leading-snug text-[#16265E] sm:text-[17px]"
            >
              การกีฬาแห่งประเทศไทย ได้รับข้อมูลการสมัครของท่านเรียบร้อยแล้ว
            </h2>

            <p className="mt-2.5 text-center text-[12.5px] leading-relaxed text-[#334155]">
              โปรดตรวจสอบสำเนาใบสมัครในอีเมลของท่าน กรุณารออีเมลตอบกลับประมาณ{" "}
              <strong className="text-[#16265E]">1–2 นาที</strong>
            </p>
            <p className="mt-1.5 rounded-lg border border-[#fde68a] bg-[#fffbeb] px-3 py-2 text-center text-[11.5px] font-medium leading-relaxed text-[#92400e]">
              หากไม่พบในกล่องขาเข้า กรุณาตรวจสอบใน{" "}
              <strong>กล่องจดหมายขยะ (Spam / Junk Mail)</strong>
            </p>

            <div className="mt-3.5 space-y-1 rounded-lg border border-[#e2e8f0] bg-[#f8fafc] px-3.5 py-2.5 text-[11.5px] text-[#475569]">
              <div className="flex items-center justify-between gap-2">
                <span>รหัสอ้างอิงการสมัคร</span>
                <strong className="font-mono text-[#16265E]">{record.receiptNo}</strong>
              </div>
              {record.email && (
                <div className="flex items-center justify-between gap-2">
                  <span>อีเมลที่ส่งสำเนา</span>
                  <strong className="truncate text-[#1e3a8a]">{record.email}</strong>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowSubmitPopup(false)}
              className="mt-4 inline-flex h-10 w-full items-center justify-center rounded-lg bg-[#16265E] px-4 text-[13px] font-bold text-white shadow-sm transition-colors hover:bg-[#1e3a8a]"
            >
              รับทราบและดูใบรับการสมัคร
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
