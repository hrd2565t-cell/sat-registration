"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { shouldSkipVersionNotifier } from "@/lib/app-version";
import {
  applyAppUpdate,
  checkForAppUpdate,
  dismissAppUpdate,
  useAppVersionState,
} from "@/lib/version-store";

const INITIAL_CHECK_DELAY_MS = 15_000;
const PERIODIC_CHECK_INTERVAL_MS = 300_000; // 5 minutes

export function VersionUpdateNotifier() {
  const pathname = usePathname();
  const versionState = useAppVersionState();
  const skip = shouldSkipVersionNotifier(pathname);

  useEffect(() => {
    if (skip) return;

    const initialTimer = window.setTimeout(() => {
      if (document.visibilityState === "visible") {
        void checkForAppUpdate();
      }
    }, INITIAL_CHECK_DELAY_MS);

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === "visible") {
        void checkForAppUpdate();
      }
    };

    const periodicTimer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void checkForAppUpdate();
      }
    }, PERIODIC_CHECK_INTERVAL_MS);

    window.addEventListener("focus", handleVisibilityOrFocus);
    document.addEventListener("visibilitychange", handleVisibilityOrFocus);

    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(periodicTimer);
      window.removeEventListener("focus", handleVisibilityOrFocus);
      document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
    };
  }, [skip]);

  if (
    skip ||
    !versionState.hasUpdate ||
    versionState.latestVersion === versionState.dismissedVersion
  ) {
    return null;
  }

  const isFormSensitivePage =
    pathname === "/register" || pathname?.startsWith("/register/");
  const isWorkflowPage =
    pathname === "/admin/workflow" || pathname?.startsWith("/admin/workflow/");

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 right-4 z-60 w-[calc(100vw-2rem)] max-w-sm rounded-xl border border-blue-200 bg-white p-3.5 shadow-2xl ring-1 ring-[#16265E]/10 print:hidden animate-in fade-in slide-in-from-bottom-3 duration-200"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-sm" aria-hidden="true">
              ✨
            </span>
            <p className="text-xs font-extrabold text-[#16265E]">
              ระบบมีอัปเดตเวอร์ชันใหม่
            </p>
            <span className="rounded bg-blue-50 border border-blue-200 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#2386D3]">
              v.{versionState.latestVersion}
            </span>
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
            กดรีเฟรชหน้าเว็บเพื่อใช้งานฟีเจอร์และการแก้ไขล่าสุด
          </p>

          {isFormSensitivePage && (
            <p className="mt-1.5 rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-[10.5px] font-semibold text-amber-900">
              ⚠️ หากกำลังกรอกใบสมัคร กรุณาส่งข้อมูลให้เรียบร้อยก่อนกดรีเฟรช
            </p>
          )}
          {!isFormSensitivePage && isWorkflowPage && (
            <p className="mt-1.5 rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-[10.5px] font-semibold text-amber-900">
              หากกำลังแก้ไขข้อมูลในหน้าต่าง กรุณากดบันทึกก่อนรีเฟรช
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={() => dismissAppUpdate(versionState.latestVersion)}
          aria-label="ปิดการแจ้งเตือนเวอร์ชันใหม่ชั่วคราว"
          className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 cursor-pointer"
        >
          ✕
        </button>
      </div>

      <div className="mt-2.5 flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={() => dismissAppUpdate(versionState.latestVersion)}
          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
        >
          ไว้ทีหลัง
        </button>
        <button
          type="button"
          onClick={() => applyAppUpdate()}
          className="rounded-lg bg-[#16265E] px-3 py-1.5 text-[11px] font-bold text-white shadow-xs hover:bg-[#1e347e] cursor-pointer"
        >
          🔄 อัปเดตตอนนี้
        </button>
      </div>
    </div>
  );
}
