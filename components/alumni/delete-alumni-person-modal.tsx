"use client";

import { useRef, useState } from "react";
import type { UniquePersonTrainee } from "@/lib/alumni-store";

interface DeleteAlumniPersonModalProps {
  person: UniquePersonTrainee | null;
  onClose: () => void;
  onDeleteIds: (
    ids: string[]
  ) => Promise<{ ok: boolean; deletedCount: number; error?: string }>;
  onDeleted: (summary: {
    personName: string;
    deletedCount: number;
    remainingCount: number;
  }) => void;
}

export function DeleteAlumniPersonModal({
  person,
  onClose,
  onDeleteIds,
  onDeleted,
}: DeleteAlumniPersonModalProps) {
  if (!person) return null;

  return (
    <DeleteAlumniPersonModalContent
      key={person.personnelId || person.name}
      person={person}
      onClose={onClose}
      onDeleteIds={onDeleteIds}
      onDeleted={onDeleted}
    />
  );
}

function DeleteAlumniPersonModalContent({
  person,
  onClose,
  onDeleteIds,
  onDeleted,
}: Omit<DeleteAlumniPersonModalProps, "person"> & {
  person: UniquePersonTrainee;
}) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(
    () => new Set(person.records.map((r) => r.id))
  );
  const [isDeleting, setIsDeleting] = useState(false);
  const isDeletingRef = useRef(false);
  const [errorMsg, setErrorMsg] = useState("");

  const totalRecords = person.records.length;
  const selectedCount = selectedIds.size;
  const remainingCount = Math.max(0, totalRecords - selectedCount);

  const toggleId = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleSelectAll = () => {
    setSelectedIds(new Set(person.records.map((r) => r.id)));
  };

  const handleClearSelection = () => {
    setSelectedIds(new Set());
  };

  const handleConfirmDelete = async () => {
    if (isDeletingRef.current) return;
    if (selectedIds.size === 0) {
      setErrorMsg("กรุณาเลือกอย่างน้อย 1 รายการที่ต้องการลบ");
      return;
    }

    isDeletingRef.current = true;
    setIsDeleting(true);
    setErrorMsg("");

    try {
      const targetIds = Array.from(selectedIds);
      const res = await onDeleteIds(targetIds);
      if (!res.ok) {
        setErrorMsg(res.error || "ไม่สามารถลบข้อมูลจากฐานข้อมูล Cloud ได้");
        return;
      }

      onClose();
      onDeleted({
        personName: person.name,
        deletedCount: res.deletedCount || targetIds.length,
        remainingCount,
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "เกิดข้อผิดพลาดระหว่างการลบข้อมูล"
      );
    } finally {
      isDeletingRef.current = false;
      setIsDeleting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-alumni-person-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-rose-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-start gap-3 border-b border-rose-100 bg-rose-50/70 px-5 py-4">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-rose-100 text-lg text-rose-700">
            🗑️
          </div>
          <div className="min-w-0 flex-1">
            <h3
              id="delete-alumni-person-title"
              className="text-sm font-bold text-gray-900 sm:text-base"
            >
              ลบบุคลากรออกจากทำเนียบ (/alumni)
            </h3>
            <p className="mt-0.5 text-xs text-gray-700">
              <strong className="text-[#16265E]">{person.name}</strong>
              {person.personnelId ? (
                <span className="ml-1.5 font-mono text-[11px] text-gray-500">
                  ({person.personnelId})
                </span>
              ) : null}
            </p>
            <p className="mt-0.5 text-[11px] text-gray-500">
              {person.affiliationGroup || "หน่วยงานภายนอก"} · {person.affiliation}
            </p>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
          <div className="rounded-xl border border-rose-200 bg-rose-50/80 p-3 text-[11.5px] leading-relaxed text-rose-900">
            <strong>คำเตือน:</strong> ข้อมูลที่เลือกจะถูกลบออกจากฐานข้อมูล{" "}
            <strong>Supabase Cloud (/alumni)</strong>{" "}
            อย่างถาวรและไม่สามารถกู้คืนได้ (ใบสมัครเดิมในระบบรับสมัคร{" "}
            <code className="font-mono">/admin/applicants</code> จะไม่ถูกลบไปด้วย)
          </div>

          {totalRecords > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11.5px] font-semibold text-gray-700">
                พบประวัติอบรมทั้งหมด {totalRecords} หลักสูตร (เลือกแล้ว{" "}
                {selectedCount} รายการ)
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleSelectAll}
                  className="rounded-md border border-gray-300 bg-white px-2 py-1 text-[10.5px] font-semibold text-gray-700 hover:bg-gray-50 cursor-pointer"
                >
                  เลือกทั้งหมด (ลบทั้งบุคคล)
                </button>
                <button
                  type="button"
                  onClick={handleClearSelection}
                  className="rounded-md border border-gray-300 bg-white px-2 py-1 text-[10.5px] font-medium text-gray-600 hover:bg-gray-50 cursor-pointer"
                >
                  ล้างการเลือก
                </button>
              </div>
            </div>
          )}

          <div className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white">
            {person.records.map((rec) => {
              const checked = selectedIds.has(rec.id);
              const dutyCount = rec.duties?.length || 0;
              return (
                <label
                  key={rec.id}
                  className={`flex items-start gap-2.5 px-3 py-2.5 text-xs transition-colors cursor-pointer ${
                    checked ? "bg-rose-50/40" : "hover:bg-gray-50"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleId(rec.id)}
                    className="mt-0.5 h-4 w-4 rounded border-gray-300 accent-rose-600 cursor-pointer"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-gray-900">
                      {rec.courseTitle}
                    </p>
                    <p className="mt-0.5 text-[11px] text-gray-500">
                      ปี พ.ศ. {rec.yearBE}
                      {rec.batch ? ` · ${rec.batch}` : ""}
                      {dutyCount > 0
                        ? ` · บันทึกปฏิบัติหน้าที่ ${dutyCount} ครั้ง`
                        : ""}
                    </p>
                    <p className="mt-0.5 font-mono text-[10px] text-gray-400">
                      ID: {rec.id}
                    </p>
                  </div>
                </label>
              );
            })}
          </div>

          {errorMsg && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800">
              ⚠️ {errorMsg}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-gray-200 bg-gray-50 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            disabled={isDeleting}
            className="rounded-xl border border-gray-300 bg-white px-4 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-100 disabled:opacity-50 cursor-pointer"
          >
            ยกเลิก
          </button>
          <button
            type="button"
            onClick={handleConfirmDelete}
            disabled={isDeleting || selectedCount === 0}
            className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white shadow-xs transition-colors hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
          >
            {isDeleting
              ? "⏳ กำลังลบออกจากระบบ..."
              : remainingCount === 0
              ? `🗑️ ยืนยันลบทั้งบุคคล (${selectedCount} รายการ)`
              : `🗑️ ยืนยันลบ ${selectedCount} หลักสูตรที่เลือก`}
          </button>
        </div>
      </div>
    </div>
  );
}
