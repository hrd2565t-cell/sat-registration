"use client";

import { useState } from "react";
import {
  buildGuidelineFileApiUrl,
  hasCourseGuidelines,
  sanitizeCourseGuidelineFiles,
  sanitizeCourseGuidelinesSummary,
  type Course,
  type CourseGuidelineFile,
} from "@/lib/courses";
import { PdfPreviewModal } from "@/components/ui/pdf-preview-modal";

interface CourseGuidelinesSectionProps {
  course: Course;
  variant?: "dialog" | "banner";
}

export function CourseGuidelinesSection({
  course,
  variant = "dialog",
}: CourseGuidelinesSectionProps) {
  const [previewFile, setPreviewFile] = useState<CourseGuidelineFile | null>(
    null
  );
  const [isBannerExpanded, setIsBannerExpanded] = useState(true);

  if (!hasCourseGuidelines(course)) {
    return null;
  }

  const summaryItems = sanitizeCourseGuidelinesSummary(
    course.guidelinesSummary
  );
  const files = sanitizeCourseGuidelineFiles(course.guidelineFiles, course.id);

  const resolveInlineUrl = (file: CourseGuidelineFile): string => {
    if (file.dataUrl?.startsWith("data:application/pdf")) {
      return file.dataUrl;
    }
    return buildGuidelineFileApiUrl(course.id, file.id, false);
  };

  const resolveDownloadUrl = (file: CourseGuidelineFile): string => {
    if (file.dataUrl?.startsWith("data:application/pdf")) {
      return file.dataUrl;
    }
    return buildGuidelineFileApiUrl(course.id, file.id, true);
  };

  const openPreview = (file: CourseGuidelineFile) => {
    setPreviewFile(file);
  };

  const closePreview = () => {
    setPreviewFile(null);
  };

  const isBanner = variant === "banner";

  return (
    <>
      <section
        className={
          isBanner
            ? "mb-5 rounded-xl border border-[#bfdbfe] bg-gradient-to-br from-[#eff6ff] via-white to-[#f8fafc] p-4 shadow-xs"
            : "space-y-3 rounded-xl border border-[#bfdbfe] bg-gradient-to-br from-[#eff6ff]/80 via-[#f8fafc] to-white p-4"
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#16265E] text-white text-xs">
              📘
            </span>
            <h3 className="text-[14px] sm:text-[14.5px] font-bold text-[#16265E]">
              หลักเกณฑ์การรับสมัครและเอกสารประกอบ
            </h3>
            {files.length > 0 && (
              <span className="rounded-full border border-[#93c5fd] bg-white px-2 py-0.5 text-[10.5px] font-bold text-[#1e40af]">
                {files.length} ไฟล์ PDF
              </span>
            )}
          </div>

          {isBanner && (
            <button
              type="button"
              onClick={() => setIsBannerExpanded((prev) => !prev)}
              className="inline-flex items-center gap-1 rounded-lg border border-[#cbd5e1] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#334155] hover:bg-[#f1f5f9] cursor-pointer"
            >
              <span>{isBannerExpanded ? "ย่อรายละเอียด" : "เปิดดูหลักเกณฑ์/ดาวน์โหลด"}</span>
              <span aria-hidden="true">{isBannerExpanded ? "▴" : "▾"}</span>
            </button>
          )}
        </div>

        {(!isBanner || isBannerExpanded) && (
          <div className="mt-2.5 space-y-3">
            {summaryItems.length > 0 && (
              <ul className="space-y-1.5 rounded-lg border border-[#dbeafe] bg-white/90 p-3 text-[12.5px] leading-relaxed text-[#334155]">
                {summaryItems.map((line, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#dbeafe] text-[10px] font-bold text-[#16265E]">
                      {idx + 1}
                    </span>
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            )}

            {files.length > 0 && (
              <div className="space-y-2">
                {files.map((file) => (
                  <div
                    key={file.id}
                    className="flex flex-col gap-2 rounded-lg border border-[#cbd5e1] bg-white p-2.5 shadow-2xs sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex min-w-0 items-start gap-2.5">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#fef2f2] border border-[#fecaca] text-sm">
                        📄
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-[12.5px] font-bold text-[#16265E]">
                          {file.title}
                        </p>
                        <p className="truncate text-[11px] text-[#64748b]">
                          {file.name}
                          {file.fileSize ? ` · ${file.fileSize}` : ""}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openPreview(file)}
                        className="inline-flex h-8 items-center justify-center gap-1 rounded-md border border-[#93c5fd] bg-[#eff6ff] px-2.5 text-[11.5px] font-bold text-[#1e40af] transition hover:bg-[#dbeafe] cursor-pointer"
                      >
                        <span>👁️</span>
                        <span>เปิดอ่าน</span>
                      </button>
                      <a
                        href={resolveDownloadUrl(file)}
                        download={file.name}
                        className="inline-flex h-8 items-center justify-center gap-1 rounded-md bg-[#16265E] px-3 text-[11.5px] font-bold text-white shadow-2xs transition hover:bg-[#1e3a8a]"
                      >
                        <span>⬇️</span>
                        <span>ดาวน์โหลด PDF</span>
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {previewFile && (
        <PdfPreviewModal
          isOpen={Boolean(previewFile)}
          onClose={closePreview}
          pdfUrl={resolveInlineUrl(previewFile)}
          fileName={previewFile.name}
          fileSize={previewFile.fileSize}
          title={previewFile.title}
          subtitle={course.title}
        />
      )}
    </>
  );
}
