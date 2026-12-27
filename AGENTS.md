<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# กฎเหล็กของระบบรับสมัคร (SAT Registration System Rules)

## 1. ไฟล์แนบและการซิงค์ข้ามเครื่อง (Multi-Device File Sync & Safe Replace)
- **Supabase Storage (`sat-documents`) คือ Single Source of Truth**: ทุกไฟล์แนบต้องขึ้น `sat-documents` และบันทึก `storage_path`/`data_url` ใน `application_documents` (ห้ามพึ่งแค่ `IndexedDB`/`localStorage`); `syncApplicationToSupabase` ต้องดึงไฟล์จาก `getDocumentFromStorage` และทำ `backfillDocumentToSupabase` เมื่อ Cloud ยังไม่มีเนื้อไฟล์
- **Safe Replace & Latest-Wins**: ใช้ `selectLatestDocumentsByKind` (แถวมีไฟล์จริงทุกขนาดคะแนนเท่ากัน ยึดฉบับล่าสุด); เมื่อส่งเอกสารแก้ไขให้ใช้ `forceUploadKinds` อัปโหลดใหม่สำเร็จก่อนแล้วลบของเก่าเฉพาะ `kind` ผ่าน `/api/applications/replace-documents`
- **Compression & Zero-Egress**: ภาพผ่าน `compressImageFile` (`photo`/`document`, คง PDF ต้นฉบับ); ขึ้น `sat-documents` แล้วตั้ง `data_url = null` และห้าม `.select("*")` ดึง `data_url` ยกตารางใน `fetchApplicationsFromSupabase()` (ใช้ Metadata + `storage_path` + `legacyInlineIds` Fallback)
- **Reuse, Safe Delete & Archive**: ใช้ `photo`/`idcard` เดิมข้ามหลักสูตรด้วยการอ้างอิง `storage_path` เดิม; ทุกการลบใน `sat-documents` (รวม `/api/admin/archive-course` หลังสำรอง ZIP ลง Google Drive) ต้องผ่าน `removeUnreferencedStorageObjects` (Fail-Closed); ข้าม `backfillDocumentToSupabase` และคงสถานะ `"เก็บถาวรแล้ว"` เมื่อ `isArchivedDocument(doc)` เป็นจริง

## 2. การคงอยู่ของข้อมูลหลักสูตร (Course Details Persistence)
- ห้าม Reset ข้อมูลหลักสูตรที่แอดมินแก้ไขแล้วทั้ง 8 ส่วน (เป้าหมาย 5 กลุ่ม, วัตถุประสงค์, คุณสมบัติ, กำหนดเอกสาร, เอกสารแนบ, เกณฑ์สำเร็จ, สิ่งที่ กกท. สนับสนุน, เงื่อนไขค่าใช้จ่าย) — ใช้ Supabase เป็น Single Source of Truth ห้ามใช้ค่า Hardcode มาทับ

## 3. ชื่อหน่วยงาน, โลโก้ และถ้อยคำทางการ (Official Branding & Terminology)
- ใช้ชื่อทางการเสมอ: **"กองพัฒนาบุคลากรกีฬา ฝ่ายพัฒนากีฬาเป็นเลิศ การกีฬาแห่งประเทศไทย"** (ห้ามใช้ `"สถาบันพัฒนากีฬาแห่งประเทศไทย"`)
- **โลโก้ทางการ**: ใช้ `/assets/logo-sat-header.png` เสมอในทุกหน้าพิมพ์/Modal/รายงาน (ห้ามใช้ `/sat-logo.png`, `/assets/sat-logo.png` หรือกล่องข้อความ `"กกท"` แทน)
- **ห้ามใช้คำว่า `"วิชาชีพ"`** ในทุกหน้าจอ, PDF, Excel export และ Template หลักสูตร (หลักสูตร กกท. ออกวุฒิบัตรอบรม ไม่ใช่ออกใบประกอบวิชาชีพ → ใช้ `หลักสูตร`, `สายงาน`, `ทักษะ`, `ใบรับรอง` แทน)

## 4. การตรวจสอบคุณภาพและการส่งขึ้น Git (Verification & Quality Control)
- ก่อน Commit ให้ใช้สกิล `sat-verify-and-deploy`: รัน `check-hooks.cjs`, `npx eslint --max-warnings=0` (ไฟล์ที่แก้/สร้าง), `npx tsc --noEmit`, `npm run build`, Node assertion สำหรับลอจิกที่แก้ และตรวจครบ 4 ด้าน (Logic / Error Handling / Performance & Security / Data Integrity)
- **React 19 Compliance**: ห้าม `setState` แบบ Synchronous ใน `useEffect`, ประกาศ `useState`/`useMemo` ก่อน `useEffect`/handler ที่อ้างถึง และเลี่ยง `useMemo` บน fallback `[]` จาก destructuring (`react-hooks/preserve-manual-memoization`)
- ตรวจ `git status --short` แล้ว `git add` เฉพาะไฟล์ที่แก้ (ห้าม `git add .` จนติด `.xlsx`), Push ขึ้น `main` และสรุปผลชัดเจน

## 5. อีเมลแจ้งเตือน, โดเมนทางการ และ PDPA URL
- ห้ามยิง `/api/send-email` แบบ Fire-and-forget ก่อน `router.push`: ต้อง `await` + `keepalive: true` คู่ `Promise.race` Timeout เสมอ; ส่งผ่าน **Gmail SMTP (`hrd2565t@gmail.com`)** ก่อน Resend และมีปุ่ม "กดส่งอีเมลอีกครั้ง" บนใบเสร็จ
- `/register/receipt` ต้องมี **Popup แจ้งเตือน 1 ครั้ง** (`&submitted=1` + `sessionStorage` ต่อ `ref`) และ **กล่องแจ้งเตือนถาวร** แจ้งรอ 1–2 นาที / ตรวจ Spam
- ใช้โดเมนทางการ **`https://www.sat-registration.com`** ในลิงก์อีเมลและ QR Code **ทุกจุด** (ใบเสร็จ, ใบรับการสมัคร, และบัตรดิจิทัล E-Badge `digital-pass-modal.tsx` เมื่อไม่ตั้ง `NEXT_PUBLIC_SITE_URL` หรือ `origin` เป็น `vercel.app`) และใช้ `/status?ref=<SAT-XXXXX>` เสมอ (ห้ามมีลิงก์ `/status?id=` ส่งเลขบัตร 13 หลักในทุกคอมโพเนนต์)

## 6. การคำนวณขนาดไฟล์
- แปลงขนาดไฟล์ทุกชนิดเป็น Bytes ก่อนรวมผล และแสดง Dynamic Unit (`< 1 MB` ใช้ `KB`, `>= 1 MB` ใช้ `MB`)

## 7. เอกสารทางการ, ตรวจคุณสมบัติ และขอเอกสารเพิ่มเฉพาะรายการ
- `/status` สถานะ `approved` แสดงปุ่มสีเขียวเด่นปุ่มเดียว **"พิมพ์ใบรับการสมัคร (A4)"**
- แอดมินตรวจผ่าน `auditApplicantDocuments` และซิงก์ `requestedDocKinds` แบบ Dual-Layer (`applications.ai` + `courses._reviews`) เพื่อให้ `ResubmitDocumentsBox` ใช้ `resolveRequestedDocumentKinds` แสดงเฉพาะรายการที่ขอเพิ่ม
- `/print/pass` ต้องตรวจ `record.status === "approved"` ทั้งก่อนแสดงและก่อน `window.print()`; หน้า `/register/receipt`, `/print/receipt`, `/print/pass` ห้าม Fallback ไป `getLatestApplication()` เมื่อมี `?ref=`; API `/api/announcements/[courseId]` ห้ามรับ `?path=` จาก query (ดึงจาก DB + บังคับ prefix `announcements/` คู่ `hasCourseAnnouncement`)

## 8. มาตรฐาน Cloud-First, Atomic Registration และ Anti-Overwrite Guard
- **Cloud-First**: ทุกฟีเจอร์/Store ใหม่ซิงก์ Supabase, ดึงเมื่อเปิดหน้า/`focus`/`visibilitychange`, เปิด `postgres_changes` Realtime และใช้ `hasLoadedFromCloud` (ตัวแปร Primitive แยกจาก Snapshot `useSyncExternalStore`)
- **Anti-Overwrite**: แยก `saveToLocalStorage()` จาก `persist(syncToServer)` และบันทึกหลักสูตรประวัติศาสตร์ `"completed"` ใน `_metadata.status` คู่ `status: "closed"`
- **Granular Sync & Atomic Registration**: บันทึกหลักสูตรใช้ Granular Sync + edit lock รายหลักสูตรและรีเซ็ต `useRef` lock (`finally` + open/close); การสมัครออกเลข `SAT-XXXXX` ผ่าน `POST /api/applications/register` (metadata < 4.5 MB, retry `23505`, **เริ่มจากฐาน `0` คือ `SAT-00001` เมื่อตารางว่างและรันต่อจาก `maxNum + 1` — ห้ามฮาร์ดโค้ดฐานขั้นต่ำหรือ redirect รหัสเก่า**) และ `await syncApplicationDocumentsToSupabase` ก่อนส่งอีเมล/เปลี่ยนหน้า
- **F5 Safe Hooks & Loading Guard**: ห้ามเรียก Hooks หลัง `if (...) return` หรือในเงื่อนไข/ลูป; หน้า dynamic/ใบเสร็จ/พิมพ์/`/verify` ต้องเช็ก `!mounted || !cloudLoaded` ก่อนแสดง "ไม่พบข้อมูล" และห้ามส่ง `() => {}` ให้ Action Modal ที่ใช้ซ้ำ

## 9. แยกหลักสูตรปัจจุบันกับประวัติย้อนหลังและการซิงก์จังหวัด
- กรอง `!c.isHistorical` เสมอในหน้าเปิดรับสมัคร, Timeline, `GlobalScheduleCard`, `/admin/courses`, กราฟ และตารางผู้สมัคร; ยึดปีงบประมาณ พ.ศ. ไทย (ต.ค.–ก.ย.), อ่านชื่อหลักสูตรจาก `useCourses()` และเรียก `detectProvinceFromLocation()` เมื่อแก้ `location`
- PDF หน้า Timeline (`timeline-share-button.tsx`) ต้องจบใน **1 หน้า A4 แนวนอน** (`margin: 6mm`, คอลัมน์ `28% + 16×4.5%`, `fitToOnePage()` เทียบ `194mm`) ครบแถบรับสมัคร (`#1869bc`), หมุดประกาศผล (`#c4080f`), แถบอบรม (`#16803c`), Legend 4 สี และชื่อหน่วยงานทางการ

## 10. ความปลอดภัย Server, PDPA คำร้อง และกันส่งซ้ำ
- ห้ามมี PIN Hardcoded หรือ `NEXT_PUBLIC_ADMIN_PIN` ใน Client; ตรวจผ่าน `ADMIN_PIN`/`ADMIN_AUTH_SECRET`, `isPinMatch` (`timingSafeEqual`), ล็อก IP (`429`), คุกกี้ `HttpOnly` (`HMAC-SHA256`) และห้าม `export` helper จาก `app/api/**/route.ts`
- ทุกฟอร์มใช้ `useRef` ล็อกบรรทัดแรก; `/api/send-email` ตรวจสิทธิ์แอดมิน (เมื่อมี `statusUpdate`) หรือ `(ref, email)` จาก DB ก่อน Cooldown 60 วินาที (`429`)
- **PDPA คำร้อง (`profileClaims`)**: เข้ารหัส `AES-256-GCM` ที่ `sat-documents/_private/profile-claims.enc.json` (`lib/server-claims.ts`) ผ่าน `/api/claims` (`/api/claims/status` คืนเฉพาะ boolean; ห้ามเก็บใน `courses`), ลบภาพหลักฐานอัตโนมัติทั้งอนุมัติ/ปฏิเสธ (`photoPurgedAt`), ส่งเมลผ่าน `lib/server-claim-email.ts` และล้างแคช non-admin

## 11. กฎกลุ่มเป้าหมาย, Autocomplete, ส.ฬ. 8 และแยกคำนำหน้า
- คัดกรอง/ล็อกข้อ 3 ใน `/register` จาก `targetQuotas > 0` (`getAllowedTargetGroupsForCourse`), ป้องกัน Auto-fill ข้ามกลุ่มด้วย `isAffiliationAllowedForCourse`, และสลับข้อ 3 ให้ล้าง 3.1 (`subAffiliation`) ทันที
- **PDPA Cross-Course Autofill**: `/register` กรอกเลขบัตร 13 หลักเป็นข้อ 1 ก่อนชื่อ; พบประวัติเดิมต้องยืนยันเลขท้ายเบอร์ 4 หลักผ่าน `POST /api/applications/lookup-profile` (ล็อก 5/10 นาที) ก่อนเติมและเสนอ `photo`/`idcard` ที่ไม่ติด `requestedDocKinds`, และล้าง `reusedFromRef` เมื่อเปลี่ยน/ลบเลขบัตร
- ช่อง 3.1 ใช้ `AssociationAutocompleteInput` (93 สมาคมฯ / 77 จังหวัด, พิมพ์เองได้); แบบ ส.ฬ. 8 (`saka`) ใช้เฉพาะหลักสูตรที่ 1 (`isExecutiveManagementCourse`) กลุ่มสมาคมฯ แห่งประเทศไทย/จังหวัด ผ่าน `isDocumentApplicableForAffiliation`
- `splitPrefixAndName` เรียงคำนำหน้าจากยาวไปสั้น (`SORTED_KNOWN_PREFIXES`), คืน `matched` (ยศอื่นเข้า `"อื่นๆ"` ห้าม Default `"นาย"`), และแยกเฉพาะเมื่อมีช่องว่าง

## 12. ทำเนียบบุคลากร, ประวัติย้ายสังกัด, Active Rate L3 และรายงานผู้บริหาร
- คงชื่อ `"สมาคมเพาะกาย กกท."` และ `"สมาคมกีฬาคนพิการจังหวัด..."` ตามจริง ห้าม normalize เข้าฐาน 93 สมาคมฯ / 77 จังหวัด
- **Affiliation Transfer Separation**: โหมดเริ่มต้น = `transfer` (ห้ามเขียนทับสังกัดแถวประวัติปีเก่าใน `alumni` เพื่อคงยอดสมาคมเดิม; บันทึกสังกัดปัจจุบันและไทม์ไลน์แบบ PDPA-safe ที่ `sat-documents/_private/alumni-affiliation-history.json` ผ่าน `/api/alumni/affiliation-history`; โหมด `correction` ใช้เฉพาะแอดมินแก้คำผิด; พอร์ทัลศิษย์เก่า `TraineePortalModal` ห้ามทับ `alumni` เอง ต้องส่งคำขอ `affiliation_change`; ทุกหน้าจอแสดงผลและ lookup autofill อ่านผ่าน `resolveCurrentAffiliationForPerson`)
- **Duty-Based Active Rate (L3)**: วัด `Active Rate` จากรายงานปฏิบัติหน้าที่จริงผ่าน `lib/active-rate.ts` (`submitted`/`verified` เชื่อมระดับบุคคล) เท่านั้น ห้ามใช้ `status === "active"` ที่ตั้งตามปี และใช้ `activeCount` ตรง ๆ (แสดง `⏳ รอเก็บข้อมูลติดตามผล (L3)` เมื่อเป็น `0%`) — รายละเอียดดูสกิล `sat-alumni-evaluation`
- รายงาน `/alumni` รองรับภาพรวมและรายปี/YoY จาก `annual-outcomes-store.ts` (ห้ามสร้างตัวเลขสมมติ, ห้ามแสดงเลขบัตร 13 หลักเต็ม/PII); Mask เลขบัตรต้องล้างอักขระที่ไม่ใช่ตัวเลขก่อนตัดช่วง; `IdCardInput` บนมือถือ (`< 640px`) ใช้ช่องเดี่ยวจัดขีดอัตโนมัติฟอนต์ `16px` (`w-full sm:w-fit`)

## 13. ผังขั้นตอนการดำเนินงานแยกส่วน (Isolated Admin Workflow)
- `/admin/workflow` (`app/admin/workflow/*`, `components/admin/workflow/*`, `lib/workflow*.ts`, `app/api/admin/workflow/*`) ต้อง **Read-only** ต่อตารางหลัก และเพิ่มฟิลด์แบบ Optional เพื่อ Backward-Compatible 100%
- เก็บผังงานเข้ารหัส `AES-256-GCM` ที่ `sat-documents/_private/operational-workflow.enc.json` และไฟล์แนบที่ `_private/workflow-files/` (≤ 4 MB, รูปภาพผ่าน `compressImageFile(..., "document")`, Google Drive 0 KB), กรองด้วย `isSafeWorkflowStoragePath`/`isSafeWorkflowAttachmentUrl` และลบไฟล์ตกค้างทันทีเมื่อยกเลิก/ลบ/รีเซ็ต

## 14. Footer หน้าแรกและการนับผู้เข้าชม (Visitor Analytics)
- Footer หน้าแรก (`app/page.tsx`) จัดกึ่งกลางสะอาดเฉพาะชื่อหน่วยงาน, ที่อยู่/เบอร์ติดต่อ และป้ายผู้เข้าชม (ไม่ซ้ำเมนูบน)
- Dual PDPA-Safe Analytics: `<Analytics />` + `<VisitorTracker />` ใน `app/layout.tsx`, แสดงยอดวันนี้/สะสมทั้งหมดทั้งใน Footer และ `/admin`, เก็บที่ `sat-documents/_private/visitor-stats.json` (เวลาไทย `Asia/Bangkok`, ย้อนหลัง 90 วัน, 1 ครั้ง/อุปกรณ์/วัน, ข้าม `/admin/*` & `/print/*`, กรองบอท/burst, ไม่เก็บ IP/PII)
