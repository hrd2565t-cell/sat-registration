---
name: sat-alumni-evaluation
description: >-
  Architecture guide and invariants for the SAT Registration `/alumni` module,
  affiliation transfer history, Kirkpatrick Level 3 duty-based Active Rate, and
  Executive Briefing A4 print modals. Use when modifying alumni profiles,
  affiliation changes, transfer claims, evaluation KPIs, association coverage,
  or printable executive reports.
---

# SAT Alumni, Transfer History & Evaluation Guide

Read this skill before modifying anything under `/alumni`, `/verify`, `lib/affiliation-history*.ts`, `lib/active-rate.ts`, `lib/association-coverage.ts`, `lib/annual-outcomes*.ts`, or printable executive reports.

## 1. Affiliation Transfer History & Current Affiliation Separation

Never overwrite historical `alumni` course rows' `affiliation` / `affiliation_group` when a person moves from Association A (Year 1) to Association B (Year 2) — doing so erases Association A's historical stats and coverage credit.

- **Core Modules**:
  - `lib/affiliation-history.ts` — pure domain logic (`resolveCurrentAffiliationForPerson`, `buildUnifiedAffiliationTimeline`, `countTransferredPersonnel`, `appendAffiliationTransferToStoreData`, `syncCorrectionInHistoryStoreData`, `sanitizeAffiliationHistoryStoreData`).
  - `lib/server-affiliation-history.ts` — persists PDPA-safe JSON at `sat-documents/_private/alumni-affiliation-history.json` (keyed by `personnelKey`; **zero** 13-digit IDs, phone numbers, or emails; no SQL migration required).
  - `app/api/alumni/affiliation-history/route.ts` — `GET` (no-store) and admin-authorized `POST` (export only HTTP handlers).
  - `lib/affiliation-history-store.ts` — Cloud-First `useSyncExternalStore` client cache with `focus`/`visibilitychange` refresh.
- **Two Explicit Modes**:
  - `transfer` (**default**): preserves old `alumni` rows untouched; updates current affiliation and appends a timeline event (`source`: `claim_approved`, `application_approved`, `admin_edit`, `course_transfer`).
  - `correction` (explicit admin opt-in only): overwrites historical `alumni` rows to fix genuine typos/mistakes and keeps an existing history profile aligned without adding a fake transfer entry.
- **Write Entrypoints**:
  - `PATCH /api/claims` (`lib/claims-store.ts`, `components/admin/claims-review-tab.tsx`) — respects `affiliationMode`.
  - `POST /api/admin/review-application` (`lib/applications-store.ts`, `lib/supabase/sync.ts`, `components/admin/review-decision-dialog.tsx`, `components/admin/applicant-detail.tsx`) — respects `alumniSyncMode`.
  - `POST /api/admin/transfer-alumni` — non-fatal auto-record when returning alumni complete a new course under a different affiliation.
  - `components/alumni/personnel-passport-modal.tsx` — admin inline edit supports `transfer` vs `correction`.
  - `components/alumni/alumni-directory-tab.tsx` — inline `✎` quick-edit group calls `recordAffiliationTransferViaApi` in `transfer` mode (never `updatePersonAffiliation`).
  - `components/alumni/trainee-portal-modal.tsx` — self-service edits save contact fields (`phone`/`email`) directly without passing `affiliation`/`affiliationGroup`; affiliation/group changes MUST submit an `affiliation_change` claim via `submitProfileClaim` (requires valid email + `useRef` click lock).
- **Mandatory Read Views (always read via `resolveCurrentAffiliationForPerson`)**:
  - `components/alumni/personnel-passport-modal.tsx` (header + `🔀 ประวัติสังกัด` tab; label cert cards `"สังกัด ณ ปีที่อบรม:"`).
  - `components/alumni/alumni-directory-tab.tsx` (person view + `🔀 ย้ายสังกัด` badge + search matches both past & current affiliations).
  - `components/alumni/digital-pass-modal.tsx` (E-Badge card + force official `https://www.sat-registration.com` QR origin when on `vercel.app`).
  - `app/verify/page.tsx` (candidate cards + verified passport card).
  - `app/alumni/page.tsx` (quick-search result cards + `claimTargetTrainee`).
  - `components/admin/applicant-detail.tsx` (`alumniSyncPreview` baseline).
  - `app/api/applications/lookup-profile/route.ts` (autofill uses `findServerCurrentAffiliationByKeys` when newer than or equal to the latest `alumni.year_be`).

## 2. Kirkpatrick Level 3 Duty-Based Active Rate

Legacy imported `data/alumni.json` rows marked all 2565–2569 graduates as `status: "active"` and 2547–2564 as `inactive` regardless of actual duty reports. Therefore, `Active Rate` MUST be measured strictly from real `duties`:

- **Single Source of Truth**: `lib/active-rate.ts`
  - `DutyActiveMode = "submitted" | "verified"` (`submitted` = any duty report; `verified` = only `d.verified === true`).
  - `buildDutyActivePersonSet(allTrainees, mode)` credits a person across all of their courses/years once they submit a qualifying duty via passport.
  - `isTraineeDutyActive(trainee, activePersonSet, mode)` — never substitute `t.status === "active"`.
  - `buildYearlyActiveComparison(allTrainees, mode)` — marks `isTopActiveYear = true` **only** when `maxRate > 0`.
- **Consistent Consumers**:
  - `lib/alumni-store.ts` (`computeEvaluationStats`, `computeEvaluationStatsForYear`) — `byCourse` returns exact `activeCount` and `dutiesCount` (never recompute headcount via `Math.round(count * activeRate / 100)`).
  - `lib/annual-outcomes.ts` (`computeAnnualOutcomeSummary`).
  - `components/alumni/project-evaluation-tab.tsx` — course/year toggle, per-year `<select>`, `ทุกการรายงาน` vs `เฉพาะที่รับรองแล้ว` switch, and `⏳ รอเก็บข้อมูลติดตามผล (L3)` label whenever `activeCount === 0`.
  - `components/alumni/executive-briefing-print-modal.tsx` — Level 3 card displays `รอเก็บข้อมูล L3 (0%)` in slate when `totalDuties === 0 && activeRatePercent === 0`.
- Do NOT mutate stored `status` fields in the `alumni` database just to adjust Active Rate.

## 3. Executive Briefing & A4 Print Modal Standards

- **Official Emblem & Branding**: Use `/assets/logo-sat-header.png` across all print modals (`executive-briefing-print-modal`, `annual-cohort-print-modal`, `matrix-report-print-modal`, `course-timeline-print-modal`, `future-curriculum-print-modal`, `applicant-executive-report-modal`). Never use `/sat-logo.png`, `/assets/sat-logo.png`, or `"กกท"` text placeholder boxes.
- **Terminology**: Never use the word `"วิชาชีพ"` (use `หลักสูตร`, `สายงาน`, `ทักษะ`, `ใบรับรอง`).
- **Special Association Names**: Always preserve `"สมาคมเพาะกาย กกท."` and `"สมาคมกีฬาคนพิการจังหวัด..."` without normalizing them into the 93 national / 77 provincial master lists.
- **Executive Briefing Section 2 (`lib/association-coverage.ts` + `executive-briefing-print-modal.tsx`)**:
  - Use `formatCompactNationalAssociationName` (strips only standard `สมาคมกีฬา...แห่งประเทศไทย` wrapper, keeping non-standard official names intact) and `buildExecutiveCoverageSummary`.
  - Render 2-column Executive Dashboard:
    - National: KPI + Progress Bar + 3-tier counts (`regular` 6+ / `low` 1–5 / `none`) + Top 5 compact names.
    - Provincial: KPI + Progress Bar + dynamic regional bars from `lib/provinces.ts` (**5 regions** — never hardcode 6) + participated province pills (cap at 12, showing top 10 + `+ อีก N` when > 12).
  - Optional Appendix toggle (`includeAppendix`, default `false`, auto-hidden when 100% covered) renders on a separate page (`print:break-before-page`): Appendix A = 3-column numbered compact national list; Appendix B = 2-column regional boxes of missing provinces.
  - Show a concise 1-line note under Section 2 only when `countTransferredPersonnel(scopedTrainees, affiliationProfiles) > 0`.
- **Print CSS Hygiene**: Add `print:break-inside-avoid` to major sections/signature blocks and set `WebkitPrintColorAdjust: "exact"` + `printColorAdjust: "exact"` so progress bars and badges print accurately in PDF.

## 4. Verification

Whenever changing logic in this module, run the full `sat-verify-and-deploy` checklist plus Node `.cjs` assertion tests (stored in the artifact `scratch/` dir) covering:
- `lib/affiliation-history.ts`: chain transfer (`A -> B -> C`), idempotency, `correction` mode without fake history entries, implicit multi-year detection, newer course superseding older profile, and PII stripping.
- `lib/active-rate.ts`: legacy `status: "active"` with `duties: []` yielding `0%`, `submitted` vs `verified`, cross-year person credit, empty array safety, and real `data/alumni.json` sanity check.
- `lib/association-coverage.ts`: `formatCompactNationalAssociationName` edge cases and `buildExecutiveCoverageSummary` tie-breaking / `0%` / `100%` states.
