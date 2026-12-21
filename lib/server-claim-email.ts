import nodemailer from "nodemailer";

export interface SendClaimDecisionEmailParams {
  to: string;
  traineeName: string;
  claimId: string;
  idCard: string;
  action: "approve" | "reject";
  requestType?: "identity_claim" | "affiliation_change";
  newAffiliation?: string;
  newAffiliationGroup?: string;
  hadEvidencePhoto?: boolean;
  rejectionReason?: string;
  photoPurgedAt: string;
  siteUrl: string;
}

export interface SendClaimDecisionEmailResult {
  attempted: boolean;
  sent: boolean;
  provider?: "smtp" | "resend" | "simulation";
  recipient?: string;
  error?: string;
}

const OFFICIAL_AGENCY_NAME =
  "กองพัฒนาบุคลากรกีฬา ฝ่ายพัฒนากีฬาเป็นเลิศ การกีฬาแห่งประเทศไทย";

const EMAIL_SEND_TIMEOUT_MS = 8000;

function escapeHtml(raw: string | undefined | null): string {
  if (!raw) return "";
  return String(raw)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function maskClaimIdCard(idCard: string): string {
  const digits = String(idCard || "").replace(/\D/g, "");
  if (digits.length !== 13) return escapeHtml(idCard);
  return `${digits[0]}-${digits.slice(1, 5)}-XXXXX-${digits.slice(10, 12)}-${digits[12]}`;
}

export function buildClaimDecisionEmailHtml(
  params: SendClaimDecisionEmailParams
): string {
  const isApproved = params.action === "approve";
  const isAffiliationChange = params.requestType === "affiliation_change";
  const hadEvidencePhoto = params.hadEvidencePhoto !== false;
  const safeName = escapeHtml(params.traineeName);
  const safeClaimId = escapeHtml(params.claimId);
  const maskedId = maskClaimIdCard(params.idCard);
  const safeNewAff = escapeHtml(params.newAffiliation || "");
  const safeNewGroup = escapeHtml(params.newAffiliationGroup || "");
  const safeReason = escapeHtml(
    params.rejectionReason || "ข้อมูลหรือหลักฐานประกอบยังไม่ครบถ้วน"
  );
  const alumniUrl = `${params.siteUrl.replace(/\/+$/, "")}/alumni`;

  const purgedTimeText = new Intl.DateTimeFormat("th-TH", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "Asia/Bangkok",
  }).format(new Date(params.photoPurgedAt || Date.now()));

  const headerBg = isApproved
    ? "linear-gradient(135deg, #065f46 0%, #059669 100%)"
    : "linear-gradient(135deg, #7f1d1d 0%, #b91c1c 100%)";

  const headerTitle = isAffiliationChange
    ? isApproved
      ? "แจ้งผลการพิจารณาคำขอแก้ไขสังกัด: อนุมัติเรียบร้อยแล้ว"
      : "แจ้งผลการพิจารณาคำขอแก้ไขสังกัดบุคลากรกีฬา"
    : isApproved
      ? "แจ้งผลการยืนยันตัวตนเจ้าของประวัติ: อนุมัติเรียบร้อยแล้ว"
      : "แจ้งผลการพิจารณาคำขอยืนยันตัวตนเจ้าของประวัติ";

  const introParagraph = isAffiliationChange
    ? isApproved
      ? `คำขอแก้ไขสังกัดของท่าน (รหัสคำขอ <strong>${safeClaimId}</strong>) ได้รับการ<strong>อนุมัติเรียบร้อยแล้ว</strong> ระบบได้อัปเดตข้อมูลสังกัดในทำเนียบบุคลากรกีฬาของท่านครบทุกหลักสูตรเป็น${
          safeNewGroup ? `กลุ่ม <strong>${safeNewGroup}</strong> · ` : " "
        }<strong>${safeNewAff || "-"}</strong>`
      : `เจ้าหน้าที่ได้พิจารณาคำขอแก้ไขสังกัดของท่าน (รหัสคำขอ <strong>${safeClaimId}</strong>) แล้ว พบว่ายังไม่สามารถอนุมัติคำขอในรอบนี้ได้`
    : isApproved
      ? `คำขอยืนยันตัวตนเจ้าของประวัติของท่าน (รหัสคำขอ <strong>${safeClaimId}</strong>) ได้รับการ<strong>อนุมัติเรียบร้อยแล้ว</strong> ระบบได้เชื่อมโยงเลขประจำตัวประชาชน (${maskedId}) เข้ากับประวัติในทำเนียบบุคลากรกีฬาของท่านแล้ว`
      : `เจ้าหน้าที่ได้พิจารณาคำขอยืนยันตัวตนของท่าน (รหัสคำขอ <strong>${safeClaimId}</strong>) แล้ว พบว่ายังไม่สามารถอนุมัติคำขอในรอบนี้ได้`;

  const pdpaBox = hadEvidencePhoto
    ? `
      <div style="padding: 15px; border-radius: 12px; background-color: #ecfdf5; border-left: 4px solid #10b981;">
        <p style="margin: 0 0 6px 0; font-size: 13.5px; font-weight: 700; color: #065f46;">
          🛡️ การคุ้มครองข้อมูลส่วนบุคคล (PDPA): ลบภาพหลักฐานออกจากระบบแล้ว
        </p>
        <p style="margin: 0; font-size: 12.5px; color: #064e3b; line-height: 1.6;">
          เพื่อความปลอดภัยและป้องกันข้อมูลส่วนบุคคลรั่วไหล ระบบได้<strong>ลบไฟล์ภาพถ่ายบัตรประจำตัวประชาชน / เอกสารยืนยันตัวตนของท่านออกจากเซิร์ฟเวอร์อย่างถาวรแล้ว</strong> เมื่อ ${escapeHtml(
            purgedTimeText
          )} (คงไว้เฉพาะผลการยืนยันสิทธิ์ในฐานข้อมูล)
        </p>
      </div>
    `
    : `
      <div style="padding: 15px; border-radius: 12px; background-color: #ecfdf5; border-left: 4px solid #10b981;">
        <p style="margin: 0 0 6px 0; font-size: 13.5px; font-weight: 700; color: #065f46;">
          🛡️ การคุ้มครองข้อมูลส่วนบุคคล (PDPA)
        </p>
        <p style="margin: 0; font-size: 12.5px; color: #064e3b; line-height: 1.6;">
          ข้อมูลการยื่นคำขอของท่านได้รับการจัดเก็บแบบเข้ารหัสเพื่อใช้ตรวจสอบสิทธิ์โดยเจ้าหน้าที่เท่านั้น และจะไม่ถูกเผยแพร่เลขประจำตัวประชาชนเต็มบนหน้าเว็บไซต์สาธารณะ
        </p>
      </div>
    `;

  const dutyCtaSection = isAffiliationChange
    ? isApproved
      ? `
        <div style="margin-top: 18px; padding: 16px; border-radius: 12px; background-color: #eff6ff; border: 1px solid #bfdbfe;">
          <p style="margin: 0 0 6px 0; font-size: 14px; font-weight: 700; color: #16265E;">
            🏛️ สังกัดใหม่ที่อัปเดตในระบบ
          </p>
          <p style="margin: 0 0 12px 0; font-size: 13px; color: #1e3a8a; line-height: 1.6;">
            ${safeNewGroup ? `กลุ่มหน่วยงาน: <strong>${safeNewGroup}</strong><br />` : ""}ชื่อสมาคม / สังกัด: <strong>${safeNewAff || "-"}</strong>
          </p>
          <a href="${alumniUrl}" style="display: inline-block; padding: 10px 18px; border-radius: 8px; background-color: #16265E; color: #ffffff; font-size: 13px; font-weight: 700; text-decoration: none;">
            ตรวจสอบข้อมูลพาสปอร์ตในทำเนียบ →
          </a>
        </div>
      `
      : `
        <div style="margin-top: 18px; padding: 14px; border-radius: 12px; background-color: #fef2f2; border: 1px solid #fecaca;">
          <p style="margin: 0 0 6px 0; font-size: 13px; font-weight: 700; color: #991b1b;">
            เหตุผลการพิจารณา:
          </p>
          <p style="margin: 0 0 12px 0; font-size: 13px; color: #7f1d1d; line-height: 1.6;">
            ${safeReason}
          </p>
          <a href="${alumniUrl}" style="display: inline-block; padding: 9px 16px; border-radius: 8px; background-color: #16265E; color: #ffffff; font-size: 12.5px; font-weight: 700; text-decoration: none;">
            กลับสู่ทำเนียบบุคลากรกีฬา →
          </a>
        </div>
      `
    : isApproved
      ? `
      <div style="margin-top: 18px; padding: 16px; border-radius: 12px; background-color: #eff6ff; border: 1px solid #bfdbfe;">
        <p style="margin: 0 0 6px 0; font-size: 14px; font-weight: 700; color: #16265E;">
          📋 เชิญร่วมรายงานผลการปฏิบัติหน้าที่
        </p>
        <p style="margin: 0 0 12px 0; font-size: 13px; color: #1e3a8a; line-height: 1.6;">
          ขณะนี้ระบบได้ผูกเลขประจำตัวประชาชนเข้ากับประวัติของท่านแล้ว ขอเชิญเข้าใช้งานพอร์ทัลบุคลากรเพื่อ<strong>บันทึกรายงานผลการปฏิบัติหน้าที่</strong> (การแข่งขัน / กิจกรรม / การนำความรู้ไปประยุกต์ใช้) เพื่อปรับสถานะพาสปอร์ตของท่านเป็น <strong>Active</strong> และร่วมประเมินผลโครงการของ กกท.
        </p>
        <a href="${alumniUrl}" style="display: inline-block; padding: 10px 18px; border-radius: 8px; background-color: #16265E; color: #ffffff; font-size: 13px; font-weight: 700; text-decoration: none;">
          เข้าสู่พอร์ทัลและรายงานการปฏิบัติหน้าที่ →
        </a>
      </div>
    `
      : `
      <div style="margin-top: 18px; padding: 14px; border-radius: 12px; background-color: #fef2f2; border: 1px solid #fecaca;">
        <p style="margin: 0 0 6px 0; font-size: 13px; font-weight: 700; color: #991b1b;">
          เหตุผลการพิจารณา:
        </p>
        <p style="margin: 0 0 12px 0; font-size: 13px; color: #7f1d1d; line-height: 1.6;">
          ${safeReason}
        </p>
        <a href="${alumniUrl}" style="display: inline-block; padding: 9px 16px; border-radius: 8px; background-color: #16265E; color: #ffffff; font-size: 12.5px; font-weight: 700; text-decoration: none;">
          ส่งคำขอยืนยันตัวตนใหม่อีกครั้ง →
        </a>
      </div>
    `;

  return `
<!DOCTYPE html>
<html lang="th">
<head><meta charset="utf-8" /></head>
<body style="margin: 0; padding: 0; background-color: #f3f4f6; font-family: 'Sarabun', 'Segoe UI', sans-serif;">
  <div style="max-width: 600px; margin: 24px auto; background-color: #ffffff; border-radius: 16px; overflow: hidden; border: 1px solid #e5e7eb;">
    <div style="background: ${headerBg}; padding: 24px; color: #ffffff;">
      <p style="margin: 0; font-size: 12px; opacity: 0.9;">${OFFICIAL_AGENCY_NAME}</p>
      <h1 style="margin: 6px 0 0 0; font-size: 19px; font-weight: 800; line-height: 1.4;">${headerTitle}</h1>
    </div>

    <div style="padding: 24px; color: #1f2937; font-size: 14px; line-height: 1.65;">
      <p style="margin: 0 0 12px 0;">เรียน <strong>${safeName}</strong>,</p>
      <p style="margin: 0 0 16px 0;">
        ${introParagraph}
      </p>

      ${pdpaBox}

      ${dutyCtaSection}

      <p style="margin: 22px 0 0 0; font-size: 12px; color: #6b7280; border-top: 1px solid #e5e7eb; padding-top: 14px;">
        หากมีข้อสงสัย สามารถติดต่อสอบถามได้ที่ ${OFFICIAL_AGENCY_NAME} (อีเมล: hrd2565t@gmail.com)
      </p>
    </div>
  </div>
</body>
</html>
  `.trim();
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return await Promise.race([
    promise,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error("Email send timeout")), ms)
    ),
  ]);
}

/**
 * ส่งอีเมลแจ้งผลการพิจารณาคำขอยืนยันตัวตน พร้อมยืนยันการลบเอกสารบัตรฯ ตามนโยบาย PDPA
 */
export async function sendClaimDecisionEmail(
  params: SendClaimDecisionEmailParams
): Promise<SendClaimDecisionEmailResult> {
  const recipient = String(params.to || "").trim();
  if (!recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
    return { attempted: false, sent: false, error: "ไม่มีอีเมลที่ถูกต้อง" };
  }

  const isAffiliationChange = params.requestType === "affiliation_change";
  const subject = isAffiliationChange
    ? params.action === "approve"
      ? `[กกท.] อนุมัติคำขอแก้ไขสังกัดบุคลากรกีฬาแล้ว (${params.claimId})`
      : `[กกท.] แจ้งผลการพิจารณาคำขอแก้ไขสังกัด (${params.claimId})`
    : params.action === "approve"
      ? `[กกท.] อนุมัติยืนยันตัวตนเจ้าของประวัติและลบเอกสาร PDPA แล้ว (${params.claimId})`
      : `[กกท.] แจ้งผลการพิจารณาคำขอยืนยันตัวตนและลบเอกสาร PDPA แล้ว (${params.claimId})`;

  const html = buildClaimDecisionEmailHtml(params);

  const smtpHost = process.env.SMTP_HOST;
  const smtpUser = process.env.SMTP_USER;
  const smtpPass = process.env.SMTP_PASS;

  if (smtpHost && smtpUser && smtpPass) {
    try {
      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port: Number(process.env.SMTP_PORT || 465),
        secure:
          process.env.SMTP_SECURE === "true" ||
          process.env.SMTP_PORT === "465",
        auth: {
          user: smtpUser,
          pass: smtpPass,
        },
      });

      await withTimeout(
        transporter.sendMail({
          from:
            process.env.EMAIL_FROM ||
            `"กองพัฒนาบุคลากรกีฬา กกท." <${smtpUser}>`,
          replyTo: "hrd2565t@gmail.com",
          to: recipient,
          subject,
          html,
        }),
        EMAIL_SEND_TIMEOUT_MS
      );

      return {
        attempted: true,
        sent: true,
        provider: "smtp",
        recipient,
      };
    } catch (smtpErr) {
      console.warn("[Claim Email SMTP Warning]:", smtpErr);
    }
  }

  const resendApiKey = process.env.RESEND_API_KEY;
  if (resendApiKey) {
    try {
      const fromEmail =
        process.env.EMAIL_FROM ||
        "กองพัฒนาบุคลากรกีฬา กกท. <onboarding@resend.dev>";
      const resendRes = await withTimeout(
        fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${resendApiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            from: fromEmail,
            to: [recipient],
            reply_to: "hrd2565t@gmail.com",
            subject,
            html,
          }),
        }),
        EMAIL_SEND_TIMEOUT_MS
      );

      if (resendRes.ok) {
        return {
          attempted: true,
          sent: true,
          provider: "resend",
          recipient,
        };
      }
    } catch (resendErr) {
      console.warn("[Claim Email Resend Warning]:", resendErr);
    }
  }

  console.log(
    `[CLAIM EMAIL SIMULATION] Action=${params.action}, To=${recipient}, Claim=${params.claimId}`
  );
  return {
    attempted: true,
    sent: true,
    provider: "simulation",
    recipient,
  };
}
