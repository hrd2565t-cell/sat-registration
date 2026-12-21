"use client";

import { useMemo, useRef, useState } from "react";
import Image from "next/image";
import type {
  HistoricalTrainee,
  CourseMatrixRow,
  YearCohortSummary,
  EvaluationStats,
} from "@/lib/alumni-store";
import {
  buildExecutiveCoverageSummary,
  type NationalCoverageResult,
  type ProvincialCoverageResult,
} from "@/lib/association-coverage";
import {
  buildDutyActivePersonSet,
  isTraineeDutyActive,
} from "@/lib/active-rate";
import { countTransferredPersonnel } from "@/lib/affiliation-history";
import { useAffiliationHistoryStore } from "@/lib/affiliation-history-store";
import type {
  AggregatedAdminMetrics,
  AnnualOutcomeRecord,
} from "@/lib/annual-outcomes";

interface ExecutiveBriefingPrintModalProps {
  onClose: () => void;
  trainees: HistoricalTrainee[];
  matrixData: CourseMatrixRow[];
  matrixTotals: {
    "การกีฬาแห่งประเทศไทย": number;
    "กองทุนพัฒนาการกีฬาแห่งชาติ": number;
    "สมาคมกีฬาแห่งประเทศไทย": number;
    "สมาคมกีฬาแห่งจังหวัด": number;
    "หน่วยงานภายนอก": number;
    grandTotal: number;
    grandTarget: number;
  };
  cohortSummary: YearCohortSummary;
  overallAchievementRate: number;
  selectedYear?: string;
  nationalCoverage?: NationalCoverageResult;
  provincialCoverage?: ProvincialCoverageResult;
  scopedStats?: EvaluationStats;
  annualOutcomeRecord?: AnnualOutcomeRecord;
  aggregatedAdminMetrics?: AggregatedAdminMetrics;
}

export function ExecutiveBriefingPrintModal({
  onClose,
  trainees,
  matrixData,
  matrixTotals,
  cohortSummary,
  overallAchievementRate,
  selectedYear,
  nationalCoverage,
  provincialCoverage,
  scopedStats,
  annualOutcomeRecord,
  aggregatedAdminMetrics,
}: ExecutiveBriefingPrintModalProps) {
  const printDocRef = useRef<HTMLDivElement>(null);
  const [includeAppendix, setIncludeAppendix] = useState(false);
  const { profiles: affiliationProfiles } = useAffiliationHistoryStore();

  const coverageDigest = useMemo(
    () => buildExecutiveCoverageSummary(nationalCoverage, provincialCoverage),
    [nationalCoverage, provincialCoverage]
  );

  const yearLabel =
    selectedYear === "2570"
      ? "แผนปีงบประมาณ พ.ศ. 2570 (ประกอบสถิติสะสม พ.ศ. 2547–2569)"
      : selectedYear && selectedYear !== "all"
      ? `ปีงบประมาณ พ.ศ. ${selectedYear}`
      : "ปีงบประมาณ พ.ศ. 2547 – 2569";

  const scopedTrainees = useMemo(() => {
    if (selectedYear && selectedYear !== "all" && selectedYear !== "2570") {
      return trainees.filter((t) => t.yearBE === Number(selectedYear));
    }
    return trainees;
  }, [trainees, selectedYear]);

  const transferredPersonnelCount = useMemo(
    () => countTransferredPersonnel(scopedTrainees, affiliationProfiles),
    [scopedTrainees, affiliationProfiles]
  );

  const l1ReactionPct =
    selectedYear && selectedYear !== "all"
      ? annualOutcomeRecord?.reactionSatisfactionPct ?? null
      : aggregatedAdminMetrics?.avgReactionPct ?? null;

  const l2LearningPct =
    selectedYear && selectedYear !== "all"
      ? annualOutcomeRecord?.learningPassPct ?? null
      : aggregatedAdminMetrics?.avgLearningPct ?? null;

  const l4Highlights =
    selectedYear && selectedYear !== "all"
      ? annualOutcomeRecord?.keyAchievements || []
      : (aggregatedAdminMetrics?.recentHighlights || []).map((h) => `[พ.ศ. ${h.yearBE}] ${h.text}`);

  const formatPct = (val: number) =>
    matrixTotals.grandTotal > 0 ? ((val / matrixTotals.grandTotal) * 100).toFixed(1) : "0.0";

  const printedDateThai = useMemo(() => {
    const now = new Date();
    const monthsThai = [
      "มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน",
      "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม",
    ];
    const d = now.getDate();
    const m = monthsThai[now.getMonth()];
    const y = now.getFullYear() + 543;
    return `${d} ${m} พ.ศ. ${y}`;
  }, []);

  const totalDuties = useMemo(() => {
    return scopedTrainees.reduce((sum, t) => sum + (t.duties?.length || 0), 0);
  }, [scopedTrainees]);

  const activeTraineesCount = useMemo(() => {
    const uniquePersons = new Set(
      scopedTrainees.map((t) => t.personnelId || t.idCard || t.name)
    );
    return uniquePersons.size;
  }, [scopedTrainees]);

  const activeRatePercent = useMemo(() => {
    if (scopedStats) return scopedStats.activeRatePercent;
    if (scopedTrainees.length === 0) return 0;
    const activeSet = buildDutyActivePersonSet(trainees, "submitted");
    const activeRows = scopedTrainees.filter((t) =>
      isTraineeDutyActive(t, activeSet, "submitted")
    ).length;
    return Math.round((activeRows / scopedTrainees.length) * 100);
  }, [scopedStats, scopedTrainees, trainees]);

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/60 p-4 sm:p-6 backdrop-blur-xs print:p-0 print:bg-white">
      {/* Modal Dialog Box */}
      <div className="relative my-auto flex max-h-[92vh] w-full max-w-5xl flex-col rounded-2xl bg-white shadow-2xl print:my-0 print:max-h-none print:w-full print:rounded-none print:shadow-none">
        {/* Modal Top Control Bar (Hidden on Print) */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 px-6 py-4 print:hidden">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-xl shrink-0">📑</span>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-[#16265E]">
                พิมพ์รายงานสรุปผลสัมฤทธิ์โครงการส่งผู้บริหาร (Executive Briefing)
              </h3>
              <p className="text-xs text-gray-500">
                เอกสารทางการ A4 พร้อมตราสัญลักษณ์ กกท. ตารางสถิติ ตัวชี้วัด KPIs และการประเมิน Kirkpatrick Level 1-4
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {coverageDigest.hasMissingForAppendix && (
              <label
                className="inline-flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50/70 px-3 py-2 text-xs font-semibold text-[#16265E] hover:bg-blue-100/70 transition-colors cursor-pointer select-none"
                title={`แนบหน้าแยกแสดงรายชื่อสมาคมและจังหวัดที่ยังไม่มีประวัติ`}
              >
                <input
                  type="checkbox"
                  checked={includeAppendix}
                  onChange={(e) => setIncludeAppendix(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-blue-300 text-[#16265E] accent-[#16265E] cursor-pointer"
                />
                <span>แนบภาคผนวก (รายชื่อที่ยังไม่มีประวัติ)</span>
                <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-blue-800 border border-blue-200">
                  {[
                    coverageDigest.national && coverageDigest.national.noneCount > 0
                      ? `${coverageDigest.national.noneCount} สมาคม`
                      : null,
                    provincialCoverage && provincialCoverage.neverSentItems.length > 0
                      ? `${provincialCoverage.neverSentItems.length} จังหวัด`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </label>
            )}
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#16265E] px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-[#111e4a] transition-colors cursor-pointer"
            >
              <span>🖨️</span>
              <span>พิมพ์เอกสาร / บันทึก PDF</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-gray-300 bg-white px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-100 transition-colors cursor-pointer"
            >
              ✕ ปิด
            </button>
          </div>
        </div>

        {/* Scrollable Document Container */}
        <div className="overflow-y-auto p-6 sm:p-8 print:p-0 print:overflow-visible">
          {/* Printable Sheet */}
          <div
            ref={printDocRef}
            className="mx-auto w-full max-w-[850px] bg-white p-8 text-gray-900 border border-gray-200 shadow-xs print:border-0 print:shadow-none print:p-6"
            style={{
              fontFamily: "'Sarabun', 'Noto Sans Thai', sans-serif",
              WebkitPrintColorAdjust: "exact",
              printColorAdjust: "exact",
            }}
          >
            {/* Header with Emblem */}
            <div className="flex items-start justify-between border-b-2 border-[#16265E] pb-4">
              <div className="flex items-center gap-3.5">
                <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-blue-900/10 bg-slate-50 p-1 shadow-2xs">
                  <Image
                    src="/assets/logo-sat-header.png"
                    alt="ตราสัญลักษณ์ กกท."
                    width={64}
                    height={64}
                    unoptimized
                    className="h-full w-full object-contain"
                  />
                </div>
                <div>
                  <h1 className="text-lg font-black text-[#16265E] tracking-tight">
                    การกีฬาแห่งประเทศไทย (กกท.)
                  </h1>
                  <p className="text-sm font-bold text-gray-800">
                    กองพัฒนาบุคลากรกีฬา ฝ่ายพัฒนากีฬาเป็นเลิศ
                  </p>
                  <p className="text-xs text-gray-500">
                    รายงานสรุปผลสัมฤทธิ์โครงการพัฒนาบุคลากรกีฬาระดับชาติ (National Sports Human Capital Report)
                  </p>
                </div>
              </div>

              <div className="text-right text-xs">
                <span className="inline-block rounded-md bg-blue-50 px-2.5 py-1 font-bold text-[#16265E] border border-blue-200">
                  เอกสารรายงานผู้บริหาร
                </span>
                <p className="mt-1 text-gray-500">วันที่จัดทำ: {printedDateThai}</p>
                <p className="text-[11px] text-gray-400">{yearLabel}</p>
              </div>
            </div>

            {/* Strategic KPI Dashboard Cards (4 Cards) */}
            <div className="mt-5 grid grid-cols-4 gap-3 text-center">
              <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-3">
                <p className="text-[11px] font-bold text-blue-900">ผู้ผ่านการอบรมจริง</p>
                <p className="mt-1 text-2xl font-black text-[#16265E]">{matrixTotals.grandTotal}</p>
                <p className="text-[10px] text-gray-500">คน (จาก {activeTraineesCount} บุคลากร)</p>
              </div>
              <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3">
                <p className="text-[11px] font-bold text-indigo-900">ค่าเป้าหมายตามแผน</p>
                <p className="mt-1 text-2xl font-black text-indigo-950">{matrixTotals.grandTarget}</p>
                <p className="text-[10px] text-gray-500">คน ({matrixData.length} หลักสูตร)</p>
              </div>
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3">
                <p className="text-[11px] font-bold text-emerald-900">% บรรลุเป้าหมาย</p>
                <p className="mt-1 text-2xl font-black text-emerald-700">{overallAchievementRate.toFixed(1)}%</p>
                <p className="text-[10px] text-emerald-600 font-semibold">
                  {overallAchievementRate >= 100
                    ? "✓ บรรลุเป้าหมายยุทธศาสตร์"
                    : overallAchievementRate >= 80
                    ? "✓ ใกล้เคียงเป้าหมาย"
                    : "อยู่ระหว่างดำเนินการตามแผน"}
                </p>
              </div>
              <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3">
                <p className="text-[11px] font-bold text-amber-900">การปฏิบัติหน้าที่จริง</p>
                <p className="mt-1 text-2xl font-black text-amber-800">{totalDuties}</p>
                <p className="text-[10px] text-gray-500">ครั้ง (Kirkpatrick L3 Active)</p>
              </div>
            </div>

            {/* 1. Affiliation Distribution Summary */}
            <div className="mt-6">
              <h2 className="text-sm font-bold text-[#16265E] flex items-center gap-1.5 border-b border-gray-200 pb-1.5">
                <span>1. สรุปการกระจายตัวของผู้ผ่านการอบรมตามกลุ่มหน่วยงาน 5 ด้าน</span>
              </h2>
              <table className="mt-2.5 w-full text-xs border-collapse border border-gray-200 text-center">
                <thead className="bg-[#16265E] text-white">
                  <tr>
                    <th className="border border-blue-900 py-1.5 px-2 text-left">กลุ่มหน่วยงาน</th>
                    <th className="border border-blue-900 py-1.5 px-2">จำนวนผู้ผ่าน (คน)</th>
                    <th className="border border-blue-900 py-1.5 px-2">สัดส่วนร้อยละ (%)</th>
                    <th className="border border-blue-900 py-1.5 px-2 text-left">บทบาทหลักในการพัฒนากีฬา</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  <tr>
                    <td className="border border-gray-200 py-1.5 px-2 text-left font-semibold">1. สมาคมกีฬาแห่งประเทศไทย</td>
                    <td className="border border-gray-200 py-1.5 px-2 font-bold font-mono">{matrixTotals["สมาคมกีฬาแห่งประเทศไทย"]}</td>
                    <td className="border border-gray-200 py-1.5 px-2 font-mono">
                      {formatPct(matrixTotals["สมาคมกีฬาแห่งประเทศไทย"])}%
                    </td>
                    <td className="border border-gray-200 py-1.5 px-2 text-left text-gray-600">บุคลากรหลักขับเคลื่อนนักกีฬาทีมชาติสู่ระดับสากล</td>
                  </tr>
                  <tr>
                    <td className="border border-gray-200 py-1.5 px-2 text-left font-semibold">2. การกีฬาแห่งประเทศไทย (กกท.)</td>
                    <td className="border border-gray-200 py-1.5 px-2 font-bold font-mono">{matrixTotals["การกีฬาแห่งประเทศไทย"]}</td>
                    <td className="border border-gray-200 py-1.5 px-2 font-mono">
                      {formatPct(matrixTotals["การกีฬาแห่งประเทศไทย"])}%
                    </td>
                    <td className="border border-gray-200 py-1.5 px-2 text-left text-gray-600">พนักงานและเจ้าหน้าที่ผู้กำกับนโยบายระดับชาติ</td>
                  </tr>
                  <tr>
                    <td className="border border-gray-200 py-1.5 px-2 text-left font-semibold">3. สมาคมกีฬาแห่งจังหวัด</td>
                    <td className="border border-gray-200 py-1.5 px-2 font-bold font-mono">{matrixTotals["สมาคมกีฬาแห่งจังหวัด"]}</td>
                    <td className="border border-gray-200 py-1.5 px-2 font-mono">
                      {formatPct(matrixTotals["สมาคมกีฬาแห่งจังหวัด"])}%
                    </td>
                    <td className="border border-gray-200 py-1.5 px-2 text-left text-gray-600">การสร้างฐานนักกีฬาเยาวชนและกีฬาภูมิภาคทั่วประเทศ</td>
                  </tr>
                  <tr>
                    <td className="border border-gray-200 py-1.5 px-2 text-left font-semibold">4. กองทุนพัฒนาการกีฬาแห่งชาติ</td>
                    <td className="border border-gray-200 py-1.5 px-2 font-bold font-mono">{matrixTotals["กองทุนพัฒนาการกีฬาแห่งชาติ"]}</td>
                    <td className="border border-gray-200 py-1.5 px-2 font-mono">
                      {formatPct(matrixTotals["กองทุนพัฒนาการกีฬาแห่งชาติ"])}%
                    </td>
                    <td className="border border-gray-200 py-1.5 px-2 text-left text-gray-600">การบริหารจัดการทุนและสวัสดิการบุคลากรกีฬา</td>
                  </tr>
                  <tr>
                    <td className="border border-gray-200 py-1.5 px-2 text-left font-semibold">5. หน่วยงานภายนอก / สถาบันการศึกษา</td>
                    <td className="border border-gray-200 py-1.5 px-2 font-bold font-mono">{matrixTotals["หน่วยงานภายนอก"]}</td>
                    <td className="border border-gray-200 py-1.5 px-2 font-mono">
                      {formatPct(matrixTotals["หน่วยงานภายนอก"])}%
                    </td>
                    <td className="border border-gray-200 py-1.5 px-2 text-left text-gray-600">ภาคีเครือข่ายอุดมศึกษา สื่อมวลชน และสโมสรกีฬาอาชีพ</td>
                  </tr>
                  <tr className="bg-gray-100 font-bold">
                    <td className="border border-gray-300 py-1.5 px-2 text-left text-[#16265E]">รวมทุกสังกัด</td>
                    <td className="border border-gray-300 py-1.5 px-2 text-[#16265E] font-mono">{matrixTotals.grandTotal}</td>
                    <td className="border border-gray-300 py-1.5 px-2 text-[#16265E] font-mono">
                      {matrixTotals.grandTotal > 0 ? "100.0%" : "0.0%"}
                    </td>
                    <td className="border border-gray-300 py-1.5 px-2 text-left text-emerald-700">ครอบคลุมทั้งระบบนิเวศกีฬาไทย</td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* 2. Association Coverage Summary (National + Provincial) */}
            {(nationalCoverage || provincialCoverage) && (
              <div className="mt-5 print:break-inside-avoid">
                <h2 className="text-sm font-bold text-[#16265E] flex items-center justify-between gap-2 border-b border-gray-200 pb-1.5">
                  <span>2. ความครอบคลุมสมาคมกีฬาแห่งประเทศไทย และสมาคมกีฬาแห่งจังหวัด</span>
                  <span className="text-[10px] font-medium text-gray-500">
                    สรุปภาพรวมเชิงยุทธศาสตร์เพื่อผู้บริหาร
                  </span>
                </h2>
                <div className="mt-2.5 grid grid-cols-2 gap-3 text-xs">
                  {nationalCoverage && coverageDigest.national && (
                    <div className="flex flex-col rounded-xl border border-blue-200 bg-blue-50/30 p-3 space-y-2.5">
                      <div className="flex items-baseline justify-between gap-2">
                        <div>
                          <p className="font-bold text-[#16265E]">
                            สมาคมกีฬาแห่งประเทศไทย
                          </p>
                          <p className="text-[11px] font-semibold text-blue-900/80 font-mono">
                            {nationalCoverage.summary.participatedCount} /{" "}
                            {nationalCoverage.summary.totalMaster} สมาคม
                          </p>
                        </div>
                        <span className="rounded-lg bg-[#16265E] px-2 py-0.5 text-xs font-black text-white font-mono">
                          {nationalCoverage.summary.coveragePercent.toFixed(1)}%
                        </span>
                      </div>

                      <div className="h-2 w-full overflow-hidden rounded-full bg-blue-100">
                        <div
                          className="h-full rounded-full bg-[#16265E]"
                          style={{
                            width: `${Math.min(100, Math.max(0, nationalCoverage.summary.coveragePercent))}%`,
                          }}
                        />
                      </div>

                      <div className="grid grid-cols-3 gap-1.5 text-center">
                        <div className="rounded-lg border border-emerald-200 bg-emerald-50/80 px-1.5 py-1">
                          <p className="text-sm font-black text-emerald-800 leading-none font-mono">
                            {coverageDigest.national.regularCount}
                          </p>
                          <p className="mt-0.5 text-[9.5px] font-semibold text-emerald-700">
                            ส่งต่อเนื่อง (6+)
                          </p>
                        </div>
                        <div className="rounded-lg border border-sky-200 bg-sky-50/80 px-1.5 py-1">
                          <p className="text-sm font-black text-sky-800 leading-none font-mono">
                            {coverageDigest.national.lowCount}
                          </p>
                          <p className="mt-0.5 text-[9.5px] font-semibold text-sky-700">
                            ส่ง 1–5 ครั้ง
                          </p>
                        </div>
                        <div className="rounded-lg border border-slate-200 bg-white px-1.5 py-1">
                          <p className="text-sm font-black text-slate-700 leading-none font-mono">
                            {coverageDigest.national.noneCount}
                          </p>
                          <p className="mt-0.5 text-[9.5px] font-semibold text-slate-500">
                            ยังไม่เคยส่ง
                          </p>
                        </div>
                      </div>

                      <div className="flex-1">
                        <p className="text-[10.5px] font-bold text-[#16265E] mb-1">
                          5 อันดับสมาคมที่ส่งบุคลากรมากที่สุด
                        </p>
                        {coverageDigest.national.topParticipated.length > 0 ? (
                          <div className="space-y-1">
                            {coverageDigest.national.topParticipated.map((item, idx) => (
                              <div
                                key={item.id}
                                className="flex items-center justify-between gap-2 rounded-md bg-white/90 border border-blue-100 px-2 py-0.5 text-[10.5px]"
                              >
                                <span
                                  className="truncate text-gray-800"
                                  title={item.shortName}
                                >
                                  <span className="font-bold text-[#16265E] mr-1">
                                    {idx + 1}.
                                  </span>
                                  {item.label}
                                </span>
                                <span className="shrink-0 font-bold text-blue-900 font-mono">
                                  {item.recordCount} ครั้ง
                                </span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="rounded-md bg-white/70 border border-blue-100 px-2 py-1.5 text-[10.5px] text-gray-500">
                            ยังไม่มีข้อมูลสมาคมกีฬาแห่งประเทศไทยในช่วงเวลานี้
                          </p>
                        )}
                      </div>

                      <p className="border-t border-blue-200/70 pt-1.5 text-[10px] text-gray-600">
                        {coverageDigest.national.noneCount === 0
                          ? `✓ ครอบคลุมครบทั้ง ${nationalCoverage.summary.totalMaster} สมาคมกีฬาแห่งประเทศไทย`
                          : `คงเหลือ ${coverageDigest.national.noneCount} สมาคมเป้าหมายสำหรับขยายผล${
                              includeAppendix
                                ? " (ดูรายชื่อในภาคผนวก ก)"
                                : " (ติ๊กแนบภาคผนวกเพื่อพิมพ์รายชื่อ)"
                            }`}
                      </p>
                    </div>
                  )}

                  {provincialCoverage && coverageDigest.provincial && (
                    <div className="flex flex-col rounded-xl border border-emerald-200 bg-emerald-50/30 p-3 space-y-2.5">
                      <div className="flex items-baseline justify-between gap-2">
                        <div>
                          <p className="font-bold text-emerald-900">
                            สมาคมกีฬาแห่งจังหวัด
                          </p>
                          <p className="text-[11px] font-semibold text-emerald-800/80 font-mono">
                            {provincialCoverage.summary.participatedCount} /{" "}
                            {provincialCoverage.summary.totalMaster} จังหวัด
                          </p>
                        </div>
                        <span className="rounded-lg bg-emerald-700 px-2 py-0.5 text-xs font-black text-white font-mono">
                          {provincialCoverage.summary.coveragePercent.toFixed(1)}%
                        </span>
                      </div>

                      <div className="h-2 w-full overflow-hidden rounded-full bg-emerald-100">
                        <div
                          className="h-full rounded-full bg-emerald-600"
                          style={{
                            width: `${Math.min(100, Math.max(0, provincialCoverage.summary.coveragePercent))}%`,
                          }}
                        />
                      </div>

                      <div>
                        <p className="text-[10.5px] font-bold text-emerald-900 mb-1">
                          ความครอบคลุมรายภูมิภาค ({coverageDigest.provincial.regions.length} ภูมิภาค)
                        </p>
                        <div className="space-y-1">
                          {coverageDigest.provincial.regions.map((reg) => {
                            const isEmpty = reg.participatedProvinces === 0;
                            return (
                              <div
                                key={reg.region}
                                className="flex items-center gap-2 text-[10px]"
                              >
                                <span
                                  className={`w-[110px] shrink-0 truncate font-medium ${
                                    isEmpty ? "text-gray-500" : "text-gray-800"
                                  }`}
                                >
                                  {reg.regionNameTh}
                                </span>
                                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white border border-emerald-100">
                                  <div
                                    className={`h-full rounded-full ${
                                      isEmpty ? "bg-slate-300" : "bg-emerald-600"
                                    }`}
                                    style={{
                                      width: `${Math.min(100, Math.max(0, reg.coveragePercent))}%`,
                                    }}
                                  />
                                </div>
                                <span
                                  className={`w-[68px] shrink-0 text-right font-mono ${
                                    isEmpty
                                      ? "text-amber-700 font-semibold"
                                      : "text-emerald-900 font-bold"
                                  }`}
                                >
                                  {reg.participatedProvinces}/{reg.totalProvinces} (
                                  {reg.coveragePercent.toFixed(0)}%)
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      <div className="flex-1">
                        <p className="text-[10.5px] font-bold text-emerald-900 mb-1">
                          จังหวัดที่เข้าร่วมแล้ว ({coverageDigest.provincial.participatedProvinces.length} จังหวัด)
                        </p>
                        {coverageDigest.provincial.participatedProvinces.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {coverageDigest.provincial.participatedProvinces
                              .slice(
                                0,
                                coverageDigest.provincial.participatedProvinces.length > 12
                                  ? 10
                                  : 12
                              )
                              .map((prov) => (
                                <span
                                  key={prov.provinceId}
                                  className="inline-flex items-center gap-0.5 rounded-full border border-emerald-200 bg-white px-2 py-0.5 text-[10px] font-medium text-emerald-950"
                                >
                                  <span>{prov.provinceName}</span>
                                  <span className="font-mono text-[9.5px] text-emerald-700 font-bold">
                                    ({prov.recordCount})
                                  </span>
                                </span>
                              ))}
                            {coverageDigest.provincial.participatedProvinces.length > 12 && (
                              <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-100/80 px-2 py-0.5 text-[10px] font-bold text-emerald-900">
                                + อีก{" "}
                                {coverageDigest.provincial.participatedProvinces.length - 10}{" "}
                                จังหวัด
                              </span>
                            )}
                          </div>
                        ) : (
                          <p className="rounded-md bg-white/70 border border-emerald-100 px-2 py-1.5 text-[10.5px] text-gray-500">
                            ยังไม่มีจังหวัดที่เข้าร่วมในช่วงเวลานี้
                          </p>
                        )}
                      </div>

                      <p className="border-t border-emerald-200/70 pt-1.5 text-[10px] text-gray-600">
                        {provincialCoverage.summary.neverSentCount === 0
                          ? `✓ ครอบคลุมครบทั้ง ${provincialCoverage.summary.totalMaster} จังหวัดทั่วประเทศ`
                          : `คงเหลือ ${provincialCoverage.summary.neverSentCount} จังหวัดที่ยังไม่มีประวัติ${
                              includeAppendix
                                ? " (ดูรายชื่อแยกภาคในภาคผนวก ข)"
                                : " (ติ๊กแนบภาคผนวกเพื่อพิมพ์รายชื่อ)"
                            }`}
                      </p>
                    </div>
                  )}
                </div>
                {transferredPersonnelCount > 0 && (
                  <p className="mt-2 rounded-lg border border-indigo-100 bg-indigo-50/50 px-2.5 py-1.5 text-[10.5px] text-indigo-950">
                    <strong>หมายเหตุ:</strong> นับความครอบคลุมตามสังกัด ณ ปีที่เข้าอบรมจริงเพื่อให้สถิติรายปีคงเดิมไม่สูญหาย (พบประวัติบุคลากรย้ายสังกัดข้ามหน่วยงาน{" "}
                    <strong className="font-mono">{transferredPersonnelCount}</strong> คน)
                  </p>
                )}
              </div>
            )}

            {/* 3. Kirkpatrick 4-Level Evaluation Framework */}
            <div className="mt-5 print:break-inside-avoid">
              <h2 className="text-sm font-bold text-[#16265E] flex items-center gap-1.5 border-b border-gray-200 pb-1.5">
                <span>
                  {nationalCoverage || provincialCoverage ? "3." : "2."} การประเมินความคุ้มค่าและผลลัพธ์โครงการตาม Kirkpatrick Model (4 ระดับ)
                </span>
              </h2>
              <div className="mt-2.5 grid grid-cols-2 gap-2.5 text-xs">
                <div className="rounded-xl border border-gray-200 p-2.5 bg-gray-50/60">
                  <div className="flex items-center justify-between font-bold text-[#16265E]">
                    <span>Level 1: Reaction (ความพึงพอใจ)</span>
                    <span
                      className={
                        l1ReactionPct !== null
                          ? "text-emerald-700 font-black"
                          : "text-slate-500 font-semibold"
                      }
                    >
                      {l1ReactionPct !== null ? `${l1ReactionPct}%` : "รอการบันทึกผล"}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-gray-600 leading-relaxed">
                    {l1ReactionPct !== null
                      ? "ผลประเมินความพึงพอใจต่อวิทยากร หลักสูตร และการจัดการเรียนรู้ที่บันทึกในระบบ"
                      : "ยังไม่ได้บันทึกผลสำรวจความพึงพอใจรายปีในระบบ (แอดมินสามารถบันทึกเพิ่มเติมได้)"}
                  </p>
                </div>

                <div className="rounded-xl border border-gray-200 p-2.5 bg-gray-50/60">
                  <div className="flex items-center justify-between font-bold text-[#16265E]">
                    <span>Level 2: Learning (ผลสัมฤทธิ์ความรู้)</span>
                    <span
                      className={
                        l2LearningPct !== null
                          ? "text-emerald-700 font-black"
                          : "text-slate-500 font-semibold"
                      }
                    >
                      {l2LearningPct !== null ? `${l2LearningPct}%` : "รอการบันทึกผล"}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-gray-600 leading-relaxed">
                    {l2LearningPct !== null
                      ? "อัตราผู้ผ่านเกณฑ์ทดสอบความรู้และสมรรถนะตามมาตรฐาน กกท."
                      : "ผู้ผ่านการอบรมได้รับวุฒิบัตรรับรองจาก กกท. (รอการบันทึกอัตราร้อยละรายปีเพิ่มเติม)"}
                  </p>
                </div>

                <div className="rounded-xl border border-gray-200 p-2.5 bg-gray-50/60">
                  <div className="flex items-center justify-between font-bold text-[#16265E]">
                    <span>Level 3: Behavior (การปฏิบัติหน้าที่จริง)</span>
                    <span
                      className={
                        totalDuties === 0 && activeRatePercent === 0
                          ? "text-slate-500 font-semibold"
                          : "text-emerald-700 font-black"
                      }
                    >
                      {totalDuties === 0 && activeRatePercent === 0
                        ? "รอเก็บข้อมูล L3 (0%)"
                        : `Active ${activeRatePercent}%`}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-gray-600 leading-relaxed">
                    มีบันทึกการปฏิบัติหน้าที่จริง {totalDuties} ครั้ง
                    {scopedStats && scopedStats.totalRatingsCount > 0 && scopedStats.averageImpactRating !== null
                      ? ` · คะแนนประสิทธิผลเฉลี่ย ${scopedStats.averageImpactRating}/5.0 (${scopedStats.totalRatingsCount} รายงาน)`
                      : " · (รอเก็บข้อมูลแบบประเมินผลรายบุคคล L3 เพิ่มเติม)"}
                  </p>
                </div>

                <div className="rounded-xl border border-gray-200 p-2.5 bg-gray-50/60">
                  <div className="flex items-center justify-between font-bold text-[#16265E]">
                    <span>Level 4: Results (ผลลัพธ์ต่อการกีฬาชาติ)</span>
                    <span className="text-emerald-700 font-black">
                      {l4Highlights.length > 0 ? `${l4Highlights.length} ผลสัมฤทธิ์` : "ตามฐานข้อมูลจริง"}
                    </span>
                  </div>
                  {l4Highlights.length > 0 ? (
                    <ul className="mt-1 list-disc list-inside text-[11px] text-gray-700 space-y-0.5 leading-snug">
                      {l4Highlights.slice(0, 3).map((txt, idx) => (
                        <li key={idx}>{txt}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-1 text-[11px] text-gray-600 leading-relaxed">
                      สร้างฐานบุคลากรเดี่ยวจริง {cohortSummary.uniquePersons.toLocaleString()} คน
                      {cohortSummary.newCount > 0 ? ` (บุคลากรหน้าใหม่ ${cohortSummary.newCount} คน)` : ""} และขยายเครือข่ายสมาคมกีฬาในระดับชาติและภูมิภาค
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* 3. Executive Recommendations */}
            <div className="mt-6 rounded-xl border border-blue-200 bg-blue-50/30 p-3 text-xs space-y-1.5 print:break-inside-avoid">
              <h3 className="font-bold text-[#16265E]">
                {nationalCoverage || provincialCoverage ? "4." : "3."} ข้อเสนอแนะเชิงนโยบายเพื่อการพัฒนาบุคลากรกีฬาในปีงบประมาณถัดไป
              </h3>
              <ul className="list-disc list-inside space-y-1 text-gray-700 text-[11.5px] leading-relaxed">
                <li>
                  <strong className="text-gray-900">การต่อยอดทักษะอนาคต (Digital & AI in Sports):</strong> พัฒนาหลักสูตรการนำเทคโนโลยีดิจิทัลและการวิเคราะห์ข้อมูล (Sports Analytics & AI) มาเสริมทัพการตัดสินและการบริหาร
                </li>
                <li>
                  <strong className="text-gray-900">การติดตามการปฏิบัติงานผ่าน Passport ดิจิทัล:</strong> ขยายผลการใช้บัตรบุคลากรกีฬาดิจิทัลในการลงทะเบียนและสแกนยืนยันตัวตนในทุกมหกรรมกีฬาของ กกท.
                </li>
                <li>
                  <strong className="text-gray-900">การขยายโควตาสมาคมกีฬาแห่งจังหวัด:</strong> เพิ่มสัดส่วนการอบรมในภูมิภาคเพื่อลดความเหลื่อมล้ำและสร้างโค้ชเยาวชนรุ่นใหม่ในระดับท้องถิ่น
                </li>
              </ul>
            </div>

            {/* Signatures Block */}
            <div className="mt-10 grid grid-cols-2 gap-8 text-center text-xs print:break-inside-avoid">
              <div>
                <p className="text-gray-600">ผู้จัดทำและรวบรวมข้อมูล</p>
                <div className="mt-10 border-b border-gray-400 mx-auto w-48" />
                <p className="mt-1.5 font-bold text-gray-800">( เจ้าหน้าที่วิเคราะห์นโยบายและแผน )</p>
                <p className="text-gray-500">กองพัฒนาบุคลากรกีฬา ฝ่ายพัฒนากีฬาเป็นเลิศ กกท.</p>
              </div>

              <div>
                <p className="text-gray-600">ผู้ตรวจและรับรองรายงาน</p>
                <div className="mt-10 border-b border-gray-400 mx-auto w-48" />
                <p className="mt-1.5 font-bold text-gray-800">( ผู้อำนวยการฝ่ายพัฒนากีฬาเป็นเลิศ )</p>
                <p className="text-gray-500">การกีฬาแห่งประเทศไทย</p>
              </div>
            </div>

            {/* Footer Notice */}
            <div className="mt-8 border-t border-gray-200 pt-2 text-center text-[10px] text-gray-400">
              ระบบฐานข้อมูลทะเบียนและติดตามประเมินผลบุคลากรกีฬาแห่งชาติ (SAT Sports Personnel Registry) · กองพัฒนาบุคลากรกีฬา ฝ่ายพัฒนากีฬาเป็นเลิศ กกท.
            </div>

            {/* Optional Printable Appendix (Separate Page) */}
            {includeAppendix && coverageDigest.hasMissingForAppendix && (
              <div className="mt-8 border-t-2 border-dashed border-gray-300 pt-6 print:mt-0 print:border-0 print:pt-0 print:break-before-page">
                <div className="flex items-start justify-between border-b-2 border-[#16265E] pb-3">
                  <div>
                    <span className="inline-block rounded-md bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-[#16265E] border border-blue-200">
                      เอกสารภาคผนวกประกอบรายงานผู้บริหาร
                    </span>
                    <h2 className="mt-1 text-base font-black text-[#16265E]">
                      รายชื่อสมาคมกีฬาและจังหวัดที่ยังไม่มีประวัติการส่งบุคลากร
                    </h2>
                    <p className="text-[11px] text-gray-600">
                      กองพัฒนาบุคลากรกีฬา ฝ่ายพัฒนากีฬาเป็นเลิศ การกีฬาแห่งประเทศไทย
                    </p>
                  </div>
                  <div className="text-right text-[10.5px] text-gray-500">
                    <p>{yearLabel}</p>
                    <p>วันที่จัดทำ: {printedDateThai}</p>
                  </div>
                </div>

                {coverageDigest.national &&
                  coverageDigest.national.noneCount > 0 && (
                    <div className="mt-4 print:break-inside-avoid">
                      <h3 className="text-xs font-bold text-[#16265E] border-b border-blue-200 pb-1">
                        ภาคผนวก ก: สมาคมกีฬาแห่งประเทศไทยที่ยังไม่มีประวัติ (
                        {coverageDigest.national.noneCount} สมาคม)
                      </h3>
                      <p className="mt-1 text-[10px] text-gray-500">
                        แสดงชื่อย่อสมาคม (ละคำว่า &ldquo;สมาคมกีฬา...แห่งประเทศไทย&rdquo;) เรียงตามลำดับทะเบียน
                      </p>
                      <div className="mt-2 grid grid-cols-3 gap-x-4 gap-y-1 text-[10.5px]">
                        {coverageDigest.national.missingCompactList.map((item, idx) => (
                          <div
                            key={item.id}
                            className="flex items-baseline gap-1 border-b border-gray-100 pb-0.5 min-w-0"
                            title={item.shortName}
                          >
                            <span className="w-5 shrink-0 text-right font-mono text-[9.5px] text-gray-400">
                              {idx + 1}.
                            </span>
                            <span className="truncate text-gray-800">{item.label}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                {coverageDigest.provincial &&
                  coverageDigest.provincial.missingByRegion.length > 0 && (
                    <div className="mt-5">
                      <h3 className="text-xs font-bold text-emerald-900 border-b border-emerald-200 pb-1">
                        ภาคผนวก ข: สมาคมกีฬาแห่งจังหวัดที่ยังไม่มีประวัติ แยกตามภูมิภาค (
                        {provincialCoverage?.neverSentItems.length ?? 0} จังหวัด)
                      </h3>
                      <div className="mt-2.5 grid grid-cols-2 gap-2.5 text-[10.5px]">
                        {coverageDigest.provincial.missingByRegion.map((group) => (
                          <div
                            key={group.region}
                            className="rounded-lg border border-emerald-200 bg-emerald-50/25 p-2.5 print:break-inside-avoid"
                          >
                            <div className="flex items-baseline justify-between gap-2 border-b border-emerald-100 pb-1 mb-1">
                              <span className="font-bold text-emerald-900">
                                {group.regionNameTh}
                              </span>
                              <span className="text-[10px] font-mono font-semibold text-emerald-800">
                                {group.missingCount}/{group.totalProvinces} จังหวัด
                              </span>
                            </div>
                            <p className="text-[10px] leading-relaxed text-gray-700">
                              {group.missingProvinces.join(", ")}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                <div className="mt-6 border-t border-gray-200 pt-2 text-center text-[10px] text-gray-400">
                  ภาคผนวก — กองพัฒนาบุคลากรกีฬา ฝ่ายพัฒนากีฬาเป็นเลิศ การกีฬาแห่งประเทศไทย
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
