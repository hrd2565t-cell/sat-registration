"use client";

import Link from "next/link";
import { useEffect } from "react";
import type { Course } from "@/lib/courses";
import {
  TARGET_GROUPS,
  getAllowedTargetGroupsForCourse,
  getCourseScheduleDates,
  getCourseDocumentConfig,
  SAKA_ASSOCIATION_HINT,
} from "@/lib/courses";
import { useCourses } from "@/lib/courses-store";
import { useApplications } from "@/lib/applications-store";
import { CourseGuidelinesSection } from "@/components/course/course-guidelines-section";

interface CourseDetailDialogProps {
  course: Course | null;
  onClose: () => void;
  onSelectRegister?: (courseId: number) => void;
}

export function CourseDetailDialog({
  course,
  onClose,
  onSelectRegister,
}: CourseDetailDialogProps) {
  const { courses } = useCourses();
  const { applications } = useApplications();

  useEffect(() => {
    if (!course) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [course, onClose]);

  if (!course) return null;

  const applicantCount = applications.filter(
    (a) => a.courseId === course.id && a.status !== "rejected"
  ).length;
  const matchCap = course.seats.match(/(\d+)/);
  const cap = matchCap ? parseInt(matchCap[1], 10) : 40;
  const isClosed = course.status === "full";
  const isOver = applicantCount >= cap;
  const schedule = getCourseScheduleDates(course, courses);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="course-detail-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5"
    >
      {/* Backdrop */}
      <button
        type="button"
        aria-label="ปิดหน้าต่าง"
        onClick={onClose}
        className="fixed inset-0 bg-[#0f172a]/60 backdrop-blur-[2px] transition-opacity"
      />

      {/* Modal Dialog Card */}
      <div className="relative flex max-h-[92dvh] w-full max-w-[720px] flex-col overflow-hidden rounded-2xl border border-[#e2e8f0] bg-white shadow-2xl animate-in fade-in zoom-in-95 duration-200">
        {/* Header Bar */}
        <div className="relative border-b border-[#e2e8f0] bg-gradient-to-r from-[#0f1f4b] via-[#16265E] to-[#1e3a8a] px-5 py-4 text-white sm:px-6">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0 pr-6">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center rounded-full bg-white/20 px-2.5 py-0.5 text-[11px] font-medium backdrop-blur-sm">
                  กกท. • SAT Course #{course.id}
                </span>
                {isClosed ? (
                  <span className="inline-flex items-center rounded-full bg-[#ef4444] px-2.5 py-0.5 text-[11px] font-semibold text-white shadow-sm">
                    ● ปิดรับสมัครแล้ว
                  </span>
                ) : isOver ? (
                  <span className="inline-flex items-center rounded-full bg-blue-500/90 px-2.5 py-0.5 text-[11px] font-semibold text-white shadow-sm">
                    ● เปิดรับสมัครตามกำหนดเวลา (สมัครแล้ว {applicantCount}/{cap} คน)
                  </span>
                ) : (
                  <span className="inline-flex items-center rounded-full bg-[#10b981] px-2.5 py-0.5 text-[11px] font-semibold text-white shadow-sm">
                    ● เปิดรับสมัคร (สมัครแล้ว {applicantCount}/{cap} คน)
                  </span>
                )}
              </div>
              <h2
                id="course-detail-title"
                className="mt-2 text-[17px] font-bold leading-snug sm:text-[19px]"
              >
                {course.title}
              </h2>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="ปิด"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10 text-white/80 transition-colors hover:bg-white/20 hover:text-white"
            >
              <svg className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
                <path
                  fillRule="evenodd"
                  d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z"
                  clipRule="evenodd"
                />
              </svg>
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6 space-y-6 text-[#1f2937]">
          {/* 3-Step Schedule Strip */}
          <div className="grid grid-cols-1 gap-2.5 rounded-xl border border-[#bfdbfe] bg-gradient-to-r from-[#eff6ff] via-[#f8fafc] to-[#f0fdf4] p-3.5 text-[12.5px] sm:grid-cols-3">
            <div className="flex items-start gap-2 rounded-lg border border-[#dbeafe] bg-white px-3 py-2 shadow-2xs">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#1869bc] text-white text-xs font-bold">
                📥
              </span>
              <div>
                <p className="text-[11px] font-semibold text-[#1869bc]">
                  1. เปิดรับสมัคร
                </p>
                <p className="font-bold text-[#1e3a8a]">
                  {schedule.registrationDate}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-2 rounded-lg border border-[#fecaca] bg-white px-3 py-2 shadow-2xs">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#c4080f] text-white text-xs font-bold">
                📣
              </span>
              <div>
                <p className="text-[11px] font-semibold text-[#c4080f]">
                  2. วันประกาศผล
                </p>
                <p className="font-bold text-[#991b1b]">
                  {schedule.resultDate}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-2 rounded-lg border border-[#bbf7d0] bg-white px-3 py-2 shadow-2xs">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#16803c] text-white text-xs font-bold">
                🎓
              </span>
              <div>
                <p className="text-[11px] font-semibold text-[#16803c]">
                  3. ช่วงเวลาจัดอบรม
                </p>
                <p className="font-bold text-[#166534]">{course.date}</p>
              </div>
            </div>
          </div>

          {/* Official Signed Announcement Notice (if published by Governor) */}
          {course.announcementFile?.dataUrl && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-300 bg-emerald-50/80 p-3 text-xs text-emerald-950">
              <div className="flex items-center gap-2">
                <span className="text-xl">📢</span>
                <div>
                  <p className="font-bold text-emerald-900">
                    ประกาศรายชื่อผู้มีสิทธิ์เข้ารับการฝึกอบรมฉบับทางการ (PDF ลงนามแล้ว)
                  </p>
                  <p className="text-[10.5px] text-emerald-700">
                    {course.announcementFile.name} {course.announcementFile.fileSize ? `(${course.announcementFile.fileSize})` : ""}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={`/api/announcements/${course.id}?download=1`}
                  download={course.announcementFile.name}
                  className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white shadow-xs hover:bg-emerald-800 transition active:scale-95"
                >
                  ⬇️ ดาวน์โหลด PDF
                </a>
                <Link
                  href={`/announcements?course=${course.id}`}
                  onClick={onClose}
                  className="rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-50 transition"
                >
                  ดูบอร์ดประกาศ
                </Link>
              </div>
            </div>
          )}

          {/* Quick Info Grid */}
          <div className="grid grid-cols-1 gap-2.5 rounded-xl border border-[#e2e8f0] bg-[#f8fafc] p-3.5 text-[12.5px] sm:grid-cols-2">
            <div className="flex items-start gap-2">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#dbeafe] text-[#1e40af]">
                📍
              </span>
              <div>
                <p className="text-[11px] font-medium text-[#6b7280]">สถานที่จัดอบรม</p>
                <p className="font-semibold text-[#1e293b]">{course.location}</p>
              </div>
            </div>

            <div className="flex items-start gap-2">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#dbeafe] text-[#1e40af]">
                👥
              </span>
              <div>
                <p className="text-[11px] font-medium text-[#6b7280]">จำนวนที่เปิดรับ</p>
                <p className="font-semibold text-[#1e293b]">{course.seats}</p>
              </div>
            </div>
          </div>

          {course.warningMessage && (
            <div className="flex items-start gap-2.5 rounded-xl border border-[#fed7aa] bg-[#fffbeb] p-3 text-[12.5px] text-[#9a3412]">
              <span className="text-base shrink-0">⚠️</span>
              <div>
                <span className="font-bold">ข้อกำหนดเฉพาะ: </span>
                {course.warningMessage}
              </div>
            </div>
          )}

          {/* Section: หลักเกณฑ์การรับสมัครและเอกสารประกอบ (อ่าน/ดาวน์โหลด) */}
          <CourseGuidelinesSection course={course} variant="dialog" />

          {/* Section: วัตถุประสงค์หลักสูตร */}
          {course.courseObjective && (
            <section className="space-y-2">
              <div className="flex items-center gap-2 border-b border-[#e2e8f0] pb-1.5">
                <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[#e0e7ff] text-[#4338ca] text-xs">
                  🎯
                </span>
                <h3 className="text-[14.5px] font-bold text-[#16265E]">
                  วัตถุประสงค์ของหลักสูตร
                </h3>
              </div>
              <p className="text-[13px] leading-relaxed text-[#374151] pl-1">
                {course.courseObjective}
              </p>
            </section>
          )}

          {/* Section: คุณสมบัติของผู้สมัคร */}
          {course.qualifications && course.qualifications.length > 0 && (
            <section className="space-y-2.5">
              <div className="flex items-center gap-2 border-b border-[#e2e8f0] pb-1.5">
                <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[#dcfce7] text-[#15803d] text-xs">
                  📋
                </span>
                <h3 className="text-[14.5px] font-bold text-[#16265E]">
                  คุณสมบัติของผู้สมัครเข้ารับการอบรม
                </h3>
              </div>
              <ul className="space-y-2 pl-1">
                {course.qualifications.map((q, idx) => (
                  <li key={idx} className="flex items-start gap-2.5 text-[13px] leading-relaxed text-[#374151]">
                    <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#10b981]/15 text-[#059669]">
                      <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="3">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                      </svg>
                    </span>
                    <span>{q}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Section: สิทธิประโยชน์และสิ่งที่ กกท. สนับสนุน */}
          {(course.satSupport || course.expensesPolicy) && (
            <section className="space-y-2.5 rounded-xl border border-[#bae6fd] bg-gradient-to-br from-[#f0f9ff] to-[#f8fafc] p-3.5">
              <div className="flex items-center gap-2 border-b border-[#e0f2fe] pb-1.5">
                <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[#0284c7] text-white text-xs">
                  🎁
                </span>
                <h3 className="text-[14.5px] font-bold text-[#0369a1]">
                  สิทธิประโยชน์และสิ่งที่ กกท. ให้การสนับสนุน
                </h3>
              </div>

              {course.satSupport && course.satSupport.length > 0 && (
                <ul className="space-y-2 pl-1">
                  {course.satSupport.map((item, idx) => (
                    <li key={idx} className="flex items-start gap-2.5 text-[13px] leading-relaxed text-[#334155]">
                      <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#0284c7]/15 text-[#0284c7]">
                        <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="3">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                        </svg>
                      </span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              )}

              {course.expensesPolicy && (
                <div className="mt-2.5 flex items-start gap-2 rounded-lg border border-[#fde68a] bg-[#fffbeb] p-2.5 text-[12px] text-[#92400e]">
                  <span className="text-sm shrink-0">ℹ️</span>
                  <div className="leading-relaxed">
                    <span className="font-bold">ค่าใช้จ่ายนอกเหนือการสนับสนุน: </span>
                    {course.expensesPolicy}
                  </div>
                </div>
              )}
            </section>
          )}

          {/* Section: สัดส่วนกลุ่มเป้าหมาย (5 กลุ่ม) */}
          {course.targetQuotas && (() => {
            const allowedGroups = getAllowedTargetGroupsForCourse(course);
            const isAllOpen = allowedGroups.length === TARGET_GROUPS.length;
            return (
              <section className="space-y-2.5">
                <div className="flex items-center justify-between border-b border-[#e2e8f0] pb-1.5">
                  <div className="flex items-center gap-2">
                    <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[#fef3c7] text-[#b45309] text-xs">
                      📊
                    </span>
                    <h3 className="text-[14.5px] font-bold text-[#16265E]">
                      สัดส่วนเป้าหมายผู้เข้ารับการอบรม (5 กลุ่มเป้าหมาย)
                    </h3>
                  </div>
                  <span className="text-[11px] text-[#6b7280]">
                    รวมเป้าหมาย {Object.values(course.targetQuotas).reduce((a, b) => a + b, 0)} คน
                  </span>
                </div>

                <div className="rounded-lg border border-[#dbeafe] bg-[#eff6ff]/70 px-3 py-2 text-[11.5px]">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-semibold text-[#1e3a8a]">
                      กลุ่มเป้าหมายที่เปิดรับในหน้าสมัคร ({isAllOpen ? "ครบทั้ง 5 กลุ่ม" : `${allowedGroups.length} กลุ่ม`}):
                    </span>
                    {allowedGroups.map((tg) => (
                      <span
                        key={tg.key}
                        className="inline-flex items-center rounded-full border border-[#93c5fd] bg-white px-2.5 py-0.5 text-[11px] font-semibold text-[#1d4ed8]"
                      >
                        ✓ {tg.label}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[12px]">
                  {TARGET_GROUPS.map((tg) => {
                    const quota = course.targetQuotas?.[tg.key] ?? 0;
                    const isOpen = quota > 0;
                    return (
                      <div
                        key={tg.key}
                        className={`flex items-center justify-between rounded-lg border px-3 py-2 ${
                          isOpen
                            ? "border-[#dbeafe] bg-[#f8fbff]"
                            : "border-[#e2e8f0] bg-[#f8fafc] opacity-65"
                        }`}
                      >
                        <span
                          className={`font-medium truncate pr-2 ${
                            isOpen ? "text-[#1e293b]" : "text-[#64748b]"
                          }`}
                        >
                          {tg.label}
                        </span>
                        <span
                          className={`shrink-0 font-bold px-2 py-0.5 rounded-full text-[11px] ${
                            isOpen
                              ? "text-[#1e3a8a] bg-[#dbeafe]"
                              : "text-[#64748b] bg-[#e2e8f0]"
                          }`}
                        >
                          {isOpen ? `${quota} คน` : "ไม่เปิดรับ"}
                        </span>
                      </div>
                    );
                  })}
                </div>
                <p className="text-[11px] text-[#94a3b8] italic">
                  *หมายเหตุ: สัดส่วนเป็นเป้าหมายเชิงแนวทาง คณะกรรมการอาจพิจารณาปรับเกลี่ยตามความเหมาะสมของผู้สมัครจริง
                </p>
              </section>
            );
          })()}

          {/* Section: เอกสารประกอบการสมัคร */}
          {(() => {
            const docConfig = getCourseDocumentConfig(course);
            const baseDocs = course.requiredDocuments || [];
            const hasExplicitSaka = baseDocs.some(
              (doc) => doc.includes("ส.ฬ.") || doc.includes("ส.ฬ")
            );
            const showAutoSakaNote = docConfig.saka.enabled && !hasExplicitSaka;

            if (baseDocs.length === 0 && !showAutoSakaNote) return null;

            return (
              <section className="space-y-2.5">
                <div className="flex items-center gap-2 border-b border-[#e2e8f0] pb-1.5">
                  <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[#f3e8ff] text-[#7e22ce] text-xs">
                    📂
                  </span>
                  <h3 className="text-[14.5px] font-bold text-[#16265E]">
                    เอกสารและหลักฐานประกอบการสมัคร
                  </h3>
                </div>
                <ul className="space-y-2 pl-1">
                  {baseDocs.map((doc, idx) => (
                    <li key={idx} className="flex items-start gap-2.5 text-[13px] leading-relaxed text-[#374151]">
                      <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center text-[#7e22ce]">
                        <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                        </svg>
                      </span>
                      <span>{doc}</span>
                    </li>
                  ))}

                  {showAutoSakaNote && (
                    <li className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50/60 p-2.5 text-[13px] leading-relaxed text-[#374151]">
                      <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center text-[#b45309]">
                        <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                        </svg>
                      </span>
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-[#1e293b]">
                            {docConfig.saka.label || "สำเนาใบ ส.ฬ. 8"}
                          </span>
                          <span className="rounded bg-[#fef3c7] px-1.5 py-0.5 text-[11px] font-bold text-[#92400e] border border-[#fde68a]">
                            {docConfig.saka.onlyTargetGroups?.length
                              ? "บังคับเฉพาะสังกัดสมาคมกีฬาแห่งประเทศไทย และสมาคมกีฬาแห่งจังหวัด"
                              : docConfig.saka.required
                              ? "บังคับแนบ"
                              : "เอกสารประกอบ"}
                          </span>
                        </div>
                        <p className="text-[11.5px] text-[#78350f]">
                          {docConfig.saka.hint || SAKA_ASSOCIATION_HINT}
                        </p>
                      </div>
                    </li>
                  )}
                </ul>
              </section>
            );
          })()}

          {/* Section: เกณฑ์การสำเร็จการอบรม */}
          {course.evaluationCriteria && course.evaluationCriteria.length > 0 && (
            <section className="space-y-2.5">
              <div className="flex items-center gap-2 border-b border-[#e2e8f0] pb-1.5">
                <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[#fef9c3] text-[#854d0e] text-xs">
                  🏆
                </span>
                <h3 className="text-[14.5px] font-bold text-[#16265E]">
                  เกณฑ์การสำเร็จการอบรม
                </h3>
              </div>
              <ul className="space-y-2 pl-1">
                {course.evaluationCriteria.map((c, idx) => (
                  <li key={idx} className="flex items-start gap-2.5 text-[13px] leading-relaxed text-[#374151]">
                    <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center text-[#d97706]">
                      <svg className="h-3.5 w-3.5" fill="currentColor" viewBox="0 0 20 20">
                        <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
                      </svg>
                    </span>
                    <span>{c}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-end gap-3 border-t border-[#e2e8f0] bg-[#f8fafc] px-5 py-3.5 sm:px-6">
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-md border border-[#cbd5e1] bg-white px-4 text-[13px] font-semibold text-[#475569] transition-colors hover:bg-[#f1f5f9]"
          >
            ปิดหน้าต่าง
          </button>

          {isClosed ? (
            <button
              type="button"
              disabled
              className="h-9 cursor-not-allowed rounded-md bg-[#cbd5e1] px-5 text-[13px] font-semibold text-[#64748b]"
            >
              ปิดรับสมัครแล้ว
            </button>
          ) : (
            <Link
              href={`/register?course=${course.id}`}
              onClick={() => {
                onSelectRegister?.(course.id);
                onClose();
              }}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-md bg-[#16265E] px-5 text-[13px] font-semibold text-white shadow-sm transition-colors hover:bg-[#1e3a8a] active:scale-[0.99]"
            >
              <span>สมัครเข้ารับการอบรมนี้</span>
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                <path strokeLinecap="round" strokeLinejoin="round" d="M14 5l7 7m0 0l-7 7m7-7H3" />
              </svg>
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
