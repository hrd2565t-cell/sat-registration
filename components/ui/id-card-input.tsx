"use client";

import * as React from "react";

function formatThaiIdCardProgressive(raw: string, useSeparator = true): string {
  const digits = (raw || "").replace(/\D/g, "").slice(0, 13);
  if (!useSeparator || digits.length <= 1) return digits;
  if (digits.length <= 5) {
    return `${digits.slice(0, 1)}-${digits.slice(1)}`;
  }
  if (digits.length <= 10) {
    return `${digits.slice(0, 1)}-${digits.slice(1, 5)}-${digits.slice(5)}`;
  }
  if (digits.length <= 12) {
    return `${digits.slice(0, 1)}-${digits.slice(1, 5)}-${digits.slice(5, 10)}-${digits.slice(10)}`;
  }
  return `${digits.slice(0, 1)}-${digits.slice(1, 5)}-${digits.slice(5, 10)}-${digits.slice(10, 12)}-${digits.slice(12)}`;
}

export interface IdCardInputProps {
  value?: string;
  onChange?: (value: string) => void;
  onEnter?: (value: string) => void;
  onComplete?: (value: string) => void;
  onClear?: () => void;
  disabled?: boolean;
  className?: string;
  tone?: "default" | "highlight";
  separator?: boolean;
  /** Whether to show quick "📋 วาง" and "✕ ล้าง" action buttons */
  showActions?: boolean;
}

export function IdCardInput({
  value = "",
  onChange,
  onEnter,
  onComplete,
  onClear,
  disabled = false,
  className,
  tone = "default",
  separator = true,
  showActions = false,
}: IdCardInputProps) {
  const [digits, setDigits] = React.useState<string[]>(() => {
    const arr = Array(13).fill("");
    value
      .replace(/\D/g, "")
      .slice(0, 13)
      .split("")
      .forEach((d, i) => {
        arr[i] = d;
      });
    return arr;
  });

  const [feedback, setFeedback] = React.useState<string>("");
  const refs = React.useRef<(HTMLInputElement | null)[]>([]);
  const mobileInputRef = React.useRef<HTMLInputElement | null>(null);

  const focusActiveInput = (desktopIndex = 0) => {
    if (mobileInputRef.current && mobileInputRef.current.offsetParent !== null) {
      mobileInputRef.current.focus();
      return;
    }
    refs.current[desktopIndex]?.focus();
  };

  // Adjust internal digits during render when external value prop changes
  const [prevValue, setPrevValue] = React.useState(value);
  if (value !== prevValue) {
    setPrevValue(value);
    const clean = (value || "").replace(/\D/g, "").slice(0, 13);
    const arr = Array(13).fill("");
    clean.split("").forEach((d, i) => {
      arr[i] = d;
    });
    setDigits(arr);
  }

  const update = (next: string[]) => {
    setDigits(next);
    onChange?.(next.join(""));
  };

  /**
   * Intelligently fills the 13 boxes from any text string.
   * Strips hyphens, spaces, and non-digits.
   */
  const fillFromText = (raw: string, preferStartIndex = 0) => {
    const incomingDigits = (raw || "").replace(/\D/g, "");
    if (!incomingDigits) return false;

    // If pasted string has 13 digits (or 10+ digits), always populate from box 0
    const startIndex = incomingDigits.length >= 10 ? 0 : preferStartIndex;
    const next = [...digits];
    const chars = incomingDigits.slice(0, 13 - startIndex).split("");
    chars.forEach((char, offset) => {
      next[startIndex + offset] = char;
    });
    update(next);

    const joined = next.join("");
    if (joined.length === 13) {
      onComplete?.(joined);
    }

    const target = Math.min(startIndex + chars.length - 1, 12);
    focusActiveInput(target);
    return true;
  };

  const handlePaste = (
    index: number,
    event: React.ClipboardEvent<HTMLInputElement>
  ) => {
    event.preventDefault();
    const pastedText = event.clipboardData.getData("text");
    if (fillFromText(pastedText, index)) {
      setFeedback("วางเลขบัตรแล้ว!");
      setTimeout(() => setFeedback(""), 1800);
    }
  };

  const handleChange = (index: number, raw: string) => {
    const incoming = raw.replace(/\D/g, "");

    // If more than 1 digit typed or pasted into input
    if (incoming.length > 1) {
      fillFromText(incoming, index);
      return;
    }

    const next = [...digits];
    if (!incoming) {
      next[index] = "";
      update(next);
      return;
    }

    next[index] = incoming;
    update(next);

    const joined = next.join("");
    if (joined.length === 13) {
      onComplete?.(joined);
    }

    if (index < 12) {
      refs.current[index + 1]?.focus();
    }
  };

  const handleKeyDown = (
    index: number,
    event: React.KeyboardEvent<HTMLInputElement>
  ) => {
    if (event.key === "Enter") {
      event.preventDefault();
      onEnter?.(digits.join(""));
      return;
    }
    if (event.key === "Backspace" && !digits[index] && index > 0) {
      const next = [...digits];
      next[index - 1] = "";
      update(next);
      refs.current[index - 1]?.focus();
      event.preventDefault();
      return;
    }
    if (event.key === "ArrowLeft" && index > 0) {
      refs.current[index - 1]?.focus();
    }
    if (event.key === "ArrowRight" && index < 12) {
      refs.current[index + 1]?.focus();
    }
  };

  const handlePasteFromClipboard = async () => {
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.readText) {
        const text = await navigator.clipboard.readText();
        if (text && fillFromText(text, 0)) {
          setFeedback("วางเลขบัตรแล้ว!");
          setTimeout(() => setFeedback(""), 1800);
          return;
        }
      }
    } catch {
      // If permission is denied or blocked, prompt user
    }

    const manual = window.prompt("กรุณาวางเลขประจำตัวประชาชน (13 หลัก):");
    if (manual && fillFromText(manual, 0)) {
      setFeedback("วางเลขบัตรแล้ว!");
      setTimeout(() => setFeedback(""), 1800);
    }
  };

  const handleClear = () => {
    const empty = Array(13).fill("");
    update(empty);
    onClear?.();
    focusActiveInput(0);
  };

  const joinedDigits = digits.join("");
  const digitCount = joinedDigits.length;
  const formattedMobileValue = formatThaiIdCardProgressive(joinedDigits, true);
  const hasAnyDigit = digits.some(Boolean);

  const handleMobileChange = (raw: string) => {
    const clean = raw.replace(/\D/g, "").slice(0, 13);
    const next = Array(13).fill("");
    clean.split("").forEach((d, i) => {
      next[i] = d;
    });
    update(next);
    if (clean.length === 13 && joinedDigits !== clean) {
      onComplete?.(clean);
    }
  };

  const handleMobilePaste = (event: React.ClipboardEvent<HTMLInputElement>) => {
    event.preventDefault();
    const pastedText = event.clipboardData.getData("text");
    if (fillFromText(pastedText, 0)) {
      setFeedback("วางเลขบัตรแล้ว!");
      setTimeout(() => setFeedback(""), 1800);
    }
  };

  const handleMobileKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      onEnter?.(joinedDigits);
    }
  };

  return (
    <div className="flex w-full flex-col items-stretch sm:items-center gap-1.5">
      {/* Mobile (< 640px): single full-width auto-formatted input */}
      <div className="relative block sm:hidden w-full">
        <input
          ref={mobileInputRef}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          maxLength={17}
          value={formattedMobileValue}
          disabled={disabled}
          placeholder="X-XXXX-XXXXX-XX-X"
          aria-label="หมายเลขบัตรประจำตัวประชาชน 13 หลัก"
          onChange={(e) => handleMobileChange(e.target.value)}
          onPaste={handleMobilePaste}
          onKeyDown={handleMobileKeyDown}
          className={`h-11 w-full rounded-lg border pl-3.5 pr-14 font-mono text-[16px] font-semibold tracking-wider text-[#1f2937] placeholder:font-sans placeholder:text-[14px] placeholder:font-normal placeholder:tracking-normal placeholder:text-[#94a3b8] transition-all focus:border-[#1e3a8a] focus:outline-none focus:ring-2 focus:ring-[#1e3a8a]/20 disabled:bg-[#f3f4f6] ${
            tone === "highlight"
              ? "border-[#d5cb84] bg-[#fff8ba]"
              : "border-[#d1d5db] bg-white"
          }`}
        />
        <span
          className={`pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md px-1.5 py-0.5 text-[11px] font-bold ${
            digitCount === 13
              ? "bg-emerald-50 text-emerald-700"
              : digitCount > 0
                ? "bg-amber-50 text-amber-700"
                : "bg-slate-100 text-slate-500"
          }`}
        >
          {digitCount}/13
        </span>
      </div>

      {/* Desktop / Tablet (>= 640px): 13 separate boxes (1-4-5-2-1) */}
      <div
        className={`hidden sm:flex min-w-0 items-center gap-1 pb-0.5 ${
          className ?? ""
        }`}
      >
        {digits.map((digit, index) => (
          <React.Fragment key={index}>
            {separator &&
              (index === 1 ||
                index === 5 ||
                index === 10 ||
                index === 12) && (
                <span className="px-0.5 text-[13px] font-bold text-[#94a3b8] select-none">
                  -
                </span>
              )}
            <input
              ref={(el) => {
                refs.current[index] = el;
              }}
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={digit}
              disabled={disabled}
              onChange={(e) => handleChange(index, e.target.value)}
              onPaste={(e) => handlePaste(index, e)}
              onKeyDown={(e) => handleKeyDown(index, e)}
              onFocus={(e) => e.target.select()}
              className={`h-[34px] w-[28px] shrink-0 border text-center text-[13px] font-semibold text-[#1f2937] transition-all focus:border-[#1e3a8a] focus:outline-none focus:ring-2 focus:ring-[#1e3a8a]/20 disabled:bg-[#f3f4f6] ${
                tone === "highlight"
                  ? "rounded-[5px] border-[#d5cb84] bg-[#fff8ba]"
                  : "rounded-[3px] border-[#d1d5db] bg-white"
              }`}
            />
          </React.Fragment>
        ))}
      </div>

      {showActions && (
        <div className="flex items-center justify-center gap-2 text-[11px] sm:text-[10.5px]">
          <button
            type="button"
            onClick={handlePasteFromClipboard}
            className="inline-flex items-center gap-1 rounded-[4px] border border-[#cbd5e1] bg-white px-2 py-0.5 font-semibold text-[#1e3a8a] shadow-2xs transition hover:border-[#1e3a8a] hover:bg-[#eff6ff]"
            title="วางเลขบัตรประชาชนจากคลิปบอร์ด (จะกรอกลง 13 ช่องอัตโนมัติ)"
          >
            <svg
              className="h-3.5 w-3.5"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"
              />
            </svg>
            <span>{feedback || "วางเลขบัตร"}</span>
          </button>

          {hasAnyDigit && (
            <button
              type="button"
              onClick={handleClear}
              className="inline-flex items-center gap-0.5 rounded-[4px] border border-[#e2e8f0] bg-white px-1.5 py-0.5 text-[#64748b] transition hover:border-[#cbd5e1] hover:bg-[#f8fafc] hover:text-[#0f172a]"
              title="ล้างตัวเลขทั้งหมด"
            >
              <span>✕</span>
              <span>ล้าง</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
