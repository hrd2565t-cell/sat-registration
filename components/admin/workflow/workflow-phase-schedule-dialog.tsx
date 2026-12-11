"use client";

import { useEffect, useRef, useState } from "react";
import {
  WORKFLOW_PHASES,
  calculateInclusiveDays,
  computePhaseChecklistRollup,
  parseIsoDateToUtcMs,
  resolvePhaseDurationDisplay,
  type WorkflowPhaseId,
  type WorkflowPhaseSchedule,
  type WorkflowPhaseScheduleMap,
  type WorkflowStep,
} from "@/lib/workflow";

interface WorkflowPhaseScheduleDialogProps {
  isOpen: boolean;
  fiscalYearBE: string;
  phaseSchedules?: WorkflowPhaseScheduleMap;
  steps: WorkflowStep[];
  focusPhaseId?: WorkflowPhaseId | null;
  onClose: () => void;
  onSave: (nextSchedules: WorkflowPhaseScheduleMap) => Promise<void>;
}

function buildInitialDrafts(
  phaseSchedules?: WorkflowPhaseScheduleMap
): Record<WorkflowPhaseId, { startDate: string; endDate: string; label: string }> {
  return {
    prepare: {
      startDate: phaseSchedules?.prepare?.startDate || "",
      endDate: phaseSchedules?.prepare?.endDate || "",
      label: phaseSchedules?.prepare?.label || "",
    },
    recruit: {
      startDate: phaseSchedules?.recruit?.startDate || "",
      endDate: phaseSchedules?.recruit?.endDate || "",
      label: phaseSchedules?.recruit?.label || "",
    },
    execute: {
      startDate: phaseSchedules?.execute?.startDate || "",
      endDate: phaseSchedules?.execute?.endDate || "",
      label: phaseSchedules?.execute?.label || "",
    },
    closeout: {
      startDate: phaseSchedules?.closeout?.startDate || "",
      endDate: phaseSchedules?.closeout?.endDate || "",
      label: phaseSchedules?.closeout?.label || "",
    },
  };
}

export function WorkflowPhaseScheduleDialog({
  isOpen,
  fiscalYearBE,
  phaseSchedules,
  steps,
  focusPhaseId,
  onClose,
  onSave,
}: WorkflowPhaseScheduleDialogProps) {
  if (!isOpen) return null;

  return (
    <WorkflowPhaseScheduleDialogContent
      key={`${fiscalYearBE}-${focusPhaseId ?? "all"}`}
      fiscalYearBE={fiscalYearBE}
      phaseSchedules={phaseSchedules}
      steps={steps}
      focusPhaseId={focusPhaseId}
      onClose={onClose}
      onSave={onSave}
    />
  );
}

function WorkflowPhaseScheduleDialogContent({
  fiscalYearBE,
  phaseSchedules,
  steps,
  focusPhaseId,
  onClose,
  onSave,
}: Omit<WorkflowPhaseScheduleDialogProps, "isOpen">) {
  const [drafts, setDrafts] = useState(() => buildInitialDrafts(phaseSchedules));
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const saveLockRef = useRef(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !saveLockRef.current) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const updatePhaseField = (
    phaseId: WorkflowPhaseId,
    field: "startDate" | "endDate" | "label",
    value: string
  ) => {
    setErrorMsg(null);
    setDrafts((prev) => ({
      ...prev,
      [phaseId]: {
        ...prev[phaseId],
        [field]: value,
      },
    }));
  };

  const handleClearPhase = (phaseId: WorkflowPhaseId) => {
    setErrorMsg(null);
    setDrafts((prev) => ({
      ...prev,
      [phaseId]: { startDate: "", endDate: "", label: "" },
    }));
  };

  const hasAnyRangeError = WORKFLOW_PHASES.some((meta) => {
    const d = drafts[meta.id];
    const startMs = d.startDate ? parseIsoDateToUtcMs(d.startDate) : null;
    const endMs = d.endDate ? parseIsoDateToUtcMs(d.endDate) : null;
    return startMs !== null && endMs !== null && endMs < startMs;
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saveLockRef.current) return;

    const nextMap: WorkflowPhaseScheduleMap = {};
    for (const meta of WORKFLOW_PHASES) {
      const d = drafts[meta.id];
      const startDate = d.startDate.trim();
      const endDate = d.endDate.trim();
      const label = d.label.trim();

      if (startDate && endDate) {
        const sMs = parseIsoDateToUtcMs(startDate);
        const eMs = parseIsoDateToUtcMs(endDate);
        if (sMs !== null && eMs !== null && eMs < sMs) {
          setErrorMsg(
            `${meta.shortTitle} (${meta.title}): วันสิ้นสุดต้องไม่ก่อนวันเริ่มต้น`
          );
          return;
        }
      }

      if (startDate || endDate || label) {
        const cleanEntry: WorkflowPhaseSchedule = {
          ...(startDate ? { startDate } : {}),
          ...(endDate ? { endDate } : {}),
          ...(label ? { label: label.slice(0, 80) } : {}),
        };
        nextMap[meta.id] = cleanEntry;
      }
    }

    saveLockRef.current = true;
    setIsSaving(true);
    setErrorMsg(null);
    try {
      await onSave(nextMap);
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "ไม่สามารถบันทึกระยะเวลาได้ กรุณาลองใหม่อีกครั้ง"
      );
    } finally {
      saveLockRef.current = false;
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 sm:p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="phase-schedule-dialog-title"
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 bg-linear-to-r from-[#16265E] to-[#2386D3] px-5 py-4 text-white">
          <div>
            <h3
              id="phase-schedule-dialog-title"
              className="text-base font-extrabold"
            >
              📅 กำหนดระยะเวลาการดำเนินงานแต่ละระยะ (พ.ศ. {fiscalYearBE})
            </h3>
            <p className="mt-0.5 text-xs text-blue-100">
              ระบุวันเริ่มต้น–วันสิ้นสุด เพื่อให้ระบบคำนวณจำนวนวันอัตโนมัติ และ/หรือใส่ป้ายข้อความย่อ (แบบ Hybrid)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            className="rounded-lg bg-white/15 px-2.5 py-1 text-xs font-bold text-white hover:bg-white/25 disabled:opacity-50 cursor-pointer"
          >
            ✕ ปิด
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-3 overflow-y-auto bg-slate-50/60 p-4 sm:p-5">
          {WORKFLOW_PHASES.map((meta) => {
            const d = drafts[meta.id];
            const phaseSteps = steps.filter((s) => s.phase === meta.id);
            const rollup = computePhaseChecklistRollup(phaseSteps);
            const startMs = d.startDate ? parseIsoDateToUtcMs(d.startDate) : null;
            const endMs = d.endDate ? parseIsoDateToUtcMs(d.endDate) : null;
            const isInvalidRange =
              startMs !== null && endMs !== null && endMs < startMs;
            const manualSpanDays =
              d.startDate && d.endDate
                ? calculateInclusiveDays(d.startDate, d.endDate)
                : null;
            const isRollupExceeding = Boolean(
              manualSpanDays && rollup.totalDays > manualSpanDays
            );
            const preview = resolvePhaseDurationDisplay(
              {
                startDate: d.startDate || undefined,
                endDate: d.endDate || undefined,
                label: d.label || undefined,
              },
              phaseSteps
            );
            const isFocused = focusPhaseId === meta.id;

            return (
              <section
                key={meta.id}
                className={`rounded-xl border bg-white p-3.5 shadow-2xs transition-all ${
                  isFocused
                    ? "border-[#2386D3] ring-2 ring-[#2386D3]/25"
                    : "border-slate-200"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`shrink-0 rounded px-2 py-0.5 text-[11px] font-extrabold ${meta.badgeBg} ${meta.badgeText}`}
                    >
                      {meta.shortTitle}
                    </span>
                    <span className="text-xs font-extrabold text-slate-900">
                      {meta.title}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    {preview.hasSchedule && !isInvalidRange && (
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                          preview.tone === "completed"
                            ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                            : preview.tone === "overdue"
                              ? "border-red-200 bg-red-50 text-red-700"
                              : preview.tone === "active"
                                ? "border-blue-200 bg-blue-50 text-[#16265E]"
                                : preview.tone === "upcoming"
                                  ? "border-amber-200 bg-amber-50 text-amber-800"
                                  : "border-slate-200 bg-slate-100 text-slate-700"
                        }`}
                      >
                        <span>📅 {preview.primaryText}</span>
                        {preview.durationText && (
                          <span className="font-extrabold">
                            ({preview.durationText})
                          </span>
                        )}
                      </span>
                    )}

                    {(d.startDate || d.endDate || d.label) && (
                      <button
                        type="button"
                        onClick={() => handleClearPhase(meta.id)}
                        className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10.5px] font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                      >
                        ล้างค่า
                      </button>
                    )}
                  </div>
                </div>

                {rollup.datedItemCount > 0 && (
                  <div
                    className={`mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] ${
                      isRollupExceeding
                        ? "border-amber-200 bg-amber-50 text-amber-900"
                        : "border-teal-200 bg-teal-50/70 text-teal-900"
                    }`}
                  >
                    <span>
                      <strong>⏱ ผลรวมจากรายการย่อย:</strong>{" "}
                      {rollup.displayText} ({rollup.datedItemCount}/
                      {rollup.totalItemCount} รายการ)
                    </span>
                    <span className="text-[10px] opacity-85">
                      {isRollupExceeding
                        ? `⚠️ เกินกรอบที่ตั้งไว้ (${manualSpanDays} วัน)`
                        : !d.startDate && !d.endDate && !d.label.trim()
                          ? "หากเว้นว่างด้านล่าง ระบบจะแสดงผลรวมนี้อัตโนมัติ"
                          : "ใช้เทียบกับกรอบระยะที่ตั้งไว้"}
                    </span>
                  </div>
                )}

                <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                  <div className="sm:col-span-3">
                    <label className="mb-1 block text-[11px] font-bold text-slate-700">
                      วันเริ่มต้น
                    </label>
                    <input
                      type="date"
                      value={d.startDate}
                      onChange={(e) =>
                        updatePhaseField(meta.id, "startDate", e.target.value)
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono text-slate-900 focus:border-[#2386D3] focus:outline-hidden"
                    />
                  </div>

                  <div className="sm:col-span-3">
                    <label className="mb-1 block text-[11px] font-bold text-slate-700">
                      วันสิ้นสุด
                    </label>
                    <input
                      type="date"
                      value={d.endDate}
                      onChange={(e) =>
                        updatePhaseField(meta.id, "endDate", e.target.value)
                      }
                      className={`w-full rounded-lg border bg-white px-2.5 py-1.5 text-xs font-mono text-slate-900 focus:outline-hidden ${
                        isInvalidRange
                          ? "border-red-400 focus:border-red-500"
                          : "border-slate-300 focus:border-[#2386D3]"
                      }`}
                    />
                  </div>

                  <div className="sm:col-span-6">
                    <label className="mb-1 block text-[11px] font-bold text-slate-700">
                      ป้ายข้อความสั้น (ไม่บังคับ — ใช้แทนหรือเสริมช่วงวันที่)
                    </label>
                    <input
                      type="text"
                      value={d.label}
                      maxLength={80}
                      onChange={(e) =>
                        updatePhaseField(meta.id, "label", e.target.value)
                      }
                      placeholder="เช่น ต.ค. – พ.ย. 69 หรือ ไตรมาส 1 (60 วัน)"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#2386D3] focus:outline-hidden"
                    />
                  </div>
                </div>

                {isInvalidRange && (
                  <p className="mt-2 text-[11px] font-semibold text-red-600">
                    ⚠️ วันสิ้นสุดต้องอยู่หลังหรือตรงกับวันเริ่มต้น
                  </p>
                )}
              </section>
            );
          })}

          {errorMsg && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700">
              ⚠️ {errorMsg}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-white px-5 py-3">
          <span className="text-[11px] text-slate-500">
            บันทึกแยกส่วนในพื้นที่เข้ารหัสของผังงาน ไม่กระทบข้อมูลหลักสูตรหรือผู้สมัคร
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              disabled={isSaving || hasAnyRangeError}
              className="rounded-lg bg-[#16265E] px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-[#1e347e] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
            >
              {isSaving ? "กำลังบันทึก..." : "บันทึกระยะเวลา"}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
