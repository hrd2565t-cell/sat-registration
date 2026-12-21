"use client";

import { useRef, useState } from "react";
import {
  type HistoricalTrainee,
  type DutyRecord,
  getTraineePassport,
  KNOWLEDGE_DIMENSIONS,
  updatePersonProfile,
  AFFILIATION_GROUPS,
} from "@/lib/alumni-store";
import {
  AFFILIATION_SOURCE_LABELS,
  buildUnifiedAffiliationTimeline,
  getPersonnelHistoryKey,
  normalizeAffiliationKey,
  resolveCurrentAffiliationForPerson,
  type AffiliationChangeMode,
} from "@/lib/affiliation-history";
import {
  recordAffiliationTransferViaApi,
  useAffiliationHistoryStore,
} from "@/lib/affiliation-history-store";
import { loginAdmin } from "@/lib/admin-auth";
import { ClaimProfileModal } from "@/components/alumni/claim-profile-modal";
import { AffiliationChangeModal } from "@/components/alumni/affiliation-change-modal";
import {
  maskEmailForPublicDisplay,
  maskPhoneForPublicDisplay,
} from "@/lib/affiliation-helpers";

function formatMaskedPhone(rawPhone: string | undefined, isAdmin: boolean): string {
  if (!rawPhone) return "";
  if (isAdmin) return rawPhone;
  const digits = rawPhone.replace(/\D/g, "");
  if (digits.length === 10) {
    return `${digits.slice(0, 3)}-XXX-${digits.slice(6)}`;
  }
  if (digits.length === 9) {
    return `${digits.slice(0, 2)}-XXX-${digits.slice(5)}`;
  }
  return rawPhone.length > 5
    ? `${rawPhone.slice(0, 3)}***${rawPhone.slice(-2)}`
    : rawPhone;
}

interface PersonnelPassportModalProps {
  idCard: string;
  allTrainees: HistoricalTrainee[];
  onClose: () => void;
  onAddDuty: (trainee: HistoricalTrainee) => void;
  onVerifyDuty?: (dutyId: string) => void;
  onOpenDigitalPass?: (idCard: string) => void;
  onDeleteTrainee?: (id: string) => boolean | void | Promise<boolean | void>;
  isAdmin?: boolean;
}

export function PersonnelPassportModal({
  idCard,
  allTrainees,
  onClose,
  onAddDuty,
  onVerifyDuty,
  onOpenDigitalPass,
  onDeleteTrainee,
  isAdmin = false,
}: PersonnelPassportModalProps) {
  const passport = getTraineePassport(idCard, allTrainees);
  const { profiles: affiliationProfiles } = useAffiliationHistoryStore();
  const [activeTab, setActiveTab] = useState<"certs" | "duties" | "affiliations">("certs");
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [editPrefix, setEditPrefix] = useState<string>("");
  const [editName, setEditName] = useState<string>("");
  const [editGroup, setEditGroup] = useState<string>("");
  const [editAffiliationName, setEditAffiliationName] = useState<string>("");
  const [editAffiliationMode, setEditAffiliationMode] =
    useState<AffiliationChangeMode>("transfer");
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const isSavingProfileRef = useRef(false);
  const [editPersonnelId, setEditPersonnelId] = useState<string>("");
  const [editIdCard, setEditIdCard] = useState<string>("");
  const [editStatus, setEditStatus] = useState<"active" | "inactive" | "pending_verification">("active");

  const [showPinPrompt, setShowPinPrompt] = useState(false);
  const [pinInput, setPinInput] = useState("");
  const [pinError, setPinError] = useState("");
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [isClaimModalOpen, setIsClaimModalOpen] = useState(false);
  const [isAffiliationChangeOpen, setIsAffiliationChangeOpen] = useState(false);
  const [deletingCertId, setDeletingCertId] = useState<string | null>(null);
  const deletingCertIdRef = useRef<string | null>(null);

  const { primary, records, allDuties, isActive } = passport || {
    primary: undefined as unknown as HistoricalTrainee,
    records: [] as HistoricalTrainee[],
    allDuties: [] as DutyRecord[],
    isActive: false,
  };

  const resolvedAffiliation = resolveCurrentAffiliationForPerson(
    records,
    affiliationProfiles
  );

  const affiliationTimeline = buildUnifiedAffiliationTimeline(
    records,
    resolvedAffiliation.profile
  );

  const isEditAffiliationChanged = Boolean(
    isEditingProfile &&
      (normalizeAffiliationKey(editAffiliationName) !==
        normalizeAffiliationKey(resolvedAffiliation.currentAffiliation) ||
        normalizeAffiliationKey(editGroup) !==
          normalizeAffiliationKey(resolvedAffiliation.currentAffiliationGroup))
  );

  const handleStartEditProfile = () => {
    if (!isAdmin) {
      setShowPinPrompt(true);
      setPinInput("");
      setPinError("");
      return;
    }
    if (primary) {
      const match = primary.name.match(
        /^(นาย|นางสาว|นาง|ดร\.|นาวาเอก|นาวาโท|นาวาตรี|เรือเอก|พ\.ต\.อ\.|ร\.ต\.อ\.|พ\.จ\.ต\.|ส\.อ\.|ว่าที่ ร\.ต\.|ว่าที่ร้อยตรี)\s*(.*)$/
      );
      const detectedPrefix = primary.prefix || (match ? match[1] : "");
      const detectedName = match
        ? match[2]
        : primary.prefix
        ? primary.name.replace(new RegExp(`^${primary.prefix}\\s*`), "")
        : primary.name;

      setEditPrefix(detectedPrefix);
      setEditName(detectedName.trim());
      setEditGroup(
        resolvedAffiliation.currentAffiliationGroup ||
          primary.affiliationGroup ||
          AFFILIATION_GROUPS[0]
      );
      setEditAffiliationName(
        resolvedAffiliation.currentAffiliation || primary.affiliation || ""
      );
      setEditAffiliationMode("transfer");
      setEditPersonnelId(primary.personnelId || "");
      setEditIdCard(primary.idCard || "");
      setEditStatus(primary.status || "active");
      setIsEditingProfile(true);
    }
  };

  const handleSaveProfile = async () => {
    if (!primary || isSavingProfileRef.current) return;
    if (!editAffiliationName.trim()) {
      alert("กรุณาระบุชื่อสมาคมหรือสังกัดหน่วยงาน");
      return;
    }
    const cleanFull = editPrefix ? `${editPrefix.trim()} ${editName.trim()}`.trim() : editName.trim();
    if (!cleanFull) {
      alert("กรุณาระบุชื่อ-นามสกุล");
      return;
    }

    const nextAff = editAffiliationName.trim();
    const nextGrp = editGroup.trim();
    const affChanged =
      normalizeAffiliationKey(nextAff) !==
        normalizeAffiliationKey(resolvedAffiliation.currentAffiliation) ||
      normalizeAffiliationKey(nextGrp) !==
        normalizeAffiliationKey(resolvedAffiliation.currentAffiliationGroup);

    const targetKey = primary.personnelId || primary.idCard || primary.id;
    const historyKey = getPersonnelHistoryKey(primary);

    isSavingProfileRef.current = true;
    setIsSavingProfile(true);
    try {
      const shouldOverwriteHistoryRows = !affChanged || editAffiliationMode === "correction";

      const count = updatePersonProfile(targetKey, {
        prefix: editPrefix.trim(),
        name: cleanFull,
        ...(shouldOverwriteHistoryRows
          ? { affiliationGroup: nextGrp, affiliation: nextAff }
          : {}),
        idCard: editIdCard.trim() || undefined,
        status: editStatus,
      });

      if (affChanged && historyKey) {
        const res = await recordAffiliationTransferViaApi({
          personnelKey: historyKey,
          fromAffiliation: resolvedAffiliation.currentAffiliation || primary.affiliation,
          fromGroup: resolvedAffiliation.currentAffiliationGroup || primary.affiliationGroup,
          toAffiliation: nextAff,
          toGroup: nextGrp,
          source: "admin_edit",
          mode: editAffiliationMode,
          reason:
            editAffiliationMode === "transfer"
              ? "เจ้าหน้าที่บันทึกการย้ายสังกัดผ่านพาสปอร์ตบุคลากร"
              : "เจ้าหน้าที่แก้ไขข้อมูลสังกัดเดิมที่พิมพ์ผิด",
        });

        if (!res.ok) {
          window.alert(
            `บันทึกข้อมูลบุคลากรสำเร็จ แต่ไม่สามารถบันทึกประวัติการย้ายสังกัดลง Cloud ได้: ${res.error}`
          );
        }
      }

      setIsEditingProfile(false);
      setToastMessage(
        affChanged && editAffiliationMode === "transfer"
          ? `✓ บันทึกการย้ายสังกัดเรียบร้อยแล้ว (ประวัติอบรมปีเก่ายังคงเดิม ไม่ทับยอดสมาคมเดิม)`
          : `✓ บันทึกข้อมูลบุคลากรเรียบร้อยแล้ว (อัปเดตทุกหลักสูตร ${count} รายการ)`
      );
      setTimeout(() => setToastMessage(null), 4000);
    } finally {
      isSavingProfileRef.current = false;
      setIsSavingProfile(false);
    }
  };

  const handleUnlockPin = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await loginAdmin(pinInput.trim());
    if (ok) {
      setShowPinPrompt(false);
      setPinError("");
      handleStartEditProfile();
    } else {
      setPinError("รหัส PIN ไม่ถูกต้อง กรุณาลองใหม่อีกครั้ง");
    }
  };

  // PDPA Protection: Mask phone number for public visitors, reveal full number only to authenticated admins
  const maskedPhone = formatMaskedPhone(primary?.phone, isAdmin);

  if (!passport) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
        <div className="w-full max-w-md rounded-2xl bg-white p-6 text-center shadow-2xl">
          <p className="text-gray-600">ไม่พบข้อมูลประวัติบุคลากร</p>
          <button
            type="button"
            onClick={onClose}
            className="mt-4 rounded-lg bg-[#16265E] px-4 py-2 text-sm text-white"
          >
            ปิดหน้าต่าง
          </button>
        </div>
      </div>
    );
  }

  // Format masked ID card (e.g., 1-1005-XXXXX-56)
  const cleanId = primary.idCard.replace(/\D/g, "");
  const maskedId =
    cleanId.length === 13
      ? `${cleanId.slice(0, 1)}-${cleanId.slice(1, 5)}-XXXXX-${cleanId.slice(10, 12)}-${cleanId.slice(12)}`
      : primary.idCard;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/65 p-3 sm:p-5 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative my-6 w-full max-w-3xl overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-black/5 animate-in fade-in-50 zoom-in-95 duration-200">
        {/* Passport Header Banner */}
        <div className="relative bg-gradient-to-r from-[#0d1b3e] via-[#16265E] to-[#1e3a8a] p-5 sm:p-6 text-white">
          {/* Subtle watermark / decorative */}
          <div className="pointer-events-none absolute -right-6 -top-6 h-36 w-36 rounded-full bg-white/5 blur-2xl" />
          <div className="pointer-events-none absolute right-24 bottom-0 h-20 w-20 rounded-full bg-[#f59e0b]/10 blur-xl" />

          {/* Close Button */}
          <button
            type="button"
            onClick={onClose}
            className="absolute right-4 top-4 flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-white/80 transition-colors hover:bg-white/20 hover:text-white"
            title="ปิดหน้าต่าง (Esc)"
          >
            ✕
          </button>

          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
            {/* Avatar / Photo */}
            <div className="relative flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl border-2 border-white/20 bg-gradient-to-br from-[#2563eb] to-[#1d4ed8] text-2xl font-bold text-white shadow-md">
              {primary.name.replace(/^(นาย|นางสาว|นาง|ดร\.|ร\.ต\.อ\.|พ\.จ\.ต\.|ส\.อ\.)\s*/, "").slice(0, 2)}
              <span
                className={`absolute -bottom-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full border-2 border-[#16265E] text-xs ${
                  isActive ? "bg-[#10b981] text-white" : "bg-[#94a3b8] text-white"
                }`}
                title={isActive ? "สถานะ: มีการปฏิบัติหน้าที่ต่อเนื่อง (Active)" : "สถานะ: ยังไม่มีประวัติปฏิบัติหน้าที่ในรอบปี"}
              >
                {isActive ? "✓" : "–"}
              </span>
            </div>

            {/* Title & Info */}
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-md bg-[#f59e0b] px-2 py-0.5 text-[11px] font-bold text-[#1e1b4b] shadow-xs">
                  พาสปอร์ตบุคลากรกีฬา กกท.
                </span>
                <span
                  className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                    isActive
                      ? "bg-[#10b981]/25 text-[#6ee7b7] border border-[#10b981]/40"
                      : "bg-white/10 text-white/70"
                  }`}
                >
                  {isActive ? "🟢 ปฏิบัติหน้าที่ต่อเนื่อง (Active)" : "⚪ รอรายงานผลงาน (Inactive)"}
                </span>
              </div>

              <h2 className="mt-1.5 text-xl font-bold text-white tracking-tight truncate">
                {primary.name}
              </h2>

              <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-blue-100/85">
                {primary.personnelId && <span>🆔 รหัส {primary.personnelId}</span>}
                {cleanId.length === 13 && <span>🪪 {maskedId}</span>}
                {(resolvedAffiliation.currentAffiliationGroup ||
                  primary.affiliationGroup) && (
                  <span className="rounded-md bg-white/20 px-2 py-0.5 font-bold text-amber-300">
                    🏛️{" "}
                    {resolvedAffiliation.currentAffiliationGroup ||
                      primary.affiliationGroup}
                  </span>
                )}
                <span>
                  📍{" "}
                  {resolvedAffiliation.currentAffiliation || primary.affiliation}
                </span>
                {resolvedAffiliation.hasTransferred && (
                  <button
                    type="button"
                    onClick={() => setActiveTab("affiliations")}
                    className="rounded-md bg-indigo-500/40 hover:bg-indigo-500/60 border border-indigo-200/50 px-2 py-0.5 font-bold text-white transition-colors cursor-pointer"
                    title={`สังกัดเดิม: ${resolvedAffiliation.previousAffiliations.join(", ")}`}
                  >
                    🔀 ย้ายสังกัด ({resolvedAffiliation.distinctAffiliations.length} แห่ง)
                  </button>
                )}
                {primary.phone && (
                  <span
                    title={
                      isAdmin
                        ? "เบอร์โทรศัพท์ (เจ้าหน้าที่ผู้ดูแลระบบ)"
                        : "เบอร์โทรศัพท์ (ซ่อนบางส่วนเพื่อความปลอดภัยตาม PDPA)"
                    }
                  >
                    📞 {maskedPhone}
                  </span>
                )}
                {isAdmin ? (
                  <button
                    type="button"
                    onClick={handleStartEditProfile}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-[#1e1b4b] px-3 py-1 text-xs font-bold border border-amber-300/60 transition-all cursor-pointer shadow-md"
                    title="แก้ไขข้อมูลบุคลากร คำนำหน้า ชื่อ-สกุล สังกัด กลุ่มหน่วยงาน (Admin)"
                  >
                    <span>✏️</span>
                    <span>แก้ไขข้อมูลบุคลากร (Admin)</span>
                  </button>
                ) : cleanId.length === 13 ? (
                  <>
                    <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/20 text-emerald-300 px-2.5 py-1 text-[11px] font-bold border border-emerald-400/30">
                      <span>✓</span>
                      <span>ยืนยันตัวตนแล้ว</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsAffiliationChangeOpen(true)}
                      className="inline-flex items-center gap-1 rounded-lg bg-white/15 hover:bg-white/25 text-white px-2.5 py-1 text-[11px] font-bold border border-white/30 transition-all cursor-pointer"
                      title="แจ้งขอแก้ไขกลุ่มหน่วยงานหรือชื่อสังกัดใหม่ (ส่งเจ้าหน้าที่ตรวจสอบ)"
                    >
                      <span>📝</span>
                      <span>แจ้งขอเปลี่ยนสังกัด</span>
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setIsClaimModalOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-amber-400 to-amber-300 hover:from-amber-300 hover:to-amber-200 text-[#1e1b4b] px-3 py-1 text-xs font-black border border-amber-200 transition-all cursor-pointer shadow-md"
                    title="ท่านคือเจ้าของชื่อนี้? คลิกเพื่อยืนยันตัวตนด้วยเลขบัตร ปชช. 13 หลัก"
                  >
                    <span>🪪</span>
                    <span>ท่านคือเจ้าของประวัตินี้? ยืนยันตัวตน</span>
                  </button>
                )}
              </div>

              {/* Post-Verification Invitation to Submit First Duty Report */}
              {cleanId.length === 13 && allDuties.length === 0 && (
                <div className="mt-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-2xl bg-emerald-400/15 border border-emerald-300/35 p-3 text-xs text-emerald-100 backdrop-blur-xs">
                  <div className="flex items-center gap-2">
                    <span className="text-lg">📋</span>
                    <span className="leading-relaxed">
                      <strong>ยืนยันตัวตนแล้ว</strong> — เชิญร่วมบันทึกผลการปฏิบัติหน้าที่ครั้งแรก เพื่ออัปเดตสถานะพาสปอร์ตเป็น <strong>Active</strong> และร่วมประเมินผลโครงการ กกท.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onAddDuty(primary)}
                    className="shrink-0 rounded-xl bg-emerald-400 px-3.5 py-1.5 text-xs font-black text-[#064e3b] hover:bg-emerald-300 transition-all shadow-md cursor-pointer self-start sm:self-auto"
                  >
                    + รายงานการปฏิบัติหน้าที่เลย
                  </button>
                </div>
              )}

              {/* Trainee Identity Claim Callout for Non-Admins */}
              {!isAdmin && cleanId.length !== 13 && (
                <div className="mt-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-2xl bg-amber-400/15 border border-amber-300/30 p-3 text-xs text-amber-200 backdrop-blur-xs">
                  <div className="flex items-center gap-2">
                    <span className="text-lg">📢</span>
                    <span className="leading-relaxed">
                      ประวัตินี้ยังไม่ได้ผูกกับเลขประจำตัวประชาชน 13 หลัก หากท่านคือ <strong>{primary.name}</strong> สามารถยืนยันตัวตนเพื่อรับสิทธิ์เข้าถึงพาสปอร์ตดิจิทัลและส่งรายงานผลงาน
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsClaimModalOpen(true)}
                    className="shrink-0 rounded-xl bg-amber-400 px-3.5 py-1.5 text-xs font-black text-[#1e1b4b] hover:bg-amber-300 transition-all shadow-md cursor-pointer self-start sm:self-auto"
                  >
                    ยืนยันตัวตน 🪪
                  </button>
                </div>
              )}

              {/* Toast inside Passport */}
              {toastMessage && (
                <div className="mt-2.5 rounded-lg bg-emerald-500/90 text-white px-3 py-1.5 text-xs font-bold shadow-md animate-in fade-in duration-150">
                  {toastMessage}
                </div>
              )}

              {/* Inline Edit Profile Form */}
              {isEditingProfile && (
                <div className="mt-3 rounded-2xl bg-black/40 p-4 border border-white/20 backdrop-blur-md space-y-3.5 animate-in fade-in-50 duration-150">
                  <div className="flex items-center justify-between text-xs font-bold text-amber-300 border-b border-white/10 pb-2">
                    <span className="flex items-center gap-1.5">
                      <span>✏️</span>
                      <span>แก้ไขข้อมูลบุคลากร (Admin)</span>
                    </span>
                    <span className="text-[10.5px] text-blue-200 font-normal">
                      จะอัปเดตทุกหลักสูตรของบุคคลนี้ ({records.length} รายการ)
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                    {/* Prefix */}
                    <div>
                      <label className="text-[11px] text-blue-200 font-semibold block mb-1">
                        คำนำหน้าชื่อ:
                      </label>
                      <input
                        type="text"
                        value={editPrefix}
                        onChange={(e) => setEditPrefix(e.target.value)}
                        placeholder="เช่น นาย, นางสาว, ดร."
                        list="prefix-options"
                        className="w-full rounded-lg bg-white text-gray-900 p-2 text-xs font-semibold focus:outline-hidden"
                      />
                      <datalist id="prefix-options">
                        <option value="นาย" />
                        <option value="นางสาว" />
                        <option value="นาง" />
                        <option value="ดร." />
                        <option value="นาวาเอก" />
                        <option value="นาวาโท" />
                        <option value="นาวาตรี" />
                        <option value="เรือเอก" />
                        <option value="พ.ต.อ." />
                        <option value="ร.ต.อ." />
                        <option value="พ.จ.ต." />
                        <option value="ส.อ." />
                        <option value="ว่าที่ ร.ต." />
                      </datalist>
                    </div>

                    {/* Name */}
                    <div className="sm:col-span-2">
                      <label className="text-[11px] text-blue-200 font-semibold block mb-1">
                        ชื่อ - นามสกุล:
                      </label>
                      <input
                        type="text"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        placeholder="ชื่อและนามสกุล"
                        className="w-full rounded-lg bg-white text-gray-900 p-2 text-xs font-semibold focus:outline-hidden"
                      />
                    </div>

                    {/* Group */}
                    <div>
                      <label className="text-[11px] text-blue-200 font-semibold block mb-1">
                        กลุ่มหน่วยงาน (5 กลุ่มหลัก):
                      </label>
                      <select
                        value={editGroup}
                        onChange={(e) => setEditGroup(e.target.value)}
                        className="w-full rounded-lg bg-white text-gray-900 p-2 text-xs font-semibold focus:outline-hidden"
                      >
                        {AFFILIATION_GROUPS.map((grp) => (
                          <option key={grp} value={grp}>
                            {grp}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Affiliation name */}
                    <div className="sm:col-span-2">
                      <label className="text-[11px] text-blue-200 font-semibold block mb-1">
                        ชื่อสมาคม / สังกัด / หน่วยงาน:
                      </label>
                      <input
                        type="text"
                        value={editAffiliationName}
                        onChange={(e) => setEditAffiliationName(e.target.value)}
                        placeholder="เช่น สมาคมกีฬาว่ายน้ำแห่งประเทศไทย"
                        className="w-full rounded-lg bg-white text-gray-900 p-2 text-xs font-semibold focus:outline-hidden"
                      />
                    </div>

                    {isEditAffiliationChanged && (
                      <div className="sm:col-span-2 rounded-lg border border-indigo-300/40 bg-indigo-950/50 p-2.5 text-[11px] space-y-1.5">
                        <p className="font-bold text-amber-300">
                          เลือกวิธีบันทึกการเปลี่ยนแปลงสังกัด:
                        </p>
                        <label className="flex cursor-pointer items-start gap-2 text-white">
                          <input
                            type="radio"
                            name="passport-edit-aff-mode"
                            checked={editAffiliationMode === "transfer"}
                            onChange={() => setEditAffiliationMode("transfer")}
                            className="mt-0.5 accent-emerald-400"
                          />
                          <span>
                            <strong>🔀 ย้ายสังกัด (แนะนำ)</strong> — อัปเดตสังกัดปัจจุบันและเก็บประวัติการย้าย{" "}
                            <span className="text-blue-200">
                              (ไม่ทับประวัติอบรมปีเก่า ยอดสมาคมเดิมไม่หาย)
                            </span>
                          </span>
                        </label>
                        <label className="flex cursor-pointer items-start gap-2 text-blue-100">
                          <input
                            type="radio"
                            name="passport-edit-aff-mode"
                            checked={editAffiliationMode === "correction"}
                            onChange={() => setEditAffiliationMode("correction")}
                            className="mt-0.5 accent-amber-400"
                          />
                          <span>
                            <strong>✏️ แก้ไขข้อมูลเดิมที่พิมพ์ผิด</strong> — แก้ทับชื่อสังกัดย้อนหลังในทุกหลักสูตรเดิม
                          </span>
                        </label>
                      </div>
                    )}

                    {/* Personnel ID (Locked & Immutable UID) */}
                    <div>
                      <label className="text-[11px] text-blue-200 font-semibold block mb-1 flex items-center justify-between">
                        <span>รหัสประจำตัวบุคลากร (System UID):</span>
                        <span className="text-[10px] text-amber-300 font-bold flex items-center gap-1">
                          <span>🔒</span>
                          <span>ล็อคถาวร</span>
                        </span>
                      </label>
                      <div className="w-full rounded-lg bg-black/40 border border-white/20 p-2 text-xs font-mono font-black text-amber-300 flex items-center justify-between shadow-inner">
                        <span>🆔 {primary.personnelId || editPersonnelId || "–"}</span>
                        <span className="text-[9.5px] bg-amber-400 text-slate-950 px-1.5 py-0.5 rounded font-sans font-bold">
                          ห้ามแก้ไข
                        </span>
                      </div>
                    </div>

                    {/* ID Card */}
                    <div>
                      <label className="text-[11px] text-blue-200 font-semibold block mb-1">
                        เลขบัตรประจำตัวประชาชน:
                      </label>
                      <input
                        type="text"
                        value={editIdCard}
                        onChange={(e) => setEditIdCard(e.target.value)}
                        placeholder="เลข 13 หลัก"
                        className="w-full rounded-lg bg-white text-gray-900 p-2 text-xs font-mono font-semibold focus:outline-hidden"
                      />
                    </div>

                    {/* Status */}
                    <div>
                      <label className="text-[11px] text-blue-200 font-semibold block mb-1">
                        สถานะการทำหน้าที่:
                      </label>
                      <select
                        value={editStatus}
                        onChange={(e) =>
                          setEditStatus(
                            e.target.value as
                              | "active"
                              | "inactive"
                              | "pending_verification"
                          )
                        }
                        className="w-full rounded-lg bg-white text-gray-900 p-2 text-xs font-semibold focus:outline-hidden"
                      >
                        <option value="active">🟢 Active (ทำหน้าที่ต่อเนื่อง)</option>
                        <option value="pending_verification">🟡 รอตรวจสอบ</option>
                        <option value="inactive">⚪ Inactive (ยังไม่มีบันทึก)</option>
                      </select>
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/10">
                    <button
                      type="button"
                      onClick={() => setIsEditingProfile(false)}
                      className="rounded-lg bg-white/10 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-white/20 cursor-pointer"
                    >
                      ยกเลิก
                    </button>
                    <button
                      type="button"
                      disabled={isSavingProfile}
                      onClick={() => void handleSaveProfile()}
                      className="rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-50 shadow-md cursor-pointer flex items-center gap-1.5"
                    >
                      <span>{isSavingProfile ? "⏳" : "✓"}</span>
                      <span>
                        {isSavingProfile ? "กำลังบันทึก..." : "บันทึกข้อมูลบุคลากร"}
                      </span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Quick Summary Strip */}
          <div className="mt-5 grid grid-cols-3 gap-2 rounded-xl bg-black/25 p-2.5 text-center text-xs backdrop-blur-xs">
            <div>
              <p className="text-white/60 text-[11px]">หลักสูตรที่สำเร็จ</p>
              <p className="text-base font-bold text-[#facc15]">{records.length} หลักสูตร</p>
            </div>
            <div className="border-x border-white/10">
              <p className="text-white/60 text-[11px]">ประวัติการปฏิบัติหน้าที่</p>
              <p className="text-base font-bold text-white">{allDuties.length} รายการ</p>
            </div>
            <div>
              <p className="text-white/60 text-[11px]">สถานะการรับรอง</p>
              <p className="text-base font-bold text-[#34d399]">
                {allDuties.filter((d) => d.verified).length} / {allDuties.length} ผ่าน
              </p>
            </div>
          </div>
        </div>

        {/* Tab Selection */}
        <div className="flex border-b border-gray-200 bg-gray-50 px-5 text-sm font-medium">
          <button
            type="button"
            onClick={() => setActiveTab("certs")}
            className={`flex items-center gap-2 border-b-2 py-3 px-4 transition-colors ${
              activeTab === "certs"
                ? "border-[#16265E] font-bold text-[#16265E]"
                : "border-transparent text-gray-500 hover:text-gray-700"
            }`}
          >
            <span>📜</span>
            <span>วุฒิบัตรและหลักสูตรที่สำเร็จ ({records.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("duties")}
            className={`flex items-center gap-2 border-b-2 py-3 px-4 transition-colors whitespace-nowrap ${
              activeTab === "duties"
                ? "border-[#16265E] font-bold text-[#16265E]"
                : "border-transparent text-gray-500 hover:text-gray-700"
            }`}
          >
            <span>🏃</span>
            <span>ประวัติการปฏิบัติหน้าที่ ({allDuties.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("affiliations")}
            className={`flex items-center gap-2 border-b-2 py-3 px-4 transition-colors whitespace-nowrap ${
              activeTab === "affiliations"
                ? "border-[#16265E] font-bold text-[#16265E]"
                : "border-transparent text-gray-500 hover:text-gray-700"
            }`}
          >
            <span>🔀</span>
            <span>ประวัติสังกัด ({affiliationTimeline.length})</span>
          </button>
        </div>

        {/* Tab Contents */}
        <div className="max-h-[50vh] overflow-y-auto p-5 sm:p-6 space-y-4">
          {activeTab === "certs" && (
            <div className="space-y-3">
              {records.map((cert, idx) => (
                <div
                  key={cert.id || idx}
                  className="relative rounded-xl border border-gray-200 bg-white p-4 shadow-xs hover:border-blue-300 transition-colors"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-gray-100 pb-2.5">
                    <div className="flex items-center gap-2">
                      <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#e0e7ff] text-[#4338ca] font-bold text-xs">
                        #{idx + 1}
                      </span>
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="font-bold text-[#16265E] text-sm sm:text-base">
                            {cert.courseTitle}
                          </h4>
                          {cert.courseCategory && (
                            <span className="rounded-md bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-800 border border-blue-200">
                              {cert.courseCategory}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-gray-500">{cert.batch} · ประจำปี พ.ศ. {cert.yearBE}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 self-start sm:self-auto">
                      <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 border border-emerald-200">
                        ✓ ผ่านการอบรม
                      </span>
                      {isAdmin && onDeleteTrainee && (
                        <button
                          type="button"
                          disabled={deletingCertId === cert.id}
                          onClick={async () => {
                            if (deletingCertIdRef.current) return;
                            if (
                              !window.confirm(
                                `ต้องการลบประวัติวุฒิบัตรหลักสูตร "${cert.courseTitle}" (รุ่นปี ${cert.yearBE}) ของ ${primary?.name} ออกจากระบบใช่หรือไม่?\n\n* ข้อมูลจะถูกลบออกจากระบบทันที`
                              )
                            ) {
                              return;
                            }
                            deletingCertIdRef.current = cert.id;
                            setDeletingCertId(cert.id);
                            try {
                              const ok = await onDeleteTrainee(cert.id);
                              if (ok === false) {
                                window.alert(
                                  "ไม่สามารถลบข้อมูลบนฐานข้อมูล Cloud ได้ กรุณาตรวจสอบสิทธิ์ผู้ดูแลระบบหรือลองใหม่อีกครั้ง"
                                );
                                return;
                              }
                              if (records.length <= 1) {
                                onClose();
                                return;
                              }
                              setToastMessage(`ลบหลักสูตร "${cert.courseTitle}" เรียบร้อยแล้ว`);
                            } finally {
                              deletingCertIdRef.current = null;
                              setDeletingCertId(null);
                            }
                          }}
                          className="rounded-lg bg-rose-50 px-2 py-0.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 border border-rose-200 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                          title="ลบวุฒิบัตรหลักสูตรนี้ (Admin)"
                        >
                          {deletingCertId === cert.id ? "⏳ กำลังลบ..." : "🗑️ ลบ"}
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs text-gray-600">
                    <div className="flex items-center gap-1.5">
                      <span className="text-gray-400">วันที่สำเร็จการอบรม:</span>
                      <span className="font-medium text-gray-800">{cert.passedDate || "-"}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-gray-400">กลุ่มหน่วยงาน:</span>
                      <span className="font-medium text-gray-800">{cert.affiliationGroup || "-"}</span>
                    </div>
                    <div className="flex items-center gap-1.5 sm:col-span-2">
                      <span className="text-gray-400">สังกัด ณ ปีที่อบรม:</span>
                      <span className="font-medium text-gray-800">{cert.affiliation}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {activeTab === "affiliations" && (
            <div className="space-y-3">
              <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3.5 text-xs">
                <p className="font-bold text-[#16265E]">
                  สังกัดปัจจุบัน:{" "}
                  <span className="text-indigo-800">
                    {resolvedAffiliation.currentAffiliation || "-"}
                  </span>
                </p>
                {resolvedAffiliation.currentAffiliationGroup && (
                  <p className="mt-0.5 text-[11px] text-gray-600">
                    กลุ่มหน่วยงาน: {resolvedAffiliation.currentAffiliationGroup}
                  </p>
                )}
                <p className="mt-1 text-[10.5px] text-indigo-900/80">
                  ระบบแยก &ldquo;สังกัดปัจจุบัน&rdquo; ออกจาก &ldquo;สังกัด ณ ปีที่อบรม&rdquo; เพื่อคงยอดสถิติของสมาคมกีฬาเดิมในแต่ละปีไว้ครบถ้วน
                </p>
              </div>

              {affiliationTimeline.length === 0 ? (
                <p className="py-6 text-center text-xs text-gray-500">
                  ยังไม่มีข้อมูลประวัติสังกัด
                </p>
              ) : (
                <div className="relative space-y-2.5 pl-4 before:absolute before:left-[7px] before:top-2 before:bottom-2 before:w-0.5 before:bg-gray-200">
                  {affiliationTimeline.map((item) => (
                    <div
                      key={item.id}
                      className={`relative rounded-xl border p-3 text-xs ${
                        item.isCurrent
                          ? "border-indigo-300 bg-indigo-50/35"
                          : item.kind === "transfer_event"
                            ? "border-amber-200 bg-amber-50/30"
                            : "border-gray-200 bg-white"
                      }`}
                    >
                      <span
                        className={`absolute -left-[15px] top-4 h-3 w-3 rounded-full border-2 border-white shadow-xs ${
                          item.isCurrent
                            ? "bg-indigo-600"
                            : item.kind === "transfer_event"
                              ? "bg-amber-500"
                              : "bg-slate-400"
                        }`}
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#16265E]">
                            พ.ศ. {item.yearBE}
                          </span>
                          {item.isCurrent && (
                            <span className="rounded-md bg-indigo-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                              ปัจจุบัน
                            </span>
                          )}
                          {item.kind === "transfer_event" && (
                            <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900 border border-amber-200">
                              🔀 {item.source ? AFFILIATION_SOURCE_LABELS[item.source] : "ย้ายสังกัด"}
                            </span>
                          )}
                        </div>
                        {item.dateIso && (
                          <span className="text-[10px] text-gray-400 font-mono">
                            {new Date(item.dateIso).toLocaleDateString("th-TH")}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 font-bold text-gray-900">{item.label}</p>
                      {item.affiliationGroup && (
                        <p className="mt-0.5 text-[11px] text-gray-600">
                          กลุ่มหน่วยงาน: {item.affiliationGroup}
                        </p>
                      )}
                      {item.subLabel && (
                        <p className="mt-0.5 text-[10.5px] text-gray-500">
                          {item.subLabel}
                        </p>
                      )}
                      {item.reason && (
                        <p className="mt-1 rounded-md bg-white/80 border border-gray-100 px-2 py-1 text-[10.5px] italic text-gray-600">
                          หมายเหตุ: {item.reason}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === "duties" && (
            <div className="space-y-3">
              {allDuties.length === 0 ? (
                <div className="rounded-xl border border-dashed border-gray-300 p-8 text-center">
                  <span className="text-3xl">📋</span>
                  <p className="mt-2 text-sm font-semibold text-gray-700">
                    ยังไม่มีข้อมูลประวัติการปฏิบัติหน้าที่
                  </p>
                  <p className="text-xs text-gray-500 mt-1">
                    สามารถกดปุ่ม &quot;รายงานการปฏิบัติหน้าที่&quot; ด้านล่าง เพื่อเพิ่มรายการทัวร์นาเมนต์หรือกิจกรรมที่ไปทำหน้าที่
                  </p>
                  <button
                    type="button"
                    onClick={() => onAddDuty(primary)}
                    className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#16265E] px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-[#1e3a8a]"
                  >
                    + บันทึกการปฏิบัติหน้าที่รายการแรก
                  </button>
                </div>
              ) : (
                allDuties.map((duty, idx) => (
                  <div
                    key={duty.id || idx}
                    className="rounded-xl border border-gray-200 bg-white p-4 shadow-xs transition-colors hover:border-blue-300"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-blue-100 text-blue-800 text-[11px] font-bold">
                            {idx + 1}
                          </span>
                          <h4 className="font-bold text-gray-900 text-sm">
                            {duty.eventName}
                          </h4>
                        </div>
                        <p className="text-xs font-semibold text-[#16265E] mt-1 pl-7">
                          บทบาท: {duty.role}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 pl-7 sm:pl-0">
                        {duty.verified ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 border border-emerald-200">
                            ✓ กกท. รับรองแล้ว
                          </span>
                        ) : (
                          <div className="flex items-center gap-1.5">
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700 border border-amber-200">
                              ⏳ รอเจ้าหน้าที่ตรวจสอบ
                            </span>
                            {isAdmin && onVerifyDuty && (
                              <button
                                type="button"
                                onClick={() => onVerifyDuty(duty.id)}
                                className="rounded-md bg-emerald-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-emerald-700 transition-colors"
                              >
                                กดอนุมัติ
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="mt-2.5 pl-7 grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs text-gray-600">
                      <div>
                        <span className="text-gray-400">ช่วงเวลา: </span>
                        <span>{duty.startDate} {duty.endDate ? `ถึง ${duty.endDate}` : ""}</span>
                      </div>
                      <div>
                        <span className="text-gray-400">หน่วยงานที่มอบหมาย: </span>
                        <span>{duty.organization}</span>
                      </div>
                      {duty.location && (
                        <div>
                          <span className="text-gray-400">สถานที่: </span>
                          <span>{duty.location}</span>
                        </div>
                      )}
                      {duty.achievement && (
                        <div className="sm:col-span-2 text-emerald-800 font-medium bg-emerald-50/70 p-2.5 rounded-lg border border-emerald-100">
                          🎯 ผลสัมฤทธิ์/ผลงาน: {duty.achievement}
                        </div>
                      )}
                      {duty.knowledgeApplied && (
                        <div className="sm:col-span-2 rounded-xl bg-blue-50/70 p-3 border border-blue-200 text-xs">
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span className="font-bold text-[#16265E] flex items-center gap-1.5">
                              <span>💡</span>
                              <span>การนำความรู้จากการอบรมไปใช้จริง:</span>
                            </span>
                            {duty.impactRating && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-800 bg-amber-100/90 px-2 py-0.5 rounded-full border border-amber-200">
                                ⭐ {duty.impactRating}/5 ประสิทธิผล
                              </span>
                            )}
                          </div>
                          <p className="text-gray-700 italic leading-relaxed">
                            &quot;{duty.knowledgeApplied}&quot;
                          </p>
                          {duty.knowledgeDimensions && duty.knowledgeDimensions.length > 0 && (
                            <div className="mt-2 flex flex-wrap items-center gap-1.5 pt-1 border-t border-blue-100">
                              {duty.knowledgeDimensions.map((dimKey) => {
                                const isCustom = dimKey.startsWith("other:");
                                const customLabel = isCustom ? dimKey.slice(6) : undefined;
                                const dimInfo = KNOWLEDGE_DIMENSIONS.find(
                                  (k) => k.key === (isCustom ? "other" : dimKey)
                                );
                                return (
                                  <span
                                    key={dimKey}
                                    className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-0.5 text-[10px] font-semibold text-blue-900 border border-blue-200 shadow-2xs"
                                  >
                                    <span>{dimInfo?.icon || "🏷️"}</span>
                                    <span>{customLabel || dimInfo?.label.split(" (")[0] || dimKey}</span>
                                  </span>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}

                      {duty.attachmentName && (
                        <div className="sm:col-span-2 pt-0.5">
                          {duty.attachmentUrl ? (
                            <a
                              href={duty.attachmentUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50/80 px-2.5 py-1 text-[11px] font-semibold text-[#1e40af] hover:bg-blue-100 transition-colors shadow-2xs"
                              title="คลิกเพื่อดูไฟล์หลักฐาน / ภาพถ่าย"
                            >
                              <span>📎</span>
                              <span className="truncate max-w-[200px] sm:max-w-xs">หลักฐาน/ภาพถ่าย: {duty.attachmentName}</span>
                              <span>↗</span>
                            </a>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-gray-600 bg-gray-50 px-2.5 py-1 rounded-lg border border-gray-200">
                              📎 เอกสาร/ภาพถ่าย: {duty.attachmentName}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-200 bg-gray-50 px-5 py-3.5 sm:px-6">
          <div className="text-xs text-gray-500">
            กองพัฒนาบุคลากรกีฬา · การกีฬาแห่งประเทศไทย
          </div>
          <div className="flex items-center gap-2">
            {isAdmin && (
              <button
                type="button"
                onClick={handleStartEditProfile}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-bold text-amber-900 shadow-xs hover:bg-amber-100 transition-colors cursor-pointer"
                title="แก้ไขข้อมูลบุคลากร คำนำหน้า ชื่อ-สกุล สังกัด กลุ่มหน่วยงาน (Admin)"
              >
                <span>✏️</span>
                <span>แก้ไขข้อมูลบุคลากร</span>
              </button>
            )}
            {onOpenDigitalPass && (
              <button
                type="button"
                onClick={() => onOpenDigitalPass(primary.idCard)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 px-3.5 py-2 text-xs font-bold text-[#1e1b4b] shadow-xs hover:from-amber-300 hover:to-amber-400 transition-all cursor-pointer"
                title="เปิดบัตรดิจิทัลบุคลากรกีฬาและ QR ตรวจสอบหน้างาน"
              >
                <span>📱</span>
                <span>บัตรดิจิทัล (E-Badge)</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onAddDuty(primary)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#16265E] px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-[#1e3a8a] transition-colors"
            >
              <span>➕</span>
              <span>รายงานการปฏิบัติหน้าที่</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3.5 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-100 transition-colors"
            >
              <span>🖨️</span>
              <span>พิมพ์</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-100 transition-colors"
            >
              ปิด
            </button>
          </div>
        </div>
      </div>

      {/* Admin PIN Unlock Modal */}
      {showPinPrompt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl border border-gray-200 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-purple-100 text-purple-700 flex items-center justify-center text-xl font-bold">
                🔒
              </div>
              <div>
                <h4 className="font-bold text-gray-900 text-sm">ยืนยันสิทธิ์ผู้ดูแลระบบ (Admin)</h4>
                <p className="text-xs text-gray-500">กรอกรหัส PIN เพื่อปลดล็อกสิทธิ์แก้ไขข้อมูลสังกัด</p>
              </div>
            </div>
            <form onSubmit={handleUnlockPin} className="mt-4 space-y-3">
              <div>
                <input
                  type="password"
                  placeholder="กรอกรหัส PIN 6 หลักสำหรับผู้ดูแลระบบ"
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value)}
                  className="w-full rounded-xl border border-gray-300 p-2.5 text-center text-sm font-mono tracking-widest focus:border-[#16265E] focus:outline-hidden"
                  autoFocus
                />
                {pinError && <p className="mt-1 text-xs text-rose-600 font-semibold text-center">{pinError}</p>}
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowPinPrompt(false)}
                  className="rounded-xl border border-gray-300 px-3.5 py-2 text-xs font-medium text-gray-600 hover:bg-gray-50 cursor-pointer"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-[#16265E] px-4 py-2 text-xs font-bold text-white hover:bg-[#111e4a] cursor-pointer"
                >
                  ปลดล็อกและเริ่มแก้ไข
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Claim Profile Modal */}
      {isClaimModalOpen && primary && (
        <ClaimProfileModal
          trainee={{
            id: primary.id,
            personnelId: primary.personnelId,
            name: primary.name,
            affiliation: primary.affiliation,
            affiliationGroup: primary.affiliationGroup,
            courseTitle: primary.courseTitle,
            latestYearBE: primary.yearBE,
            totalCoursesCount: records.length,
          }}
          onClose={() => setIsClaimModalOpen(false)}
          onSuccess={(claimId) => {
            setToastMessage(`✓ ส่งคำขอยืนยันตัวตนเรียบร้อยแล้ว (รหัส: ${claimId})`);
            setTimeout(() => setToastMessage(null), 5000);
          }}
        />
      )}
      {/* Affiliation Change Request Modal (Verified Alumni) */}
      {isAffiliationChangeOpen && primary && (
        <AffiliationChangeModal
          trainee={{
            id: primary.id,
            personnelId: primary.personnelId,
            name: primary.name,
            affiliation:
              resolvedAffiliation.currentAffiliation || primary.affiliation,
            affiliationGroup:
              resolvedAffiliation.currentAffiliationGroup ||
              primary.affiliationGroup,
            courseTitle: primary.courseTitle,
            latestYearBE: primary.yearBE,
            totalCoursesCount: records.length,
            maskedPhone: maskPhoneForPublicDisplay(primary.phone),
            maskedEmail: maskEmailForPublicDisplay(primary.email),
          }}
          onClose={() => setIsAffiliationChangeOpen(false)}
          onSuccess={(claimId) => {
            setToastMessage(
              `✓ ส่งคำขอเปลี่ยนสังกัดเรียบร้อยแล้ว (รหัส: ${claimId})`
            );
            setTimeout(() => setToastMessage(null), 5000);
          }}
        />
      )}
    </div>
  );
}
