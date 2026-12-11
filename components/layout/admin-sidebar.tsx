"use client";

import { useEffect } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePendingCount } from "@/lib/applications-store";
import { usePendingClaimsCount } from "@/lib/claims-store";
import { formatThaiBuildTime } from "@/lib/app-version";
import {
  applyAppUpdate,
  checkForAppUpdate,
  useAppVersionState,
} from "@/lib/version-store";

export type AdminNavKey =
  | "dashboard"
  | "workflow"
  | "courses"
  | "review"
  | "claims"
  | "alumni"
  | "settings";

const navItems: {
  key: AdminNavKey;
  label: string;
  href: string;
}[] = [
  { key: "dashboard", label: "แดชบอร์ด", href: "/admin" },
  { key: "workflow", label: "ผังการดำเนินงาน", href: "/admin/workflow" },
  { key: "courses", label: "จัดการหลักสูตร", href: "/admin/courses" },
  { key: "review", label: "ตรวจสอบคุณสมบัติ", href: "/admin/review" },
  { key: "claims", label: "ยืนยันตัวตน", href: "/admin/claims" },
  { key: "alumni", label: "ทำเนียบ & ประเมิน", href: "/alumni" },
  { key: "settings", label: "ตั้งค่าระบบ", href: "/admin/settings" },
];

function DashboardTileIcon() {
  return (
    <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[2px] bg-white">
      <span className="flex h-2 items-end gap-[1px]">
        <span className="h-1 w-[2px] bg-[#2386D3]" />
        <span className="h-2 w-[2px] bg-[#2386D3]" />
        <span className="h-1.5 w-[2px] bg-[#2386D3]" />
      </span>
    </span>
  );
}

function DashboardLineIcon() {
  return (
    <svg
      className="h-3.5 w-3.5 shrink-0"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      aria-hidden="true"
    >
      <rect x="3.5" y="3.5" width="7" height="7" rx="1" strokeWidth="1.8" />
      <rect x="13.5" y="3.5" width="7" height="7" rx="1" strokeWidth="1.8" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="1" strokeWidth="1.8" />
      <rect x="13.5" y="13.5" width="7" height="7" rx="1" strokeWidth="1.8" />
    </svg>
  );
}

function CalendarIcon() {
  return (
    <svg
      className="h-3.5 w-3.5 shrink-0"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      aria-hidden="true"
    >
      <rect x="3.5" y="5" width="17" height="15" rx="2" strokeWidth="1.8" />
      <path strokeWidth="1.8" d="M3.5 9.5h17M8 3v4M16 3v4" />
    </svg>
  );
}

function DocumentIcon() {
  return (
    <svg
      className="h-3.5 w-3.5 shrink-0"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      aria-hidden="true"
    >
      <path
        strokeLinejoin="round"
        strokeWidth="1.8"
        d="M6 3.5h8l4 4v13H6z"
      />
      <path strokeLinejoin="round" strokeWidth="1.8" d="M14 3.5v4h4" />
      <path strokeLinecap="round" strokeWidth="1.8" d="M9 12h6M9 16h6" />
    </svg>
  );
}

function SettingsIcon() {
  return (
    <svg
      className="h-3.5 w-3.5 shrink-0"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="3" strokeWidth="1.8" />
      <path
        strokeLinejoin="round"
        strokeWidth="1.8"
        d="M19.4 15a1.7 1.7 0 00.34 1.88l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.7 1.7 0 00-1.88-.34 1.7 1.7 0 00-1.03 1.56V21a2 2 0 11-4 0v-.09A1.7 1.7 0 008.94 19.4a1.7 1.7 0 00-1.88.34l-.06.06a2 2 0 11-2.83-2.83l.06-.06a1.7 1.7 0 00.34-1.88 1.7 1.7 0 00-1.56-1.03H3a2 2 0 110-4h.09A1.7 1.7 0 004.6 8.94a1.7 1.7 0 00-.34-1.88l-.06-.06a2 2 0 112.83-2.83l.06.06a1.7 1.7 0 001.88.34H9a1.7 1.7 0 001.03-1.56V3a2 2 0 114 0v.09a1.7 1.7 0 001.03 1.56 1.7 1.7 0 001.88-.34l.06-.06a2 2 0 112.83 2.83l-.06.06a1.7 1.7 0 00-.34 1.88V9c.2.63.8 1.03 1.56 1.03H21a2 2 0 110 4h-.09A1.7 1.7 0 0019.4 15z"
      />
    </svg>
  );
}

function AlumniIcon() {
  return (
    <svg
      className="h-3.5 w-3.5 shrink-0"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      aria-hidden="true"
    >
      <path strokeWidth="1.8" d="M12 14l9-5-9-5-9 5 9 5z" />
      <path strokeWidth="1.8" d="M12 14l6.16-3.422a12.083 12.083 0 01.665 6.479A11.952 11.952 0 0012 20.055a11.952 11.952 0 00-6.824-2.998 12.078 12.078 0 01.665-6.479L12 14z" />
      <path strokeLinecap="round" strokeWidth="1.8" d="M21 12v6" />
    </svg>
  );
}

function ClaimIcon() {
  return (
    <svg
      className="h-3.5 w-3.5 shrink-0"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      aria-hidden="true"
    >
      <rect x="3" y="4" width="18" height="16" rx="2" strokeWidth="1.8" />
      <circle cx="9" cy="10" r="2.5" strokeWidth="1.8" />
      <path strokeLinecap="round" strokeWidth="1.8" d="M15 8h2M15 12h2M6 17c0-1.5 1.5-2.5 3-2.5s3 1 3 2.5" />
    </svg>
  );
}

function WorkflowIcon() {
  return (
    <svg
      className="h-3.5 w-3.5 shrink-0"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      aria-hidden="true"
    >
      <rect x="3" y="3.5" width="6.5" height="5" rx="1" strokeWidth="1.8" />
      <rect x="14.5" y="3.5" width="6.5" height="5" rx="1" strokeWidth="1.8" />
      <rect x="8.75" y="15.5" width="6.5" height="5" rx="1" strokeWidth="1.8" />
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.8"
        d="M9.5 6h5M6.25 8.5V12h11.5V8.5M12 12v3.5"
      />
    </svg>
  );
}

function NavIcon({ itemKey }: { itemKey: (typeof navItems)[number]["key"] }) {
  if (itemKey === "workflow") return <WorkflowIcon />;
  if (itemKey === "courses") return <CalendarIcon />;
  if (itemKey === "review") return <DocumentIcon />;
  if (itemKey === "claims") return <ClaimIcon />;
  if (itemKey === "alumni") return <AlumniIcon />;
  if (itemKey === "settings") return <SettingsIcon />;
  return null;
}

function SidebarContent({
  activeKey,
  onNavigate,
}: {
  activeKey: AdminNavKey;
  onNavigate?: () => void;
}) {
  const pendingCount = usePendingCount();
  const pendingClaimsCount = usePendingClaimsCount();
  const versionState = useAppVersionState();
  const builtLabel = formatThaiBuildTime(versionState.currentBuiltAt);

  return (
    <>
      <div className="flex flex-col items-center pt-[7px]">
        <Image
          src="/assets/sat-logo-sidebar.png"
          alt="SAT"
          width={53}
          height={64}
          className="h-auto w-[53px]"
          priority
        />
        <p className="mt-[5px] text-center text-[11.5px] font-semibold leading-[14px] text-white">
          กองพัฒนาบุคลากรกีฬา
        </p>
        <p className="mt-0.5 text-center text-[9px] text-white/70 leading-tight">
          ฝ่ายพัฒนากีฬาเป็นเลิศ
        </p>
      </div>

      <div className="mx-1.5 mt-1 h-px bg-white/10" />

      <nav className="mt-4 flex flex-1 flex-col gap-1 overflow-y-auto px-1.5">
        {navItems.map((item) => {
          const active = item.key === activeKey;
          const isDashboard = item.key === "dashboard";

          return (
            <Link
              key={item.key}
              href={item.href}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              className={`flex min-h-10 items-center gap-2 rounded-[5px] px-2.5 text-[13px] font-medium transition-colors lg:min-h-0 lg:h-[27px] lg:gap-1.5 lg:px-2 lg:text-[11.5px] ${
                active
                  ? "bg-[#2386D3] font-semibold text-white shadow-[0_1px_2px_rgba(0,0,0,0.18)]"
                  : "text-white/90 hover:bg-white/5"
              }`}
            >
              <span
                className={
                  active
                    ? "text-white"
                    : "text-[#9DB0CC]"
                }
              >
                {isDashboard ? (
                  active ? (
                    <DashboardTileIcon />
                  ) : (
                    <DashboardLineIcon />
                  )
                ) : (
                  <NavIcon itemKey={item.key} />
                )}
              </span>
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
              {item.key === "review" && pendingCount > 0 && (
                <span
                  aria-label={`รอตรวจสอบ ${pendingCount} รายการ`}
                  className={`inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[9px] font-bold leading-none ${
                    active
                      ? "bg-white text-[#0E2554]"
                      : "bg-[#2386D3] text-white"
                  }`}
                >
                  {pendingCount > 99 ? "99+" : pendingCount}
                </span>
              )}
              {item.key === "claims" && pendingClaimsCount > 0 && (
                <span
                  aria-label={`รอยืนยันตัวตน ${pendingClaimsCount} รายการ`}
                  className={`inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[9px] font-bold leading-none ${
                    active
                      ? "bg-amber-400 text-[#0E2554]"
                      : "bg-amber-500 text-slate-950"
                  }`}
                >
                  {pendingClaimsCount > 99 ? "99+" : pendingClaimsCount}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      {/* Version Status Footer */}
      <div className="mt-auto border-t border-white/10 px-3 py-2.5 text-[10px] text-white/75">
        {versionState.hasUpdate ? (
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5 font-bold text-amber-300">
              <span className="h-2 w-2 shrink-0 rounded-full bg-amber-400 animate-pulse" />
              <span className="truncate">
                มีอัปเดต v.{versionState.latestVersion}
              </span>
            </div>
            <button
              type="button"
              onClick={() => applyAppUpdate()}
              className="w-full rounded bg-amber-400 px-2 py-1 text-[10px] font-extrabold text-slate-950 transition-colors hover:bg-amber-300 cursor-pointer"
            >
              🔄 รีเฟรชอัปเดต
            </button>
          </div>
        ) : (
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-1">
              <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-300">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                <span>ล่าสุดแล้ว</span>
              </span>
              <span className="font-mono text-[9.5px] text-white/60">
                v.{versionState.currentVersion}
              </span>
            </div>
            {builtLabel && (
              <p className="text-[9px] text-white/45 truncate">
                อัปเดต: {builtLabel} น.
              </p>
            )}
            <button
              type="button"
              disabled={versionState.isChecking}
              onClick={() => void checkForAppUpdate(true)}
              className="mt-0.5 text-[9.5px] font-semibold text-blue-200/80 hover:text-white underline-offset-2 hover:underline disabled:opacity-50 cursor-pointer"
            >
              {versionState.isChecking ? "กำลังตรวจสอบ..." : "เช็กเวอร์ชันล่าสุด"}
            </button>
          </div>
        )}
      </div>
    </>
  );
}

export function AdminSidebar({
  open,
  onClose,
  activeKey,
}: {
  open: boolean;
  onClose: () => void;
  activeKey: AdminNavKey;
}) {
  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    const previousOverflow = document.body.style.overflow;

    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, onClose]);

  return (
    <>
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[180px] flex-col bg-[#0E2554] lg:flex print:hidden">
        <SidebarContent activeKey={activeKey} />
      </aside>

      <div
        className={`fixed inset-0 z-50 lg:hidden ${
          open ? "" : "pointer-events-none"
        }`}
        aria-hidden={!open}
        inert={!open}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="ปิดเมนู"
          className={`absolute inset-0 bg-black/45 transition-opacity duration-200 ${
            open ? "opacity-100" : "opacity-0"
          }`}
        />
        <aside
          role="dialog"
          aria-modal="true"
          aria-label="เมนูผู้ดูแลระบบ"
          className={`absolute inset-y-0 left-0 flex w-[260px] max-w-[85vw] flex-col bg-[#0E2554] pb-[env(safe-area-inset-bottom)] shadow-xl transition-transform duration-200 ${
            open ? "translate-x-0" : "-translate-x-full"
          }`}
        >
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดเมนู"
            className="absolute right-2 top-2 z-10 flex h-9 w-9 items-center justify-center rounded text-white/70 transition-colors hover:bg-white/10 hover:text-white"
          >
            <svg
              className="h-4 w-4"
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeWidth="1.8"
                d="M5 5l10 10M15 5L5 15"
              />
            </svg>
          </button>
          <SidebarContent activeKey={activeKey} onNavigate={onClose} />
        </aside>
      </div>
    </>
  );
}
