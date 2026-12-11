"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { WorkflowPhaseId, WorkflowStep } from "@/lib/workflow";
import {
  EXPORT_PACK_TEMPLATES,
  EXPORT_PHASE_META,
  buildMultiPagePrintHtml,
  createCustomExportPage,
  createExportPackPages,
  describeExportPageScope,
  filterStepsForExportPage,
  loadEmbeddedKanitFontCss,
  resolveExpandedIdsForExportPage,
  type ExportChecklistMode,
  type ExportPackTemplateId,
  type ExportPageConfig,
  type ExportPaperPreset,
  type ExportScopeMode,
  type PrintableA4SvgPage,
} from "@/lib/workflow-export";

export interface WorkflowExportModalProps {
  steps: WorkflowStep[];
  fiscalYearBE: string;
  currentExpandedIds: Set<string>;
  onClose: () => void;
  onRenderPage: (
    page: ExportPageConfig,
    pageNumber: number,
    totalPages: number,
    embeddedFontCss?: string
  ) => {
    svg: string;
    canvasWidth: number;
    canvasHeight: number;
    scopeLabel: string;
    stepCount: number;
  };
  onDownloadPagePng: (
    page: ExportPageConfig,
    pageNumber: number,
    totalPages: number
  ) => Promise<void>;
}

const CHECKLIST_MODES: Array<{ id: ExportChecklistMode; label: string }> = [
  { id: "collapse-all", label: "ย่อกิ่งทั้งหมด" },
  { id: "expand-all", label: "ขยายกิ่งทั้งหมด" },
  { id: "current", label: "ตามหน้าจอ" },
];

const PAPER_PRESETS: Array<{ id: ExportPaperPreset; label: string }> = [
  { id: "a4-landscape", label: "A4 แนวนอน" },
  { id: "a4-portrait", label: "A4 แนวตั้ง" },
];

export function WorkflowExportModal({
  steps,
  fiscalYearBE,
  currentExpandedIds,
  onClose,
  onRenderPage,
  onDownloadPagePng,
}: WorkflowExportModalProps) {
  const [activeTemplate, setActiveTemplate] = useState<
    ExportPackTemplateId | "custom"
  >("standard-3page");
  const [pages, setPages] = useState<ExportPageConfig[]>(() =>
    createExportPackPages("standard-3page", steps)
  );
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const actionLockRef = useRef(false);

  const sortedSteps = useMemo(
    () => [...steps].sort((a, b) => a.order - b.order),
    [steps]
  );

  const phaseCounts = useMemo(() => {
    const map = new Map<WorkflowPhaseId, number>();
    for (const ph of EXPORT_PHASE_META) {
      map.set(ph.id, 0);
    }
    for (const st of steps) {
      map.set(st.phase, (map.get(st.phase) || 0) + 1);
    }
    return map;
  }, [steps]);

  const pageSummaries = useMemo(() => {
    return pages.map((page) => {
      const filtered = filterStepsForExportPage(sortedSteps, page);
      const expanded = resolveExpandedIdsForExportPage(
        filtered,
        page.checklistMode,
        currentExpandedIds
      );
      let expandedSubItems = 0;
      for (const st of filtered) {
        if (expanded.has(st.id)) {
          expandedSubItems += st.checklist.length;
        }
      }
      return {
        page,
        filtered,
        expandedSubItems,
        scopeDescription: describeExportPageScope(
          page,
          filtered,
          sortedSteps.length
        ),
      };
    });
  }, [pages, sortedSteps, currentExpandedIds]);

  const validEntries = useMemo(
    () => pageSummaries.filter((entry) => entry.filtered.length > 0),
    [pageSummaries]
  );
  const emptyCount = pageSummaries.length - validEntries.length;

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !actionLockRef.current) {
        onClose();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const applyTemplate = (templateId: ExportPackTemplateId) => {
    if (actionLockRef.current) return;
    setErrorMsg(null);
    setActiveTemplate(templateId);
    setPages(createExportPackPages(templateId, sortedSteps));
  };

  const updatePage = (
    pageId: string,
    updater: (prev: ExportPageConfig) => ExportPageConfig
  ) => {
    setErrorMsg(null);
    setActiveTemplate("custom");
    setPages((prev) => prev.map((p) => (p.id === pageId ? updater(p) : p)));
  };

  const togglePagePhase = (pageId: string, phaseId: WorkflowPhaseId) => {
    updatePage(pageId, (prev) => {
      const exists = prev.selectedPhases.includes(phaseId);
      const nextPhases = exists
        ? prev.selectedPhases.filter((p) => p !== phaseId)
        : EXPORT_PHASE_META.map((m) => m.id).filter(
            (id) => id === phaseId || prev.selectedPhases.includes(id)
          );
      return { ...prev, selectedPhases: nextPhases };
    });
  };

  const movePage = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= pages.length) return;
    setErrorMsg(null);
    setActiveTemplate("custom");
    setPages((prev) => {
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const deletePage = (pageId: string) => {
    if (pages.length <= 1) return;
    setErrorMsg(null);
    setActiveTemplate("custom");
    setPages((prev) => prev.filter((p) => p.id !== pageId));
  };

  const handleAddPage = () => {
    setErrorMsg(null);
    setActiveTemplate("custom");
    setPages((prev) => [...prev, createCustomExportPage(prev, sortedSteps)]);
  };

  const handleDownloadSinglePng = async (page: ExportPageConfig) => {
    if (actionLockRef.current) return;
    const validIndex = validEntries.findIndex((e) => e.page.id === page.id);
    if (validIndex < 0) return;
    actionLockRef.current = true;
    setErrorMsg(null);
    setBusyAction(`กำลังสร้างไฟล์ PNG หน้าที่ ${validIndex + 1}...`);
    try {
      await onDownloadPagePng(
        page,
        validIndex + 1,
        validEntries.length
      );
    } catch (err) {
      console.warn("Single page PNG download failed:", err);
      setErrorMsg("ไม่สามารถดาวน์โหลดภาพ PNG ของหน้านี้ได้ กรุณาลองใหม่อีกครั้ง");
    } finally {
      actionLockRef.current = false;
      setBusyAction(null);
    }
  };

  const handleDownloadAllPngs = async () => {
    if (actionLockRef.current || validEntries.length === 0) return;
    actionLockRef.current = true;
    setErrorMsg(null);
    try {
      for (let i = 0; i < validEntries.length; i++) {
        setBusyAction(
          `กำลังบันทึก PNG หน้าที่ ${i + 1}/${validEntries.length}...`
        );
        await onDownloadPagePng(
          validEntries[i].page,
          i + 1,
          validEntries.length
        );
        if (i < validEntries.length - 1) {
          await new Promise<void>((resolve) => setTimeout(resolve, 260));
        }
      }
    } catch (err) {
      console.warn("Multi-page PNG download failed:", err);
      setErrorMsg(
        "การบันทึกไฟล์ PNG บางหน้าไม่สำเร็จ กรุณาอนุญาตการดาวน์โหลดหลายไฟล์บนเบราว์เซอร์แล้วลองใหม่"
      );
    } finally {
      actionLockRef.current = false;
      setBusyAction(null);
    }
  };

  const handlePrintMultiPagePdf = async () => {
    if (actionLockRef.current || validEntries.length === 0) return;
    // Open synchronously in the user click gesture before async font loading so browsers do not block the popup.
    const printWin = window.open("", "_blank");
    if (!printWin) {
      setErrorMsg(
        "เบราว์เซอร์บล็อกหน้าต่างป๊อปอัป (Pop-up) กรุณาอนุญาตป๊อปอัปสำหรับเว็บไซต์นี้ หรือใช้ปุ่ม \"ดาวน์โหลด PNG ทีละหน้า\" แทนครับ"
      );
      return;
    }

    actionLockRef.current = true;
    setErrorMsg(null);
    setBusyAction(`กำลังจัดเตรียมชุดพิมพ์ A4 (${validEntries.length} หน้า)...`);
    try {
      const embeddedFontCss = await loadEmbeddedKanitFontCss();
      const renderedPages: PrintableA4SvgPage[] = validEntries.map(
        (entry, idx) => {
          const rendered = onRenderPage(
            entry.page,
            idx + 1,
            validEntries.length,
            embeddedFontCss
          );
          return {
            svg: rendered.svg,
            paperPreset: entry.page.paperPreset,
            pageNumber: idx + 1,
            totalPages: validEntries.length,
            title:
              entry.page.title.trim() ||
              `หน้าที่ ${idx + 1}: ${rendered.scopeLabel}`,
          };
        }
      );

      const html = buildMultiPagePrintHtml(
        renderedPages,
        `แผนผังขั้นตอนการดำเนินงาน พ.ศ. ${fiscalYearBE}`,
        embeddedFontCss
      );
      printWin.document.open();
      printWin.document.write(html);
      printWin.document.close();
    } catch (err) {
      console.warn("Multi-page PDF print failed:", err);
      try {
        printWin.close();
      } catch {}
      setErrorMsg("ไม่สามารถสร้างหน้าพิมพ์ A4 หลายหน้าได้ กรุณาลองใหม่อีกครั้ง");
    } finally {
      actionLockRef.current = false;
      setBusyAction(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-3 sm:p-4 backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !actionLockRef.current) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="workflow-export-modal-title"
        className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 bg-[#16265E] px-5 py-4 text-white">
          <div>
            <h2
              id="workflow-export-modal-title"
              className="text-base sm:text-lg font-bold"
            >
              จัดชุดพิมพ์ / แบ่งหน้าผังการดำเนินงาน (A4)
            </h2>
            <p className="mt-0.5 text-xs text-slate-200">
              แบ่งหน้าที่แสดงภาพรวมกับหน้าเจาะลึกรายระยะหรือช่วงขั้นตอน เพื่อให้ตัวอักษรใหญ่เต็มหน้ากระดาษ A4 (พ.ศ. {fiscalYearBE})
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              if (!actionLockRef.current) onClose();
            }}
            disabled={Boolean(busyAction)}
            className="rounded-lg bg-white/10 px-2.5 py-1 text-xs font-bold text-white hover:bg-white/20 disabled:opacity-50 cursor-pointer"
          >
            ✕ ปิด
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto bg-slate-50 px-5 py-4 space-y-4">
          {/* Template Presets */}
          <section className="rounded-xl border border-slate-200 bg-white p-3.5">
            <div className="mb-2 text-xs font-bold text-slate-700">
              1. เลือกชุดหน้าสำเร็จรูป (หรือปรับแต่งเองด้านล่าง)
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {EXPORT_PACK_TEMPLATES.map((tpl) => {
                const isSelected = activeTemplate === tpl.id;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => applyTemplate(tpl.id)}
                    disabled={Boolean(busyAction)}
                    className={`rounded-xl border p-2.5 text-left transition-all cursor-pointer disabled:opacity-60 ${
                      isSelected
                        ? "border-[#16265E] bg-blue-50/70 ring-1 ring-[#16265E]"
                        : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-xs font-bold text-[#16265E]">
                        {tpl.label}
                      </span>
                      {tpl.badge && (
                        <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                          {tpl.badge}
                        </span>
                      )}
                    </div>
                    <div className="mt-1 text-[11px] leading-snug text-slate-600">
                      {tpl.description}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Configurable Pages */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-bold text-slate-700">
                2. กำหนดรายละเอียดแต่ละหน้า ({pages.length} หน้า)
              </div>
              <button
                type="button"
                onClick={handleAddPage}
                disabled={Boolean(busyAction)}
                className="rounded-lg border border-[#16265E] bg-white px-2.5 py-1 text-xs font-bold text-[#16265E] hover:bg-blue-50 disabled:opacity-50 cursor-pointer"
              >
                + เพิ่มหน้าใหม่
              </button>
            </div>

            {pageSummaries.map((entry, idx) => {
              const { page, filtered, expandedSubItems, scopeDescription } =
                entry;
              const isEmpty = filtered.length === 0;
              return (
                <div
                  key={page.id}
                  className={`rounded-xl border bg-white p-3.5 shadow-xs ${
                    isEmpty ? "border-amber-300 bg-amber-50/30" : "border-slate-200"
                  }`}
                >
                  {/* Card Top Header */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                    <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[220px]">
                      <span className="rounded-md bg-[#16265E] px-2 py-0.5 text-[11px] font-bold text-white">
                        หน้าที่ {idx + 1}
                      </span>
                      <input
                        type="text"
                        value={page.title}
                        onChange={(e) =>
                          updatePage(page.id, (prev) => ({
                            ...prev,
                            title: e.target.value,
                          }))
                        }
                        placeholder="ชื่อหน้า (เช่น ภาพรวมทุกระยะ)"
                        aria-label={`ชื่อหน้าที่ ${idx + 1}`}
                        className="flex-1 min-w-[180px] rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-800 focus:border-[#16265E] focus:outline-none"
                      />
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => movePage(idx, -1)}
                        disabled={idx === 0 || Boolean(busyAction)}
                        title="เลื่อนขึ้น"
                        aria-label={`เลื่อนหน้าที่ ${idx + 1} ขึ้น`}
                        className="rounded-md border border-slate-200 px-2 py-1 text-xs font-bold text-slate-600 hover:bg-slate-100 disabled:opacity-35 cursor-pointer"
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        onClick={() => movePage(idx, 1)}
                        disabled={idx === pages.length - 1 || Boolean(busyAction)}
                        title="เลื่อนลง"
                        aria-label={`เลื่อนหน้าที่ ${idx + 1} ลง`}
                        className="rounded-md border border-slate-200 px-2 py-1 text-xs font-bold text-slate-600 hover:bg-slate-100 disabled:opacity-35 cursor-pointer"
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        onClick={() => deletePage(page.id)}
                        disabled={pages.length <= 1 || Boolean(busyAction)}
                        className="rounded-md border border-red-200 px-2 py-1 text-xs font-bold text-red-600 hover:bg-red-50 disabled:opacity-35 cursor-pointer"
                      >
                        ลบ
                      </button>
                    </div>
                  </div>

                  {/* Scope Selector */}
                  <div className="mt-3 space-y-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-bold text-slate-600 min-w-[78px]">
                        ขอบเขตผัง:
                      </span>
                      <div className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
                        {(
                          [
                            { id: "all", label: "ทุกระยะ (ภาพรวม)" },
                            { id: "phases", label: "เลือกระยะ (1–4)" },
                            { id: "step-range", label: "ช่วงขั้นตอน (#)" },
                          ] as Array<{ id: ExportScopeMode; label: string }>
                        ).map((mode) => (
                          <button
                            key={mode.id}
                            type="button"
                            onClick={() =>
                              updatePage(page.id, (prev) => ({
                                ...prev,
                                scopeMode: mode.id,
                              }))
                            }
                            className={`rounded-md px-2.5 py-1 font-bold transition-colors cursor-pointer ${
                              page.scopeMode === mode.id
                                ? "bg-[#16265E] text-white"
                                : "text-slate-600 hover:text-slate-900"
                            }`}
                          >
                            {mode.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {page.scopeMode === "phases" && (
                      <div className="flex flex-wrap items-center gap-1.5 pl-0 sm:pl-[86px]">
                        {EXPORT_PHASE_META.map((ph) => {
                          const count = phaseCounts.get(ph.id) || 0;
                          const checked = page.selectedPhases.includes(ph.id);
                          return (
                            <button
                              key={ph.id}
                              type="button"
                              disabled={count === 0}
                              onClick={() => togglePagePhase(page.id, ph.id)}
                              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-bold transition-colors cursor-pointer disabled:opacity-40 ${
                                checked
                                  ? "border-emerald-500 bg-emerald-50 text-emerald-800"
                                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                              }`}
                            >
                              <span>{checked ? "☑" : "☐"}</span>
                              <span>{ph.shortTitle}</span>
                              <span className="text-[10.5px] font-normal opacity-80">
                                ({count} ขั้น)
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {page.scopeMode === "step-range" &&
                      sortedSteps.length > 0 && (
                        <div className="flex flex-wrap items-center gap-2 pl-0 sm:pl-[86px] text-xs">
                          <label className="inline-flex items-center gap-1.5 text-slate-600 font-semibold">
                            <span>ตั้งแต่</span>
                            <select
                              value={page.stepStart}
                              onChange={(e) =>
                                updatePage(page.id, (prev) => ({
                                  ...prev,
                                  stepStart: Number(e.target.value),
                                }))
                              }
                              className="max-w-[230px] rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-800"
                            >
                              {sortedSteps.map((st) => (
                                <option key={st.id} value={st.order}>
                                  #{st.order}: {st.title}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="inline-flex items-center gap-1.5 text-slate-600 font-semibold">
                            <span>ถึง</span>
                            <select
                              value={page.stepEnd}
                              onChange={(e) =>
                                updatePage(page.id, (prev) => ({
                                  ...prev,
                                  stepEnd: Number(e.target.value),
                                }))
                              }
                              className="max-w-[230px] rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-800"
                            >
                              {sortedSteps.map((st) => (
                                <option key={st.id} value={st.order}>
                                  #{st.order}: {st.title}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>
                      )}

                    {/* Checklist & Paper Controls */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="flex flex-wrap items-center gap-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] font-bold text-slate-600">
                            กิ่งรายการย่อย:
                          </span>
                          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px]">
                            {CHECKLIST_MODES.map((m) => (
                              <button
                                key={m.id}
                                type="button"
                                onClick={() =>
                                  updatePage(page.id, (prev) => ({
                                    ...prev,
                                    checklistMode: m.id,
                                  }))
                                }
                                className={`rounded-md px-2 py-0.5 font-bold cursor-pointer ${
                                  page.checklistMode === m.id
                                    ? "bg-slate-800 text-white"
                                    : "text-slate-600 hover:text-slate-900"
                                }`}
                              >
                                {m.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] font-bold text-slate-600">
                            กระดาษ:
                          </span>
                          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px]">
                            {PAPER_PRESETS.map((p) => (
                              <button
                                key={p.id}
                                type="button"
                                onClick={() =>
                                  updatePage(page.id, (prev) => ({
                                    ...prev,
                                    paperPreset: p.id,
                                  }))
                                }
                                className={`rounded-md px-2 py-0.5 font-bold cursor-pointer ${
                                  page.paperPreset === p.id
                                    ? "bg-emerald-600 text-white"
                                    : "text-slate-600 hover:text-slate-900"
                                }`}
                              >
                                {p.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => void handleDownloadSinglePng(page)}
                        disabled={isEmpty || Boolean(busyAction)}
                        className="rounded-lg border border-emerald-600 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700 hover:bg-emerald-100 disabled:opacity-40 cursor-pointer"
                      >
                        โหลด PNG หน้านี้
                      </button>
                    </div>

                    {/* Preview Bar */}
                    <div
                      className={`rounded-lg px-2.5 py-1.5 text-[11px] font-semibold ${
                        isEmpty
                          ? "bg-amber-100 text-amber-800"
                          : "bg-slate-100 text-slate-700"
                      }`}
                    >
                      {isEmpty
                        ? "⚠ ยังไม่มีขั้นตอนในช่วงที่เลือก (หน้านี้จะถูกข้ามตอนพิมพ์/ดาวน์โหลด)"
                        : `ผลลัพธ์หน้านี้: ${scopeDescription} · แสดง ${filtered.length} ขั้นตอนหลัก, กิ่งรายการย่อยที่เปิด ${expandedSubItems} รายการ`}
                    </div>
                  </div>
                </div>
              );
            })}
          </section>
        </div>

        {/* Footer */}
        <div className="border-t border-slate-200 bg-white px-5 py-3.5 space-y-2.5">
          {errorMsg && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
              {errorMsg}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="text-xs text-slate-600">
              <span className="font-bold text-[#16265E]">
                พร้อมส่งออก {validEntries.length} หน้า A4
              </span>
              {emptyCount > 0 && (
                <span className="ml-2 text-amber-700">
                  (ข้ามหน้าที่ว่าง {emptyCount} หน้า)
                </span>
              )}
              {busyAction && (
                <span className="ml-2 font-bold text-emerald-700">
                  · {busyAction}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleDownloadAllPngs()}
                disabled={validEntries.length === 0 || Boolean(busyAction)}
                className="rounded-xl border border-emerald-600 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-700 hover:bg-emerald-100 disabled:opacity-45 cursor-pointer"
              >
                ดาวน์โหลด PNG ทีละหน้า ({validEntries.length} ไฟล์)
              </button>
              <button
                type="button"
                onClick={() => void handlePrintMultiPagePdf()}
                disabled={validEntries.length === 0 || Boolean(busyAction)}
                className="rounded-xl bg-[#16265E] px-4 py-2 text-xs font-bold text-white hover:bg-[#1e337d] disabled:opacity-45 cursor-pointer"
              >
                พิมพ์ / บันทึกเป็น PDF ครบชุด ({validEntries.length} หน้า)
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
