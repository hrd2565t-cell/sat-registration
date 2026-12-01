"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { getCourseFiscalYear, sortCoursesChronologically, type Course } from "@/lib/courses";
import type { ApplicantRecord } from "@/lib/applications-store";
import {
  mergeTransferredTrainees,
  useAlumniCloudLoaded,
  useAlumniStore,
} from "@/lib/alumni-store";
import {
  buildAlumniTransferPreview,
  buildTraineesForTransfer,
  getTodayBangkokISO,
  inferCourseCategoryForAlumni,
  type AlumniTransferItemPayload,
  type AlumniTransferOptions,
} from "@/lib/alumni-transfer";

interface TransferResultSummary {
  courseTitle: string;
  yearBE: number;
  transferredCount: number;
  newPersonCount: number;
  returningPersonCount: number;
  skippedCount: number;
  offline?: boolean;
}

export interface TransferToAlumniModalProps {
  isOpen: boolean;
  onClose: () => void;
  courses: Course[];
  applications: ApplicantRecord[];
  initialCourseId?: number;
  onTransferred?: (result: TransferResultSummary) => void;
}

function deriveCourseYearBE(course: Course | undefined): number {
  if (!course) return 2570;
  const fy = Number(getCourseFiscalYear(course));
  return Number.isInteger(fy) && fy >= 2540 && fy <= 2650 ? fy : 2570;
}

export function TransferToAlumniModal({
  isOpen,
  onClose,
  courses,
  applications,
  initialCourseId,
  onTransferred,
}: TransferToAlumniModalProps) {
  if (!isOpen) return null;

  return (
    <TransferToAlumniModalContent
      key={String(initialCourseId ?? "auto")}
      onClose={onClose}
      courses={courses}
      applications={applications}
      initialCourseId={initialCourseId}
      onTransferred={onTransferred}
    />
  );
}

function TransferToAlumniModalContent({
  onClose,
  courses,
  applications,
  initialCourseId,
  onTransferred,
}: Omit<TransferToAlumniModalProps, "isOpen">) {
  const {
    trainees,
    refreshAlumniFromCloud,
    isCloudConfigured: cloudConfigured,
  } = useAlumniStore();
  const alumniCloudLoaded = useAlumniCloudLoaded();

  const activeCourses = useMemo(
    () => sortCoursesChronologically(courses.filter((c) => !c.isHistorical)),
    [courses]
  );

  const approvedCountByCourse = useMemo(() => {
    const map = new Map<number, number>();
    for (const app of applications) {
      if (app.status === "approved") {
        map.set(app.courseId, (map.get(app.courseId) || 0) + 1);
      }
    }
    return map;
  }, [applications]);

  const defaultCourse = useMemo(() => {
    if (typeof initialCourseId === "number") {
      const explicit = activeCourses.find((c) => c.id === initialCourseId);
      if (explicit) return explicit;
    }
    const withApproved = activeCourses.find(
      (c) => (approvedCountByCourse.get(c.id) || 0) > 0
    );
    return withApproved || activeCourses[0];
  }, [activeCourses, approvedCountByCourse, initialCourseId]);

  const initialYear = deriveCourseYearBE(defaultCourse);

  const [selectedCourseId, setSelectedCourseId] = useState<number>(
    () => defaultCourse?.id ?? 0
  );
  const [courseTitle, setCourseTitle] = useState<string>(
    () => defaultCourse?.shortTitle || defaultCourse?.title || ""
  );
  const [yearBE, setYearBE] = useState<string>(() => String(initialYear));
  const [batch, setBatch] = useState<string>(() => `รุ่นปี พ.ศ. ${initialYear}`);
  const [courseCategory, setCourseCategory] = useState<string>(() =>
    inferCourseCategoryForAlumni(defaultCourse?.title || "")
  );
  const [passedDate, setPassedDate] = useState<string>(() => getTodayBangkokISO());

  const [searchQuery, setSearchQuery] = useState("");
  const [deselectedRefs, setDeselectedRefs] = useState<Set<string>>(() => new Set());
  const [isRefreshingCloud, setIsRefreshingCloud] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const isSubmittingRef = useRef(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [resultSummary, setResultSummary] = useState<TransferResultSummary | null>(null);

  const selectedCourse = useMemo(
    () => activeCourses.find((c) => c.id === selectedCourseId),
    [activeCourses, selectedCourseId]
  );

  const handleCourseChange = (nextIdStr: string) => {
    const nextId = Number(nextIdStr);
    const nextCourse = activeCourses.find((c) => c.id === nextId);
    const nextYear = deriveCourseYearBE(nextCourse);

    setSelectedCourseId(nextId);
    setCourseTitle(nextCourse?.shortTitle || nextCourse?.title || "");
    setYearBE(String(nextYear));
    setBatch(`รุ่นปี พ.ศ. ${nextYear}`);
    setCourseCategory(inferCourseCategoryForAlumni(nextCourse?.title || ""));
    setDeselectedRefs(new Set());
    setResultSummary(null);
    setErrorMsg("");
  };

  const approvedForCourse = useMemo(
    () =>
      applications.filter(
        (app) => app.courseId === selectedCourseId && app.status === "approved"
      ),
    [applications, selectedCourseId]
  );

  const parsedYearBE = useMemo(() => {
    const num = Number(yearBE);
    return Number.isInteger(num) && num >= 2540 && num <= 2650 ? num : 2570;
  }, [yearBE]);

  const transferOptions = useMemo<AlumniTransferOptions>(
    () => ({
      courseId: selectedCourseId,
      courseTitle: courseTitle.trim() || selectedCourse?.title || "",
      yearBE: parsedYearBE,
      courseCategory,
      batch: batch.trim() || `รุ่นปี พ.ศ. ${parsedYearBE}`,
      passedDate: passedDate.trim() || getTodayBangkokISO(),
    }),
    [selectedCourseId, courseTitle, selectedCourse?.title, parsedYearBE, courseCategory, batch, passedDate]
  );

  const previewRows = useMemo(
    () => buildAlumniTransferPreview(approvedForCourse, trainees, transferOptions),
    [approvedForCourse, trainees, transferOptions]
  );

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return previewRows;
    return previewRows.filter(
      (r) =>
        r.cleanFullName.toLowerCase().includes(q) ||
        r.ref.toLowerCase().includes(q) ||
        r.affiliation.toLowerCase().includes(q) ||
        r.affiliationGroup.toLowerCase().includes(q) ||
        (r.existingPersonnelId && r.existingPersonnelId.toLowerCase().includes(q))
    );
  }, [previewRows, searchQuery]);

  const eligibleRows = useMemo(
    () => previewRows.filter((r) => r.matchStatus !== "already_synced"),
    [previewRows]
  );

  const selectedRows = useMemo(
    () => eligibleRows.filter((r) => !deselectedRefs.has(r.ref)),
    [eligibleRows, deselectedRefs]
  );

  const selectedNewCount = useMemo(
    () => selectedRows.filter((r) => r.matchStatus === "new").length,
    [selectedRows]
  );
  const selectedReturningCount = useMemo(
    () => selectedRows.filter((r) => r.matchStatus === "returning").length,
    [selectedRows]
  );
  const alreadySyncedCount = useMemo(
    () => previewRows.filter((r) => r.matchStatus === "already_synced").length,
    [previewRows]
  );

  const toggleRef = (ref: string) => {
    setDeselectedRefs((prev) => {
      const next = new Set(prev);
      if (next.has(ref)) {
        next.delete(ref);
      } else {
        next.add(ref);
      }
      return next;
    });
  };

  const handleSelectAllEligible = () => {
    setDeselectedRefs(new Set());
  };

  const handleClearAllEligible = () => {
    setDeselectedRefs(new Set(eligibleRows.map((r) => r.ref)));
  };

  const handleRefreshCloud = async () => {
    if (isRefreshingCloud) return;
    setIsRefreshingCloud(true);
    try {
      await refreshAlumniFromCloud();
    } finally {
      setIsRefreshingCloud(false);
    }
  };

  const handleConfirmTransfer = async () => {
    if (isSubmittingRef.current) return;
    setErrorMsg("");

    if (!alumniCloudLoaded) {
      setErrorMsg("กำลังโหลดฐานข้อมูลทำเนียบล่าสุดจาก Cloud กรุณารอสักครู่");
      return;
    }
    if (!selectedCourseId || !courseTitle.trim()) {
      setErrorMsg("กรุณาเลือกหลักสูตรและระบุชื่อหลักสูตรสำหรับบันทึกในทำเนียบ");
      return;
    }
    const numericYear = Number(yearBE);
    if (!Number.isInteger(numericYear) || numericYear < 2540 || numericYear > 2650) {
      setErrorMsg("ปีงบประมาณ พ.ศ. ต้องเป็นตัวเลขระหว่าง 2540 – 2650");
      return;
    }
    if (selectedRows.length === 0) {
      setErrorMsg("กรุณาเลือกผู้ผ่านการอบรมที่ต้องการโอนอย่างน้อย 1 รายการ");
      return;
    }

    isSubmittingRef.current = true;
    setIsSubmitting(true);

    try {
      const items: AlumniTransferItemPayload[] = selectedRows.map((row) => ({
        ref: row.ref,
        name: row.applicantName,
        idCard: row.idCard,
        phone: row.phone,
        email: row.email,
        affiliation:
          row.affiliation && row.affiliation !== row.affiliationGroup
            ? `${row.affiliationGroup} (${row.affiliation})`
            : row.affiliationGroup,
        position: row.position,
        candidateOrder: row.candidateOrder,
      }));

      const res = await fetch("/api/admin/transfer-alumni", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          courseId: selectedCourseId,
          courseTitle: courseTitle.trim(),
          yearBE: numericYear,
          courseCategory,
          batch: batch.trim() || `รุ่นปี พ.ศ. ${numericYear}`,
          passedDate: passedDate.trim() || getTodayBangkokISO(),
          items,
        }),
      });

      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        offline?: boolean;
        error?: string;
        transferredCount?: number;
        newPersonCount?: number;
        returningPersonCount?: number;
        skippedCount?: number;
        insertedTrainees?: import("@/lib/alumni-store").HistoricalTrainee[];
      } | null;

      if (res.status === 503 && data?.offline && !cloudConfigured) {
        const localRes = buildTraineesForTransfer(items, trainees, {
          courseId: selectedCourseId,
          courseTitle: courseTitle.trim(),
          yearBE: numericYear,
          courseCategory,
          batch: batch.trim() || `รุ่นปี พ.ศ. ${numericYear}`,
          passedDate: passedDate.trim() || getTodayBangkokISO(),
        });
        mergeTransferredTrainees(localRes.toInsert);
        setDeselectedRefs(new Set());
        const summary: TransferResultSummary = {
          courseTitle: courseTitle.trim(),
          yearBE: numericYear,
          transferredCount: localRes.toInsert.length,
          newPersonCount: localRes.newPersonCount,
          returningPersonCount: localRes.returningPersonCount,
          skippedCount: localRes.skippedCount,
          offline: true,
        };
        setResultSummary(summary);
        onTransferred?.(summary);
        return;
      }

      if (!res.ok || !data?.ok) {
        setErrorMsg(
          data?.error || "ไม่สามารถโอนรายชื่อเข้าทำเนียบ /alumni ได้ กรุณาลองใหม่อีกครั้ง"
        );
        return;
      }

      if (Array.isArray(data.insertedTrainees) && data.insertedTrainees.length > 0) {
        mergeTransferredTrainees(data.insertedTrainees);
      }

      setDeselectedRefs(new Set());
      const summary: TransferResultSummary = {
        courseTitle: courseTitle.trim(),
        yearBE: numericYear,
        transferredCount: data.transferredCount ?? 0,
        newPersonCount: data.newPersonCount ?? 0,
        returningPersonCount: data.returningPersonCount ?? 0,
        skippedCount: data.skippedCount ?? 0,
      };
      setResultSummary(summary);
      onTransferred?.(summary);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "เกิดข้อผิดพลาดในการเชื่อมต่อเซิร์ฟเวอร์"
      );
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 sm:p-4 backdrop-blur-xs print:hidden"
      role="dialog"
      aria-modal="true"
      aria-labelledby="transfer-alumni-modal-title"
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-gray-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-gray-200 bg-linear-to-r from-[#0f766e] to-[#16265E] px-4 py-3.5 text-white sm:px-5">
          <div className="min-w-0">
            <h3
              id="transfer-alumni-modal-title"
              className="flex items-center gap-2 text-sm font-bold sm:text-base"
            >
              <span>🎓</span>
              <span>โอนรายชื่อผู้ผ่านการอบรมเข้าทำเนียบบุคลากร (/alumni)</span>
            </h3>
            <p className="mt-0.5 text-[11px] text-white/80">
              ดึงเฉพาะผู้ผ่านการคัดเลือก (ตัวจริง) ตรวจจับศิษย์เก่าอัตโนมัติ และป้องกันข้อมูลซ้ำบน Cloud
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-white/15 px-2.5 py-1 text-xs font-bold text-white transition-colors hover:bg-white/25 cursor-pointer"
            aria-label="ปิดหน้าต่าง"
          >
            ✕ ปิด
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          {/* Cloud Status / Loading Banner */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-2 text-[11.5px] text-blue-950">
            <div className="flex items-center gap-2">
              <span>{alumniCloudLoaded ? "☁️" : "⏳"}</span>
              <span>
                {alumniCloudLoaded
                  ? `เชื่อมต่อฐานทำเนียบล่าสุดแล้ว (${trainees.length.toLocaleString()} รายการในระบบ)`
                  : "กำลังดึงฐานข้อมูลทำเนียบล่าสุดจาก Cloud เพื่อตรวจรายชื่อซ้ำ..."}
              </span>
            </div>
            <button
              type="button"
              onClick={handleRefreshCloud}
              disabled={isRefreshingCloud}
              className="rounded border border-blue-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-blue-900 transition-colors hover:bg-blue-100 disabled:opacity-50 cursor-pointer"
            >
              {isRefreshingCloud ? "กำลังรีเฟรช..." : "🔄 รีเฟรชทำเนียบ"}
            </button>
          </div>

          {/* Course & Cohort Configuration */}
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-gray-200 bg-gray-50/70 p-3.5 sm:grid-cols-12">
            <div className="sm:col-span-12">
              <label className="mb-1 block text-[11.5px] font-bold text-gray-700">
                1. เลือกหลักสูตรที่ต้องการโอนเข้าทำเนียบ
              </label>
              <select
                value={String(selectedCourseId)}
                onChange={(e) => handleCourseChange(e.target.value)}
                className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs font-medium text-gray-900 focus:border-[#0f766e] focus:outline-hidden"
              >
                {activeCourses.map((c) => {
                  const approvedCount = approvedCountByCourse.get(c.id) || 0;
                  return (
                    <option key={c.id} value={String(c.id)}>
                      หลักสูตรที่ {c.id}: {c.title} (ผ่านคัดเลือก {approvedCount} คน)
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="sm:col-span-6">
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="text-[11px] font-bold text-gray-700">
                  ชื่อหลักสูตรที่บันทึกในทำเนียบ
                </label>
                {selectedCourse?.shortTitle &&
                  selectedCourse.shortTitle !== selectedCourse.title && (
                    <div className="flex items-center gap-1 text-[10px]">
                      <button
                        type="button"
                        onClick={() => setCourseTitle(selectedCourse.shortTitle || selectedCourse.title)}
                        className="rounded bg-white px-1.5 py-0.5 border border-gray-300 text-gray-700 hover:bg-gray-100 cursor-pointer"
                      >
                        ใช้ชื่อย่อ
                      </button>
                      <button
                        type="button"
                        onClick={() => setCourseTitle(selectedCourse.title)}
                        className="rounded bg-white px-1.5 py-0.5 border border-gray-300 text-gray-700 hover:bg-gray-100 cursor-pointer"
                      >
                        ใช้ชื่อเต็ม
                      </button>
                    </div>
                  )}
              </div>
              <input
                type="text"
                value={courseTitle}
                onChange={(e) => setCourseTitle(e.target.value)}
                maxLength={300}
                placeholder="ระบุชื่อหลักสูตรหรือรหัสย่อ"
                className="w-full rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-900 focus:border-[#0f766e] focus:outline-hidden"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-[11px] font-bold text-gray-700">
                ปีงบประมาณ (พ.ศ.)
              </label>
              <input
                type="number"
                min={2540}
                max={2650}
                value={yearBE}
                onChange={(e) => setYearBE(e.target.value)}
                className="w-full rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-xs font-mono text-gray-900 focus:border-[#0f766e] focus:outline-hidden"
              />
            </div>

            <div className="sm:col-span-4">
              <label className="mb-1 block text-[11px] font-bold text-gray-700">
                รุ่น / Cohort
              </label>
              <input
                type="text"
                value={batch}
                onChange={(e) => setBatch(e.target.value)}
                maxLength={100}
                placeholder={`รุ่นปี พ.ศ. ${parsedYearBE}`}
                className="w-full rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-900 focus:border-[#0f766e] focus:outline-hidden"
              />
            </div>

            <div className="sm:col-span-6">
              <label className="mb-1 block text-[11px] font-bold text-gray-700">
                หมวดหมู่หลักสูตร
              </label>
              <select
                value={courseCategory}
                onChange={(e) => setCourseCategory(e.target.value)}
                className="w-full rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-900 focus:border-[#0f766e] focus:outline-hidden"
              >
                <option value="ผู้บริหารกีฬา">ผู้บริหารกีฬา</option>
                <option value="ผู้ฝึกสอนกีฬา">ผู้ฝึกสอนกีฬา</option>
                <option value="อื่นๆ">อื่นๆ</option>
              </select>
            </div>

            <div className="sm:col-span-6">
              <label className="mb-1 block text-[11px] font-bold text-gray-700">
                วันที่สำเร็จการอบรม
              </label>
              <input
                type="date"
                value={passedDate}
                onChange={(e) => setPassedDate(e.target.value)}
                className="w-full rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-xs font-mono text-gray-900 focus:border-[#0f766e] focus:outline-hidden"
              />
            </div>
          </div>

          {/* Result Summary Banner */}
          {resultSummary && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs text-emerald-950">
              <div>
                <p className="font-bold text-emerald-900">
                  ✅ โอนรายชื่อเข้าทำเนียบ /alumni สำเร็จ {resultSummary.transferredCount} คน
                  {resultSummary.offline ? " (บันทึกโหมดออฟไลน์)" : ""}
                </p>
                <p className="mt-0.5 text-[11px] text-emerald-800">
                  หลักสูตร &ldquo;{resultSummary.courseTitle}&rdquo; ปี พ.ศ. {resultSummary.yearBE} · บุคคลใหม่ {resultSummary.newPersonCount} คน · ศิษย์เก่าอบรมเพิ่ม {resultSummary.returningPersonCount} คน
                  {resultSummary.skippedCount > 0
                    ? ` · ข้ามข้อมูลที่มีอยู่แล้ว ${resultSummary.skippedCount} คน`
                    : ""}
                </p>
              </div>
              <Link
                href="/alumni"
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f766e] px-3 py-1.5 text-xs font-bold text-white shadow-xs transition-colors hover:bg-[#115e59]"
              >
                <span>เปิดดูในทำเนียบ /alumni</span>
                <span>→</span>
              </Link>
            </div>
          )}

          {/* Error Banner */}
          {errorMsg && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800">
              ⚠️ {errorMsg}
            </div>
          )}

          {/* Summary KPI Strip & Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="rounded-full border border-gray-200 bg-gray-100 px-2.5 py-1 font-semibold text-gray-800">
                ผ่านคัดเลือก: {previewRows.length} คน
              </span>
              <span className="rounded-full border border-teal-200 bg-teal-50 px-2.5 py-1 font-bold text-teal-900">
                เลือกโอนรอบนี้: {selectedRows.length} คน
              </span>
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-800">
                🟢 บุคคลใหม่ {selectedNewCount}
              </span>
              <span className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 font-semibold text-blue-800">
                🔵 ศิษย์เก่าเพิ่มหลักสูตร {selectedReturningCount}
              </span>
              <span className="rounded-full border border-gray-200 bg-gray-50 px-2.5 py-1 font-medium text-gray-600">
                ⚪ โอนแล้ว {alreadySyncedCount}
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleSelectAllEligible}
                disabled={eligibleRows.length === 0}
                className="rounded-md border border-gray-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-40 cursor-pointer"
              >
                เลือกทั้งหมดที่โอนได้
              </button>
              <button
                type="button"
                onClick={handleClearAllEligible}
                disabled={eligibleRows.length === 0}
                className="rounded-md border border-gray-300 bg-white px-2.5 py-1 text-[11px] font-medium text-gray-600 hover:bg-gray-50 disabled:opacity-40 cursor-pointer"
              >
                ล้างการเลือก
              </button>
            </div>
          </div>

          {/* Search */}
          {previewRows.length > 0 && (
            <div>
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ค้นหาชื่อ, รหัสใบสมัคร, สังกัด หรือรหัสประจำตัวบุคลากร..."
                className="w-full rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs text-gray-800 focus:border-[#0f766e] focus:outline-hidden"
              />
            </div>
          )}

          {/* Checklist Table */}
          {previewRows.length === 0 ? (
            <div className="rounded-xl border border-dashed border-gray-300 bg-gray-50/60 px-4 py-10 text-center">
              <p className="text-sm font-bold text-gray-700">
                ยังไม่มีผู้สมัครที่สถานะ &ldquo;ผ่านการคัดเลือก (ตัวจริง)&rdquo; ในหลักสูตรนี้
              </p>
              <p className="mt-1 text-xs text-gray-500">
                กรุณาอนุมัติผู้สมัครในหน้าจัดการผู้สมัคร หรือเลือกหลักสูตรอื่นจากด้านบน
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-gray-200">
              <table className="w-full min-w-[660px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-gray-200 bg-[#EEF2F7] text-[11px] font-bold text-gray-800">
                    <th className="w-10 px-2.5 py-2 text-center">โอน</th>
                    <th className="w-12 px-2 py-2 text-center">ลำดับ</th>
                    <th className="px-2.5 py-2">ชื่อ-นามสกุล / รหัสใบสมัคร</th>
                    <th className="px-2.5 py-2">เลขบัตร (Mask)</th>
                    <th className="px-2.5 py-2">กลุ่มเป้าหมาย &amp; สังกัด</th>
                    <th className="px-2.5 py-2">สถานะเทียบทำเนียบ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 bg-white">
                  {filteredRows.map((row, idx) => {
                    const isSynced = row.matchStatus === "already_synced";
                    const checked = !isSynced && !deselectedRefs.has(row.ref);

                    return (
                      <tr
                        key={row.ref}
                        className={`transition-colors ${
                          isSynced
                            ? "bg-gray-50/70 text-gray-400"
                            : checked
                            ? "bg-teal-50/25 hover:bg-teal-50/50"
                            : "hover:bg-gray-50"
                        }`}
                      >
                        <td className="px-2.5 py-2 text-center">
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={isSynced}
                            onChange={() => toggleRef(row.ref)}
                            aria-label={`เลือกโอน ${row.cleanFullName}`}
                            className="h-4 w-4 rounded border-gray-300 accent-[#0f766e] cursor-pointer disabled:cursor-not-allowed"
                          />
                        </td>
                        <td className="px-2 py-2 text-center font-mono text-[11px] text-gray-500">
                          {row.candidateOrder ?? idx + 1}
                        </td>
                        <td className="px-2.5 py-2">
                          <p className="font-bold text-gray-900">{row.cleanFullName}</p>
                          <p className="text-[10.5px] font-mono text-gray-500">
                            {row.ref}
                            {row.position ? ` · ${row.position}` : ""}
                          </p>
                        </td>
                        <td className="px-2.5 py-2 font-mono text-[11px] text-gray-600">
                          {row.maskedIdCard}
                        </td>
                        <td className="px-2.5 py-2">
                          <p className="text-[11px] font-semibold text-[#16265E]">
                            {row.affiliationGroup}
                          </p>
                          <p className="text-[10.5px] text-gray-600">
                            {row.affiliation}
                          </p>
                        </td>
                        <td className="px-2.5 py-2">
                          {row.matchStatus === "new" && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10.5px] font-bold text-emerald-800">
                              🟢 บุคคลใหม่
                            </span>
                          )}
                          {row.matchStatus === "returning" && (
                            <div className="space-y-0.5">
                              <span className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10.5px] font-bold text-blue-800">
                                🔵 ศิษย์เก่า ({row.existingPersonnelId || "รหัสเดิม"})
                              </span>
                              <p className="text-[10px] text-blue-700">
                                เคยอบรมแล้ว {row.priorCourseCount} หลักสูตร
                              </p>
                            </div>
                          )}
                          {row.matchStatus === "already_synced" && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-gray-200 bg-gray-100 px-2 py-0.5 text-[10.5px] font-semibold text-gray-600">
                              ⚪ โอนเข้าทำเนียบแล้ว
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {filteredRows.length === 0 && (
                    <tr>
                      <td
                        colSpan={6}
                        className="px-4 py-6 text-center text-xs text-gray-500"
                      >
                        ไม่พบรายชื่อที่ตรงกับคำค้นหา
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-200 bg-gray-50 px-4 py-3 sm:px-5">
          <p className="text-[11px] text-gray-600">
            หมายเหตุ: เอาเครื่องหมายถูกออกได้หากผู้สมัครสละสิทธิ์หรือไม่สำเร็จการอบรมตามเกณฑ์เวลาเรียน
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-gray-300 bg-white px-3.5 py-2 text-xs font-semibold text-gray-700 transition-colors hover:bg-gray-100 cursor-pointer"
            >
              ปิดหน้าต่าง
            </button>
            <button
              type="button"
              onClick={handleConfirmTransfer}
              disabled={
                isSubmitting ||
                !alumniCloudLoaded ||
                selectedRows.length === 0
              }
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f766e] px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-[#115e59] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
            >
              <span>{isSubmitting ? "⏳ กำลังโอนขึ้น Cloud..." : "🎓 ยืนยันโอนเข้าทำเนียบ"}</span>
              {!isSubmitting && selectedRows.length > 0 && (
                <span>({selectedRows.length} คน)</span>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
