"use client";

import Image from "next/image";
import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import {
  DEFAULT_TARGET_QUOTAS,
  TARGET_GROUPS,
  balanceQuotasToCapacity,
  computeDefaultCourseScheduleFields,
  deriveFiscalYearFromDate,
  formatCourseDateFields,
  formatCourseDateSessions,
  getGlobalCourseSchedule,
  getTotalTargetQuotas,
  isCourseDateOverlapping,
  isLegacy50Quota,
  parseCourseDateFields,
  parseCourseDateSessions,
  MAX_GUIDELINE_FILES_PER_COURSE,
  MAX_GUIDELINE_PDF_BYTES,
  getCourseDocumentConfig,
  SAKA_ASSOCIATION_TARGET_GROUPS,
  SAKA_ASSOCIATION_HINT,
  sanitizeCourseGuidelineFiles,
  type Course,
  type CourseDateFields,
  type CourseGuidelineFile,
  type TargetGroupQuotas,
  type CourseDocumentConfig,
} from "@/lib/courses";
import {
  getSeedCourse,
  useCourses,
  uploadCourseAnnouncementPdf,
  uploadCourseGuidelinePdf,
  type CourseUpdate,
} from "@/lib/courses-store";
import { useSportsEvents } from "@/lib/sports-events-store";
import { ThaiCalendarRangePicker } from "@/components/ui/thai-calendar-picker";
import { PdfPreviewModal } from "@/components/ui/pdf-preview-modal";
import { THAI_PROVINCES, THAI_REGIONS, detectProvinceFromLocation } from "@/lib/provinces";
import {
  ACCEPTED_IMAGE_TYPES,
  MAX_SOURCE_IMAGE_BYTES,
  estimateDataUrlBytes,
  resizeImageFile,
} from "@/lib/resize-image";

const fieldClass =
  "mt-1 h-9 w-full rounded-[5px] border border-[#d1d5db] bg-white px-3 text-[12.5px] text-[#1f2937] outline-none transition focus:border-[#1e3a8a] focus:ring-2 focus:ring-[#1e3a8a]/20 disabled:cursor-not-allowed disabled:bg-[#f3f4f6] disabled:text-[#6b7280]";

const labelClass = "block text-[11.5px] font-medium text-[#374151]";

function CloseIcon() {
  return (
    <svg
      className="h-4 w-4"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      aria-hidden="true"
    >
      <path
        strokeLinecap="round"
        strokeWidth="1.8"
        d="M5 5l10 10M15 5L5 15"
      />
    </svg>
  );
}

export function CourseEditDialog({
  course,
  onClose,
  onSave,
}: {
  course: Course;
  onClose: () => void;
  /** Return `true` on success, or an error message to keep the dialog open. */
  onSave: (patch: CourseUpdate) => boolean | string;
}) {
  const titleRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { courses: allCourses } = useCourses();
  const { events: sportsEvents } = useSportsEvents();
  const seedImage = getSeedCourse(course.id)?.image ?? course.image;
  const [image, setImage] = useState(course.image);
  const [imageInfo, setImageInfo] = useState("");
  const [imageBusy, setImageBusy] = useState(false);
  const [title, setTitle] = useState(course.title);
  const [shortTitle, setShortTitle] = useState(course.shortTitle ?? "");
  const [sessions, setSessions] = useState<CourseDateFields[]>(() =>
    parseCourseDateSessions(course.date)
  );
  const [date, setDate] = useState(() =>
    formatCourseDateSessions(parseCourseDateSessions(course.date))
  );

  // โหมดกำหนดการ: false = ใช้กำหนดการกลางร่วมกันทุกหลักสูตร, true = กำหนดวันแยกเฉพาะหลักสูตรนี้
  const globalSched = getGlobalCourseSchedule(allCourses);
  const [useCustomSchedule, setUseCustomSchedule] = useState<boolean>(() =>
    Boolean(course.useCustomSchedule)
  );

  // วันเปิดรับสมัคร (registrationDate) และ วันประกาศผล (resultDate)
  const [regFields, setRegFields] = useState<CourseDateFields>(() => {
    const initialStr =
      course.registrationDate?.trim() || globalSched.registrationDate;
    return parseCourseDateFields(initialStr);
  });
  const [registrationDate, setRegistrationDate] = useState(() => {
    const initialStr =
      course.registrationDate?.trim() || globalSched.registrationDate;
    return formatCourseDateFields(parseCourseDateFields(initialStr), true);
  });

  const [resultFields, setResultFields] = useState<CourseDateFields>(() => {
    const initialStr = course.resultDate?.trim() || globalSched.resultDate;
    return parseCourseDateFields(initialStr);
  });
  const [resultDate, setResultDate] = useState(() => {
    const initialStr = course.resultDate?.trim() || globalSched.resultDate;
    return formatCourseDateFields(parseCourseDateFields(initialStr), true);
  });
  const [location, setLocation] = useState(course.location);
  const [province, setProvince] = useState<string>(() => {
    return course.province || detectProvinceFromLocation(course.location) || "กรุงเทพมหานคร";
  });
  const [budget, setBudget] = useState<string>(() => {
    return course.budget !== undefined ? String(course.budget) : "";
  });
  const [seats, setSeats] = useState(course.seats);
  const [status, setStatus] = useState<Course["status"]>(course.status);
  const [seatsLeft, setSeatsLeft] = useState(() => {
    const parsedCap = Number(course.seats?.match(/\d+/)?.[0]) || course.capacity || 40;
    const initial = course.seatsLeft ?? (course.status === "open" ? parsedCap : 0);
    return String(Math.min(parsedCap, initial));
  });
  const [warningMessage, setWarningMessage] = useState(
    course.warningMessage ?? ""
  );
  const [courseObjective, setCourseObjective] = useState(
    course.courseObjective ?? ""
  );
  const [qualificationsText, setQualificationsText] = useState(
    (course.qualifications ?? []).join("\n")
  );
  const [requiredDocumentsText, setRequiredDocumentsText] = useState(
    (course.requiredDocuments ?? []).join("\n")
  );
  const [evaluationCriteriaText, setEvaluationCriteriaText] = useState(
    (course.evaluationCriteria ?? []).join("\n")
  );
  const [satSupportText, setSatSupportText] = useState(
    (course.satSupport ?? []).join("\n")
  );
  const [expensesPolicy, setExpensesPolicy] = useState(
    course.expensesPolicy ?? ""
  );
  const [guidelinesSummaryText, setGuidelinesSummaryText] = useState(
    (course.guidelinesSummary ?? []).join("\n")
  );
  const [guidelineFiles, setGuidelineFiles] = useState<CourseGuidelineFile[]>(
    () => sanitizeCourseGuidelineFiles(course.guidelineFiles ?? [], course.id)
  );
  const [pendingGuidelineFiles, setPendingGuidelineFiles] = useState<
    Array<{ tempId: string; title: string; file: File; sizeLabel: string }>
  >([]);
  const [newGuidelineTitle, setNewGuidelineTitle] = useState("");
  const [guidelineError, setGuidelineError] = useState("");
  const guidelineInputRef = useRef<HTMLInputElement>(null);
  const [previewGuideline, setPreviewGuideline] = useState<{
    url: string;
    title: string;
    name: string;
    fileSize?: string;
    isBlob?: boolean;
  } | null>(null);
  const [quotas, setQuotas] = useState<TargetGroupQuotas>(() => {
    const parsedCap = Number(course.seats?.match(/\d+/)?.[0]) || course.capacity || 40;
    const raw = course.targetQuotas ?? { ...DEFAULT_TARGET_QUOTAS };
    if (isLegacy50Quota(raw)) {
      return balanceQuotasToCapacity(parsedCap);
    }
    return raw;
  });
  const [docConfig, setDocConfig] = useState<CourseDocumentConfig>(() =>
    getCourseDocumentConfig(course)
  );
  const [error, setError] = useState("");

  const pdfInputRef = useRef<HTMLInputElement>(null);
  const [currentAnnouncement, setCurrentAnnouncement] = useState<import("@/lib/courses").CourseAnnouncementFile | null>(
    course.announcementFile ?? null
  );
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [previewPdfModal, setPreviewPdfModal] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const isSavingRef = useRef(false);

  const handlePdfChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      setError("กรุณาเลือกไฟล์เอกสารนามสกุล .pdf เท่านั้น");
      return;
    }
    if (file.size > 30 * 1024 * 1024) {
      setError("ขนาดไฟล์ PDF ต้องไม่เกิน 30 MB");
      return;
    }
    setPdfFile(file);
    setError("");
  };

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const timer = window.setTimeout(() => titleRef.current?.focus(), 60);
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (previewPdfModal || previewGuideline) return;
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      window.clearTimeout(timer);
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose, previewPdfModal, previewGuideline]);

  const handleCloseGuidelinePreview = () => {
    if (previewGuideline?.isBlob) {
      URL.revokeObjectURL(previewGuideline.url);
    }
    setPreviewGuideline(null);
  };

  const handleGuidelinePdfAdd = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (files.length === 0) return;

    setGuidelineError("");
    const totalCurrent = guidelineFiles.length + pendingGuidelineFiles.length;
    const remainingSlots = MAX_GUIDELINE_FILES_PER_COURSE - totalCurrent;
    if (remainingSlots <= 0) {
      setGuidelineError(
        `แนบไฟล์หลักเกณฑ์ได้สูงสุด ${MAX_GUIDELINE_FILES_PER_COURSE} ไฟล์ต่อหลักสูตร`
      );
      return;
    }

    const toStage: Array<{
      tempId: string;
      title: string;
      file: File;
      sizeLabel: string;
    }> = [];
    for (const file of files.slice(0, remainingSlots)) {
      const isPdf =
        file.type === "application/pdf" ||
        file.name.toLowerCase().endsWith(".pdf");
      if (!isPdf) {
        setGuidelineError("กรุณาเลือกไฟล์เอกสารนามสกุล .pdf เท่านั้น");
        continue;
      }
      if (file.size > MAX_GUIDELINE_PDF_BYTES) {
        setGuidelineError("ขนาดไฟล์ PDF แต่ละไฟล์ต้องไม่เกิน 10 MB");
        continue;
      }
      const sizeLabel =
        file.size < 1024 * 1024
          ? `${Math.max(1, Math.round(file.size / 1024))} KB`
          : `${(file.size / (1024 * 1024)).toFixed(1)} MB`;
      const defaultTitle =
        files.length === 1 && newGuidelineTitle.trim()
          ? newGuidelineTitle.trim().slice(0, 140)
          : file.name.replace(/\.pdf$/i, "").trim().slice(0, 140) || file.name;
      toStage.push({
        tempId: `pending-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: defaultTitle,
        file,
        sizeLabel,
      });
    }

    if (files.length > remainingSlots) {
      setGuidelineError(
        `เลือกได้เพิ่มอีกเพียง ${remainingSlots} ไฟล์ (รวมสูงสุด ${MAX_GUIDELINE_FILES_PER_COURSE} ไฟล์/หลักสูตร)`
      );
    }

    if (toStage.length > 0) {
      setPendingGuidelineFiles((prev) => [...prev, ...toStage]);
      setNewGuidelineTitle("");
    }
  };

  const handleMoveSavedGuideline = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= guidelineFiles.length) return;
    setGuidelineFiles((prev) => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const handleImageChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    if (
      !ACCEPTED_IMAGE_TYPES.includes(
        file.type as (typeof ACCEPTED_IMAGE_TYPES)[number]
      )
    ) {
      setError("รองรับเฉพาะไฟล์ JPG, PNG หรือ WebP");
      return;
    }
    if (file.size > MAX_SOURCE_IMAGE_BYTES) {
      setError("ไฟล์รูปต้องมีขนาดไม่เกิน 10 MB");
      return;
    }

    setImageBusy(true);
    setError("");
    try {
      const result = await resizeImageFile(file);
      setImage(result.dataUrl);
      setImageInfo(
        `${file.name} · ${result.width}×${result.height} px · ${Math.max(
          1,
          Math.round(estimateDataUrlBytes(result.dataUrl) / 1024)
        )} KB`
      );
    } catch (imageError) {
      setError(
        imageError instanceof Error
          ? imageError.message
          : "ไม่สามารถอ่านไฟล์รูปภาพได้"
      );
    } finally {
      setImageBusy(false);
    }
  };

  const handleResetImage = () => {
    setImage(seedImage);
    setImageInfo("");
    if (error) setError("");
  };

  const computeDurationDays = (fields: CourseDateFields) => {
    const endYearCE = fields.yearBE - 543;
    const startYearCE =
      fields.startMonth > fields.endMonth ? endYearCE - 1 : endYearCE;
    const s = new Date(startYearCE, fields.startMonth, fields.startDay);
    const e = new Date(endYearCE, fields.endMonth, fields.endDay);
    const diff =
      Math.round((e.getTime() - s.getTime()) / (1000 * 60 * 60 * 24)) + 1;
    return Math.max(1, diff);
  };

  const syncRegFields = (next: CourseDateFields) => {
    setRegFields(next);
    setRegistrationDate(formatCourseDateFields(next, true));
    if (error) setError("");
  };

  const syncResultFields = (next: CourseDateFields) => {
    setResultFields(next);
    setResultDate(formatCourseDateFields(next, true));
    if (error) setError("");
  };

  const handleAutoCalculateSchedule = () => {
    const { regFields: autoReg, resultFields: autoRes } =
      computeDefaultCourseScheduleFields(sessions);
    syncRegFields(autoReg);
    syncResultFields(autoRes);
  };

  const totalDurationDays = sessions.reduce(
    (sum, s) => sum + computeDurationDays(s),
    0
  );
  const currentYearBE = sessions[0]?.yearBE ?? 2570;

  const syncSessionsState = (nextSessions: CourseDateFields[]) => {
    setSessions(nextSessions);
    setDate(formatCourseDateSessions(nextSessions));
    if (error) setError("");
  };

  const handleUpdateSession = (idx: number, nextField: CourseDateFields) => {
    const next = sessions.map((s, i) => (i === idx ? nextField : s));
    syncSessionsState(next);
  };

  const handleAddSession = () => {
    const last = sessions[sessions.length - 1] ?? {
      startDay: 15,
      startMonth: 4,
      endDay: 19,
      endMonth: 4,
      yearBE: 2570,
    };
    const yearCE = last.yearBE - 543;
    // ตั้งต้นช่วงถัดไปห่างจากวันจบช่วงก่อนหน้า 3 วัน และมีระยะเวลาเริ่มต้น 5 วัน
    const nextStart = new Date(yearCE, last.endMonth, last.endDay + 3);
    const nextEnd = new Date(
      nextStart.getFullYear(),
      nextStart.getMonth(),
      nextStart.getDate() + 4
    );

    const newSession: CourseDateFields = {
      startDay: nextStart.getDate(),
      startMonth: nextStart.getMonth(),
      endDay: nextEnd.getDate(),
      endMonth: nextEnd.getMonth(),
      yearBE: last.yearBE,
    };
    syncSessionsState([...sessions, newSession]);
  };

  const handleRemoveSession = (idx: number) => {
    if (sessions.length <= 1) return;
    syncSessionsState(sessions.filter((_, i) => i !== idx));
  };

  const handleYearChange = (newYearBE: number) => {
    const next = sessions.map((s) => ({
      ...s,
      yearBE: newYearBE,
    }));
    syncSessionsState(next);
  };

  // ตรวจสอบการชนกับตารางการแข่งขันกีฬา กกท. (ตรวจสอบทุกช่วงของการอบรม)
  const overlappingSportsEvents = sportsEvents.filter((evt) => {
    if (currentYearBE !== 2570) return false;
    const yearCE = 2570 - 543;
    const evtStart = new Date(yearCE, evt.startMonth - 1, evt.startDay, 0, 0, 0);
    const evtEnd = new Date(yearCE, evt.endMonth - 1, evt.endDay, 23, 59, 59);

    return sessions.some((s) => {
      const sStart = new Date(yearCE, s.startMonth, s.startDay, 0, 0, 0);
      const sEnd = new Date(yearCE, s.endMonth, s.endDay, 23, 59, 59);
      return sStart <= evtEnd && sEnd >= evtStart;
    });
  });

  // ตรวจสอบการซ้อนทับกับหลักสูตรอื่น
  const overlappingCourses = allCourses.filter(
    (c) => c.id !== course.id && isCourseDateOverlapping(date, c.date)
  );

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (imageBusy || pdfBusy || isSavingRef.current) return;
    isSavingRef.current = true;
    setIsSaving(true);

    const resetSaving = () => {
      isSavingRef.current = false;
      setIsSaving(false);
    };

    const trimmedTitle = title.trim();
    const trimmedShortTitle = shortTitle.trim();
    const trimmedDate = date.trim();
    const trimmedLocation = location.trim();
    const trimmedSeats = seats.trim();
    const trimmedWarning = warningMessage.trim();
    const remaining = Number(seatsLeft);
    const capacity = Number(trimmedSeats.match(/\d+/)?.[0] ?? "");

    if (trimmedTitle.length < 3) {
      resetSaving();
      setError("กรุณากรอกชื่อหลักสูตรอย่างน้อย 3 ตัวอักษร");
      return;
    }
    if (!trimmedDate) {
      resetSaving();
      setError("กรุณากรอกช่วงวันที่อบรม");
      return;
    }
    if (!trimmedLocation) {
      resetSaving();
      setError("กรุณากรอกสถานที่อบรม");
      return;
    }
    if (!trimmedSeats) {
      resetSaving();
      setError("กรุณากรอกจำนวนที่นั่ง");
      return;
    }
    if (!Number.isInteger(remaining) || remaining < 0) {
      resetSaving();
      setError("ที่นั่งคงเหลือต้องเป็นจำนวนเต็มตั้งแต่ 0 ขึ้นไป");
      return;
    }
    if (status === "open" && remaining < 1) {
      resetSaving();
      setError("หลักสูตรที่เปิดรับต้องมีที่นั่งคงเหลืออย่างน้อย 1 ที่");
      return;
    }
    if (Number.isFinite(capacity) && remaining > capacity) {
      resetSaving();
      setError("ที่นั่งคงเหลือต้องไม่เกินจำนวนที่นั่งทั้งหมด");
      return;
    }

    const quals = qualificationsText
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
    const reqDocs = requiredDocumentsText
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
    const evalCrit = evaluationCriteriaText
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
    const satSup = satSupportText
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
    const guidelineSummary = guidelinesSummaryText
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);

    let workingSavedGuidelines = [...guidelineFiles];
    if (pendingGuidelineFiles.length > 0) {
      setPdfBusy(true);
      const uploadedItems: CourseGuidelineFile[] = [];
      const remainingPending = [...pendingGuidelineFiles];
      for (const pending of pendingGuidelineFiles) {
        const uploaded = await uploadCourseGuidelinePdf(
          course.id,
          pending.file,
          pending.title
        );
        if (!uploaded) {
          if (uploadedItems.length > 0) {
            workingSavedGuidelines = [...workingSavedGuidelines, ...uploadedItems];
            setGuidelineFiles(workingSavedGuidelines);
            setPendingGuidelineFiles(remainingPending);
          }
          setPdfBusy(false);
          resetSaving();
          setError(
            `อัปโหลดไฟล์หลักเกณฑ์ "${pending.title}" ไม่สำเร็จ กรุณาตรวจสอบขนาดไฟล์ (≤ 10 MB) และการเชื่อมต่อแล้วลองใหม่อีกครั้ง`
          );
          return;
        }
        uploadedItems.push(uploaded);
        const idx = remainingPending.findIndex((p) => p.tempId === pending.tempId);
        if (idx >= 0) remainingPending.splice(idx, 1);
      }
      workingSavedGuidelines = sanitizeCourseGuidelineFiles(
        [...workingSavedGuidelines, ...uploadedItems],
        course.id > 0 ? course.id : undefined
      );
      setGuidelineFiles(workingSavedGuidelines);
      setPendingGuidelineFiles([]);
      setPdfBusy(false);
    }

    let finalAnnouncement = currentAnnouncement;
    if (pdfFile) {
      setPdfBusy(true);
      const uploaded = await uploadCourseAnnouncementPdf(course.id, pdfFile);
      if (uploaded) {
        finalAnnouncement = uploaded;
      }
      setPdfBusy(false);
    }

    const derivedFiscalYear = deriveFiscalYearFromDate(
      trimmedDate,
      course.isHistorical
    );

    const result = onSave({
      title: trimmedTitle,
      shortTitle: trimmedShortTitle || undefined,
      useCustomSchedule,
      registrationDate: registrationDate.trim() || globalSched.registrationDate,
      resultDate: resultDate.trim() || globalSched.resultDate,
      date: trimmedDate,
      fiscalYear: derivedFiscalYear,
      location: trimmedLocation,
      seats: trimmedSeats,
      capacity: Number.isFinite(capacity) && capacity > 0 ? capacity : 40,
      status,
      seatsLeft: status === "full" ? undefined : remaining,
      warningMessage: trimmedWarning,
      targetQuotas: quotas,
      courseObjective: courseObjective.trim(),
      qualifications: quals,
      requiredDocuments: reqDocs,
      evaluationCriteria: evalCrit,
      satSupport: satSup,
      expensesPolicy: expensesPolicy.trim(),
      guidelinesSummary: guidelineSummary,
      guidelineFiles: workingSavedGuidelines,
      documentConfig: {
        ...docConfig,
        saka: {
          ...docConfig.saka,
          hint: docConfig.saka.hint || SAKA_ASSOCIATION_HINT,
          policyVersion: 2,
        },
      },
      announcementFile: finalAnnouncement,
      budget: budget.trim() ? Number(budget.replace(/,/g, "")) : undefined,
      province: province.trim() || undefined,
      ...(course.id === 0 || image !== course.image ? { image } : {}),
    });
    if (typeof result === "string") {
      resetSaving();
      setError(result);
      return;
    }
    if (result) {
      onClose();
    } else {
      resetSaving();
    }
  };

  const isCustomImage = image.startsWith("data:image/");

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center p-0 sm:items-center sm:p-4">
      <button
        type="button"
        aria-label="ปิดหน้าต่างแก้ไขหลักสูตร"
        onClick={onClose}
        className="absolute inset-0 bg-[#0f172a]/55 backdrop-blur-[2px]"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="course-edit-title"
        className="relative flex max-h-[calc(100dvh-1rem)] w-full max-w-[580px] flex-col rounded-t-xl border border-[#e5e7eb] bg-white shadow-2xl sm:max-h-[90dvh] sm:rounded-xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#eef0f3] px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-[#6b7280]">
              {course.id === 0 ? "หลักสูตรใหม่" : `รหัสหลักสูตร #${course.id}`}
            </p>
            <h2
              id="course-edit-title"
              className="mt-0.5 text-[16px] font-semibold text-[#111827]"
            >
              {course.id === 0 ? "เพิ่มหลักสูตรอบรมใหม่" : "แก้ไขรายละเอียดหลักสูตร"}
            </h2>
            <p className="mt-1 text-[11px] leading-relaxed text-[#6b7280]">
              การเปลี่ยนแปลงจะมีผลกับหน้าเว็บสาธารณะทันที
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิด"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[5px] text-[#6b7280] transition-colors hover:bg-[#f3f4f6] hover:text-[#111827]"
          >
            <CloseIcon />
          </button>
        </div>

        <form
          id="course-edit-form"
          onSubmit={handleSubmit}
          className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5"
        >
          <div className="space-y-3">
            <div>
              <p className={labelClass}>รูปประกอบหลักสูตร</p>
              <div className="mt-1 flex flex-col gap-3 sm:flex-row sm:items-start">
                <div className="relative aspect-[16/9] w-full shrink-0 overflow-hidden rounded-[6px] border border-[#e5e7eb] bg-[#e5e7eb] sm:w-[200px]">
                  <Image
                    src={image}
                    alt={`ตัวอย่างรูป ${course.imageAlt}`}
                    fill
                    sizes="(max-width: 640px) 100vw, 200px"
                    className="object-cover"
                  />
                  {imageBusy && (
                    <div className="absolute inset-0 flex items-center justify-center bg-white/75 text-[11px] font-medium text-[#1e3a8a]">
                      กำลังปรับขนาดรูป…
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <input
                    ref={fileInputRef}
                    id="course-image"
                    type="file"
                    accept={ACCEPTED_IMAGE_TYPES.join(",")}
                    onChange={handleImageChange}
                    className="sr-only"
                  />
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={imageBusy}
                      className="inline-flex h-9 items-center justify-center rounded-[5px] border border-[#c7d7ea] bg-white px-3 text-[12px] font-semibold text-[#1e3a8a] transition-colors hover:bg-[#eff6ff] disabled:cursor-wait disabled:opacity-60"
                    >
                      เลือกรูปใหม่
                    </button>
                    {image !== seedImage && (
                      <button
                        type="button"
                        onClick={handleResetImage}
                        disabled={imageBusy}
                        className="inline-flex h-9 items-center justify-center rounded-[5px] border border-[#d1d5db] bg-white px-3 text-[12px] font-medium text-[#374151] transition-colors hover:bg-[#f8fafc] disabled:opacity-60"
                      >
                        คืนค่ารูปเดิม
                      </button>
                    )}
                  </div>
                  <p className="mt-1.5 text-[10.5px] leading-relaxed text-[#6b7280]">
                    {imageInfo ||
                      (isCustomImage
                        ? "ใช้รูปที่อัปโหลดเอง"
                        : "ใช้รูปมาตรฐานของระบบ")}
                  </p>
                  <p className="mt-0.5 text-[10.5px] leading-relaxed text-[#6b7280]">
                    JPG, PNG หรือ WebP ไม่เกิน 10 MB · แนะนำสัดส่วน 16:9
                    ระบบจะย่อรูปอัตโนมัติ
                  </p>
                  <p className="mt-0.5 text-[10.5px] leading-relaxed text-[#9a5c00]">
                    รูปที่อัปโหลดจะเก็บไว้ในเบราว์เซอร์นี้เท่านั้น
                  </p>
                </div>
              </div>
            </div>

            <div>
              <label htmlFor="course-title" className={labelClass}>
                ชื่อหลักสูตร (ชื่อเต็ม)
              </label>
              <input
                id="course-title"
                ref={titleRef}
                value={title}
                onChange={(event) => {
                  setTitle(event.target.value);
                  if (error) setError("");
                }}
                className={fieldClass}
              />
            </div>

            <div className="rounded-lg border border-[#e2e8f0] bg-[#f8fafc] p-2.5">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="course-short-title" className={labelClass}>
                  🏷️ ป้ายหมวดหมู่ย่อ (แสดงบนตาราง Timeline และตัวกรอง)
                </label>
                <button
                  type="button"
                  onClick={() => {
                    const t = title.trim();
                    let suggested = "ทั่วไป";
                    if (t.includes("งบประมาณ") || t.includes("จัดซื้อ")) {
                      suggested = "งบประมาณและพัสดุ";
                    } else if (t.includes("นานาชาติ") || t.includes("ส่งเสริมศักยภาพการบริหาร")) {
                      suggested = "การจัดการ";
                    } else if (t.includes("ผู้บริหาร") || t.includes("บริหารจัดการองค์")) {
                      suggested = "ผู้บริหาร";
                    } else if (t.includes("ผู้ฝึกสอน") || t.includes("โค้ช")) {
                      suggested = "ผู้ฝึกสอน";
                    } else if (t.includes("ผู้ตัดสิน") || t.includes("กรรมการ")) {
                      suggested = "ผู้ตัดสิน";
                    } else if (t.includes("วิทยาศาสตร์")) {
                      suggested = "วิทยาศาสตร์การกีฬา";
                    } else {
                      suggested = t.replace(/^หลักสูตร\s*/, "").slice(0, 18);
                    }
                    setShortTitle(suggested);
                    if (error) setError("");
                  }}
                  className="rounded border border-[#cbd5e1] bg-white px-2 py-0.5 text-[10px] font-semibold text-[#16265E] transition hover:bg-[#eef2f9]"
                >
                  ✨ ตั้งอัตโนมัติตามชื่อหลักสูตร
                </button>
              </div>
              <input
                id="course-short-title"
                value={shortTitle}
                onChange={(event) => {
                  setShortTitle(event.target.value);
                  if (error) setError("");
                }}
                placeholder="เช่น ผู้บริหาร, ผู้ฝึกสอน, งบประมาณและพัสดุ, การจัดการ"
                className={fieldClass}
              />
              <div className="mt-1.5 flex flex-wrap items-center gap-1">
                <span className="text-[10px] font-medium text-[#64748b]">
                  เลือกด่วน:
                </span>
                {[
                  "ผู้บริหาร",
                  "ผู้ฝึกสอน",
                  "งบประมาณและพัสดุ",
                  "การจัดการ",
                  "วิทยาศาสตร์การกีฬา",
                  "ผู้ตัดสิน",
                ].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      setShortTitle(preset);
                      if (error) setError("");
                    }}
                    className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold transition ${
                      shortTitle === preset
                        ? "border-[#16265E] bg-[#16265E] text-white"
                        : "border-[#cbd5e1] bg-white text-[#334155] hover:border-[#16265E] hover:text-[#16265E]"
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            {/* ==================== 3-STEP COURSE SCHEDULE PICKER ==================== */}
            <div className="space-y-3 rounded-xl border border-[#cbd5e1] bg-[#f8fafc] p-3">
              <div className="border-b border-[#e2e8f0] pb-2.5">
                <h3 className="text-[12.5px] font-bold text-[#16265E]">
                  🗓️ กำหนดการหลักสูตร (รับสมัคร • ประกาศผล • จัดอบรม)
                </h3>
                <p className="mt-0.5 text-[10px] text-[#64748b]">
                  เลือกใช้กำหนดการรับสมัครและประกาศผลร่วมกับทุกหลักสูตร หรือปลดล็อกเพื่อปรับแยกเฉพาะหลักสูตรนี้
                </p>

                {/* 2-Option Mode Switcher */}
                <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => setUseCustomSchedule(false)}
                    className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-[11px] transition ${
                      !useCustomSchedule
                        ? "border-[#1e3a8a] bg-[#eff6ff] font-bold text-[#1e3a8a] shadow-2xs"
                        : "border-[#cbd5e1] bg-white font-medium text-[#475569] hover:bg-[#f1f5f9]"
                    }`}
                  >
                    <span className="text-sm">
                      {!useCustomSchedule ? "🔘" : "⚪"}
                    </span>
                    <div>
                      <div>🌐 ใช้กำหนดการเดียวกับทุกหลักสูตร</div>
                      <div className="text-[9.5px] font-normal text-[#64748b]">
                        อ้างอิงวันรับสมัคร &amp; วันประกาศผลส่วนกลาง
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setUseCustomSchedule(true)}
                    className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-[11px] transition ${
                      useCustomSchedule
                        ? "border-[#d97706] bg-[#fffbeb] font-bold text-[#92400e] shadow-2xs"
                        : "border-[#cbd5e1] bg-white font-medium text-[#475569] hover:bg-[#f1f5f9]"
                    }`}
                  >
                    <span className="text-sm">
                      {useCustomSchedule ? "🔘" : "⚪"}
                    </span>
                    <div>
                      <div>✏️ กำหนดวันแยกเฉพาะหลักสูตรนี้</div>
                      <div className="text-[9.5px] font-normal text-[#64748b]">
                        ปรับเปลี่ยนวันรับสมัคร/ประกาศผลแยกอิสระ
                      </div>
                    </div>
                  </button>
                </div>
              </div>

              <div
                className={`space-y-2.5 rounded-lg border p-2.5 ${
                  useCustomSchedule
                    ? "border-[#fde68a] bg-[#fffbeb]/40"
                    : "border-[#bfdbfe] bg-[#eff6ff]/40"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className={`text-[11px] font-bold ${
                      useCustomSchedule ? "text-[#92400e]" : "text-[#1e3a8a]"
                    }`}
                  >
                    {useCustomSchedule
                      ? "✏️ กำหนดวันรับสมัครและประกาศผลเฉพาะหลักสูตรนี้:"
                      : "🌐 วันรับสมัครและประกาศผลกลาง (หากเปลี่ยนจะอัปเดตให้ทุกหลักสูตรที่ใช้กำหนดการกลาง):"}
                  </span>
                  <button
                    type="button"
                    onClick={handleAutoCalculateSchedule}
                    className="inline-flex items-center gap-1 rounded-md border border-[#3b82f6] bg-white px-2 py-0.5 text-[10px] font-bold text-[#1d4ed8] transition hover:bg-[#dbeafe]"
                  >
                    <span>⚡ คำนวณล่วงหน้าอัตโนมัติจากวันอบรม</span>
                  </button>
                </div>

                {/* 1. ช่วงวันเปิดรับสมัคร (registrationDate) */}
                <ThaiCalendarRangePicker
                  value={regFields}
                  onChange={syncRegFields}
                  tone="blue"
                  badgeLabel={
                    useCustomSchedule
                      ? "1. 📥 เปิดรับสมัคร (เฉพาะหลักสูตรนี้)"
                      : "1. 📥 เปิดรับสมัครกลาง (ทุกหลักสูตร)"
                  }
                  presets={[
                    { days: 7, label: "7 วัน" },
                    { days: 14, label: "14 วัน" },
                    { days: 17, label: "17 วัน (มาตรฐาน)" },
                    { days: 30, label: "30 วัน" },
                  ]}
                />

                {/* 2. วันประกาศผลผู้มีสิทธิ์เข้าอบรม (resultDate) */}
                <ThaiCalendarRangePicker
                  value={resultFields}
                  onChange={syncResultFields}
                  tone="red"
                  badgeLabel={
                    useCustomSchedule
                      ? "2. 📣 วันประกาศผล (เฉพาะหลักสูตรนี้)"
                      : "2. 📣 วันประกาศผลกลาง (ทุกหลักสูตร)"
                  }
                  presets={[
                    { days: 1, label: "วันเดียว (1 วัน)" },
                    { days: 2, label: "ช่วง 2 วัน" },
                    { days: 3, label: "ช่วง 3 วัน" },
                  ]}
                />
              </div>

              {/* 3. Multi-Session Smart Date Range Picker (ช่วงวันที่อบรม) */}
              <div className="rounded-lg border border-[#bbf7d0] bg-[#f0fdf4]/40 p-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="inline-flex items-center rounded bg-[#16803c] px-1.5 py-0.5 text-[10px] font-bold text-white">
                        3. 🎓 ช่วงวันจัดอบรมจริง
                      </span>
                      <label className="text-[11.5px] font-bold text-[#166534]">
                        ปฏิทินเลือกช่วงวันอบรม
                      </label>
                    </div>
                    <p className="mt-0.5 text-[10px] text-[#64748b]">
                      รองรับทั้งการอบรมรวดเดียว หรือแบ่งเป็นหลายช่วง (เช่น ช่วงละ 2 วัน และ 5 วัน)
                    </p>
                  </div>
                  <div className="inline-flex items-center gap-1.5 rounded-full border border-[#bbf7d0] bg-white px-2.5 py-0.5 text-[11px] font-bold text-[#166534]">
                    <span>ผลลัพธ์: {date}</span>
                    <span className="rounded-full bg-[#16803c] px-1.5 py-0.2 text-[9.5px] font-semibold text-white">
                      {sessions.length > 1
                        ? `${sessions.length} ช่วง · รวม ${totalDurationDays} วัน`
                        : `${totalDurationDays} วัน`}
                    </span>
                  </div>
                </div>

                {/* Sessions List */}
                <div className="mt-2.5 space-y-2">
                  {sessions.map((session, idx) => (
                    <ThaiCalendarRangePicker
                      key={idx}
                      value={session}
                      onChange={(nextField) =>
                        handleUpdateSession(idx, nextField)
                      }
                      tone="green"
                      badgeLabel={
                        sessions.length > 1
                          ? `อบรมช่วงที่ ${idx + 1}`
                          : "วันจัดอบรม"
                      }
                      presets={[
                        { days: 1, label: "1 วัน" },
                        { days: 2, label: "2 วัน" },
                        { days: 3, label: "3 วัน" },
                        { days: 5, label: "5 วัน" },
                        { days: 7, label: "7 วัน" },
                        { days: 10, label: "10 วัน" },
                        { days: 14, label: "14 วัน" },
                      ]}
                      allowCustomDaysInput
                      sportsEvents={sportsEvents}
                      onRemoveSession={
                        sessions.length > 1
                          ? () => handleRemoveSession(idx)
                          : undefined
                      }
                    />
                  ))}
                </div>

              {/* Add Session Button */}
              <div className="mt-2">
                <button
                  type="button"
                  onClick={handleAddSession}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-dashed border-[#93c5fd] bg-white px-3 py-1.5 text-[11px] font-semibold text-[#1e40af] transition hover:border-[#3b82f6] hover:bg-[#eff6ff]"
                >
                  <span>+ เพิ่มช่วงเวลาอบรม (เช่น แบ่งอบรมช่วงที่ {sessions.length + 1} / ภาคปฏิบัติ)</span>
                </button>
              </div>

              {/* Year & Status Row */}
              <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label htmlFor="course-year" className="block text-[10.5px] font-medium text-[#475569]">
                    ปี พ.ศ. ช่วงอบรม (ปีงบประมาณ พ.ศ. {deriveFiscalYearFromDate(date, course.isHistorical)})
                  </label>
                  <select
                    id="course-year"
                    value={currentYearBE}
                    onChange={(e) => handleYearChange(Number(e.target.value))}
                    className="mt-1 h-8 w-full rounded border border-[#d1d5db] bg-white px-2.5 text-[12px] font-medium text-[#111827] outline-none focus:border-[#1e3a8a]"
                  >
                    <option value={2570}>พ.ศ. 2570 (ปีงบประมาณ 2570 - ค่าเริ่มต้น)</option>
                    <option value={2569}>พ.ศ. 2569 (ต.ค.-ธ.ค. นับเป็นปีงบฯ 2570)</option>
                    <option value={2571}>พ.ศ. 2571</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="course-status" className="block text-[10.5px] font-medium text-[#475569]">
                    สถานะการรับสมัคร
                  </label>
                  <select
                    id="course-status"
                    value={status}
                    onChange={(event) => {
                      setStatus(event.target.value as Course["status"]);
                      if (error) setError("");
                    }}
                    className="mt-1 h-8 w-full rounded border border-[#d1d5db] bg-white px-2.5 text-[12px] font-medium text-[#111827] outline-none focus:border-[#1e3a8a]"
                  >
                    <option value="open">เปิดรับสมัคร</option>
                    <option value="full">เต็มแล้ว / ปิดรับ</option>
                  </select>
                </div>
              </div>

              {/* Smart Conflict Warnings */}
              {overlappingSportsEvents.length > 0 && (
                <div className="mt-2.5 rounded-md border border-[#fde68a] bg-[#fffbeb] px-2.5 py-2 text-[11px] text-[#92400e]">
                  <p className="font-semibold">
                    ⚠️ แจ้งเตือน: ช่วงวันอบรมนี้ตรงกับปฏิทินการแข่งขันกีฬา กกท.
                  </p>
                  <ul className="mt-0.5 list-inside list-disc space-y-0.5 text-[10.5px]">
                    {overlappingSportsEvents.map((evt) => (
                      <li key={evt.id}>
                        <span className="font-medium">{evt.title}</span> ({evt.dateRange} · {evt.location})
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {overlappingCourses.length > 0 && (
                <div className="mt-2 rounded-md border border-[#bfdbfe] bg-[#eff6ff] px-2.5 py-1.5 text-[10.5px] text-[#1e40af]">
                  ℹ️ วันอบรมซ้อนทับกับหลักสูตรอื่น ({overlappingCourses.length} หลักสูตร):{" "}
                  {overlappingCourses.map((c) => `${c.title} (${c.date})`).join(", ")}
                </div>
              )}
              </div>
            </div>

            <div>
              <label htmlFor="course-location" className={labelClass}>
                สถานที่อบรม
              </label>
              <input
                id="course-location"
                value={location}
                onChange={(event) => {
                  const val = event.target.value;
                  setLocation(val);
                  const detected = detectProvinceFromLocation(val);
                  if (detected) setProvince(detected);
                  if (error) setError("");
                }}
                className={fieldClass}
              />
            </div>

            {/* จังหวัดหลักที่จัดอบรม & งบประมาณที่จัดสรร */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <div className="flex items-center justify-between">
                  <label htmlFor="course-province" className={labelClass}>
                    จังหวัดหลักที่จัดอบรม
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const detected = detectProvinceFromLocation(location);
                      if (detected) setProvince(detected);
                    }}
                    className="text-[10px] text-[#1e40af] hover:underline cursor-pointer"
                    title="ตรวจจับชื่อจังหวัดจากข้อความสถานที่โดยอัตโนมัติ"
                  >
                    ↺ ตรวจจับจากสถานที่
                  </button>
                </div>
                <select
                  id="course-province"
                  value={province}
                  onChange={(e) => setProvince(e.target.value)}
                  className={fieldClass}
                >
                  {Object.values(THAI_REGIONS).map((reg) => (
                    <optgroup key={reg.key} label={`📍 ${reg.nameTh}`}>
                      {THAI_PROVINCES.filter((p) => p.region === reg.key).map((p) => (
                        <option key={p.id} value={p.nameTh}>
                          {p.nameTh} ({p.nameEn})
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label htmlFor="course-budget" className={labelClass}>
                    งบประมาณที่จัดสรร (บาท)
                  </label>
                  <span className="text-[10px] text-gray-500">
                    สำหรับคำนวณความคุ้มค่า
                  </span>
                </div>
                <div className="relative mt-1">
                  <input
                    id="course-budget"
                    type="number"
                    min="0"
                    step="1000"
                    value={budget}
                    onChange={(e) => setBudget(e.target.value)}
                    placeholder="เช่น 450000"
                    className="h-9 w-full rounded-[5px] border border-[#d1d5db] bg-white pl-3 pr-8 text-[12.5px] text-[#1f2937] outline-none transition focus:border-[#1e3a8a] focus:ring-2 focus:ring-[#1e3a8a]/20"
                  />
                  <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-gray-500">
                    ฿
                  </span>
                </div>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="course-seats" className={labelClass}>
                  จำนวนที่นั่ง
                </label>
                <input
                  id="course-seats"
                  value={seats}
                  onChange={(event) => {
                    const newSeats = event.target.value;
                    setSeats(newSeats);
                    if (error) setError("");

                    // คำนวณที่นั่งคงเหลือให้อัตโนมัติเมื่อมีการเปลี่ยนจำนวนที่นั่งทั้งหมด
                    const match = newSeats.match(/\d+/);
                    if (match) {
                      const newCap = parseInt(match[0], 10);
                      const prevCap = Number(course.seats?.match(/\d+/)?.[0]) || course.capacity || newCap;
                      const currentApproved = Math.max(0, prevCap - (course.seatsLeft ?? prevCap));
                      const autoSeatsLeft = Math.max(0, newCap - currentApproved);
                      setSeatsLeft(String(autoSeatsLeft));
                    }
                  }}
                  placeholder="เช่น จำนวนที่นั่ง 40 คน"
                  className={fieldClass}
                />
              </div>
              <div>
                <div className="flex items-center justify-between">
                  <label htmlFor="course-seats-left" className={labelClass}>
                    ที่นั่งคงเหลือ
                  </label>
                  <span className="rounded bg-[#eff6ff] px-1.5 py-0.5 text-[9.5px] font-medium text-[#1e40af]">
                    คำนวณให้อัตโนมัติ
                  </span>
                </div>
                <input
                  id="course-seats-left"
                  type="number"
                  min={0}
                  value={status === "full" ? "0" : seatsLeft}
                  disabled={status === "full"}
                  onChange={(event) => {
                    setSeatsLeft(event.target.value);
                    if (error) setError("");
                  }}
                  className={fieldClass}
                />
              </div>
            </div>

            {/* เป้าหมายสัดส่วนกลุ่มเป้าหมาย (5 กลุ่ม) */}
            {(() => {
              const currentCapacity =
                Number(seats.match(/\d+/)?.[0]) || course.capacity || 40;
              const totalQuotas = getTotalTargetQuotas(quotas);
              const isQuotaMatched = totalQuotas === currentCapacity;

              return (
                <div className="rounded-[7px] border border-[#dbe4ef] bg-[#f8fbff] p-3 text-[12px]">
                  <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-[#e2e8f0] pb-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h3 className="font-semibold text-[#1e3a8a] text-[12.5px]">
                          เป้าหมายเชิงสัดส่วน 5 กลุ่มเป้าหมาย (คน)
                        </h3>
                        {isQuotaMatched ? (
                          <span className="inline-flex items-center gap-1 rounded bg-[#dcfce7] border border-[#86efac] px-2 py-0.5 text-[10px] font-bold text-[#166534]">
                            <span>✓</span>
                            <span>ตรงกับที่นั่ง ({currentCapacity} คน)</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded bg-[#fef3c7] border border-[#fcd34d] px-2 py-0.5 text-[10px] font-bold text-[#92400e]">
                            <span>⚠️</span>
                            <span>รวม {totalQuotas} คน (ไม่ตรงกับที่นั่ง {currentCapacity} คน)</span>
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-[10px] text-[#6b7280]">
                        กำหนดเป้าหมายเพื่อช่วยมองเห็นภาพรวมและกำกับสัดส่วนการอนุมัติตัวจริง
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setQuotas(balanceQuotasToCapacity(currentCapacity))
                        }
                        className="inline-flex items-center gap-1 rounded border border-[#93c5fd] bg-white px-2 py-1 text-[10.5px] font-semibold text-[#1d4ed8] shadow-2xs hover:bg-[#eff6ff] transition"
                        title={`ปรับเกลี่ยสัดส่วนให้เท่ากับ ${currentCapacity} ที่นั่งอัตโนมัติ`}
                      >
                        <span>⚡ ปรับสัดส่วนให้เท่ากับ {currentCapacity} ที่นั่ง</span>
                      </button>
                      <span
                        className={`rounded px-2 py-0.5 text-[11px] font-bold ${
                          isQuotaMatched
                            ? "bg-[#dbeafe] text-[#1e40af]"
                            : "bg-[#fee2e2] text-[#991b1b] border border-[#fca5a5]"
                        }`}
                      >
                        รวมเป้าหมาย: {totalQuotas}/{currentCapacity} คน
                      </span>
                    </div>
                  </div>

                  <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {TARGET_GROUPS.map((group) => (
                      <div
                        key={group.key}
                        className="flex items-center justify-between gap-2 rounded bg-white px-2.5 py-1.5 border border-[#e5e7eb]"
                      >
                        <label
                          htmlFor={`quota-${group.key}`}
                          className="text-[11px] font-medium text-[#374151]"
                        >
                          {group.label}
                        </label>
                        <div className="flex items-center gap-1 shrink-0">
                          <input
                            id={`quota-${group.key}`}
                            type="number"
                            min={0}
                            value={quotas[group.key]}
                            onChange={(e) => {
                              const val = Math.max(
                                0,
                                parseInt(e.target.value, 10) || 0
                              );
                              setQuotas((prev) => ({ ...prev, [group.key]: val }));
                            }}
                            className="h-7 w-16 rounded border border-[#d1d5db] bg-white text-center text-[12px] font-semibold text-[#111827] outline-none focus:border-[#1e3a8a]"
                          />
                          <span className="text-[10px] text-[#6b7280]">คน</span>
                        </div>
                      </div>
                    ))}
                  </div>
                  <p className="mt-2.5 text-[10.5px] text-[#475569] leading-relaxed">
                    💡 <span className="font-semibold text-[#1e3a8a]">หมายเหตุ:</span> เฉพาะกลุ่มเป้าหมายที่กำหนดจำนวน{" "}
                    <span className="font-semibold">มากกว่า 0 คน</span> เท่านั้นที่จะแสดงให้ผู้สมัครเลือกในหน้าแบบฟอร์มสมัครเรียน (หากตั้งเป็น 0 คน ระบบจะซ่อนตัวเลือกนั้นให้อัตโนมัติ)
                  </p>
                </div>
              );
            })()}

            <div>
              <label htmlFor="course-warning" className={labelClass}>
                หมายเหตุ / คำเตือนสั้น
              </label>
              <textarea
                id="course-warning"
                value={warningMessage}
                onChange={(event) => setWarningMessage(event.target.value)}
                rows={2}
                placeholder="เว้นว่างได้หากไม่มีหมายเหตุ"
                className="mt-1 w-full resize-y rounded-[5px] border border-[#d1d5db] bg-white px-3 py-2 text-[12.5px] leading-relaxed text-[#1f2937] outline-none transition focus:border-[#1e3a8a] focus:ring-2 focus:ring-[#1e3a8a]/20"
              />
            </div>

            <div className="border-t border-[#e5e7eb] pt-3">
              <h3 className="text-[12px] font-bold text-[#16265E]">
                ข้อมูลคุณสมบัติและเงื่อนไข (แสดงในหน้าต่างป๊อปอัปให้ผู้สมัครอ่าน)
              </h3>
            </div>

            <div>
              <label htmlFor="course-objective" className={labelClass}>
                วัตถุประสงค์ของหลักสูตร
              </label>
              <textarea
                id="course-objective"
                value={courseObjective}
                onChange={(event) => setCourseObjective(event.target.value)}
                rows={2}
                placeholder="ระบุวัตถุประสงค์ของหลักสูตรนี้..."
                className="mt-1 w-full resize-y rounded-[5px] border border-[#d1d5db] bg-white px-3 py-2 text-[12.5px] leading-relaxed text-[#1f2937] outline-none transition focus:border-[#1e3a8a] focus:ring-2 focus:ring-[#1e3a8a]/20"
              />
            </div>

            <div>
              <label htmlFor="course-quals" className={labelClass}>
                คุณสมบัติของผู้สมัคร (ขึ้นบรรทัดใหม่เพื่อแยกข้อ)
              </label>
              <textarea
                id="course-quals"
                value={qualificationsText}
                onChange={(event) => setQualificationsText(event.target.value)}
                rows={3}
                placeholder="1. มีสัญชาติไทย...&#10;2. มีประสบการณ์..."
                className="mt-1 w-full resize-y rounded-[5px] border border-[#d1d5db] bg-white px-3 py-2 text-[12.5px] leading-relaxed text-[#1f2937] outline-none transition focus:border-[#1e3a8a] focus:ring-2 focus:ring-[#1e3a8a]/20"
              />
            </div>

            {/* กล่องกำหนดการเปิดใช้งานเอกสารแนบในหน้าสมัคร */}
            <div className="rounded-[6px] border border-[#cbd5e1] bg-[#f8fafc] p-3.5 space-y-3">
              <div className="flex items-center justify-between border-b border-[#e2e8f0] pb-2">
                <div>
                  <h4 className="text-[12.5px] font-bold text-[#0f172a] flex items-center gap-1.5">
                    📁 กำหนดเอกสารแนบในหน้าสมัครเรียน
                  </h4>
                  <p className="text-[11px] text-[#64748b]">
                    เลือกเปิด-ปิดเอกสารที่ต้องใช้ (เอกสารที่ไม่ได้เปิดใช้จะถูกซ่อนจากหน้าจอสมัครโดยอัตโนมัติ)
                  </p>
                </div>
              </div>

              <div className="grid gap-2.5 sm:grid-cols-2">
                {/* 1. รูปถ่าย */}
                <div className="rounded-[5px] border border-[#e2e8f0] bg-white p-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-semibold text-[#1e293b]">📷 1. รูปถ่ายหน้าตรง</span>
                    <span className="rounded bg-[#dcfce7] px-1.5 py-0.5 text-[10px] font-semibold text-[#166534]">
                      เปิดใช้งาน (บังคับ)
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-[#64748b]">สำหรับพิมพ์บัตรประจำตัวผู้เข้าอบรม</p>
                </div>

                {/* 2. หนังสือนำส่ง */}
                <div className="rounded-[5px] border border-[#e2e8f0] bg-white p-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-semibold text-[#1e293b]">📄 2. หนังสือนำส่งต้นสังกัด</span>
                    <label className="flex items-center gap-1.5 cursor-pointer text-[11px] font-medium text-[#1e40af]">
                      <input
                        type="checkbox"
                        checked={docConfig.cover.enabled}
                        onChange={(e) =>
                          setDocConfig({
                            ...docConfig,
                            cover: { ...docConfig.cover, enabled: e.target.checked },
                          })
                        }
                        className="h-3.5 w-3.5 rounded border-[#cbd5e1] text-[#1e40af]"
                      />
                      แสดงในหน้าสมัคร
                    </label>
                  </div>
                  {docConfig.cover.enabled && (
                    <label className="mt-2 flex items-center gap-1.5 cursor-pointer text-[11px] text-[#334155]">
                      <input
                        type="checkbox"
                        checked={docConfig.cover.required}
                        onChange={(e) =>
                          setDocConfig({
                            ...docConfig,
                            cover: { ...docConfig.cover, required: e.target.checked },
                          })
                        }
                        className="h-3.5 w-3.5 rounded border-[#cbd5e1] text-[#dc2626]"
                      />
                      <span>บังคับต้องแนบ (ไม่แนบส่งไม่ได้)</span>
                    </label>
                  )}
                </div>

                {/* 3. หนังสือรับรอง */}
                <div className="rounded-[5px] border border-[#e2e8f0] bg-white p-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-semibold text-[#1e293b]">📜 3. หนังสือรับรองการปฏิบัติหน้าที่</span>
                    <label className="flex items-center gap-1.5 cursor-pointer text-[11px] font-medium text-[#1e40af]">
                      <input
                        type="checkbox"
                        checked={docConfig.certificate.enabled}
                        onChange={(e) =>
                          setDocConfig({
                            ...docConfig,
                            certificate: { ...docConfig.certificate, enabled: e.target.checked },
                          })
                        }
                        className="h-3.5 w-3.5 rounded border-[#cbd5e1] text-[#1e40af]"
                      />
                      แสดงในหน้าสมัคร
                    </label>
                  </div>
                  {docConfig.certificate.enabled && (
                    <label className="mt-2 flex items-center gap-1.5 cursor-pointer text-[11px] text-[#334155]">
                      <input
                        type="checkbox"
                        checked={docConfig.certificate.required}
                        onChange={(e) =>
                          setDocConfig({
                            ...docConfig,
                            certificate: { ...docConfig.certificate, required: e.target.checked },
                          })
                        }
                        className="h-3.5 w-3.5 rounded border-[#cbd5e1] text-[#dc2626]"
                      />
                      <span>บังคับต้องแนบ (ไม่แนบส่งไม่ได้)</span>
                    </label>
                  )}
                </div>

                {/* 4. สำเนาบัตรประชาชน */}
                <div className="rounded-[5px] border border-[#e2e8f0] bg-white p-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-semibold text-[#1e293b]">🪪 4. สำเนาบัตรประชาชน</span>
                    <label className="flex items-center gap-1.5 cursor-pointer text-[11px] font-medium text-[#1e40af]">
                      <input
                        type="checkbox"
                        checked={docConfig.idcard.enabled}
                        onChange={(e) =>
                          setDocConfig({
                            ...docConfig,
                            idcard: { ...docConfig.idcard, enabled: e.target.checked },
                          })
                        }
                        className="h-3.5 w-3.5 rounded border-[#cbd5e1] text-[#1e40af]"
                      />
                      แสดงในหน้าสมัคร
                    </label>
                  </div>
                  {docConfig.idcard.enabled && (
                    <label className="mt-2 flex items-center gap-1.5 cursor-pointer text-[11px] text-[#334155]">
                      <input
                        type="checkbox"
                        checked={docConfig.idcard.required}
                        onChange={(e) =>
                          setDocConfig({
                            ...docConfig,
                            idcard: { ...docConfig.idcard, required: e.target.checked },
                          })
                        }
                        className="h-3.5 w-3.5 rounded border-[#cbd5e1] text-[#dc2626]"
                      />
                      <span>บังคับต้องแนบ (ไม่แนบส่งไม่ได้)</span>
                    </label>
                  )}
                </div>

                {/* 5. ส.ฬ.8 */}
                <div className={`rounded-[5px] border p-2.5 ${docConfig.saka.enabled ? "border-[#fde68a] bg-[#fffbeb]" : "border-[#e2e8f0] bg-white"}`}>
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-semibold text-[#1e293b]">📋 5. สำเนาใบ ส.ฬ. 8</span>
                    <label className="flex items-center gap-1.5 cursor-pointer text-[11px] font-medium text-[#b45309]">
                      <input
                        type="checkbox"
                        checked={docConfig.saka.enabled}
                        onChange={(e) =>
                          setDocConfig({
                            ...docConfig,
                            saka: {
                              ...docConfig.saka,
                              enabled: e.target.checked,
                              policyVersion: 2,
                            },
                          })
                        }
                        className="h-3.5 w-3.5 rounded border-[#cbd5e1] text-[#b45309]"
                      />
                      แสดงในหน้าสมัคร
                    </label>
                  </div>
                  {docConfig.saka.enabled && (
                    <div className="mt-2 space-y-2">
                      <div className="rounded-[4px] border border-[#fde68a] bg-white/80 p-2 space-y-1">
                        <p className="text-[10.5px] font-semibold text-[#92400e]">
                          กลุ่มเป้าหมายที่ต้องแสดงเอกสารนี้:
                        </p>
                        <label className="flex items-center gap-1.5 cursor-pointer text-[11px] text-[#334155]">
                          <input
                            type="radio"
                            name="saka-target-scope"
                            checked={
                              !docConfig.saka.onlyTargetGroups ||
                              docConfig.saka.onlyTargetGroups.length === 0
                            }
                            onChange={() =>
                              setDocConfig({
                                ...docConfig,
                                saka: {
                                  ...docConfig.saka,
                                  onlyTargetGroups: undefined,
                                  policyVersion: 2,
                                },
                              })
                            }
                            className="h-3.5 w-3.5 text-[#1e3a8a]"
                          />
                          <span>ใช้กับทุกกลุ่มเป้าหมาย</span>
                        </label>
                        <label className="flex items-center gap-1.5 cursor-pointer text-[11px] text-[#334155]">
                          <input
                            type="radio"
                            name="saka-target-scope"
                            checked={
                              Boolean(docConfig.saka.onlyTargetGroups?.length)
                            }
                            onChange={() =>
                              setDocConfig({
                                ...docConfig,
                                saka: {
                                  ...docConfig.saka,
                                  onlyTargetGroups: [...SAKA_ASSOCIATION_TARGET_GROUPS],
                                  hint: docConfig.saka.hint || SAKA_ASSOCIATION_HINT,
                                  policyVersion: 2,
                                },
                              })
                            }
                            className="h-3.5 w-3.5 text-[#1e3a8a]"
                          />
                          <span>
                            เฉพาะสมาคมกีฬาแห่งประเทศไทย และสมาคมกีฬาแห่งจังหวัด (ซ่อนสำหรับกลุ่มอื่น)
                          </span>
                        </label>
                      </div>

                      <label className="flex items-center gap-1.5 cursor-pointer text-[11px] text-[#92400e]">
                        <input
                          type="checkbox"
                          checked={docConfig.saka.required}
                          onChange={(e) =>
                            setDocConfig({
                              ...docConfig,
                              saka: {
                                ...docConfig.saka,
                                required: e.target.checked,
                                policyVersion: 2,
                              },
                            })
                          }
                          className="h-3.5 w-3.5 rounded border-[#cbd5e1] text-[#dc2626]"
                        />
                        <span className="font-semibold text-[#b91c1c]">⚠️ บังคับต้องแนบเพื่อการสมัคร</span>
                      </label>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div>
              <label htmlFor="course-docs" className={labelClass}>
                เอกสารและหลักฐานประกอบการสมัคร (ขึ้นบรรทัดใหม่เพื่อแยกรายการ)
              </label>
              <textarea
                id="course-docs"
                value={requiredDocumentsText}
                onChange={(event) => setRequiredDocumentsText(event.target.value)}
                rows={3}
                placeholder="1. รูปถ่าย...&#10;2. สำเนาบัตรประชาชน..."
                className="mt-1 w-full resize-y rounded-[5px] border border-[#d1d5db] bg-white px-3 py-2 text-[12.5px] leading-relaxed text-[#1f2937] outline-none transition focus:border-[#1e3a8a] focus:ring-2 focus:ring-[#1e3a8a]/20"
              />
            </div>

            <div>
              <label htmlFor="course-eval" className={labelClass}>
                เกณฑ์การสำเร็จการอบรม (ขึ้นบรรทัดใหม่เพื่อแยกข้อ)
              </label>
              <textarea
                id="course-eval"
                value={evaluationCriteriaText}
                onChange={(event) => setEvaluationCriteriaText(event.target.value)}
                rows={3}
                placeholder="1. เวลาเข้าอบรมไม่น้อยกว่าร้อยละ 80...&#10;2. ผ่านการทดสอบ..."
                className="mt-1 w-full resize-y rounded-[5px] border border-[#d1d5db] bg-white px-3 py-2 text-[12.5px] leading-relaxed text-[#1f2937] outline-none transition focus:border-[#1e3a8a] focus:ring-2 focus:ring-[#1e3a8a]/20"
              />
            </div>

            <div className="border-t border-[#e5e7eb] pt-3">
              <h3 className="text-[12px] font-bold text-[#0369a1]">
                🎁 สิ่งที่ กกท. สนับสนุน &amp; เงื่อนไขค่าใช้จ่าย
              </h3>
            </div>

            <div>
              <label htmlFor="course-support" className={labelClass}>
                สิ่งที่ กกท. ให้การสนับสนุน (เช่น อาหาร 3 มื้อ / ที่พัก / เอกสาร - ขึ้นบรรทัดใหม่เพื่อแยกข้อ)
              </label>
              <textarea
                id="course-support"
                value={satSupportText}
                onChange={(event) => setSatSupportText(event.target.value)}
                rows={3}
                placeholder="1. ที่พักตลอดระยะเวลาการอบรม...&#10;2. อาหารหลักครบ 3 มื้อ และอาหารว่าง 2 มื้อ..."
                className="mt-1 w-full resize-y rounded-[5px] border border-[#d1d5db] bg-white px-3 py-2 text-[12.5px] leading-relaxed text-[#1f2937] outline-none transition focus:border-[#1e3a8a] focus:ring-2 focus:ring-[#1e3a8a]/20"
              />
            </div>

            <div>
              <label htmlFor="course-expenses" className={labelClass}>
                เงื่อนไขค่าใช้จ่ายนอกเหนือการสนับสนุน / การเบิกต้นสังกัด
              </label>
              <textarea
                id="course-expenses"
                value={expensesPolicy}
                onChange={(event) => setExpensesPolicy(event.target.value)}
                rows={2}
                placeholder="เช่น ค่าเบี้ยเลี้ยงและค่าเดินทาง ให้เบิกจ่ายจากหน่วยงานต้นสังกัด หรือชำระด้วยตนเอง..."
                className="mt-1 w-full resize-y rounded-[5px] border border-[#d1d5db] bg-white px-3 py-2 text-[12.5px] leading-relaxed text-[#1f2937] outline-none transition focus:border-[#1e3a8a] focus:ring-2 focus:ring-[#1e3a8a]/20"
              />
            </div>

            {/* Section: หลักเกณฑ์การรับสมัครและเอกสารประกอบให้ผู้สมัครดาวน์โหลด */}
            <div className="border-t border-[#e5e7eb] pt-3 space-y-3">
              <div>
                <h3 className="text-[12px] font-bold text-[#16265E] flex items-center gap-1.5">
                  <span>📘</span>
                  <span>หลักเกณฑ์การรับสมัครและเอกสารให้ผู้สมัครดาวน์โหลด</span>
                  <span className="ml-auto rounded-full bg-blue-50 border border-blue-200 px-2 py-0.5 text-[10px] font-bold text-[#16265E]">
                    {guidelineFiles.length + pendingGuidelineFiles.length}/{MAX_GUIDELINE_FILES_PER_COURSE} ไฟล์ PDF
                  </span>
                </h3>
                <p className="mt-0.5 text-[11px] text-[#6b7280]">
                  แสดงในหน้าต่างรายละเอียดหลักสูตรและด้านบนหน้าลงทะเบียน (`/register`) เพื่อช่วยให้ผู้สมัครอ่านและดาวน์โหลดก่อนยื่นใบสมัคร
                </p>
              </div>

              <div>
                <label htmlFor="course-guidelines-summary" className={labelClass}>
                  สรุปหลักเกณฑ์ / เงื่อนไขสำคัญสำหรับผู้สมัคร (พิมพ์บรรทัดละ 1 ข้อ — ไม่บังคับ)
                </label>
                <textarea
                  id="course-guidelines-summary"
                  value={guidelinesSummaryText}
                  onChange={(event) => setGuidelinesSummaryText(event.target.value)}
                  rows={3}
                  placeholder={"เช่น เปิดรับเฉพาะผู้ที่มีรายชื่อในหนังสือเชิญของสมาคมกีฬาฯ\nผู้สมัครต้องแนบหนังสือนำส่งลงนามโดยผู้มีอำนาจของต้นสังกัด\nพิจารณาคัดเลือกตามโควตากลุ่มเป้าหมายและลำดับความจำเป็น"}
                  className="mt-1 w-full resize-y rounded-[5px] border border-[#d1d5db] bg-white px-3 py-2 text-[12.5px] leading-relaxed text-[#1f2937] outline-none transition focus:border-[#1e3a8a] focus:ring-2 focus:ring-[#1e3a8a]/20"
                />
              </div>

              <div className="rounded-xl border border-dashed border-[#cbd5e1] bg-[#f8fafc] p-3 text-xs space-y-2.5">
                <input
                  ref={guidelineInputRef}
                  type="file"
                  accept="application/pdf,.pdf"
                  multiple
                  className="hidden"
                  onChange={handleGuidelinePdfAdd}
                />

                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <input
                    type="text"
                    value={newGuidelineTitle}
                    onChange={(e) => setNewGuidelineTitle(e.target.value)}
                    placeholder="ชื่อเอกสารที่จะแสดง (เช่น หลักเกณฑ์การรับสมัคร, กำหนดการ)"
                    maxLength={140}
                    disabled={
                      guidelineFiles.length + pendingGuidelineFiles.length >=
                      MAX_GUIDELINE_FILES_PER_COURSE
                    }
                    className="h-9 flex-1 rounded-[5px] border border-[#d1d5db] bg-white px-3 text-[12px] text-[#1f2937] outline-none focus:border-[#1e3a8a] focus:ring-2 focus:ring-[#1e3a8a]/20 disabled:bg-[#f3f4f6]"
                  />
                  <button
                    type="button"
                    onClick={() => guidelineInputRef.current?.click()}
                    disabled={
                      guidelineFiles.length + pendingGuidelineFiles.length >=
                      MAX_GUIDELINE_FILES_PER_COURSE
                    }
                    className="inline-flex h-9 shrink-0 items-center justify-center gap-1 rounded-lg border border-blue-300 bg-white px-3 text-xs font-bold text-[#16265E] shadow-2xs hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                  >
                    <span>+ เพิ่มไฟล์ PDF หลักเกณฑ์</span>
                  </button>
                </div>

                <p className="text-[10.5px] text-[#64748b]">
                  รองรับไฟล์ .PDF สูงสุด {MAX_GUIDELINE_FILES_PER_COURSE} ไฟล์/หลักสูตร (ไฟล์ละไม่เกิน 10 MB)
                </p>

                {guidelineError && (
                  <p className="text-[11px] font-medium text-[#dc2626]">
                    ⚠️ {guidelineError}
                  </p>
                )}

                {(guidelineFiles.length > 0 || pendingGuidelineFiles.length > 0) && (
                  <div className="space-y-1.5">
                    {guidelineFiles.map((gf, idx) => (
                      <div
                        key={gf.id}
                        className="flex flex-col gap-2 rounded-lg border border-blue-200 bg-white p-2.5 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <input
                            type="text"
                            value={gf.title}
                            onChange={(e) => {
                              const nextTitle = e.target.value;
                              setGuidelineFiles((prev) =>
                                prev.map((item) =>
                                  item.id === gf.id
                                    ? { ...item, title: nextTitle }
                                    : item
                                )
                              );
                            }}
                            maxLength={140}
                            aria-label={`ชื่อเอกสาร ${gf.name}`}
                            className="w-full rounded border border-slate-200 px-2 py-1 text-[11.5px] font-bold text-[#16265E] focus:border-[#1e3a8a] focus:outline-none"
                          />
                          <p className="truncate text-[10px] text-slate-500">
                            📄 {gf.name} {gf.fileSize ? `(${gf.fileSize})` : ""} · บันทึกบนระบบแล้ว
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleMoveSavedGuideline(idx, -1)}
                            disabled={idx === 0}
                            title="เลื่อนขึ้น"
                            className="rounded border border-slate-200 bg-white px-1.5 py-1 text-[10.5px] font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-35 cursor-pointer"
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMoveSavedGuideline(idx, 1)}
                            disabled={idx === guidelineFiles.length - 1}
                            title="เลื่อนลง"
                            className="rounded border border-slate-200 bg-white px-1.5 py-1 text-[10.5px] font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-35 cursor-pointer"
                          >
                            ↓
                          </button>
                          {gf.dataUrl && (
                            <button
                              type="button"
                              onClick={() =>
                                setPreviewGuideline({
                                  url: gf.dataUrl!,
                                  title: gf.title || gf.name,
                                  name: gf.name,
                                  fileSize: gf.fileSize,
                                })
                              }
                              className="rounded border border-blue-300 bg-blue-50 px-2 py-1 text-[10.5px] font-semibold text-blue-800 hover:bg-blue-100 cursor-pointer"
                            >
                              👁️ ดู
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setGuidelineFiles((prev) =>
                                prev.filter((item) => item.id !== gf.id)
                              )
                            }
                            className="rounded border border-red-200 bg-white px-2 py-1 text-[10.5px] font-semibold text-red-600 hover:bg-red-50 cursor-pointer"
                          >
                            ลบ
                          </button>
                        </div>
                      </div>
                    ))}

                    {pendingGuidelineFiles.map((pf) => (
                      <div
                        key={pf.tempId}
                        className="flex flex-col gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 p-2.5 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <input
                            type="text"
                            value={pf.title}
                            onChange={(e) => {
                              const nextTitle = e.target.value;
                              setPendingGuidelineFiles((prev) =>
                                prev.map((item) =>
                                  item.tempId === pf.tempId
                                    ? { ...item, title: nextTitle }
                                    : item
                                )
                              );
                            }}
                            maxLength={140}
                            aria-label={`ชื่อเอกสารใหม่ ${pf.file.name}`}
                            className="w-full rounded border border-emerald-300 bg-white px-2 py-1 text-[11.5px] font-bold text-emerald-950 focus:border-emerald-600 focus:outline-none"
                          />
                          <p className="truncate text-[10px] text-emerald-700">
                            🆕 {pf.file.name} ({pf.sizeLabel}) · จะอัปโหลดเมื่อกด &ldquo;บันทึกการแก้ไข&rdquo;
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              const blobUrl = URL.createObjectURL(pf.file);
                              setPreviewGuideline({
                                url: blobUrl,
                                title: pf.title || pf.file.name,
                                name: pf.file.name,
                                fileSize: pf.sizeLabel,
                                isBlob: true,
                              });
                            }}
                            className="rounded border border-emerald-300 bg-white px-2 py-1 text-[10.5px] font-semibold text-emerald-800 hover:bg-emerald-50 cursor-pointer"
                          >
                            👁️ ดู
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setPendingGuidelineFiles((prev) =>
                                prev.filter((item) => item.tempId !== pf.tempId)
                              )
                            }
                            className="rounded border border-red-200 bg-white px-2 py-1 text-[10.5px] font-semibold text-red-600 hover:bg-red-50 cursor-pointer"
                          >
                            ยกเลิก
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Section: เอกสารประกาศรายชื่อผู้มีสิทธิ์เข้ารับการฝึกอบรม (ลงนามโดยผู้ว่าการ กกท.) */}
            <div className="border-t border-[#e5e7eb] pt-3">
              <h3 className="text-[12px] font-bold text-[#16265E] flex items-center gap-1.5">
                <span>📢</span>
                <span>เอกสารประกาศรายชื่อผู้มีสิทธิ์เข้ารับการฝึกอบรม (ลงนามโดยผู้ว่าการ กกท.)</span>
              </h3>
              <p className="mt-0.5 text-[11px] text-[#6b7280]">
                แนบไฟล์สแกน PDF ที่ผู้ว่าการการกีฬาแห่งประเทศไทยลงนามแล้ว เพื่อเผยแพร่สู่บอร์ดประกาศสาธารณะ
              </p>
            </div>

            <div className="rounded-xl border border-dashed border-[#cbd5e1] bg-[#f8fafc] p-3 text-xs">
              <input
                ref={pdfInputRef}
                type="file"
                accept="application/pdf,.pdf"
                className="hidden"
                onChange={handlePdfChange}
              />

              {pdfFile ? (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 text-emerald-900">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-base">📄</span>
                    <div className="min-w-0">
                      <p className="font-bold truncate text-[11.5px]">{pdfFile.name}</p>
                      <p className="text-[10px] text-emerald-700">
                        พร้อมอัปโหลด ({(pdfFile.size / 1024).toFixed(1)} KB) · จะถูกบันทึกเมื่อกด &ldquo;บันทึกการแก้ไข&rdquo;
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => pdfInputRef.current?.click()}
                      className="rounded border border-emerald-300 bg-white px-2 py-1 text-[10.5px] font-semibold text-emerald-800 hover:bg-emerald-50 cursor-pointer"
                    >
                      เปลี่ยนไฟล์
                    </button>
                    <button
                      type="button"
                      onClick={() => setPdfFile(null)}
                      className="rounded border border-red-200 bg-white px-2 py-1 text-[10.5px] font-semibold text-red-600 hover:bg-red-50 cursor-pointer"
                    >
                      ยกเลิก
                    </button>
                  </div>
                </div>
              ) : currentAnnouncement ? (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50/70 p-2.5 text-blue-950">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-base">📄</span>
                    <div className="min-w-0">
                      <p className="font-bold truncate text-[11.5px]">{currentAnnouncement.name}</p>
                      <p className="text-[10px] text-blue-700">
                        เผยแพร่อยู่ในระบบ {currentAnnouncement.fileSize ? `(${currentAnnouncement.fileSize})` : ""}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setPreviewPdfModal(currentAnnouncement.dataUrl || null)}
                      className="rounded border border-blue-300 bg-white px-2 py-1 text-[10.5px] font-semibold text-blue-800 hover:bg-blue-50 cursor-pointer"
                    >
                      👁️ ดูเอกสาร
                    </button>
                    <button
                      type="button"
                      onClick={() => pdfInputRef.current?.click()}
                      className="rounded border border-gray-300 bg-white px-2 py-1 text-[10.5px] font-semibold text-gray-700 hover:bg-gray-50 cursor-pointer"
                    >
                      เปลี่ยน
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (confirm("ต้องการลบเอกสารประกาศนี้ออกจากระบบใช่หรือไม่?")) {
                          setCurrentAnnouncement(null);
                        }
                      }}
                      className="rounded border border-red-200 bg-white px-2 py-1 text-[10.5px] font-semibold text-red-600 hover:bg-red-50 cursor-pointer"
                    >
                      ลบ
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center p-3 text-center">
                  <span className="text-2xl mb-1">📤</span>
                  <p className="font-semibold text-gray-700 text-[11.5px]">
                    ยังไม่มีเอกสารประกาศรายชื่อที่ลงนาม
                  </p>
                  <p className="text-[10px] text-gray-500 mb-2">
                    รองรับเฉพาะไฟล์เอกสาร .PDF เท่านั้น
                  </p>
                  <button
                    type="button"
                    onClick={() => pdfInputRef.current?.click()}
                    className="inline-flex items-center gap-1 rounded-lg border border-blue-300 bg-white px-3 py-1.5 text-xs font-bold text-blue-900 shadow-2xs hover:bg-blue-50 transition cursor-pointer"
                  >
                    <span>+ เลือกไฟล์สแกน PDF ผู้ว่าการฯ</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {error && (
            <p role="alert" className="mt-3 text-[11px] text-[#dc2626]">
              {error}
            </p>
          )}
        </form>

        <div className="flex flex-col-reverse gap-2 border-t border-[#eef0f3] px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:flex-row sm:justify-end sm:px-5 sm:pb-3">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 items-center justify-center rounded-[5px] border border-[#d1d5db] bg-white px-4 text-[12px] font-medium text-[#374151] transition-colors hover:bg-[#f8fafc] sm:h-9"
          >
            ยกเลิก
          </button>
          <button
            type="submit"
            form="course-edit-form"
            disabled={isSaving || Boolean(pdfBusy) || Boolean(imageBusy)}
            className="inline-flex h-10 items-center justify-center rounded-[5px] bg-[#1e3a8a] px-4 text-[12px] font-semibold text-white transition-colors hover:bg-[#1e40af] sm:h-9 disabled:opacity-50"
          >
            {isSaving ? "กำลังบันทึก..." : pdfBusy ? "กำลังอัปโหลดเอกสาร..." : "บันทึกการแก้ไข"}
          </button>
        </div>
      </div>

      {previewPdfModal && (
        <PdfPreviewModal
          isOpen={Boolean(previewPdfModal)}
          onClose={() => setPreviewPdfModal(null)}
          pdfUrl={previewPdfModal}
          courseId={course.id}
          fileName={currentAnnouncement?.name}
          fileSize={currentAnnouncement?.fileSize}
          title={`ประกาศรายชื่อผู้มีสิทธิ์เข้ารับการฝึกอบรม: ${course.title}`}
          subtitle="การกีฬาแห่งประเทศไทย (กกท.) · กองพัฒนาบุคลากรกีฬา ฝ่ายพัฒนากีฬาเป็นเลิศ"
        />
      )}

      {previewGuideline && (
        <PdfPreviewModal
          isOpen={Boolean(previewGuideline)}
          onClose={handleCloseGuidelinePreview}
          pdfUrl={previewGuideline.url}
          fileName={previewGuideline.name}
          fileSize={previewGuideline.fileSize}
          title={`${previewGuideline.title} — ${course.title}`}
          subtitle="กองพัฒนาบุคลากรกีฬา ฝ่ายพัฒนากีฬาเป็นเลิศ การกีฬาแห่งประเทศไทย"
        />
      )}
    </div>
  );
}
