"use client";

import { useEffect, useState, useMemo, useRef } from "react";
import {
  refreshAlumniFromCloud,
  useAlumniStore,
} from "@/lib/alumni-store";
import {
  useProfileClaimsStore,
  refreshClaimsFromCloud,
  approveProfileClaim,
  rejectProfileClaim,
  deleteProfileClaim,
  type ProfileClaim,
} from "@/lib/claims-store";
import type { AffiliationChangeMode } from "@/lib/affiliation-history";
import { formatThaiIdCard } from "@/lib/validation";

export function ClaimsReviewTab() {
  useAlumniStore();
  const { claims } = useProfileClaimsStore();
  const [filterStatus, setFilterStatus] = useState<"all" | "pending" | "approved" | "rejected">("pending");
  const [filterType, setFilterType] = useState<"all" | "identity_claim" | "affiliation_change">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedPhoto, setSelectedPhoto] = useState<string | null>(null);
  const [actionClaim, setActionClaim] = useState<ProfileClaim | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [isRejectOpen, setIsRejectOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [claimModes, setClaimModes] = useState<Record<string, AffiliationChangeMode>>({});
  const isProcessingRef = useRef(false);

  useEffect(() => {
    void refreshClaimsFromCloud();
  }, []);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 4000);
  };

  const filteredClaims = useMemo(() => {
    return claims.filter((c) => {
      const claimType = c.requestType === "affiliation_change" ? "affiliation_change" : "identity_claim";
      if (filterStatus !== "all" && c.status !== filterStatus) return false;
      if (filterType !== "all" && claimType !== filterType) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchName = c.traineeName.toLowerCase().includes(q) || c.claimantName.toLowerCase().includes(q);
        const matchId = c.idCard.includes(q) || c.traineePersonnelId.toLowerCase().includes(q) || c.id.toLowerCase().includes(q);
        const matchAffil =
          c.currentAffiliation.toLowerCase().includes(q) ||
          (c.newAffiliation || "").toLowerCase().includes(q) ||
          (c.newAffiliationGroup || "").toLowerCase().includes(q);
        return matchName || matchId || matchAffil;
      }
      return true;
    });
  }, [claims, filterStatus, filterType, searchQuery]);

  const stats = useMemo(() => {
    const total = claims.length;
    const pending = claims.filter((c) => c.status === "pending").length;
    const approved = claims.filter((c) => c.status === "approved").length;
    const rejected = claims.filter((c) => c.status === "rejected").length;
    const affiliationPending = claims.filter(
      (c) => c.status === "pending" && c.requestType === "affiliation_change"
    ).length;
    return { total, pending, approved, rejected, affiliationPending };
  }, [claims]);

  const handleApprove = async (claim: ProfileClaim) => {
    if (isProcessingRef.current) return;
    const isAffChange = claim.requestType === "affiliation_change";
    const hasAffDiff = Boolean(
      claim.newAffiliation &&
        claim.newAffiliation.trim() &&
        (claim.newAffiliation.trim() !== (claim.currentAffiliation || "").trim() ||
          (claim.newAffiliationGroup &&
            claim.newAffiliationGroup !== (claim.currentAffiliationGroup || "")))
    );
    const mode: AffiliationChangeMode = claimModes[claim.id] || "transfer";
    const modeDesc =
      mode === "correction"
        ? "โหมดแก้ไขข้อมูลเดิม: แก้ทับสังกัดย้อนหลังในทุกหลักสูตรเดิม"
        : "โหมดย้ายสังกัด (แนะนำ): อัปเดตสังกัดปัจจุบัน + เก็บประวัติการย้าย (ไม่ทับประวัติปีเก่า)";
    const confirmText = isAffChange
      ? `ยืนยันการอนุมัติคำขอเปลี่ยนสังกัดของ "${claim.traineeName}" ใช่หรือไม่?\n\n1. กลุ่มหน่วยงานใหม่: ${claim.newAffiliationGroup || "-"}\n2. ชื่อสังกัดใหม่: ${claim.newAffiliation || "-"}\n3. ${modeDesc}${claim.email ? `\n4. ส่งอีเมลแจ้งผลไปยัง ${claim.email}` : ""}`
      : `ยืนยันการอนุมัติคำขอของ "${claim.traineeName}" ใช่หรือไม่?\n\n1. ระบบจะผูกเลขประจำตัวประชาชน 13 หลัก (${formatThaiIdCard(
          claim.idCard
        )}) และเบอร์โทรศัพท์เข้าสู่ประวัติในทำเนียบ กกท. ทุกหลักสูตร${hasAffDiff ? `\n2. ${modeDesc}` : ""}\n${hasAffDiff ? "3" : "2"}. ระบบจะลบภาพเอกสารยืนยันตัวตนออกจากเซิร์ฟเวอร์ถาวรตาม PDPA\n${hasAffDiff ? "4" : "3"}. ส่งอีเมลแจ้งผล การลบเอกสาร และเชิญรายงานการปฏิบัติหน้าที่${claim.email ? ` ไปยัง ${claim.email}` : ""}`;
    if (!confirm(confirmText)) {
      return;
    }

    isProcessingRef.current = true;
    setIsProcessing(true);
    try {
      const res = await approveProfileClaim(claim.id, "ผู้ดูแลระบบ กกท.", mode);
      if (res.success) {
        void refreshAlumniFromCloud();
        const emailNote = res.emailSent
          ? " · ส่งอีเมลแจ้งผู้ยื่นแล้ว"
          : claim.email
            ? " · (ไม่สามารถส่งอีเมลอัตโนมัติได้)"
            : "";
        showToast(
          isAffChange
            ? mode === "correction"
              ? `✓ แก้ไขสังกัดเดิมย้อนหลังสำเร็จ! (${res.updatedCount} หลักสูตร)${emailNote}`
              : `✓ บันทึกย้ายสังกัดและเก็บประวัติสำเร็จ! (ประวัติอบรมปีเก่ายังคงเดิม)${emailNote}`
            : `✓ อนุมัติและผูกสิทธิ์สำเร็จ! อัปเดต ${res.updatedCount} หลักสูตร และลบภาพเอกสารตาม PDPA แล้ว${emailNote}`
        );
      } else {
        alert(`เกิดข้อผิดพลาด: ${res.error}`);
      }
    } finally {
      isProcessingRef.current = false;
      setIsProcessing(false);
    }
  };

  const handleConfirmReject = async () => {
    if (!actionClaim || isProcessingRef.current) return;
    isProcessingRef.current = true;
    setIsProcessing(true);
    try {
      const res = await rejectProfileClaim(
        actionClaim.id,
        rejectReason || "ข้อมูลหรือหลักฐานไม่เพียงพอ",
        "ผู้ดูแลระบบ กกท."
      );
      if (res.success) {
        const emailNote = res.emailSent ? " · ส่งอีเมลแจ้งผู้ยื่นแล้ว" : "";
        showToast(
          `✕ ปฏิเสธคำขอของ ${actionClaim.traineeName} และลบภาพเอกสารตาม PDPA แล้ว${emailNote}`
        );
        setIsRejectOpen(false);
        setActionClaim(null);
        setRejectReason("");
      } else {
        alert(`เกิดข้อผิดพลาด: ${res.error}`);
      }
    } finally {
      isProcessingRef.current = false;
      setIsProcessing(false);
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in">
      {/* Toast Notification */}
      {toastMsg && (
        <div className="fixed top-5 right-5 z-50 rounded-2xl bg-emerald-700 text-white px-5 py-3.5 text-xs sm:text-sm font-bold shadow-xl border border-emerald-500 animate-in slide-in-from-top-3 flex items-center gap-2">
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Header and Explanation */}
      <div className="rounded-2xl bg-white p-5 sm:p-6 shadow-xs border border-gray-200">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#16265E] text-white text-base">
                🪪
              </span>
              <h2 className="text-lg sm:text-xl font-black text-gray-900 tracking-tight">
                ตรวจสอบคำขอยืนยันตัวตนและขอเปลี่ยนสังกัด
              </h2>
            </div>
            <p className="text-xs text-gray-500">
              ตรวจสอบคำขอผูกเลขประจำตัวประชาชน 13 หลัก และคำขอแก้ไขสังกัด/กลุ่มหน่วยงานของบุคลากรกีฬาในทำเนียบ กกท.
            </p>
          </div>

          {/* Quick Counter */}
          <div className="flex items-center gap-2">
            <span className="rounded-xl bg-amber-50 px-3.5 py-2 text-xs font-bold text-amber-800 border border-amber-200 shadow-2xs">
              ⏳ รอตรวจสอบ: <strong>{stats.pending}</strong> รายการ
            </span>
            <span className="rounded-xl bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-800 border border-emerald-200 shadow-2xs">
              ✓ ผูกสิทธิ์แล้ว: <strong>{stats.approved}</strong> รายการ
            </span>
          </div>
        </div>

        {/* Filter Toolbar */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 pt-4">
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => setFilterStatus("pending")}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-all cursor-pointer ${
                filterStatus === "pending"
                  ? "bg-amber-500 text-slate-950 shadow-xs"
                  : "bg-gray-100 text-gray-600 hover:bg-gray-200"
              }`}
            >
              รอการตรวจสอบ ({stats.pending})
            </button>
            <button
              type="button"
              onClick={() => setFilterStatus("approved")}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-all cursor-pointer ${
                filterStatus === "approved"
                  ? "bg-emerald-600 text-white shadow-xs"
                  : "bg-gray-100 text-gray-600 hover:bg-gray-200"
              }`}
            >
              อนุมัติแล้ว ({stats.approved})
            </button>
            <button
              type="button"
              onClick={() => setFilterStatus("rejected")}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-all cursor-pointer ${
                filterStatus === "rejected"
                  ? "bg-red-600 text-white shadow-xs"
                  : "bg-gray-100 text-gray-600 hover:bg-gray-200"
              }`}
            >
              ปฏิเสธ ({stats.rejected})
            </button>
            <button
              type="button"
              onClick={() => setFilterStatus("all")}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-all cursor-pointer ${
                filterStatus === "all"
                  ? "bg-[#16265E] text-white shadow-xs"
                  : "bg-gray-100 text-gray-600 hover:bg-gray-200"
              }`}
            >
              ทั้งหมด ({stats.total})
            </button>
          </div>

          {/* Search Input & Request Type Filter */}
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <div className="flex items-center gap-1 rounded-xl bg-gray-100 p-1">
              <button
                type="button"
                onClick={() => setFilterType("all")}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition-all cursor-pointer ${
                  filterType === "all"
                    ? "bg-white text-[#16265E] shadow-2xs"
                    : "text-gray-600 hover:text-gray-900"
                }`}
              >
                ทุกประเภท
              </button>
              <button
                type="button"
                onClick={() => setFilterType("identity_claim")}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition-all cursor-pointer ${
                  filterType === "identity_claim"
                    ? "bg-white text-blue-700 shadow-2xs"
                    : "text-gray-600 hover:text-gray-900"
                }`}
              >
                🪪 ยืนยันตัวตน
              </button>
              <button
                type="button"
                onClick={() => setFilterType("affiliation_change")}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition-all cursor-pointer ${
                  filterType === "affiliation_change"
                    ? "bg-white text-indigo-700 shadow-2xs"
                    : "text-gray-600 hover:text-gray-900"
                }`}
              >
                🔄 ขอเปลี่ยนสังกัด
                {stats.affiliationPending > 0 ? ` (${stats.affiliationPending})` : ""}
              </button>
            </div>
            <div className="w-full sm:w-64">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ค้นหาชื่อ, เลขบัตร 13 หลัก, หรือสังกัด..."
                className="w-full rounded-xl border border-gray-300 bg-white px-3 py-1.5 text-xs text-gray-800 placeholder-gray-400 focus:border-[#16265E] focus:outline-hidden"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Claims List */}
      {filteredClaims.length === 0 ? (
        <div className="rounded-2xl bg-white p-12 text-center shadow-xs border border-gray-200 space-y-2">
          <span className="text-3xl">📭</span>
          <h3 className="text-sm font-bold text-gray-700">ไม่มีคำขอยืนยันตัวตนในสถานะนี้</h3>
          <p className="text-xs text-gray-400">
            {filterStatus === "pending"
              ? "ปัจจุบันไม่มีคำขอใหม่ที่ค้างรอการตรวจสอบ"
              : "ไม่พบข้อมูลที่ตรงกับเงื่อนไขการค้นหา"}
          </p>
        </div>
      ) : (
        <div className="space-y-3.5">
          {filteredClaims.map((claim) => (
            <div
              key={claim.id}
              className={`rounded-2xl bg-white p-5 shadow-xs border transition-all ${
                claim.status === "pending"
                  ? "border-amber-300 bg-amber-50/10 hover:border-amber-400"
                  : claim.status === "approved"
                  ? "border-emerald-200 bg-emerald-50/10"
                  : "border-gray-200 opacity-80"
              }`}
            >
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                {/* Left: Target Profile and Claim Info */}
                <div className="space-y-2.5 flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md bg-gray-100 px-2.5 py-0.5 font-mono text-[11px] font-bold text-gray-700">
                      {claim.id}
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                        claim.requestType === "affiliation_change"
                          ? "bg-indigo-100 text-indigo-800 border border-indigo-200"
                          : "bg-blue-100 text-blue-800 border border-blue-200"
                      }`}
                    >
                      {claim.requestType === "affiliation_change"
                        ? "🔄 ขอเปลี่ยนสังกัด"
                        : "🪪 ยืนยันตัวตน"}
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                        claim.status === "pending"
                          ? "bg-amber-100 text-amber-900 border border-amber-300"
                          : claim.status === "approved"
                          ? "bg-emerald-100 text-emerald-900 border border-emerald-300"
                          : "bg-red-100 text-red-900 border border-red-300"
                      }`}
                    >
                      {claim.status === "pending"
                        ? "⏳ รอการตรวจสอบ"
                        : claim.status === "approved"
                        ? claim.requestType === "affiliation_change"
                          ? "✓ อนุมัติเปลี่ยนสังกัดแล้ว"
                          : "✓ อนุมัติและผูกสิทธิ์แล้ว"
                        : "✕ ปฏิเสธคำขอ"}
                    </span>
                    <span className="text-[11px] text-gray-400">
                      ยื่นเมื่อ: {new Date(claim.submittedAt).toLocaleDateString("th-TH")} (
                      {new Date(claim.submittedAt).toLocaleTimeString("th-TH", {
                        hour: "2-digit",
                        minute: "2-digit",
                      })} น.)
                    </span>
                  </div>

                  {/* Comparison Grid */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                    {/* Column 1: Record in SAT Registry */}
                    <div className="rounded-xl bg-gray-50 p-3 border border-gray-200/80">
                      <span className="text-[10px] font-bold text-[#16265E] uppercase tracking-wider block mb-1">
                        🏛️ ข้อมูลเดิมในทำเนียบ กกท.
                      </span>
                      <p className="text-sm font-black text-gray-900">{claim.traineeName}</p>
                      {claim.currentAffiliationGroup && (
                        <p className="text-[11px] text-gray-600 mt-0.5">
                          🏛️ กลุ่มเดิม: <strong>{claim.currentAffiliationGroup}</strong>
                        </p>
                      )}
                      <p className="text-xs text-gray-600 mt-0.5">
                        📍 สังกัดเดิม: {claim.currentAffiliation}
                      </p>
                      <p className="text-[11px] text-gray-500 mt-0.5">
                        🎓 หลักสูตร: {claim.currentCourseTitle}
                        {claim.latestYearBE ? ` · ผ่านรุ่นปี ${claim.latestYearBE}` : ""}
                      </p>
                      <p className="text-[10.5px] font-mono text-gray-400 mt-1">
                        รหัสชั่วคราว: {claim.traineePersonnelId}
                      </p>
                    </div>

                    {/* Column 2: Claimant Submitted Data */}
                    <div
                      className={`rounded-xl p-3 border ${
                        claim.requestType === "affiliation_change"
                          ? "bg-indigo-50/60 border-indigo-200"
                          : "bg-blue-50/60 border-blue-200"
                      }`}
                    >
                      <span
                        className={`text-[10px] font-bold uppercase tracking-wider block mb-1 ${
                          claim.requestType === "affiliation_change"
                            ? "text-indigo-900"
                            : "text-blue-900"
                        }`}
                      >
                        {claim.requestType === "affiliation_change"
                          ? "🔄 ข้อมูลสังกัดใหม่ที่ขอแก้ไข"
                          : "🪪 ข้อมูลที่ขอยืนยันเพื่อผูกสิทธิ์"}
                      </span>

                      {claim.requestType === "affiliation_change" && (
                        <div className="mb-2 rounded-lg bg-white/85 border border-indigo-200 p-2 space-y-1 text-xs">
                          <p className="text-indigo-950">
                            <span className="font-semibold text-indigo-700">กลุ่มหน่วยงานใหม่:</span>{" "}
                            <strong>{claim.newAffiliationGroup || "-"}</strong>
                          </p>
                          <p className="text-indigo-950">
                            <span className="font-semibold text-indigo-700">ชื่อสังกัดใหม่:</span>{" "}
                            <strong>{claim.newAffiliation || "-"}</strong>
                          </p>
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                              ✓ เลขบัตร 13 หลักตรงกับประวัติเดิม
                            </span>
                            {claim.phoneMatchesRecord === true && (
                              <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                                ✓ เบอร์โทรตรงกับประวัติเดิม
                              </span>
                            )}
                            {claim.phoneMatchesRecord === false && (
                              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                                ⚠️ เบอร์โทรไม่ตรงกับประวัติเดิม — โปรดตรวจสอบ
                              </span>
                            )}
                          </div>
                        </div>
                      )}

                      <p className="text-sm font-bold text-blue-950 flex items-center gap-2">
                        <span>เลขบัตร ปชช:</span>
                        <span className="font-mono bg-white px-2 py-0.5 rounded-md border border-blue-300 text-[#16265E] font-black">
                          {formatThaiIdCard(claim.idCard)}
                        </span>
                      </p>
                      <p className="text-xs text-blue-900 mt-1">
                        📞 เบอร์โทรศัพท์: <strong>{claim.phone}</strong>
                      </p>
                      {claim.email && (
                        <p className="text-xs text-blue-900 mt-0.5">
                          ✉️ อีเมล: {claim.email}
                        </p>
                      )}
                      {claim.requestType !== "affiliation_change" &&
                        claim.newAffiliation &&
                        claim.newAffiliation !== claim.currentAffiliation && (
                          <p className="text-xs text-amber-800 mt-0.5 font-semibold">
                            🔄 ขออัปเดตสังกัด: {claim.newAffiliation}
                          </p>
                        )}
                      {claim.note && (
                        <p className="text-[11px] text-gray-600 italic mt-1 bg-white/70 p-1.5 rounded-md border border-gray-200">
                          &quot;{claim.note}&quot;
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                {/* Right: Evidence photo & Action Buttons */}
                <div className="flex flex-col sm:flex-row lg:flex-col items-center sm:items-end justify-center gap-3 shrink-0 pt-2 lg:pt-0 border-t lg:border-t-0 lg:border-l border-gray-100 lg:pl-5">
                  {/* Proof Document Button / PDPA Purge Indicator */}
                  {claim.idCardPhotoUrl ? (
                    <button
                      type="button"
                      onClick={() => setSelectedPhoto(claim.idCardPhotoUrl || null)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-gray-300 px-3.5 py-1.5 text-xs font-bold text-[#16265E] hover:bg-gray-50 transition-colors shadow-2xs cursor-pointer"
                    >
                      <span>📷</span>
                      <span>เปิดดูเอกสารหลักฐาน</span>
                    </button>
                  ) : claim.photoPurgedAt || claim.status !== "pending" ? (
                    <div className="inline-flex flex-col items-end gap-0.5">
                      <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-[10.5px] font-bold text-emerald-800">
                        <span>🛡️</span>
                        <span>ลบเอกสารตาม PDPA แล้ว</span>
                      </span>
                      {claim.photoPurgedAt && (
                        <span className="text-[9.5px] text-gray-400">
                          ลบเมื่อ{" "}
                          {new Date(claim.photoPurgedAt).toLocaleDateString("th-TH")}
                        </span>
                      )}
                    </div>
                  ) : claim.requestType === "affiliation_change" &&
                    claim.status === "pending" ? (
                    <span className="text-[10.5px] text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-lg px-2.5 py-1 text-center">
                      ไม่ได้แนบเอกสารเพิ่ม
                      <br />
                      (ตรวจสอบผ่านเลขบัตร 13 หลักแล้ว)
                    </span>
                  ) : (
                    <span className="text-[11px] text-gray-400 italic">ไม่มีไฟล์แนบ</span>
                  )}

                  {/* Actions for Pending */}
                  {claim.status === "pending" && (
                    <div className="flex flex-col items-stretch sm:items-end gap-2 w-full sm:w-auto">
                      {(claim.requestType === "affiliation_change" ||
                        (claim.newAffiliation &&
                          claim.newAffiliation.trim() !==
                            (claim.currentAffiliation || "").trim())) && (
                        <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-2 text-[10.5px] space-y-1 min-w-[240px]">
                          <label className="flex cursor-pointer items-start gap-1.5 font-semibold text-indigo-950">
                            <input
                              type="radio"
                              name={`claim-mode-${claim.id}`}
                              checked={(claimModes[claim.id] || "transfer") === "transfer"}
                              onChange={() =>
                                setClaimModes((prev) => ({
                                  ...prev,
                                  [claim.id]: "transfer",
                                }))
                              }
                              className="mt-0.5 accent-indigo-600"
                            />
                            <span>🔀 ย้ายสังกัด (แนะนำ — ไม่ทับประวัติปีเก่า)</span>
                          </label>
                          <label className="flex cursor-pointer items-start gap-1.5 text-slate-700">
                            <input
                              type="radio"
                              name={`claim-mode-${claim.id}`}
                              checked={(claimModes[claim.id] || "transfer") === "correction"}
                              onChange={() =>
                                setClaimModes((prev) => ({
                                  ...prev,
                                  [claim.id]: "correction",
                                }))
                              }
                              className="mt-0.5 accent-amber-600"
                            />
                            <span>✏️ แก้ไขข้อมูลเดิมที่พิมพ์ผิด (ทับย้อนหลัง)</span>
                          </label>
                        </div>
                      )}
                      <div className="flex items-center gap-2 w-full sm:w-auto">
                      <button
                        type="button"
                        disabled={isProcessing}
                        onClick={() => handleApprove(claim)}
                        className={`flex-1 sm:flex-initial rounded-xl px-4 py-2 text-xs font-bold text-white disabled:opacity-50 transition-colors shadow-sm cursor-pointer flex items-center justify-center gap-1.5 ${
                          claim.requestType === "affiliation_change"
                            ? "bg-indigo-600 hover:bg-indigo-700"
                            : "bg-emerald-600 hover:bg-emerald-700"
                        }`}
                      >
                        <span>✓</span>
                        <span>
                          {claim.requestType === "affiliation_change"
                            ? "อนุมัติเปลี่ยนสังกัด"
                            : "อนุมัติและผูกสิทธิ์"}
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={isProcessing}
                        onClick={() => {
                          setActionClaim(claim);
                          setIsRejectOpen(true);
                        }}
                        className="rounded-xl border border-red-300 bg-white px-3.5 py-2 text-xs font-bold text-red-600 hover:bg-red-50 disabled:opacity-50 transition-colors cursor-pointer"
                      >
                        ปฏิเสธ
                      </button>
                      </div>
                    </div>
                  )}

                  {/* Approved Info */}
                  {claim.status === "approved" && (
                    <div className="text-right">
                      <p className="text-[11px] font-bold text-emerald-800">
                        {claim.requestType === "affiliation_change"
                          ? "✓ อัปเดตสังกัดแล้ว"
                          : "✓ ผูกสิทธิ์สำเร็จแล้ว"}
                      </p>
                      <p className="text-[10px] text-gray-400">
                        โดย: {claim.reviewedBy || "Admin"} ·{" "}
                        {claim.reviewedAt
                          ? new Date(claim.reviewedAt).toLocaleDateString("th-TH")
                          : ""}
                      </p>
                    </div>
                  )}

                  {/* Rejected Info */}
                  {claim.status === "rejected" && (
                    <div className="text-right max-w-xs">
                      <p className="text-[11px] font-bold text-red-700">เหตุผล: {claim.rejectionReason}</p>
                      <p className="text-[10px] text-gray-400">
                        โดย: {claim.reviewedBy || "Admin"} ·{" "}
                        {claim.reviewedAt
                          ? new Date(claim.reviewedAt).toLocaleDateString("th-TH")
                          : ""}
                      </p>
                      <button
                        type="button"
                        disabled={isProcessing}
                        onClick={async () => {
                          if (isProcessingRef.current) return;
                          if (confirm("ต้องการลบคำขอนี้ใช่หรือไม่?")) {
                            isProcessingRef.current = true;
                            setIsProcessing(true);
                            try {
                              const res = await deleteProfileClaim(claim.id);
                              if (!res.success && res.error) {
                                alert(res.error);
                              }
                            } finally {
                              isProcessingRef.current = false;
                              setIsProcessing(false);
                            }
                          }
                        }}
                        className="text-[10px] text-red-400 hover:text-red-600 underline mt-1 cursor-pointer disabled:opacity-50"
                      >
                        ลบคำขอ
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Proof Photo Modal */}
      {selectedPhoto && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs animate-in fade-in"
          onClick={() => setSelectedPhoto(null)}
        >
          <div
            className="relative max-w-2xl w-full rounded-2xl bg-white p-4 shadow-2xl space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b pb-2">
              <h4 className="text-xs font-bold text-gray-800">ภาพถ่ายหลักฐานยืนยันตัวตน</h4>
              <button
                type="button"
                onClick={() => setSelectedPhoto(null)}
                className="text-gray-400 hover:text-gray-600 text-sm font-bold cursor-pointer"
              >
                ✕ ปิด
              </button>
            </div>
            <div className="flex items-center justify-center bg-gray-100 rounded-xl overflow-hidden max-h-[70vh]">
              {selectedPhoto.startsWith("data:application/pdf") ? (
                <iframe
                  src={selectedPhoto}
                  title="PDF Evidence"
                  className="h-[68vh] w-full border-0"
                />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={selectedPhoto}
                  alt="ID Evidence"
                  className="max-h-[68vh] w-auto object-contain"
                />
              )}
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setSelectedPhoto(null)}
                className="rounded-lg bg-gray-200 px-4 py-1.5 text-xs font-bold text-gray-700 hover:bg-gray-300 cursor-pointer"
              >
                ปิดหน้าต่าง
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reject Reason Dialog */}
      {isRejectOpen && actionClaim && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs animate-in fade-in"
        >
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl space-y-4">
            <h4 className="text-sm font-black text-gray-900">
              ระบุเหตุผลการปฏิเสธคำขอ ({actionClaim.traineeName})
            </h4>

            <div>
              <label className="text-xs font-semibold text-gray-700 block mb-1">
                เลือกหรือพิมพ์เหตุผล:
              </label>
              <select
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                className="w-full rounded-xl border border-gray-300 p-2 text-xs mb-2 focus:outline-hidden"
              >
                <option value="">-- เลือกเหตุผลทั่วไป --</option>
                <option value="ชื่อและนามสกุลไม่ตรงกับบัตรประจำตัวประชาชน">
                  ชื่อและนามสกุลไม่ตรงกับบัตรประจำตัวประชาชน
                </option>
                <option value="รูปถ่ายหลักฐานไม่ชัดเจน หรืออ่านเลขประจำตัวไม่เห็น">
                  รูปถ่ายหลักฐานไม่ชัดเจน หรืออ่านเลขประจำตัวไม่เห็น
                </option>
                <option value="เลขประจำตัวประชาชนไม่ถูกต้องตามหลักทะเบียนราษฎร์">
                  เลขประจำตัวประชาชนไม่ถูกต้องตามหลักทะเบียนราษฎร์
                </option>
                <option value="ไม่พบหลักฐานความเชื่อมโยงกับสมาคมกีฬาที่ระบุ">
                  ไม่พบหลักฐานความเชื่อมโยงกับสมาคมกีฬาที่ระบุ
                </option>
              </select>

              <input
                type="text"
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="หรือระบุข้อความเหตุผลเพิ่มเติม..."
                className="w-full rounded-xl border border-gray-300 p-2 text-xs focus:border-[#16265E] focus:outline-hidden"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t">
              <button
                type="button"
                onClick={() => {
                  setIsRejectOpen(false);
                  setActionClaim(null);
                  setRejectReason("");
                }}
                className="rounded-lg px-4 py-2 text-xs font-bold text-gray-600 hover:bg-gray-100 cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                onClick={handleConfirmReject}
                className="rounded-lg bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-700 cursor-pointer"
              >
                ยืนยันปฏิเสธคำขอ
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
