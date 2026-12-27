---
name: sat-verify-and-deploy
description: >-
  Run the SAT Registration project verification, 4-aspect quality checklist, and
  safe Windows Git commit/push workflow before delivering any code change. Use
  when finishing an implementation or bug fix in this repository and preparing
  to commit and push to main.
---

# SAT Verify and Deploy

Use this workflow before finishing any code modification in the SAT Registration repository.

## 1. Static & Functional Verification

1. Run full TypeScript checking from the workspace root:
   ```powershell
   npx tsc --noEmit
   ```
2. Scan all TSX components for React Rules-of-Hooks violations (hooks after early return or inside conditionals/loops) using the bundled AST checker:
   ```powershell
   node .agents/skills/sat-verify-and-deploy/scripts/check-hooks.cjs
   ```
3. Run zero-warning ESLint verification on all modified or newly created TypeScript/TSX files:
   ```powershell
   npx eslint --max-warnings=0 <changed-files>
   ```
   - Keep code compliant with React 19 & React Compiler rules:
     - `react-hooks/set-state-in-effect`: prefer `key`-based remount or derived values over synchronous `setState` in `useEffect`.
     - `react-hooks/immutability`: declare `useState` hooks before any `useEffect` referencing their setters.
     - `react-hooks/preserve-manual-memoization`: declare `useMemo` values **before** any handler function that closes over them, and never pass unstable fallback array literals (`[]`) created during destructuring into `useMemo` dependency arrays (compute directly or memoize from the nullable parent object instead).
4. If course rules, document checklist conditions, province matching, association coverage, affiliation transfer history, or Active Rate logic changed, compile the modified module and run Node `assert` verification checks for both positive cases and fallbacks.
   - On Windows PowerShell 5.1, avoid escaped `\"` inside double-quoted `node -e "..."` strings (use `\x22` or regex literals), convert cross-realm arrays from `vm.runInNewContext` with `Array.from(...)` before `assert.deepStrictEqual`, and verify ZIP changes by extracting a sample archive with `Expand-Archive`.
   - On Windows PowerShell 5.1, prefer temporary `.cjs` assertion scripts in the artifact `scratch/` directory over complex inline `node -e` strings (and resolve workspace packages via `path.join(process.cwd(), "node_modules", ...)` when importing from `scratch/`).
5. Run the Next.js production build and confirm zero compilation/type/route errors (Note: on Windows PowerShell 5.1, chain commands with `; if ($LASTEXITCODE -eq 0) { ... }` instead of `&&`):
   ```powershell
   npm run build
   ```
6. Run a full recursive security, branding, and terminology scan across `app/`, `components/`, `lib/`, and `data/`.
   - On Windows PowerShell 5.1, use `Get-ChildItem -Recurse` instead of `lib\**\*.ts` (because PowerShell 5.1 misses top-level files like `lib\applications-store.ts` when using `**`):
     ```powershell
     Get-ChildItem -Path app,components,lib,data -Recurse -Include *.ts,*.tsx,*.json | Select-String -Pattern "336699|NEXT_PUBLIC_ADMIN_PIN|x-admin-pin|/status\?id=|sat-registration\.vercel\.app|/sat-logo\.png|/assets/sat-logo\.png|วิชาชีพ"
     ```
   - Confirm zero matches for: hardcoded admin PINs (`336699`, `NEXT_PUBLIC_ADMIN_PIN`, `x-admin-pin`), `/status?id=` URL leaks, legacy `sat-registration.vercel.app` fallbacks (default must be `https://www.sat-registration.com`), broken logos (`/sat-logo.png`, `/assets/sat-logo.png`; official logo is `/assets/logo-sat-header.png`), and the banned word `วิชาชีพ`.

## 2. Four-Aspect Quality Review

Before committing, explicitly verify these 4 aspects in the changed files:
1. **Bugs / Logic Errors**: Confirm edge cases, zero React Hooks after early returns (`check-hooks.cjs`), React Compiler memoization order (`preserve-manual-memoization`), dialog `useRef` locks reset cleanly (`finally` + open/close), `!c.isHistorical` / live course titles stay intact, Thai name prefix matchers sort longer prefixes before shorter ones (e.g., `นางสาว` before `นาง`), Timeline PDF exports preserve 1-page A4 auto-fit + registration/result bars, `SAT-XXXXX` starts from floor `0` (`SAT-00001`), Active Rate uses `lib/active-rate.ts` (never `t.status === "active"` and never `Math.round(count * activeRate / 100)`), and Next.js App Router `app/api/**/route.ts` files export only HTTP handlers/route configs (never non-handler helper functions).
2. **Error Handling**: Confirm offline/Cloud fallback handling, null/empty/0-division guards, and user-facing notices (including `⏳ รอเก็บข้อมูลติดตามผล (L3)` when Active Rate is `0%`).
3. **Performance & Security**: Confirm `useMemo`/cleanup on effects, raster images pass through `compressImageFile`, `fetchApplicationsFromSupabase` avoids bulk `data_url` selects, lookup endpoints require phone verification + rate limits, no `NEXT_PUBLIC_` secrets, no exposed 13-digit ID cards or PII on public views/printouts/`alumni-affiliation-history.json`, zero `/status?id=` links, official `/assets/logo-sat-header.png` logo, zero `วิชาชีพ` wording, `/print/pass` enforces `status === "approved"`, announcement/storage routes ignore query `?path=` overrides and enforce safe path prefixes, 13-digit IDs are stripped of hyphens before slicing/masking, and visitor analytics counters stay isolated from core tables, filter bots/admin routes, and store no raw IPs or PII.
4. **Client-Server Data Integrity**: Confirm Cloud sync uses `hasLoadedFromCloud` (plus `mounted && cloudLoaded` loading guards via `useApplicationsCloudLoaded` / `useAlumniCloudLoaded` on dynamic/receipt/print/verify views to prevent F5 false not-found flashes) / granular sync, never overwrites admin-edited Supabase records with hardcoded defaults, `await`s Cloud uploads before redirect, obeys safe-replace ordering (verify new file in DB before deleting old DB/Storage artifacts), and when `?ref=` is provided in receipt/pass URLs, never falls back to `getLatestApplication()`.
   - Affiliation changes in default `transfer` mode MUST NOT overwrite historical `alumni` course rows' `affiliation`/`affiliation_group`; only explicit admin `correction` mode modifies old rows. Self-service `TraineePortalModal` must submit `affiliation_change` claims instead of mutating `alumni` affiliation directly.
   - Any endpoint deleting from `sat-documents` MUST guard deletions with `removeUnreferencedStorageObjects` so shared reused documents across courses remain intact.
   - Archived Google Drive documents (`isArchivedDocument`) must never be overwritten by stale `localStorage` caches or re-uploaded via `backfillDocumentToSupabase`.
   - Isolated `/admin/workflow` modules must remain Read-only toward core tables, preserve backward compatibility for existing saved fiscal years, enforce `isSafeWorkflowStoragePath` / `isSafeWorkflowAttachmentUrl`, and clean up orphaned files in `_private/workflow-files/`.

## 3. Safe Git Commit & Push on Windows

1. Inspect the working tree first:
   ```powershell
   git status --short
   ```
2. Stage **only** the modified or newly created source files explicitly by path. Never run `git add .` when untracked local reference files (such as desktop `.xlsx` files) exist in the workspace.
3. Commit with a clear message and push to `origin main`. On Windows, try commands in the standard sandbox first; if `.git/index.lock` permission denied or host resolution fails due to sandbox isolation, retry that exact Git command with sandbox bypass using the same operational summary.
4. Confirm the final pushed commit hash (`git push origin main`) and report only directly observed file paths, symbols, command outputs, and test scope.
