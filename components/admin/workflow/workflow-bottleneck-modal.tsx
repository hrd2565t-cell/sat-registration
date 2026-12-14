"use client";

import { useEffect, useMemo } from "react";
import {
  computeWorkflowBottleneckReport,
  type WorkflowBottleneckItem,
  type WorkflowStep,
} from "@/lib/workflow";

interface WorkflowBottleneckModalProps {
  steps: WorkflowStep[];
  fiscalYearBE: string;
  onClose: () => void;
  onJumpToStep: (stepId: string) => void;
}

export function WorkflowBottleneckModal({
  steps,
  fiscalYearBE,
  onClose,
  onJumpToStep,
}: WorkflowBottleneckModalProps) {
  const report = useMemo(
    () => computeWorkflowBottleneckReport(steps),
    [steps]
  );

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const { totals } = report;

  const executiveSummaryText = (() => {
    if (totals.totalDays === 0) {
      return "ยังไม่มีข้อมูลระยะเวลาดำเนินการในรายการย่อย กรุณากดเปิดขั้นตอนเพื่อกรอกเวลา 2 ส่วน (ผู้ปฏิบัติ / รอลงนาม)";
    }
    if (report.dominantSide === "unassigned") {
      return `ขณะนี้มียอดเวลารวม ${totals.totalDays} วัน เป็นข้อมูลเดิมที่ยังไม่แยกสัดส่วนผู้ปฏิบัติกับรอลงนาม — คลิกที่รายการด้านล่างเพื่อเข้าไปกรอกแยก 2 ช่อง`;
    }
    if (report.dominantSide === "approval") {
      return `จุดใช้เวลานานสุดอยู่ที่ขั้นตอน "รอผู้บริหารลงนาม/อนุมัติ" คิดเป็น ${totals.approvalDays} วัน (${totals.approvalPercent}%) จากทั้งหมด ${totals.totalDays} วัน`;
    }
    if (report.dominantSide === "operator") {
      return `เวลาส่วนใหญ่อยู่ที่ "ผู้ปฏิบัติ/ผู้รับผิดชอบจัดทำเอกสาร" คิดเป็น ${totals.operatorDays} วัน (${totals.operatorPercent}%) จากทั้งหมด ${totals.totalDays} วัน`;
    }
    return `สัดส่วนเวลาผู้ปฏิบัติ (${totals.operatorDays} วัน) และรอผู้บริหารลงนาม (${totals.approvalDays} วัน) ใกล้เคียงกัน`;
  })();

  const renderRankingList = (
    items: WorkflowBottleneckItem[],
    metric: "approval" | "operator" | "total",
    emptyText: string
  ) => {
    if (items.length === 0) {
      return (
        <p className="rounded-lg border border-dashed border-slate-200 bg-slate-50 px-3 py-4 text-center text-[11px] text-slate-500">
          {emptyText}
        </p>
      );
    }

    return (
      <div className="space-y-1.5">
        {items.map((item, rank) => {
          const highlightDays =
            metric === "approval"
              ? item.approvalDays
              : metric === "operator"
                ? item.operatorDays
                : item.totalDays;
          const badgeClass =
            metric === "approval"
              ? "bg-amber-100 text-amber-800 border-amber-200"
              : metric === "operator"
                ? "bg-sky-100 text-sky-800 border-sky-200"
                : "bg-slate-100 text-slate-700 border-slate-200";

          return (
            <button
              key={`${metric}-${item.stepId}-${item.itemId}`}
              type="button"
              onClick={() => onJumpToStep(item.stepId)}
              className="flex w-full items-start justify-between gap-2.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-left transition hover:border-[#2386D3] hover:bg-blue-50/40 cursor-pointer"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                  <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-slate-100 font-extrabold text-slate-700">
                    {rank + 1}
                  </span>
                  <span className="rounded bg-[#16265E]/10 px-1.5 py-0.2 font-bold text-[#16265E]">
                    #{item.stepOrder} · {item.phaseShortTitle}
                  </span>
                  <span className="truncate text-slate-500">
                    {item.stepTitle}
                  </span>
                </div>
                <div className="mt-1 text-xs font-bold text-slate-800 line-clamp-2">
                  {item.itemIndex + 1}. {item.itemText}
                </div>
                <div className="mt-0.5 text-[10px] text-slate-500">
                  {item.hasSplit
                    ? `ปฏิบัติ ${item.operatorDays} วัน · รอลงนาม ${item.approvalDays} วัน (รวม ${item.totalDays} วัน)`
                    : `ยอดรวมเดิม ${item.totalDays} วัน (ยังไม่แยกสัดส่วน) — คลิกเพื่อแยกเวลา`}
                </div>
              </div>
              <span
                className={`shrink-0 rounded-lg border px-2 py-1 text-[11px] font-extrabold ${badgeClass}`}
              >
                {highlightDays} วัน
              </span>
            </button>
          );
        })}
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-3 sm:p-4 backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="workflow-bottleneck-title"
        className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 bg-[#16265E] px-5 py-4 text-white">
          <div>
            <h2
              id="workflow-bottleneck-title"
              className="text-base sm:text-lg font-bold"
            >
              วิเคราะห์สัดส่วนเวลาและจุดใช้เวลานานสุด (พ.ศ. {fiscalYearBE})
            </h2>
            <p className="mt-0.5 text-xs text-slate-200">
              แยกให้เห็นชัดเจนว่าล่าช้าที่ขั้นตอนของผู้ปฏิบัติงานหรือขั้นตอนรอผู้บริหารลงนาม/อนุมัติ เพื่อใช้ตอบคำถามผู้บริหารได้ทันที
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-white/10 px-2.5 py-1 text-xs font-bold text-white hover:bg-white/20 cursor-pointer"
          >
            ✕ ปิด
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto bg-slate-50 p-5 space-y-4">
          {/* KPI & Proportion Summary */}
          <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-extrabold text-[#16265E]">
                สรุปเวลาสะสมทั้งโครงการ: {totals.totalDays} วัน (
                {totals.datedItemCount}/{totals.totalItemCount} รายการย่อย)
              </div>
              {totals.unassignedItemCount > 0 && (
                <span className="rounded-full border border-slate-300 bg-slate-100 px-2.5 py-0.5 text-[10.5px] font-bold text-slate-700">
                  ยังไม่แยกสัดส่วน {totals.unassignedItemCount} รายการ (
                  {totals.unassignedDays} วัน)
                </span>
              )}
            </div>

            {/* KPI Cards */}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3">
                <div className="text-[11px] font-bold text-sky-800">
                  1. ผู้ปฏิบัติงาน (ทำเอกสาร/ดำเนินการ)
                </div>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="text-xl font-extrabold text-sky-900">
                    {totals.operatorDays} วัน
                  </span>
                  <span className="text-xs font-bold text-sky-700">
                    ({totals.operatorPercent}%)
                  </span>
                </div>
              </div>

              <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3">
                <div className="text-[11px] font-bold text-amber-800">
                  2. รอผู้บริหารลงนาม / อนุมัติ
                </div>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="text-xl font-extrabold text-amber-900">
                    {totals.approvalDays} วัน
                  </span>
                  <span className="text-xs font-bold text-amber-700">
                    ({totals.approvalPercent}%)
                  </span>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-100/80 p-3">
                <div className="text-[11px] font-bold text-slate-700">
                  ยังไม่แยกสัดส่วน (ข้อมูลเดิม)
                </div>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="text-xl font-extrabold text-slate-800">
                    {totals.unassignedDays} วัน
                  </span>
                  <span className="text-xs font-bold text-slate-600">
                    ({totals.unassignedPercent}%)
                  </span>
                </div>
              </div>
            </div>

            {/* Stacked Proportion Bar */}
            {totals.totalDays > 0 && (
              <div className="space-y-1.5">
                <div className="flex h-3.5 w-full overflow-hidden rounded-full bg-slate-200">
                  {totals.operatorDays > 0 && (
                    <div
                      className="bg-sky-600 transition-all"
                      style={{
                        width: `${(totals.operatorDays / totals.totalDays) * 100}%`,
                      }}
                      title={`ผู้ปฏิบัติ ${totals.operatorDays} วัน`}
                    />
                  )}
                  {totals.approvalDays > 0 && (
                    <div
                      className="bg-amber-500 transition-all"
                      style={{
                        width: `${(totals.approvalDays / totals.totalDays) * 100}%`,
                      }}
                      title={`รอลงนาม ${totals.approvalDays} วัน`}
                    />
                  )}
                  {totals.unassignedDays > 0 && (
                    <div
                      className="bg-slate-400 transition-all"
                      style={{
                        width: `${(totals.unassignedDays / totals.totalDays) * 100}%`,
                      }}
                      title={`ยังไม่แยกสัดส่วน ${totals.unassignedDays} วัน`}
                    />
                  )}
                </div>
                <p className="rounded-lg bg-blue-50/70 border border-blue-200 px-3 py-1.5 text-xs font-semibold text-[#16265E]">
                  {executiveSummaryText}
                </p>
              </div>
            )}
          </section>

          {/* Phase Comparison Table */}
          <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-extrabold text-[#16265E]">
              เปรียบเทียบสัดส่วนเวลารายระยะ (ระยะที่ 1–4)
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-bold text-slate-600">
                  <tr>
                    <th className="px-4 py-2">ระยะ</th>
                    <th className="px-3 py-2 text-right text-sky-800">
                      ผู้ปฏิบัติ
                    </th>
                    <th className="px-3 py-2 text-right text-amber-800">
                      รอลงนาม/อนุมัติ
                    </th>
                    <th className="px-3 py-2 text-right text-slate-600">
                      ยังไม่แยก
                    </th>
                    <th className="px-3 py-2 text-right">รวมทั้งหมด</th>
                    <th className="px-4 py-2 w-40">สัดส่วน</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {report.phases.map((row) => (
                    <tr key={row.phaseId} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5">
                        <div className="font-bold text-slate-800">
                          {row.shortTitle}: {row.title}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {row.stepCount} ขั้นตอน · {row.itemCount} รายการย่อย
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-bold text-sky-800 whitespace-nowrap">
                        {row.operatorDays} วัน{" "}
                        {row.totalDays > 0 && row.operatorDays > 0 && (
                          <span className="text-[10px] font-normal text-sky-600">
                            ({row.operatorPercent}%)
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right font-bold text-amber-800 whitespace-nowrap">
                        {row.approvalDays} วัน{" "}
                        {row.totalDays > 0 && row.approvalDays > 0 && (
                          <span className="text-[10px] font-normal text-amber-600">
                            ({row.approvalPercent}%)
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right text-slate-500 whitespace-nowrap">
                        {row.unassignedDays > 0 ? `${row.unassignedDays} วัน` : "-"}
                      </td>
                      <td className="px-3 py-2.5 text-right font-extrabold text-[#16265E] whitespace-nowrap">
                        {row.totalDays} วัน
                      </td>
                      <td className="px-4 py-2.5">
                        {row.totalDays > 0 ? (
                          <div className="flex h-2 w-full overflow-hidden rounded-full bg-slate-200">
                            {row.operatorDays > 0 && (
                              <div
                                className="bg-sky-600"
                                style={{
                                  width: `${(row.operatorDays / row.totalDays) * 100}%`,
                                }}
                              />
                            )}
                            {row.approvalDays > 0 && (
                              <div
                                className="bg-amber-500"
                                style={{
                                  width: `${(row.approvalDays / row.totalDays) * 100}%`,
                                }}
                              />
                            )}
                            {row.unassignedDays > 0 && (
                              <div
                                className="bg-slate-400"
                                style={{
                                  width: `${(row.unassignedDays / row.totalDays) * 100}%`,
                                }}
                              />
                            )}
                          </div>
                        ) : (
                          <span className="text-[10px] text-slate-400">
                            ยังไม่มีข้อมูล
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Top 5 Bottleneck Lists */}
          <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-extrabold text-amber-900">
                  ⏳ Top 5 รายการที่รอผู้บริหารลงนามนานสุด
                </h3>
                <span className="text-[10px] font-semibold text-amber-700">
                  คลิกเพื่อเปิดแก้ไข
                </span>
              </div>
              {renderRankingList(
                report.topApprovalBottlenecks,
                "approval",
                "ยังไม่มีรายการที่กรอกเวลารอลงนาม/อนุมัติ"
              )}
            </div>

            <div className="rounded-xl border border-sky-200 bg-sky-50/40 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-extrabold text-sky-900">
                  📝 Top 5 รายการที่ผู้ปฏิบัติใช้เวลานานสุด
                </h3>
                <span className="text-[10px] font-semibold text-sky-700">
                  คลิกเพื่อเปิดแก้ไข
                </span>
              </div>
              {renderRankingList(
                report.topOperatorBottlenecks,
                "operator",
                "ยังไม่มีรายการที่กรอกเวลาผู้ปฏิบัติงาน"
              )}
            </div>
          </section>

          {/* Legacy Unsplit Helper List (shown only if items still need splitting) */}
          {report.pendingSplitItems.length > 0 && (
            <section className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-extrabold text-slate-800">
                  📋 รายการข้อมูลเดิมที่ยังไม่แยกสัดส่วน (
                  {report.pendingSplitItems.length} รายการ · รวม{" "}
                  {totals.unassignedDays} วัน)
                </h3>
                <span className="text-[10.5px] text-slate-500">
                  คลิกที่รายการเพื่อเข้าไปกรอกแยก 2 ช่อง (ผู้ปฏิบัติ / รอลงนาม)
                </span>
              </div>
              {renderRankingList(
                report.pendingSplitItems.slice(0, 6),
                "total",
                ""
              )}
            </section>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end border-t border-slate-200 bg-white px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-[#16265E] px-4 py-2 text-xs font-bold text-white hover:bg-[#1e337d] cursor-pointer"
          >
            ปิดหน้าต่างวิเคราะห์
          </button>
        </div>
      </div>
    </div>
  );
}
