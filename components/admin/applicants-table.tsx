"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { statusLabel } from "@/lib/admin-data";
import { getCourseKeyword, sortCoursesChronologically } from "@/lib/courses";
import { useCourses } from "@/lib/courses-store";
import { useAlumniStore } from "@/lib/alumni-store";
import {
  buildAlumniLookupIndex,
  classifyApplicantAgainstAlumni,
} from "@/lib/alumni-dedup";
import { auditApplicantDocuments } from "@/lib/document-checklist";
import {
  formatApplicantTotalFileSize,
  formatThaiDate,
  reviewApplication,
  useApplications,
} from "@/lib/applications-store";
import { exportApplicantsToExcel } from "@/lib/export-excel";
import { AiVerdictBadge } from "@/components/admin/ai-verdict-badge";
import { ReviewDecisionDialog } from "@/components/admin/review-decision-dialog";
import { DeleteApplicantDialog } from "@/components/admin/delete-applicant-dialog";
import { ApplicantExecutiveReportModal } from "@/components/admin/applicant-executive-report-modal";
import { TransferToAlumniModal } from "@/components/admin/transfer-to-alumni-modal";
import { StatusBadge } from "@/components/admin/status-badge";
import { Pagination } from "@/components/ui/pagination";
import { SearchInput } from "@/components/ui/search-input";
import { Select } from "@/components/ui/select";
import { CopyButton } from "@/components/ui/copy-button";

const DEFAULT_PAGE_SIZE = 5;

const statusOptions = [
  { value: "all", label: "แสดง: ทั้งหมด" },
  { value: "pending", label: "แสดง: รอตรวจสอบ" },
  { value: "action_required", label: "แสดง: ขอเอกสารเพิ่ม" },
  { value: "approved", label: "แสดง: อนุมัติแล้ว (ตัวจริง)" },
  { value: "reserve", label: "แสดง: บัญชีสำรอง" },
  { value: "rejected", label: "แสดง: ไม่ผ่าน" },
];

function FileIcon() {
  return (
    <svg
      className="h-2.5 w-2.5 shrink-0"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      aria-hidden="true"
    >
      <path
        strokeLinejoin="round"
        strokeWidth="1.8"
        d="M5 2.5h6l4 4v11H5z"
      />
      <path strokeLinejoin="round" strokeWidth="1.8" d="M11 2.5v4h4" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg
      className="h-2.5 w-2.5 shrink-0"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      aria-hidden="true"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2.2"
        d="M4 10.5l4 4 8-8"
      />
    </svg>
  );
}

function XIcon() {
  return (
    <svg
      className="h-2.5 w-2.5 shrink-0"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      aria-hidden="true"
    >
      <path
        strokeLinecap="round"
        strokeWidth="2.2"
        d="M5 5l10 10M15 5L5 15"
      />
    </svg>
  );
}

function ChevronIcon() {
  return (
    <svg
      className="h-3 w-3 shrink-0"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      aria-hidden="true"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.8"
        d="M8 5l5 5-5 5"
      />
    </svg>
  );
}

function TrashIcon({ className = "h-2.5 w-2.5 shrink-0" }: { className?: string }) {
  return (
    <svg
      className={className}
      fill="none"
      stroke="currentColor"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
        d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
      />
    </svg>
  );
}

interface ApplicantsTableProps {
  title?: string;
  description?: string;
  initialStatus?: string;
  initialCourse?: string;
  pageSize?: number;
  showFilters?: boolean;
  showExport?: boolean;
  showTitle?: boolean;
}

export function ApplicantsTable({
  title = "รายชื่อผู้สมัคร",
  description,
  initialStatus = "all",
  initialCourse = "",
  pageSize = DEFAULT_PAGE_SIZE,
  showFilters = true,
  showExport = true,
  showTitle = true,
}: ApplicantsTableProps) {
  const { applications } = useApplications();
  const { courses } = useCourses();
  const { trainees } = useAlumniStore();
  const [cohortFilter, setCohortFilter] = useState<"all" | "new" | "returning">("all");
  const alumniIndex = useMemo(() => buildAlumniLookupIndex(trainees), [trainees]);
  const [search, setSearch] = useState("");
  const [courseFilter, setCourseFilter] = useState(initialCourse);
  const [statusFilter, setStatusFilter] = useState(initialStatus);
  const [page, setPage] = useState(1);
  const [notice, setNotice] = useState("");
  const [rejectTarget, setRejectTarget] = useState<{
    ref: string;
    name: string;
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{
    ref: string;
    name: string;
  } | null>(null);
  const [showExecutiveReportModal, setShowExecutiveReportModal] = useState(false);
  const [showTransferModal, setShowTransferModal] = useState(false);

  const approvedCountForToolbar = useMemo(
    () =>
      applications.filter(
        (app) =>
          app.status === "approved" &&
          (courseFilter === "" || app.courseId === Number(courseFilter))
      ).length,
    [applications, courseFilter]
  );

  const courseOptions = useMemo(
    () => [
      { value: "", label: "ทุกหลักสูตร" },
      ...sortCoursesChronologically(courses.filter((c) => !c.isHistorical)).map(
        (course) => ({
          value: String(course.id),
          label: getCourseKeyword(course),
        })
      ),
    ],
    [courses]
  );

  const rows = useMemo(
    () =>
      [...applications].sort((left, right) => {
        // เมื่อเลือกดูเฉพาะหลักสูตร และมีการจัดลำดับผู้บริหาร ให้เรียงตาม candidateOrder ลำดับ 1, 2, 3...
        if (courseFilter !== "") {
          const ordA = left.candidateOrder ?? 999999;
          const ordB = right.candidateOrder ?? 999999;
          if (ordA !== ordB) return ordA - ordB;
        }
        return Date.parse(right.submittedAt) - Date.parse(left.submittedAt);
      }),
    [applications, courseFilter]
  );

  const baseFilteredRows = useMemo(() => {
    const query = search.trim().toLowerCase();

    return rows.filter((row) => {
      const matchesCourse =
        courseFilter === "" || row.courseId === Number(courseFilter);
      const matchesStatus =
        statusFilter === "all" || row.status === statusFilter;
      const courseTitle =
        courses.find((c) => c.id === row.courseId)?.title ?? row.courseTitle ?? row.course;
      const matchesQuery =
        query === "" ||
        row.name.toLowerCase().includes(query) ||
        row.ref.toLowerCase().includes(query) ||
        row.idCard.includes(query) ||
        courseTitle.toLowerCase().includes(query) ||
        row.course.toLowerCase().includes(query);

      return matchesCourse && matchesStatus && matchesQuery;
    });
  }, [courseFilter, courses, rows, search, statusFilter]);

  const cohortCounts = useMemo(() => {
    let newCount = 0;
    let returningCount = 0;
    for (const r of baseFilteredRows) {
      const m = classifyApplicantAgainstAlumni(r, alumniIndex);
      if (m.status === "new") newCount++;
      else returningCount++;
    }
    return { newCount, returningCount };
  }, [baseFilteredRows, alumniIndex]);

  const filteredRows = useMemo(() => {
    if (cohortFilter === "all") return baseFilteredRows;
    return baseFilteredRows.filter((row) => {
      const m = classifyApplicantAgainstAlumni(row, alumniIndex);
      return cohortFilter === "new" ? m.status === "new" : m.status !== "new";
    });
  }, [baseFilteredRows, cohortFilter, alumniIndex]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const startIndex = (currentPage - 1) * pageSize;
  const visibleRows = filteredRows.slice(startIndex, startIndex + pageSize);

  const handleQuickApprove = (ref: string, name: string) => {
    reviewApplication(ref, "approved", "อนุมัติจากหน้ารายการผู้สมัคร");
    setNotice(`อนุมัติ ${name} เรียบร้อยแล้ว`);
  };

  const handleSearch = (value: string) => {
    setSearch(value);
    setPage(1);
  };

  const handleExportExcel = () => {
    const selectedCourseObj = courses.find((c) => c.id === Number(courseFilter));
    exportApplicantsToExcel(filteredRows, {
      courseTitle: selectedCourseObj?.title,
      courses,
    });
    setNotice(`ส่งออกไฟล์ Excel (.xlsx) จำนวน ${filteredRows.length} รายการ เรียบร้อยแล้ว`);
  };

  const handleExport = () => {
    const header = [
      "ลำดับ",
      "รหัสอ้างอิง",
      "ชื่อ-นามสกุล",
      "เลขบัตรประชาชน",
      "หลักสูตรที่สมัคร",
      "เอกสารคุณสมบัติ",
      "ผลการตรวจสอบ AI",
      "สถานะการจัดการ",
      "วันที่สมัคร",
    ];

    const data = filteredRows.map((row, index) => {
      const fileText = formatApplicantTotalFileSize(row);
      return [
        index + 1,
        row.ref,
        row.name,
        row.idCard,
        courses.find((c) => c.id === row.courseId)?.title ?? row.courseTitle ?? row.course,
        fileText !== "ไม่มีไฟล์" ? `เปิดไฟล์ (${fileText})` : "ไม่มีไฟล์",
        `${row.ai.line1} ${row.ai.line2}`,
        statusLabel(row.status),
        formatThaiDate(row.submittedAt, true),
      ];
    });

    const escapeCell = (value: string | number) =>
      `"${String(value).replace(/"/g, '""')}"`;

    const csv =
      "\uFEFF" +
      [header, ...data]
        .map((line) => line.map(escapeCell).join(","))
        .join("\r\n");

    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = "applicants-report.csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="flex h-full flex-col rounded-md border border-[#e3e6ea] bg-white p-3 shadow-[0_1px_2px_rgba(16,24,40,0.05)] print:border-0 print:p-0 print:shadow-none">
      {showTitle && (
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-[17px] font-semibold leading-[21px] text-[#111827] sm:text-[19px]">
              {title}
            </h2>
            {description && (
              <p className="mt-1 text-[11px] leading-relaxed text-[#6b7280]">
                {description}
              </p>
            )}
          </div>

          {showFilters && (
            <div className="flex w-full items-center gap-2 print:hidden sm:w-auto sm:gap-[10px]">
              <Select
                aria-label="เลือกหลักสูตร"
                className="min-w-0 flex-1 sm:w-[128px] sm:flex-none [&>select]:h-9 sm:[&>select]:h-[21px]"
                value={courseFilter}
                options={courseOptions}
                onValueChange={(value) => {
                  setCourseFilter(value);
                  setPage(1);
                }}
              />
              <Select
                aria-label="กรองสถานะ"
                className="min-w-0 flex-1 sm:w-[118px] sm:flex-none [&>select]:h-9 sm:[&>select]:h-[21px]"
                value={statusFilter}
                options={statusOptions}
                onValueChange={(value) => {
                  setStatusFilter(value);
                  setPage(1);
                }}
              />
            </div>
          )}
        </div>
      )}

      {notice && (
        <p
          role="status"
          className="mt-2 rounded-[4px] border border-[#b9dbc5] bg-[#eef9f1] px-2.5 py-1.5 text-[11px] text-[#176c3a]"
        >
          {notice}
        </p>
      )}

      {showFilters && (
        <div className="mt-3 flex flex-col gap-2 print:hidden sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <SearchInput
            aria-label="ค้นหารายชื่อ"
            placeholder="ค้นหาชื่อ เลขใบสมัคร หรือเลขบัตร..."
            value={search}
            onChange={(event) => handleSearch(event.target.value)}
            className="w-full sm:w-[240px] [&_input]:h-9 sm:[&_input]:h-[24px]"
          />

          {showExport && (
            <div className="flex flex-wrap items-center gap-2 print:hidden">
              <button
                type="button"
                onClick={handleExportExcel}
                className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-[5px] bg-[#107c41] px-3.5 text-[12px] font-semibold text-white shadow-xs transition hover:bg-[#0d6937] active:scale-[0.98] sm:h-[30px] sm:px-3 sm:text-[11px]"
                title="ส่งออกรายชื่อผู้สมัครเป็นไฟล์ Microsoft Excel (.xlsx)"
              >
                <svg
                  className="h-3.5 w-3.5 shrink-0"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                  <polyline points="14 2 14 8 20 8" />
                  <line x1="8" y1="13" x2="16" y2="13" />
                  <line x1="8" y1="17" x2="16" y2="17" />
                  <polyline points="10 9 9 9 8 9" />
                </svg>
                <span>Export Excel ({filteredRows.length})</span>
              </button>
              <button
                type="button"
                onClick={handleExport}
                className="inline-flex h-9 items-center gap-1 whitespace-nowrap rounded-[5px] border border-[#d1d5db] bg-white px-2.5 text-[12px] font-medium text-[#374151] transition-colors hover:bg-[#f9fafb] sm:h-[30px] sm:text-[11px]"
                title="ดาวน์โหลดไฟล์ CSV (สำหรับเปิดในโปรแกรมทั่วไป)"
              >
                <span>CSV</span>
              </button>
              <button
                type="button"
                onClick={() => setShowExecutiveReportModal(true)}
                className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-[5px] border border-[#bfdbfe] bg-[#eff6ff] px-2.5 text-[12px] font-semibold text-[#1e40af] transition hover:bg-[#dbeafe] active:scale-[0.98] sm:h-[30px] sm:text-[11px]"
                title="จัดลำดับผู้สมัคร (หมายเลข 1, 2, 3...) เสนอผู้บริหาร"
              >
                <span>🎯 จัดลำดับผู้สมัคร</span>
              </button>
              <button
                type="button"
                onClick={() => setShowExecutiveReportModal(true)}
                className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-[5px] bg-[#1e3a8a] px-3 text-[12px] font-semibold text-white shadow-xs transition hover:bg-[#1e40af] active:scale-[0.98] sm:h-[30px] sm:text-[11px]"
                title="พิมพ์รายงานสรุปรายชื่อผู้สมัครเสนอผู้บริหารพิจารณา (PDF / A4)"
              >
                <svg
                  className="h-3.5 w-3.5 shrink-0"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <polyline points="6 9 6 2 18 2 18 9" />
                  <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
                  <rect x="6" y="14" width="12" height="8" />
                </svg>
                <span>พิมพ์รายงาน (PDF)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setCohortFilter((prev) => (prev === "new" ? "all" : "new"));
                  setPage(1);
                }}
                className={`inline-flex h-9 items-center gap-1 whitespace-nowrap rounded-[5px] border px-2 text-[11px] font-semibold transition cursor-pointer sm:h-[30px] sm:text-[10.5px] ${
                  cohortFilter === "new"
                    ? "border-emerald-600 bg-emerald-600 text-white"
                    : "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                }`}
                title="กรองเฉพาะผู้สมัครหน้าใหม่ (ยังไม่เคยมีประวัติในทำเนียบ)"
              >
                <span>🌱 หน้าใหม่ {cohortCounts.newCount}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setCohortFilter((prev) =>
                    prev === "returning" ? "all" : "returning"
                  );
                  setPage(1);
                }}
                className={`inline-flex h-9 items-center gap-1 whitespace-nowrap rounded-[5px] border px-2 text-[11px] font-semibold transition cursor-pointer sm:h-[30px] sm:text-[10.5px] ${
                  cohortFilter === "returning"
                    ? "border-indigo-600 bg-indigo-600 text-white"
                    : "border-indigo-200 bg-indigo-50 text-indigo-800 hover:bg-indigo-100"
                }`}
                title="กรองเฉพาะศิษย์เก่าที่เคยอบรมกับ กกท. มาแล้ว"
              >
                <span>🔄 ศิษย์เก่า {cohortCounts.returningCount}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowTransferModal(true)}
                className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-[5px] bg-[#0f766e] px-3 text-[12px] font-semibold text-white shadow-xs transition hover:bg-[#115e59] active:scale-[0.98] sm:h-[30px] sm:text-[11px] cursor-pointer"
                title="โอนรายชื่อผู้ผ่านการคัดเลือก (ตัวจริง) เข้าฐานทำเนียบบุคลากร (/alumni) ในคลิกเดียว"
              >
                <span>🎓 โอนเข้าทำเนียบ (/alumni)</span>
                {approvedCountForToolbar > 0 && (
                  <span className="rounded-full bg-white/20 px-1.5 py-0.5 text-[10px] font-bold">
                    {approvedCountForToolbar}
                  </span>
                )}
              </button>
            </div>
          )}
        </div>
      )}

      <div className="mt-3 hidden overflow-x-auto md:block">
        <table className="w-full min-w-[780px] table-fixed border-collapse text-left xl:min-w-0 print:min-w-0">
          <colgroup>
            <col className="w-[4.5%]" />
            <col className="w-[10.5%]" />
            <col className="w-[14%]" />
            <col className="w-[17%]" />
            <col className="w-[16%]" />
            <col className="w-[19%]" />
            <col className="w-[19%]" />
          </colgroup>

          <thead>
            <tr className="border-b border-[#e3e6ea] bg-[#EEF2F7] text-[9.5px] font-semibold text-[#111827]">
              <th scope="col" className="px-1.5 py-[7px] text-center">
                ลำดับ
              </th>
              <th scope="col" className="px-1.5 py-[7px]">
                รหัสอ้างอิง
              </th>
              <th scope="col" className="px-1.5 py-[7px]">
                ชื่อ-นามสกุล
              </th>
              <th scope="col" className="px-1.5 py-[7px]">
                หลักสูตรที่สมัคร
              </th>
              <th scope="col" className="px-1.5 py-[7px]">
                เอกสารคุณสมบัติ
              </th>
              <th scope="col" className="px-1.5 py-[7px]">
                ผลการตรวจสอบ AI
              </th>
              <th scope="col" className="px-1.5 py-[7px]">
                สถานะการจัดการ
              </th>
            </tr>
          </thead>

          <tbody>
            {visibleRows.map((row, index) => (
              <tr
                key={row.ref}
                data-testid="applicant-row"
                data-ref={row.ref}
                className="h-[48px] border-b border-[#e7eaee] align-middle text-[9.5px] text-[#1f2937] transition-colors hover:bg-[#f8fafc]"
              >
                <td className="px-1.5 py-1 text-center font-medium text-[#374151]">
                  {startIndex + index + 1}
                </td>
                <td className="px-1.5 py-1">
                  <span className="whitespace-nowrap font-medium text-[#1e3a8a]">
                    {row.ref}
                  </span>
                </td>
                <td className="py-1 pl-1.5 pr-1 leading-[1.3]">
                  <div className="flex flex-wrap items-center gap-1">
                    <Link
                      href={`/admin/applicants/${row.ref}`}
                      className="font-medium text-[#111827] underline-offset-2 hover:text-[#1d4ed8] hover:underline"
                    >
                      {row.name}
                    </Link>
                    {(() => {
                      const match = classifyApplicantAgainstAlumni(row, alumniIndex);
                      if (match.status === "returning") {
                        return (
                          <span
                            title={`พบประวัติศิษย์เก่าจากเลขบัตร 13 หลัก (ปีแรก พ.ศ. ${match.firstYearBE}: ${match.courses.join(", ")})`}
                            className="inline-flex items-center rounded bg-indigo-50 border border-indigo-200 px-1 py-0.2 text-[8px] font-bold text-indigo-800"
                          >
                            🔄 ศิษย์เก่า ({match.courseCount})
                          </span>
                        );
                      }
                      if (match.status === "returning_by_name") {
                        return (
                          <span
                            title={`พบชื่อตรงกับศิษย์เก่า (ยังไม่เชื่อมเลขบัตร · ปีแรก พ.ศ. ${match.firstYearBE})`}
                            className="inline-flex items-center rounded bg-amber-50 border border-amber-200 px-1 py-0.2 text-[8px] font-bold text-amber-800"
                          >
                            🔄 ชื่อตรง ({match.courseCount})
                          </span>
                        );
                      }
                      return (
                        <span className="inline-flex items-center rounded bg-emerald-50 border border-emerald-200 px-1 py-0.2 text-[8px] font-bold text-emerald-800">
                          🌱 หน้าใหม่
                        </span>
                      );
                    })()}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1">
                    <span className="font-mono text-[8.5px] text-[#475569]">
                      {row.idCard.replace(/(\d{1})(\d{4})(\d{5})(\d{2})(\d{1})/, "$1-$2-$3-$4-$5")}
                    </span>
                    <CopyButton
                      text={row.idCard}
                      size="xs"
                      variant="ghost"
                      title={`คัดลอกเลขบัตรประชาชนของ ${row.name}`}
                    />
                  </div>
                  <p className="mt-0.5 text-[8px] text-[#6b7280]">
                    {formatThaiDate(row.submittedAt)}
                  </p>
                </td>
                <td className="px-1.5 py-1 pr-1">
                  <div className="line-clamp-2 leading-[1.3]">
                    {courses.find((c) => c.id === row.courseId)?.title ??
                      row.courseTitle ??
                      row.course}
                  </div>
                </td>
                <td className="py-1 pl-0.5 pr-1.5">
                  {(() => {
                    const courseItem = courses.find((c) => c.id === row.courseId);
                    const docAudit = auditApplicantDocuments(row, courseItem);

                    return (
                      <div className="flex flex-col items-start gap-1">
                        {/* Document Audit Badge */}
                        {docAudit.status === "complete" && (
                          <span className="inline-flex items-center gap-0.5 rounded-[3px] bg-[#dcfce7] px-1.5 py-0.2 text-[8px] font-semibold text-[#15803d]">
                            ✓ ครบ ({docAudit.attachedRequiredCount}/{docAudit.requiredCount})
                          </span>
                        )}
                        {docAudit.status === "incomplete" && (
                          <span
                            title={`ขาดเอกสารบังคับ: ${docAudit.missingRequiredLabels.join(", ")}`}
                            className="inline-flex items-center gap-0.5 rounded-[3px] bg-[#fef3c7] px-1.5 py-0.2 text-[8px] font-semibold text-[#b45309]"
                          >
                            ⚠️ ไม่ครบ ({docAudit.attachedRequiredCount}/{docAudit.requiredCount})
                          </span>
                        )}
                        {docAudit.status === "none" && (
                          <span className="inline-flex items-center rounded-[3px] bg-[#f1f5f9] px-1.5 py-0.2 text-[8px] text-[#64748b]">
                            {row.documents?.length || 0} รายการ
                          </span>
                        )}

                        {(() => {
                          const fileText = formatApplicantTotalFileSize(row);
                          if (fileText === "ไม่มีไฟล์") {
                            return (
                              <span className="text-[9px] text-[#6b7280]">
                                ไม่มีไฟล์
                              </span>
                            );
                          }
                          return (
                            <Link
                              href={`/admin/applicants/${row.ref}#documents`}
                              className="inline-flex min-h-5 items-center gap-1 rounded-[3px] bg-[#1378D0] px-1.5 py-0.5 text-[8.5px] font-semibold text-white transition-colors hover:bg-[#0f68b5]"
                            >
                              <FileIcon />
                              เปิดไฟล์ ({fileText})
                            </Link>
                          );
                        })()}
                      </div>
                    );
                  })()}
                </td>
                <td className="px-1 py-1">
                  <AiVerdictBadge verdict={row.ai} />
                </td>
                <td className="px-1 py-1">
                  <div className="flex flex-wrap items-center gap-1 print:hidden">
                    {row.status === "pending" ? (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            handleQuickApprove(row.ref, row.name)
                          }
                          className="inline-flex min-h-5 items-center gap-1 rounded-[4px] border border-[#7FB394] bg-[#D7F3E1] px-1.5 py-0.5 text-[8px] font-medium text-[#176C3A] transition-colors hover:bg-[#c7eed4]"
                        >
                          <CheckIcon />
                          อนุมัติ
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setRejectTarget({ ref: row.ref, name: row.name })
                          }
                          className="inline-flex min-h-5 items-center gap-1 rounded-[4px] border border-[#CA8E90] bg-[#F9D7D8] px-1.5 py-0.5 text-[8px] font-medium text-[#9E2A30] transition-colors hover:bg-[#f4c7c9]"
                        >
                          <XIcon />
                          ไม่อนุมัติ
                        </button>
                      </>
                    ) : (
                      <StatusBadge status={row.status} reserveOrder={row.reserveOrder} className="h-5 text-[8px]" />
                    )}
                    <Link
                      href={`/admin/applicants/${row.ref}`}
                      aria-label={`ดูรายละเอียด ${row.name}`}
                      className="inline-flex h-5 w-5 items-center justify-center rounded-[4px] border border-[#d1d5db] bg-white text-[#4b5563] transition-colors hover:bg-[#f3f4f6]"
                    >
                      <ChevronIcon />
                    </Link>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget({ ref: row.ref, name: row.name })}
                      title={`ลบใบสมัครของ ${row.name}`}
                      aria-label={`ลบใบสมัครของ ${row.name}`}
                      className="inline-flex h-5 w-5 items-center justify-center rounded-[4px] border border-[#fca5a5] bg-white text-[#dc2626] transition-colors hover:bg-[#fef2f2]"
                    >
                      <TrashIcon className="h-2.5 w-2.5" />
                    </button>
                  </div>
                  <div className="hidden print:block">
                    <StatusBadge status={row.status} reserveOrder={row.reserveOrder} />
                  </div>
                </td>
              </tr>
            ))}

            {visibleRows.length === 0 && (
              <tr>
                <td
                  colSpan={7}
                  className="h-32 text-center text-[11px] text-[#6b7280]"
                >
                  ไม่พบข้อมูลผู้สมัคร
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="mt-3 space-y-2 md:hidden">
        {visibleRows.map((row) => (
          <article
            key={row.ref}
            data-testid="applicant-card"
            className="rounded-lg border border-[#e3e6ea] bg-white p-3 shadow-[0_1px_2px_rgba(16,24,40,0.04)]"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Link
                    href={`/admin/applicants/${row.ref}`}
                    className="truncate text-[13px] font-semibold text-[#111827]"
                  >
                    {row.name}
                  </Link>
                  {(() => {
                    const match = classifyApplicantAgainstAlumni(row, alumniIndex);
                    if (match.status === "returning") {
                      return (
                        <span className="inline-flex items-center rounded bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 text-[9.5px] font-bold text-indigo-800">
                          🔄 ศิษย์เก่า ({match.courseCount})
                        </span>
                      );
                    }
                    if (match.status === "returning_by_name") {
                      return (
                        <span className="inline-flex items-center rounded bg-amber-50 border border-amber-200 px-1.5 py-0.5 text-[9.5px] font-bold text-amber-800">
                          🔄 ชื่อตรง ({match.courseCount})
                        </span>
                      );
                    }
                    return (
                      <span className="inline-flex items-center rounded bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[9.5px] font-bold text-emerald-800">
                        🌱 หน้าใหม่
                      </span>
                    );
                  })()}
                </div>
                <p className="mt-0.5 text-[10px] text-[#6b7280]">
                  {row.ref} · {formatThaiDate(row.submittedAt)}
                </p>
              </div>
              <StatusBadge status={row.status} reserveOrder={row.reserveOrder} />
            </div>

            <p className="mt-2 line-clamp-2 text-[11px] leading-relaxed text-[#374151]">
              {courses.find((c) => c.id === row.courseId)?.title ?? row.courseTitle ?? row.course}
            </p>

            <div className="mt-2">
              <AiVerdictBadge verdict={row.ai} />
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Link
                href={`/admin/applicants/${row.ref}`}
                className="inline-flex h-9 flex-1 items-center justify-center gap-1 rounded-[5px] bg-[#1e3a8a] px-3 text-[11px] font-semibold text-white transition-colors hover:bg-[#1e40af]"
              >
                ดูรายละเอียด
                <ChevronIcon />
              </Link>
              <button
                type="button"
                onClick={() => setDeleteTarget({ ref: row.ref, name: row.name })}
                className="inline-flex h-9 items-center justify-center gap-1 rounded-[5px] border border-[#fca5a5] bg-[#fff5f5] px-2.5 text-[11px] font-semibold text-[#dc2626] transition-colors hover:bg-[#fee2e2]"
                title={`ลบใบสมัครของ ${row.name}`}
              >
                <TrashIcon className="h-3.5 w-3.5" />
                <span>ลบ</span>
              </button>
              {row.status === "pending" && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      handleQuickApprove(row.ref, row.name)
                    }
                    className="inline-flex h-9 items-center gap-1 rounded-[5px] border border-[#7FB394] bg-[#D7F3E1] px-3 text-[11px] font-semibold text-[#176C3A]"
                  >
                    <CheckIcon />
                    อนุมัติ
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setRejectTarget({ ref: row.ref, name: row.name })
                    }
                    className="inline-flex h-9 items-center gap-1 rounded-[5px] border border-[#CA8E90] bg-[#F9D7D8] px-3 text-[11px] font-semibold text-[#9E2A30]"
                  >
                    <XIcon />
                    ไม่ผ่าน
                  </button>
                </>
              )}
            </div>
          </article>
        ))}

        {visibleRows.length === 0 && (
          <p className="rounded-lg border border-dashed border-[#d1d5db] bg-white px-3 py-10 text-center text-[11px] text-[#6b7280]">
            ไม่พบข้อมูลผู้สมัคร
          </p>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#eef0f3] pt-2 text-[10px] text-[#4b5563]">
        <span>
          แสดง {filteredRows.length === 0 ? 0 : startIndex + 1} -{" "}
          {Math.min(startIndex + pageSize, filteredRows.length)} จาก{" "}
          {filteredRows.length} รายการ
        </span>
        <div className="print:hidden">
          <Pagination
            page={currentPage}
            totalPages={totalPages}
            onPageChange={setPage}
          />
        </div>
      </div>

      {rejectTarget && (
        <ReviewDecisionDialog
          key={rejectTarget.ref}
          open
          decision="rejected"
          applicantName={rejectTarget.name}
          onClose={() => setRejectTarget(null)}
          onConfirm={(reason) => {
            reviewApplication(rejectTarget.ref, "rejected", reason);
            setNotice(`ไม่อนุมัติ ${rejectTarget.name} เรียบร้อยแล้ว`);
            setRejectTarget(null);
          }}
        />
      )}

      {deleteTarget && (
        <DeleteApplicantDialog
          open
          applicantRef={deleteTarget.ref}
          applicantName={deleteTarget.name}
          onClose={() => setDeleteTarget(null)}
          onSuccess={() => {
            setNotice(`ลบใบสมัครของ ${deleteTarget.name} (รหัส ${deleteTarget.ref}) สำเร็จเรียบร้อยแล้ว`);
            setDeleteTarget(null);
          }}
        />
      )}

      {showExecutiveReportModal && (
        <ApplicantExecutiveReportModal
          isOpen={showExecutiveReportModal}
          onClose={() => setShowExecutiveReportModal(false)}
          applicants={filteredRows}
          course={courses.find((c) => c.id === Number(courseFilter))}
          courses={courses}
          statusFilter={statusFilter}
        />
      )}

      <TransferToAlumniModal
        isOpen={showTransferModal}
        onClose={() => setShowTransferModal(false)}
        courses={courses}
        applications={applications}
        initialCourseId={courseFilter ? Number(courseFilter) : undefined}
        onTransferred={(res) => {
          setNotice(
            `โอนรายชื่อหลักสูตร "${res.courseTitle}" (${res.yearBE}) เข้าทำเนียบ /alumni สำเร็จ ${res.transferredCount} คน (ใหม่ ${res.newPersonCount} · ศิษย์เก่า ${res.returningPersonCount})`
          );
        }}
      />
    </section>
  );
}
