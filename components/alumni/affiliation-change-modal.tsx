"use client";

import { useMemo, useRef, useState } from "react";
import {
  AFFILIATION_GROUP_OPTIONS,
  buildAffiliationSuggestions,
  getSubAffiliationFieldMeta,
  isValidAffiliationGroup,
  type AffiliationGroupOption,
} from "@/lib/affiliation-helpers";
import { useNationalAssociationsStore } from "@/lib/associations-store";
import { AssociationAutocompleteInput } from "@/components/register/association-autocomplete-input";
import { compressImageFile, formatByteSize } from "@/lib/image-compression";
import { isValidThaiIdCard, formatThaiIdCard } from "@/lib/validation";
import { submitProfileClaim } from "@/lib/claims-store";

interface TargetTraineeAffiliationInfo {
  id: string;
  personnelId?: string;
  name: string;
  affiliation: string;
  affiliationGroup?: string;
  courseTitle: string;
  latestYearBE?: number;
  totalCoursesCount?: number;
  maskedPhone?: string;
  maskedEmail?: string;
}

interface AffiliationChangeModalProps {
  trainee: TargetTraineeAffiliationInfo;
  onClose: () => void;
  onSuccess?: (claimId: string) => void;
}

const MAX_EVIDENCE_DATA_URL_LENGTH = 1_200_000;
const MAX_PDF_RAW_BYTES = 850 * 1024;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface PendingEvidenceUpload {
  dataUrl: string;
  name: string;
  size: string;
  isPdf: boolean;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("ไม่สามารถอ่านไฟล์ได้"));
    reader.readAsDataURL(file);
  });
}

function shrinkImageFurther(dataUrl: string): Promise<string> {
  return new Promise((resolve) => {
    const img = new window.Image();
    img.onload = () => {
      const maxDim = 1100;
      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(dataUrl);
        return;
      }
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL("image/jpeg", 0.7));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

export function AffiliationChangeModal({
  trainee,
  onClose,
  onSuccess,
}: AffiliationChangeModalProps) {
  const { associations: nationalAssociations } = useNationalAssociationsStore();

  const initialGroup: AffiliationGroupOption = isValidAffiliationGroup(
    trainee.affiliationGroup
  )
    ? trainee.affiliationGroup
    : AFFILIATION_GROUP_OPTIONS[0];

  const [newAffiliationGroup, setNewAffiliationGroup] =
    useState<AffiliationGroupOption>(initialGroup);
  const [newAffiliation, setNewAffiliation] = useState(trainee.affiliation || "");
  const [idCardInput, setIdCardInput] = useState("");
  const [phoneInput, setPhoneInput] = useState("");
  const [emailInput, setEmailInput] = useState("");
  const [note, setNote] = useState("");

  const [evidenceUrl, setEvidenceUrl] = useState<string | null>(null);
  const [evidenceName, setEvidenceName] = useState("");
  const [pendingUpload, setPendingUpload] =
    useState<PendingEvidenceUpload | null>(null);
  const [isCompressing, setIsCompressing] = useState(false);
  const [pdpaConsent, setPdpaConsent] = useState(false);

  const [errorMsg, setErrorMsg] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const isSubmittingRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [submittedClaimId, setSubmittedClaimId] = useState<string | null>(null);

  const suggestions = useMemo(
    () => buildAffiliationSuggestions(newAffiliationGroup, nationalAssociations),
    [newAffiliationGroup, nationalAssociations]
  );

  const fieldMeta = useMemo(
    () => getSubAffiliationFieldMeta(newAffiliationGroup),
    [newAffiliationGroup]
  );

  const cleanId = idCardInput.replace(/\D/g, "");
  const isIdValid = cleanId.length === 13 && isValidThaiIdCard(cleanId);
  const cleanPhone = phoneInput.replace(/\D/g, "");
  const isPhoneValid = cleanPhone.length >= 9 && cleanPhone.length <= 10;
  const isEmailValid = EMAIL_REGEX.test(emailInput.trim());

  const trimmedNewAff = newAffiliation.trim();
  const hasAffiliationChanged =
    newAffiliationGroup !== (trainee.affiliationGroup || "") ||
    trimmedNewAff !== (trainee.affiliation || "").trim();

  const handleGroupChange = (nextGroup: AffiliationGroupOption) => {
    setNewAffiliationGroup(nextGroup);
    setNewAffiliation("");
    if (errorMsg) setErrorMsg("");
  };

  const handleIdChange = (val: string) => {
    const raw = val.replace(/\D/g, "").slice(0, 13);
    setIdCardInput(formatThaiIdCard(raw));
    if (errorMsg) setErrorMsg("");
  };

  const handlePhoneChange = (val: string) => {
    const raw = val.replace(/\D/g, "").slice(0, 10);
    if (raw.length <= 3) {
      setPhoneInput(raw);
    } else if (raw.length <= 6) {
      setPhoneInput(`${raw.slice(0, 3)}-${raw.slice(3)}`);
    } else {
      setPhoneInput(`${raw.slice(0, 3)}-${raw.slice(3, 6)}-${raw.slice(6)}`);
    }
    if (errorMsg) setErrorMsg("");
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    const isPdf = file.type === "application/pdf";
    const isImage = /^image\/(jpeg|jpg|png|webp)$/i.test(file.type);
    if (!isPdf && !isImage) {
      setErrorMsg("รองรับเฉพาะไฟล์รูปภาพ (JPG, PNG, WEBP) หรือไฟล์ PDF เท่านั้น");
      return;
    }

    if (isPdf && file.size > MAX_PDF_RAW_BYTES) {
      setErrorMsg(
        "ไฟล์ PDF มีขนาดเกิน 850 KB แนะนำให้ถ่ายภาพเอกสาร (JPG/PNG) เพื่อให้ระบบบีบอัดอัตโนมัติครับ"
      );
      return;
    }

    if (file.size > 12 * 1024 * 1024) {
      setErrorMsg("ขนาดไฟล์ต้นฉบับต้องไม่เกิน 12 MB");
      return;
    }

    setErrorMsg("");
    setIsCompressing(true);
    try {
      let dataUrl = await readFileAsDataUrl(file);
      let displayName = file.name;
      let sizeLabel = formatByteSize(file.size);

      if (isImage) {
        const compressed = await compressImageFile(
          {
            name: file.name,
            size: sizeLabel,
            dataUrl,
            type: file.type,
          },
          "document"
        );
        if (compressed.dataUrl) {
          dataUrl = compressed.dataUrl;
          displayName = compressed.name || displayName;
          sizeLabel = compressed.size || sizeLabel;
        }
        if (dataUrl.length > MAX_EVIDENCE_DATA_URL_LENGTH) {
          dataUrl = await shrinkImageFurther(dataUrl);
          sizeLabel = formatByteSize(Math.round((dataUrl.length * 3) / 4));
        }
      }

      if (dataUrl.length > MAX_EVIDENCE_DATA_URL_LENGTH) {
        setErrorMsg("ไฟล์ยังใหญ่เกินกำหนด กรุณาครอปภาพหรือลดความละเอียดแล้วลองใหม่");
        return;
      }

      setPendingUpload({
        dataUrl,
        name: displayName,
        size: sizeLabel,
        isPdf,
      });
    } catch {
      setErrorMsg("ไม่สามารถประมวลผลไฟล์ที่เลือกได้ กรุณาลองใหม่อีกครั้ง");
    } finally {
      setIsCompressing(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;

    if (!trimmedNewAff) {
      isSubmittingRef.current = false;
      setErrorMsg("กรุณาระบุชื่อสมาคม / สังกัด / หน่วยงานใหม่");
      return;
    }
    if (!hasAffiliationChanged) {
      isSubmittingRef.current = false;
      setErrorMsg("สังกัดและกลุ่มหน่วยงานใหม่เหมือนกับข้อมูลเดิมในระบบ");
      return;
    }
    if (!isIdValid) {
      isSubmittingRef.current = false;
      setErrorMsg("กรุณากรอกเลขประจำตัวประชาชน 13 หลักที่ถูกต้องตามทะเบียนราษฎร์");
      return;
    }
    if (!isPhoneValid) {
      isSubmittingRef.current = false;
      setErrorMsg("กรุณากรอกหมายเลขโทรศัพท์มือถือ 9-10 หลัก");
      return;
    }
    if (!isEmailValid) {
      isSubmittingRef.current = false;
      setErrorMsg("กรุณากรอกอีเมลที่ถูกต้อง เพื่อรับการแจ้งผลการพิจารณา");
      return;
    }
    if (!pdpaConsent) {
      isSubmittingRef.current = false;
      setErrorMsg("กรุณาให้ความยินยอมตาม พ.ร.บ. คุ้มครองข้อมูลส่วนบุคคล (PDPA)");
      return;
    }

    setIsSubmitting(true);
    setErrorMsg("");

    try {
      const res = await submitProfileClaim({
        requestType: "affiliation_change",
        traineeId: trainee.id,
        traineePersonnelId: trainee.personnelId || "",
        traineeName: trainee.name,
        currentAffiliation: trainee.affiliation,
        currentAffiliationGroup: trainee.affiliationGroup,
        currentCourseTitle: trainee.courseTitle,
        latestYearBE: trainee.latestYearBE,
        totalCoursesCount: trainee.totalCoursesCount,
        claimantName: trainee.name,
        idCard: cleanId,
        phone: phoneInput.trim(),
        email: emailInput.trim(),
        newAffiliation: trimmedNewAff,
        newAffiliationGroup,
        note: note.trim() || undefined,
        ...(evidenceUrl
          ? {
              idCardPhotoUrl: evidenceUrl,
              idCardPhotoName: evidenceName || undefined,
            }
          : {}),
      });

      if (res.success && res.claim) {
        setSubmittedClaimId(res.claim.id);
        if (onSuccess) onSuccess(res.claim.id);
      } else {
        setErrorMsg(
          res.error || "เกิดข้อผิดพลาดในการส่งคำขอเปลี่ยนสังกัด โปรดลองใหม่อีกครั้ง"
        );
      }
    } catch {
      setErrorMsg("เกิดข้อผิดพลาดในการเชื่อมต่อ กรุณาลองใหม่อีกครั้ง");
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="affiliation-change-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs animate-in fade-in overflow-y-auto"
    >
      <div className="relative w-full max-w-xl rounded-3xl bg-white shadow-2xl border border-indigo-900/20 overflow-hidden my-6">
        {/* Top Gradient Banner */}
        <div className="bg-gradient-to-r from-[#0E2554] via-[#1e3a8a] to-[#312e81] px-6 py-5 text-white">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-amber-400 text-xl shadow-md">
                📝
              </span>
              <div>
                <h3
                  id="affiliation-change-title"
                  className="text-lg font-black tracking-tight text-white"
                >
                  แจ้งขอเปลี่ยนสังกัด / กลุ่มหน่วยงาน
                </h3>
                <p className="text-xs text-blue-100">
                  สำหรับบุคลากรกีฬาที่ยืนยันตัวตนแล้ว · ตรวจสอบโดยเจ้าหน้าที่ กกท. ก่อนอัปเดตจริง
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-full p-1.5 text-white/70 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
              aria-label="ปิดหน้าต่าง"
            >
              ✕
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-6 max-h-[82vh] overflow-y-auto">
          {submittedClaimId ? (
            <div className="text-center py-6 space-y-4 animate-in zoom-in-95">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-600 text-3xl shadow-inner">
                ✓
              </div>

              <div className="space-y-1">
                <span className="rounded-full bg-emerald-50 text-emerald-700 px-3 py-1 text-xs font-bold border border-emerald-200">
                  ส่งคำขอเปลี่ยนสังกัดเรียบร้อยแล้ว
                </span>
                <h4 className="text-xl font-black text-gray-900 mt-2">
                  รหัสอ้างอิงคำขอ:{" "}
                  <span className="text-[#16265E] font-mono">
                    {submittedClaimId}
                  </span>
                </h4>
                <p className="text-xs text-gray-600 max-w-md mx-auto">
                  ระบบได้รับคำขอแก้ไขสังกัดของ <strong>{trainee.name}</strong>{" "}
                  เป็น <strong>{newAffiliationGroup}</strong> ·{" "}
                  <strong>{trimmedNewAff}</strong> แล้ว
                </p>
              </div>

              <div className="rounded-2xl bg-blue-50/80 p-4 border border-blue-200 text-left text-xs text-blue-900 space-y-1.5">
                <p className="font-bold text-[#16265E]">ℹ️ ขั้นตอนต่อไป:</p>
                <ul className="list-disc pl-5 space-y-1 text-blue-800">
                  <li>
                    เจ้าหน้าที่กองพัฒนาบุคลากรกีฬา ฝ่ายพัฒนากีฬาเป็นเลิศ กกท. จะตรวจสอบคำขอภายใน 1-2 วันทำการ
                  </li>
                  <li>
                    เมื่ออนุมัติแล้ว ระบบจะอัปเดตสังกัดให้ครบทุกหลักสูตรที่เคยอบรมพร้อมส่งอีเมลยืนยันไปยัง{" "}
                    <strong>{emailInput}</strong>
                  </li>
                  {evidenceUrl && (
                    <li>
                      <strong>ไฟล์เอกสารแนบจะถูกลบออกจากเซิร์ฟเวอร์ทันที</strong>หลังเจ้าหน้าที่พิจารณาเสร็จตามนโยบาย PDPA
                    </li>
                  )}
                </ul>
              </div>

              <div className="pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="w-full rounded-xl bg-[#16265E] px-5 py-3 text-sm font-bold text-white hover:bg-[#1e3a8a] transition-all shadow-md cursor-pointer"
                >
                  เสร็จสิ้น (กลับสู่หน้าพาสปอร์ต)
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Current Profile Summary */}
              <div className="rounded-2xl bg-gradient-to-br from-gray-50 to-indigo-50/40 p-4 border border-indigo-100">
                <span className="text-[10px] font-bold text-[#16265E] uppercase tracking-wider block mb-1">
                  ข้อมูลสังกัดเดิมในทำเนียบ กกท.
                </span>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h4 className="text-base font-extrabold text-gray-900">
                      {trainee.name}
                    </h4>
                    <p className="text-xs text-gray-700 mt-0.5">
                      🏛️ กลุ่มเดิม:{" "}
                      <strong>{trainee.affiliationGroup || "ยังไม่ระบุ"}</strong>
                    </p>
                    <p className="text-xs text-gray-600 mt-0.5">
                      📍 สังกัดเดิม: {trainee.affiliation || "-"}
                    </p>
                    {(trainee.maskedPhone || trainee.maskedEmail) && (
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-gray-600">
                        {trainee.maskedPhone && (
                          <span>
                            📞 เบอร์เดิม: <strong className="font-mono">{trainee.maskedPhone}</strong>
                          </span>
                        )}
                        {trainee.maskedEmail && (
                          <span>
                            ✉️ อีเมลเดิม: <strong className="font-mono">{trainee.maskedEmail}</strong>
                          </span>
                        )}
                        <span className="rounded bg-emerald-100/80 px-1.5 py-0.5 text-[9.5px] font-bold text-emerald-800">
                          ซ่อนบางส่วนตาม PDPA
                        </span>
                      </div>
                    )}
                    <p className="text-[11px] text-gray-500 mt-1">
                      🎓 ประวัติการอบรมทั้งหมด {trainee.totalCoursesCount || 1} หลักสูตร
                    </p>
                  </div>
                  {trainee.personnelId && (
                    <span className="rounded-lg bg-gray-200/80 px-2 py-1 text-[11px] font-mono font-semibold text-gray-700 shrink-0">
                      {trainee.personnelId}
                    </span>
                  )}
                </div>
              </div>

              {/* New Affiliation Group */}
              <div>
                <label className="text-xs font-bold text-gray-700 block mb-1">
                  กลุ่มหน่วยงานใหม่ (5 กลุ่มหลัก){" "}
                  <span className="text-red-500">*</span>
                </label>
                <select
                  value={newAffiliationGroup}
                  onChange={(e) =>
                    handleGroupChange(e.target.value as AffiliationGroupOption)
                  }
                  className="w-full rounded-xl border border-gray-300 bg-white px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-gray-900 focus:border-[#16265E] focus:outline-hidden"
                >
                  {AFFILIATION_GROUP_OPTIONS.map((grp) => (
                    <option key={grp} value={grp}>
                      {grp}
                    </option>
                  ))}
                </select>
              </div>

              {/* New Affiliation Name (Autocomplete for 93 National / 77 Provincial) */}
              <div>
                {suggestions ? (
                  <AssociationAutocompleteInput
                    id="aff-change-sub-input"
                    label={fieldMeta.label}
                    required
                    placeholder={fieldMeta.placeholder}
                    value={newAffiliation}
                    onChange={(val) => {
                      setNewAffiliation(val);
                      if (errorMsg) setErrorMsg("");
                    }}
                    suggestions={suggestions}
                    listTitle={
                      newAffiliationGroup === "สมาคมกีฬาแห่งประเทศไทย"
                        ? `รายชื่อสมาคมกีฬาแห่งประเทศไทย (${suggestions.length} สมาคม)`
                        : `รายชื่อสมาคมกีฬาแห่งจังหวัด (${suggestions.length} จังหวัด)`
                    }
                  />
                ) : (
                  <>
                    <label
                      htmlFor="aff-change-sub-input"
                      className="text-xs font-bold text-gray-700 block mb-1"
                    >
                      ชื่อสมาคม / สังกัด / หน่วยงานใหม่{" "}
                      <span className="text-red-500">*</span>
                    </label>
                    <input
                      id="aff-change-sub-input"
                      type="text"
                      required
                      value={newAffiliation}
                      onChange={(e) => {
                        setNewAffiliation(e.target.value);
                        if (errorMsg) setErrorMsg("");
                      }}
                      placeholder={fieldMeta.placeholder}
                      className="w-full rounded-xl border border-gray-300 px-3.5 py-2.5 text-xs sm:text-sm text-gray-800 focus:border-[#16265E] focus:outline-hidden"
                    />
                  </>
                )}
                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-gray-500">
                  <span>
                    สังกัดเดิมในระบบ: <strong className="text-gray-700">{trainee.affiliation || "-"}</strong>
                  </span>
                  {hasAffiliationChanged && (
                    <button
                      type="button"
                      onClick={() => {
                        setNewAffiliationGroup(initialGroup);
                        setNewAffiliation(trainee.affiliation || "");
                        if (errorMsg) setErrorMsg("");
                      }}
                      className="font-bold text-[#16265E] hover:underline cursor-pointer"
                    >
                      ↺ คืนค่าสังกัดเดิม
                    </button>
                  )}
                </div>
                <p className="mt-0.5 text-[10.5px] text-gray-400">
                  {fieldMeta.helper}
                </p>
              </div>

              {/* Ownership Verification: 13-digit ID Card & Phone */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="text-xs font-bold text-gray-700 block mb-1">
                    ยืนยันเลขบัตรประชาชน 13 หลัก{" "}
                    <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={idCardInput}
                    onChange={(e) => handleIdChange(e.target.value)}
                    placeholder="X-XXXX-XXXXX-XX-X"
                    maxLength={17}
                    className={`w-full rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm font-mono font-bold tracking-wider focus:outline-hidden transition-all ${
                      idCardInput.length === 0
                        ? "border-gray-300 focus:border-[#16265E]"
                        : isIdValid
                          ? "border-emerald-500 bg-emerald-50/40 text-emerald-900 focus:border-emerald-600"
                          : "border-red-400 bg-red-50/30 text-red-900 focus:border-red-500"
                    }`}
                  />
                  <span className="text-[10px] text-gray-500 block mt-1">
                    {idCardInput.length > 0 && !isIdValid ? (
                      <span className="text-red-600 font-semibold">
                        ⚠️ เลข 13 หลักไม่ถูกต้องตามทะเบียนราษฎร์
                      </span>
                    ) : (
                      "ระบบจะตรวจสอบให้ตรงกับเจ้าของประวัติที่ยืนยันไว้"
                    )}
                  </span>
                </div>

                <div>
                  <label className="text-xs font-bold text-gray-700 block mb-1">
                    เบอร์โทรศัพท์มือถือ <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="tel"
                    required
                    value={phoneInput}
                    onChange={(e) => handlePhoneChange(e.target.value)}
                    placeholder="08X-XXX-XXXX"
                    maxLength={12}
                    className={`w-full rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm font-mono font-semibold focus:outline-hidden transition-all ${
                      phoneInput.length === 0
                        ? "border-gray-300 focus:border-[#16265E]"
                        : isPhoneValid
                          ? "border-emerald-500 bg-emerald-50/40 text-emerald-900 focus:border-emerald-600"
                          : "border-gray-300 focus:border-[#16265E]"
                    }`}
                  />
                  <span className="text-[10px] text-gray-400 block mt-1">
                    ใช้ประกอบการตรวจสอบและติดต่อกลับจากเจ้าหน้าที่
                  </span>
                </div>
              </div>

              {/* Email */}
              <div>
                <label className="text-xs font-bold text-gray-700 block mb-1">
                  อีเมล (Email) <span className="text-red-500">*</span>
                </label>
                <input
                  type="email"
                  required
                  value={emailInput}
                  onChange={(e) => {
                    setEmailInput(e.target.value);
                    if (errorMsg) setErrorMsg("");
                  }}
                  placeholder="name@example.com"
                  className={`w-full rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm text-gray-800 focus:outline-hidden ${
                    emailInput.length === 0
                      ? "border-gray-300 focus:border-[#16265E]"
                      : isEmailValid
                        ? "border-emerald-500 bg-emerald-50/40 focus:border-emerald-600"
                        : "border-red-400 bg-red-50/30 focus:border-red-500"
                  }`}
                />
                <span className="text-[10px] text-gray-400 block mt-1">
                  สำหรับรับอีเมลแจ้งผลการพิจารณาอนุมัติเปลี่ยนสังกัด
                </span>
              </div>

              {/* Optional Evidence Upload */}
              <div className="rounded-2xl border border-dashed border-gray-300 p-3.5 bg-gray-50/60">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <label className="text-xs font-bold text-gray-800 block">
                      📎 แนบเอกสารประกอบการเปลี่ยนสังกัด{" "}
                      <span className="text-gray-400 font-normal">(ไม่บังคับ)</span>
                    </label>
                    <p className="text-[11px] text-gray-500 mt-0.5">
                      เช่น หนังสือรับรองสังกัดใหม่ / บัตรเจ้าหน้าที่สมาคม ·{" "}
                      <span className="text-emerald-700 font-semibold">
                        ลบอัตโนมัติหลังพิจารณาเสร็จตาม PDPA
                      </span>
                    </p>
                  </div>
                  <label className="shrink-0 cursor-pointer rounded-lg bg-white px-3 py-1.5 text-xs font-bold text-[#16265E] border border-gray-300 hover:bg-gray-50 transition-colors shadow-2xs">
                    {isCompressing
                      ? "กำลังบีบอัด..."
                      : evidenceUrl
                        ? "เปลี่ยนไฟล์"
                        : "เลือกไฟล์"}
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp,application/pdf"
                      disabled={isCompressing}
                      onChange={handleFileUpload}
                      className="hidden"
                    />
                  </label>
                </div>

                {evidenceUrl && (
                  <div className="mt-3 flex items-center gap-3 bg-white p-2 rounded-xl border border-emerald-200">
                    {evidenceUrl.startsWith("data:application/pdf") ? (
                      <div className="flex h-12 w-16 items-center justify-center rounded-lg border border-red-200 bg-red-50 text-xs font-bold text-red-700">
                        PDF
                      </div>
                    ) : (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={evidenceUrl}
                        alt="Evidence Preview"
                        className="h-12 w-16 object-cover rounded-lg border border-gray-200"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-emerald-700 truncate">
                        ✓ แนบเอกสารแล้ว {evidenceName ? `(${evidenceName})` : ""}
                      </p>
                      <p className="text-[10px] text-gray-500">
                        🛡️ เข้ารหัสปลอดภัยและจะถูกลบถาวรหลังเจ้าหน้าที่พิจารณาเสร็จ
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setEvidenceUrl(null);
                        setEvidenceName("");
                      }}
                      className="text-xs text-red-500 hover:text-red-700 font-bold p-1 cursor-pointer"
                    >
                      ลบไฟล์
                    </button>
                  </div>
                )}
              </div>

              {/* Reason / Note */}
              <div>
                <label className="text-xs font-bold text-gray-700 block mb-1">
                  เหตุผล / หมายเหตุเพิ่มเติม{" "}
                  <span className="text-gray-400 font-normal">(ถ้ามี)</span>
                </label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="เช่น ย้ายสมาคมกีฬา / เปลี่ยนหน่วยงานต้นสังกัด / แก้ไขคำสะกด"
                  className="w-full rounded-xl border border-gray-300 px-3.5 py-2 text-xs text-gray-800 focus:border-[#16265E] focus:outline-hidden"
                />
              </div>

              {/* PDPA Consent */}
              <label className="flex items-start gap-2.5 rounded-xl bg-amber-50/70 p-3 border border-amber-200 text-xs text-amber-900 cursor-pointer">
                <input
                  type="checkbox"
                  required
                  checked={pdpaConsent}
                  onChange={(e) => setPdpaConsent(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-amber-400 text-[#16265E] focus:ring-[#16265E]"
                />
                <span className="leading-relaxed">
                  <strong>การคุ้มครองข้อมูลส่วนบุคคล (PDPA):</strong> ข้าพเจ้าขอยืนยันว่าข้อมูลสังกัดใหม่เป็นความจริง และยินยอมให้กองพัฒนาบุคลากรกีฬา ฝ่ายพัฒนากีฬาเป็นเลิศ การกีฬาแห่งประเทศไทย ตรวจสอบและปรับปรุงข้อมูลในทำเนียบบุคลากรกีฬา
                </span>
              </label>

              {errorMsg && (
                <div className="rounded-xl bg-red-50 p-3 border border-red-200 text-xs font-bold text-red-700 flex items-center gap-2">
                  <span>⚠️</span>
                  <span>{errorMsg}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-3 pt-2 border-t border-gray-100">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl px-4 py-2.5 text-xs font-bold text-gray-600 hover:bg-gray-100 transition-colors cursor-pointer"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  disabled={
                    !trimmedNewAff ||
                    !hasAffiliationChanged ||
                    !isIdValid ||
                    !isPhoneValid ||
                    !isEmailValid ||
                    !pdpaConsent ||
                    isSubmitting ||
                    isCompressing
                  }
                  className="rounded-xl bg-[#16265E] px-6 py-2.5 text-xs sm:text-sm font-bold text-white hover:bg-[#1e3a8a] disabled:opacity-50 disabled:cursor-not-allowed transition-all shadow-md cursor-pointer flex items-center gap-2"
                >
                  {isSubmitting ? (
                    <>
                      <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white border-t-transparent" />
                      <span>กำลังส่งคำขอ...</span>
                    </>
                  ) : (
                    <>
                      <span>🚀</span>
                      <span>ส่งคำขอเปลี่ยนสังกัด</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>

      {/* PDPA Confirmation Popup when uploading optional evidence */}
      {pendingUpload && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="แจ้งเตือนนโยบายคุ้มครองข้อมูลส่วนบุคคล (PDPA)"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs animate-in fade-in"
        >
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-emerald-200 overflow-hidden">
            <div className="bg-emerald-700 px-5 py-3.5 text-white flex items-center gap-2.5">
              <span className="text-xl">🛡️</span>
              <div>
                <h4 className="text-sm font-extrabold">
                  นโยบายความปลอดภัยข้อมูลส่วนบุคคล (PDPA)
                </h4>
                <p className="text-[11px] text-emerald-100">
                  การจัดการเอกสารประกอบการเปลี่ยนสังกัด
                </p>
              </div>
            </div>

            <div className="p-5 space-y-3.5 text-xs text-gray-700">
              <div className="flex items-center gap-3 rounded-xl border border-gray-200 bg-gray-50 p-2.5">
                {pendingUpload.isPdf ? (
                  <div className="flex h-12 w-16 shrink-0 items-center justify-center rounded-lg border border-red-200 bg-red-50 text-xs font-bold text-red-700">
                    PDF
                  </div>
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={pendingUpload.dataUrl}
                    alt="ตัวอย่างเอกสารประกอบ"
                    className="h-12 w-16 shrink-0 rounded-lg object-cover border border-gray-300"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <p className="font-bold text-gray-900 truncate">
                    {pendingUpload.name}
                  </p>
                  <p className="text-[11px] text-gray-500">
                    ขนาดพร้อมส่ง: {pendingUpload.size}
                  </p>
                </div>
              </div>

              <p className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-[11.5px] text-emerald-950 leading-relaxed">
                <strong>ระบบจะลบเอกสารนี้ออกจากเซิร์ฟเวอร์โดยอัตโนมัติทันทีที่เจ้าหน้าที่พิจารณาเสร็จสิ้น</strong>{" "}
                เพื่อป้องกันข้อมูลส่วนบุคคลรั่วไหล และจะส่งอีเมลยืนยันแจ้งผลการพิจารณาให้ท่านทราบ
              </p>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setPendingUpload(null);
                    fileInputRef.current?.click();
                  }}
                  className="rounded-xl border border-gray-300 bg-white px-3.5 py-2 text-xs font-bold text-gray-700 hover:bg-gray-50 cursor-pointer"
                >
                  🔄 เปลี่ยนไฟล์ใหม่
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEvidenceUrl(pendingUpload.dataUrl);
                    setEvidenceName(pendingUpload.name);
                    setPendingUpload(null);
                  }}
                  className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 shadow-sm cursor-pointer"
                >
                  ✓ รับทราบและใช้เอกสารนี้
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
