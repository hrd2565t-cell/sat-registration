"use client";

import { useRef, useState } from "react";
import { compressImageFile, formatByteSize } from "@/lib/image-compression";
import { isValidThaiIdCard, formatThaiIdCard } from "@/lib/validation";
import { submitProfileClaim } from "@/lib/claims-store";

interface TargetTraineeClaimInfo {
  id: string;
  personnelId?: string;
  name: string;
  affiliation: string;
  affiliationGroup?: string;
  courseTitle: string;
  latestYearBE?: number;
  totalCoursesCount?: number;
}

interface ClaimProfileModalProps {
  trainee: TargetTraineeClaimInfo;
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

export function ClaimProfileModal({
  trainee,
  onClose,
  onSuccess,
}: ClaimProfileModalProps) {
  const [idCardInput, setIdCardInput] = useState("");
  const [phoneInput, setPhoneInput] = useState("");
  const [emailInput, setEmailInput] = useState("");
  const [newAffiliation, setNewAffiliation] = useState(trainee.affiliation || "");
  const [note, setNote] = useState("");
  const [idPhotoUrl, setIdPhotoUrl] = useState<string | null>(null);
  const [idPhotoName, setIdPhotoName] = useState<string>("");
  const [pendingUpload, setPendingUpload] =
    useState<PendingEvidenceUpload | null>(null);
  const [isCompressing, setIsCompressing] = useState(false);
  const [pdpaConsent, setPdpaConsent] = useState(false);

  const [errorMsg, setErrorMsg] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const isSubmittingRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [submittedClaimId, setSubmittedClaimId] = useState<string | null>(null);

  const cleanId = idCardInput.replace(/\D/g, "");
  const isIdValid = cleanId.length === 13 && isValidThaiIdCard(cleanId);
  const cleanPhone = phoneInput.replace(/\D/g, "");
  const isPhoneValid = cleanPhone.length >= 9 && cleanPhone.length <= 10;
  const isEmailValid = EMAIL_REGEX.test(emailInput.trim());

  // Format ID card on typing
  const handleIdChange = (val: string) => {
    const raw = val.replace(/\D/g, "").slice(0, 13);
    setIdCardInput(formatThaiIdCard(raw));
    if (errorMsg) setErrorMsg("");
  };

  // Format Phone on typing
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

  // Handle Evidence Upload (auto-compress images, verify PDF size, open PDPA confirmation popup)
  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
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
        "ไฟล์ PDF มีขนาดเกิน 850 KB แนะนำให้ถ่ายภาพบัตรฯ (JPG/PNG) แทนเพื่อให้ระบบบีบอัดอัตโนมัติครับ"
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

  // Submit Handler
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;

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
      setErrorMsg("กรุณากรอกอีเมลที่ถูกต้อง เพื่อรับการแจ้งผลอนุมัติและยืนยันการลบเอกสาร PDPA");
      return;
    }
    if (!idPhotoUrl) {
      isSubmittingRef.current = false;
      setErrorMsg("กรุณาแนบรูปถ่ายบัตรประจำตัวประชาชนหรือเอกสารยืนยันตัวตนก่อนส่งคำขอ");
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
        traineeId: trainee.id,
        traineePersonnelId: trainee.personnelId || "",
        traineeName: trainee.name,
        currentAffiliation: trainee.affiliation,
        currentCourseTitle: trainee.courseTitle,
        latestYearBE: trainee.latestYearBE,
        totalCoursesCount: trainee.totalCoursesCount,
        claimantName: trainee.name,
        idCard: cleanId,
        phone: phoneInput.trim(),
        email: emailInput.trim(),
        newAffiliation: newAffiliation.trim() !== trainee.affiliation ? newAffiliation.trim() : undefined,
        note: note.trim() || undefined,
        idCardPhotoUrl: idPhotoUrl,
        idCardPhotoName: idPhotoName || undefined,
      });

      if (res.success && res.claim) {
        setSubmittedClaimId(res.claim.id);
        if (onSuccess) onSuccess(res.claim.id);
      } else {
        setErrorMsg(res.error || "เกิดข้อผิดพลาดในการส่งคำขอ โปรดลองใหม่อีกครั้ง");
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
      aria-labelledby="claim-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs animate-in fade-in overflow-y-auto"
    >
      <div className="relative w-full max-w-xl rounded-3xl bg-white shadow-2xl border border-blue-900/20 overflow-hidden my-6">
        {/* Top Gradient Banner */}
        <div className="bg-gradient-to-r from-[#0E2554] via-[#16265E] to-[#1e3a8a] px-6 py-5 text-white">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-amber-400 text-xl shadow-md">
                🪪
              </span>
              <div>
                <h3 id="claim-modal-title" className="text-lg font-black tracking-tight text-white">
                  ยืนยันตัวตนเจ้าของประวัติ
                </h3>
                <p className="text-xs text-blue-200">
                  ระบบผูกเลขประจำตัวประชาชน 13 หลักเพื่อรับสิทธิ์เข้าถึงพาสปอร์ตดิจิทัล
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

        {/* Content Body */}
        <div className="p-6">
          {submittedClaimId ? (
            /* SUCCESS STATE */
            <div className="text-center py-6 space-y-4 animate-in zoom-in-95">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-600 text-3xl shadow-inner">
                ✓
              </div>

              <div className="space-y-1">
                <span className="rounded-full bg-emerald-50 text-emerald-700 px-3 py-1 text-xs font-bold border border-emerald-200">
                  ส่งคำขอยืนยันตัวตนเรียบร้อยแล้ว
                </span>
                <h4 className="text-xl font-black text-gray-900 mt-2">
                  รหัสอ้างอิงคำขอ: <span className="text-[#16265E] font-mono">{submittedClaimId}</span>
                </h4>
                <p className="text-xs text-gray-500 max-w-md mx-auto">
                  ระบบได้บันทึกคำขอยืนยันตัวตนของ <strong>{trainee.name}</strong> เข้าสู่คิวตรวจสอบของเจ้าหน้าที่กองพัฒนาบุคลากรกีฬา ฝ่ายพัฒนากีฬาเป็นเลิศ กกท. เรียบร้อยแล้ว
                </p>
              </div>

              <div className="rounded-2xl bg-blue-50/80 p-4 border border-blue-200 text-left text-xs text-blue-900 space-y-2">
                <div className="flex items-start gap-2">
                  <span className="font-bold text-[#16265E]">ℹ️ ขั้นตอนต่อไป:</span>
                </div>
                <ul className="list-disc pl-5 space-y-1 text-blue-800">
                  <li>เจ้าหน้าที่ กกท. จะทำการตรวจสอบความถูกต้องของชื่อและเอกสารภายใน 1-2 วันทำการ</li>
                  <li><strong>เมื่อพิจารณาเสร็จสิ้น ระบบจะลบภาพถ่ายบัตรฯ / เอกสารยืนยันตัวตนออกจากเซิร์ฟเวอร์ทันทีตามนโยบาย PDPA</strong> และส่งอีเมลยืนยันการลบไปยัง <strong>{emailInput}</strong> (หากไม่พบโปรดตรวจในกล่องจดหมายขยะ)</li>
                  <li>เมื่อได้รับอนุมัติแล้ว ขอเชิญเข้าสู่พอร์ทัลบุคลากรด้วยเลข 13 หลัก เพื่อ<strong>รายงานผลการปฏิบัติหน้าที่</strong>และอัปเดตสถานะพาสปอร์ตเป็น Active</li>
                </ul>
              </div>

              <div className="pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="w-full rounded-xl bg-[#16265E] px-5 py-3 text-sm font-bold text-white hover:bg-[#1e3a8a] transition-all shadow-md cursor-pointer"
                >
                  เสร็จสิ้น (กลับสู่หน้าเดิม)
                </button>
              </div>
            </div>
          ) : (
            /* SUBMISSION FORM */
            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Existing Profile Summary Box */}
              <div className="rounded-2xl bg-gradient-to-br from-gray-50 to-blue-50/40 p-4 border border-blue-100 shadow-2xs">
                <span className="text-[10px] font-bold text-[#16265E] uppercase tracking-wider block mb-1">
                  ประวัติที่ตรงกับชื่อในทำเนียบ กกท.
                </span>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h4 className="text-base font-extrabold text-gray-900">{trainee.name}</h4>
                    <p className="text-xs text-gray-600 mt-0.5">
                      📍 {trainee.affiliation} {trainee.affiliationGroup ? `(${trainee.affiliationGroup})` : ""}
                    </p>
                    <p className="text-[11px] text-gray-500 mt-0.5">
                      🎓 หลักสูตร {trainee.courseTitle} · ผ่านการอบรม {trainee.totalCoursesCount || 1} หลักสูตร
                      {trainee.latestYearBE ? ` (ปี พ.ศ. ${trainee.latestYearBE})` : ""}
                    </p>
                  </div>
                  {trainee.personnelId && (
                    <span className="rounded-lg bg-gray-200/80 px-2 py-1 text-[11px] font-mono font-semibold text-gray-700 shrink-0">
                      รหัสเดิม: {trainee.personnelId}
                    </span>
                  )}
                </div>
              </div>

              {/* ID Card & Phone Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {/* 13-digit ID Card */}
                <div>
                  <label className="text-xs font-bold text-gray-700 block mb-1">
                    เลขประจำตัวประชาชน (13 หลัก) <span className="text-red-500">*</span>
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
                  <div className="mt-1 flex items-center justify-between text-[10.5px]">
                    {idCardInput.length > 0 && (
                      <span
                        className={`font-semibold ${
                          isIdValid ? "text-emerald-700" : "text-red-600"
                        }`}
                      >
                        {isIdValid ? "✓ ตรวจสอบเลข 13 หลักถูกต้อง" : "⚠️ เลข 13 หลักไม่ถูกต้องตามหลักทะเบียนราษฎร์"}
                      </span>
                    )}
                  </div>
                </div>

                {/* Mobile Phone */}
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
                    ใช้สำหรับยืนยันตัวตนและติดต่อรับรหัสความปลอดภัย
                  </span>
                </div>
              </div>

              {/* Email & Affiliation */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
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
                    ใช้รับอีเมลแจ้งผล ยืนยันการลบเอกสาร PDPA และเชิญรายงานผลงาน
                  </span>
                </div>

                <div>
                  <label className="text-xs font-bold text-gray-700 block mb-1">
                    สมาคมกีฬา / สังกัดปัจจุบัน
                  </label>
                  <input
                    type="text"
                    value={newAffiliation}
                    onChange={(e) => setNewAffiliation(e.target.value)}
                    placeholder="เช่น สมาคมกีฬาฟุตบอลแห่งประเทศไทยฯ"
                    className="w-full rounded-xl border border-gray-300 px-3.5 py-2.5 text-xs sm:text-sm text-gray-800 focus:border-[#16265E] focus:outline-hidden"
                  />
                </div>
              </div>

              {/* ID Card Evidence Upload (Required + Auto-Purge Promise) */}
              <div className="rounded-2xl border border-dashed border-gray-300 p-3.5 bg-gray-50/60">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <label className="text-xs font-bold text-gray-800 block">
                      📷 แนบภาพถ่ายบัตรประชาชน หรือเอกสารยืนยันตัวตน <span className="text-red-500">*</span>
                    </label>
                    <p className="text-[11px] text-gray-500 mt-0.5">
                      สามารถขีดคร่อมข้อความ <em>&quot;ใช้สำหรับยืนยันตัวตนบุคลากรกีฬา กกท. เท่านั้น&quot;</em> ได้ · <span className="text-emerald-700 font-semibold">ระบบจะลบเอกสารอัตโนมัติทันทีหลังเจ้าหน้าที่พิจารณาเสร็จตาม PDPA</span>
                    </p>
                  </div>
                  <label className="shrink-0 cursor-pointer rounded-lg bg-white px-3 py-1.5 text-xs font-bold text-[#16265E] border border-gray-300 hover:bg-gray-50 transition-colors shadow-2xs">
                    {isCompressing ? "กำลังบีบอัด..." : idPhotoUrl ? "เปลี่ยนไฟล์" : "เลือกไฟล์"}
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp,application/pdf"
                      disabled={isCompressing}
                      onChange={handlePhotoUpload}
                      className="hidden"
                    />
                  </label>
                </div>

                {idPhotoUrl && (
                  <div className="mt-3 flex items-center gap-3 bg-white p-2 rounded-xl border border-emerald-200">
                    {idPhotoUrl.startsWith("data:application/pdf") ? (
                      <div className="flex h-12 w-16 items-center justify-center rounded-lg border border-red-200 bg-red-50 text-xs font-bold text-red-700">
                        PDF
                      </div>
                    ) : (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={idPhotoUrl}
                        alt="ID Preview"
                        className="h-12 w-16 object-cover rounded-lg border border-gray-200"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-emerald-700 truncate">
                        ✓ แนบหลักฐานเรียบร้อยแล้ว {idPhotoName ? `(${idPhotoName})` : ""}
                      </p>
                      <p className="text-[10px] text-gray-500">
                        🛡️ เข้ารหัสปลอดภัยและจะถูกลบถาวรทันทีเมื่อเจ้าหน้าที่อนุมัติ/พิจารณาเสร็จ
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setIdPhotoUrl(null);
                        setIdPhotoName("");
                      }}
                      className="text-xs text-red-500 hover:text-red-700 font-bold p-1 cursor-pointer"
                    >
                      ลบไฟล์
                    </button>
                  </div>
                )}
              </div>

              {/* Optional Note */}
              <div>
                <label className="text-xs font-bold text-gray-700 block mb-1">
                  คำชี้แจง / เหตุผลเพิ่มเติม <span className="text-gray-400 font-normal">(ถ้ามี)</span>
                </label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="เช่น ย้ายสังกัดใหม่, ขออัปเดตเบอร์ติดต่อใหม่ ฯลฯ"
                  className="w-full rounded-xl border border-gray-300 px-3.5 py-2 text-xs text-gray-800 focus:border-[#16265E] focus:outline-hidden"
                />
              </div>

              {/* PDPA Consent Checkbox */}
              <label className="flex items-start gap-2.5 rounded-xl bg-amber-50/70 p-3 border border-amber-200 text-xs text-amber-900 cursor-pointer">
                <input
                  type="checkbox"
                  required
                  checked={pdpaConsent}
                  onChange={(e) => setPdpaConsent(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-amber-400 text-[#16265E] focus:ring-[#16265E]"
                />
                <span className="leading-relaxed">
                  <strong>การคุ้มครองข้อมูลส่วนบุคคล (PDPA):</strong> ข้าพเจ้าขอยืนยันว่าเป็นเจ้าของประวัติดังกล่าวจริง และยินยอมให้การกีฬาแห่งประเทศไทย (กกท.) เก็บรวบรวมและประมวลผลข้อมูลส่วนบุคคลเพื่อการตรวจสอบคุณวุฒิ การจัดทำพาสปอร์ตบุคลากรกีฬาดิจิทัล และการบริการภาครัฐตามกฎหมาย
                </span>
              </label>

              {/* Error message */}
              {errorMsg && (
                <div className="rounded-xl bg-red-50 p-3 border border-red-200 text-xs font-bold text-red-700 flex items-center gap-2">
                  <span>⚠️</span>
                  <span>{errorMsg}</span>
                </div>
              )}

              {/* Submit / Cancel Buttons */}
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
                    !isIdValid ||
                    !isPhoneValid ||
                    !isEmailValid ||
                    !idPhotoUrl ||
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
                      <span>ส่งคำขอยืนยันตัวตน</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>

      {/* PDPA Security Notice Popup when uploading evidence */}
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
                  การจัดการเอกสารยืนยันตัวตนของ กกท.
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
                    alt="ตัวอย่างเอกสารยืนยันตัวตน"
                    className="h-12 w-16 shrink-0 rounded-lg object-cover border border-gray-300"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <p className="font-bold text-gray-900 truncate">{pendingUpload.name}</p>
                  <p className="text-[11px] text-gray-500">ขนาดพร้อมส่ง: {pendingUpload.size}</p>
                </div>
              </div>

              <ul className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-[11.5px] text-emerald-950 leading-relaxed">
                <li className="flex items-start gap-2">
                  <span className="font-bold text-emerald-700">1.</span>
                  <span>
                    เอกสารนี้ใช้สำหรับให้เจ้าหน้าที่ กกท. ตรวจสอบยืนยันความเป็นเจ้าของประวัติเท่านั้น
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-bold text-emerald-700">2.</span>
                  <span>
                    <strong>ระบบจะลบเอกสารนี้ออกจากเซิร์ฟเวอร์โดยอัตโนมัติทันทีที่เจ้าหน้าที่อนุมัติ/พิจารณาเสร็จสิ้น</strong>{" "}
                    ป้องกันข้อมูลรั่วไหล และจะมีอีเมลยืนยันการลบส่งแจ้งให้ท่านทราบ
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-bold text-emerald-700">3.</span>
                  <span>
                    แนะนำ: สามารถขีดคร่อมข้อความ <em>&quot;ใช้สำหรับยืนยันตัวตนบุคลากรกีฬา กกท. เท่านั้น&quot;</em> และปิดทึบข้อมูลศาสนา/หมู่เลือดบนภาพก่อนอัปโหลดได้
                  </span>
                </li>
              </ul>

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
                    setIdPhotoUrl(pendingUpload.dataUrl);
                    setIdPhotoName(pendingUpload.name);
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
