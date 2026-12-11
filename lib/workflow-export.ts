import type { WorkflowPhaseId, WorkflowStep } from "@/lib/workflow";

export const WORKFLOW_EXPORT_FONT_FAMILY =
  "'Kanit', 'Sarabun', 'Noto Sans Thai', 'Segoe UI', sans-serif";

export type PngExportPreset = "a4-landscape" | "a4-portrait" | "auto";
export type ExportDiagramOrientation =
  | "horizontal"
  | "horizontal-2row"
  | "vertical";

export interface PngExportPresetOption {
  id: PngExportPreset;
  label: string;
  description: string;
  badge?: string;
}

export const PNG_EXPORT_PRESET_OPTIONS: PngExportPresetOption[] = [
  {
    id: "a4-landscape",
    label: "A4 แนวนอน (297×210 มม.)",
    description: "จัดผังแนวนอนเต็ม 1 หน้า (แบ่ง 2 แถวอัตโนมัติ) · 300 DPI",
    badge: "แนะนำ",
  },
  {
    id: "a4-portrait",
    label: "A4 แนวตั้ง (210×297 มม.)",
    description: "จัดผังแนวตั้งพอดี 1 หน้า · 300 DPI",
  },
  {
    id: "auto",
    label: "ขนาดจริงตามผัง (Auto)",
    description: "ตามมุมมองบนจอ ความละเอียดเต็มสำหรับซูม",
  },
];

export interface PngExportFrameSpec {
  preset: PngExportPreset;
  svgWidth: number;
  svgHeight: number;
  canvasWidth: number;
  canvasHeight: number;
  marginX: number;
  marginY: number;
  headerHeight: number;
  footerHeight: number;
  diagramScale: number;
  diagramOffsetX: number;
  diagramOffsetY: number;
  pageLabel: string;
  badgeText: string;
}

const A4_FRAMES: Record<
  Exclude<PngExportPreset, "auto">,
  {
    svgWidth: number;
    svgHeight: number;
    canvasWidth: number;
    canvasHeight: number;
    marginX: number;
    marginY: number;
    headerHeight: number;
    footerHeight: number;
    contentGap: number;
    pageLabel: string;
    badgeText: string;
  }
> = {
  "a4-landscape": {
    svgWidth: 1754,
    svgHeight: 1240,
    canvasWidth: 3508,
    canvasHeight: 2480,
    marginX: 48,
    marginY: 44,
    headerHeight: 84,
    footerHeight: 34,
    contentGap: 18,
    pageLabel: "A4 แนวนอน (297×210 มม.)",
    badgeText: "A4 แนวนอน",
  },
  "a4-portrait": {
    svgWidth: 1240,
    svgHeight: 1754,
    canvasWidth: 2480,
    canvasHeight: 3508,
    marginX: 44,
    marginY: 48,
    headerHeight: 84,
    footerHeight: 34,
    contentGap: 18,
    pageLabel: "A4 แนวตั้ง (210×297 มม.)",
    badgeText: "A4 แนวตั้ง",
  },
};

export interface PhaseWidthItem {
  phaseId: WorkflowPhaseId;
  width: number;
  stepCount: number;
}

/** Split ordered phases into two horizontal rows minimizing peak row width and width imbalance. */
export function splitPhasesIntoTwoBalancedRows(
  phaseWidths: PhaseWidthItem[],
  phaseGapX = 56
): {
  topPhaseIds: WorkflowPhaseId[];
  bottomPhaseIds: WorkflowPhaseId[];
} {
  if (phaseWidths.length <= 1) {
    return {
      topPhaseIds: phaseWidths.map((p) => p.phaseId),
      bottomPhaseIds: [],
    };
  }

  const measureRowWidth = (items: PhaseWidthItem[]): number => {
    if (items.length === 0) return 0;
    let sum = 0;
    for (const item of items) sum += item.width;
    return sum + (items.length - 1) * phaseGapX;
  };

  let bestK = 1;
  let bestPeak = Infinity;
  let bestDiff = Infinity;

  for (let k = 1; k < phaseWidths.length; k++) {
    const topW = measureRowWidth(phaseWidths.slice(0, k));
    const botW = measureRowWidth(phaseWidths.slice(k));
    const peak = Math.max(topW, botW);
    const diff = Math.abs(topW - botW);
    if (peak < bestPeak - 0.5 || (Math.abs(peak - bestPeak) <= 0.5 && diff < bestDiff)) {
      bestPeak = peak;
      bestDiff = diff;
      bestK = k;
    }
  }

  return {
    topPhaseIds: phaseWidths.slice(0, bestK).map((p) => p.phaseId),
    bottomPhaseIds: phaseWidths.slice(bestK).map((p) => p.phaseId),
  };
}

/** Return true when an A4 Landscape export benefits from 2-row horizontal balancing. */
export function shouldUseTwoRowHorizontalExport(
  steps: WorkflowStep[],
  preset: PngExportPreset
): boolean {
  if (preset !== "a4-landscape") return false;
  if (steps.length < 5) return false;
  const distinctPhases = new Set(steps.map((s) => s.phase));
  return distinctPhases.size >= 2;
}

/** Resolve which diagram orientation maximizes readability for the selected PNG preset. */
export function resolveExportDiagramOrientation(
  preset: PngExportPreset,
  currentOrientation: ExportDiagramOrientation,
  steps?: WorkflowStep[]
): ExportDiagramOrientation {
  if (preset === "a4-landscape") {
    return steps && shouldUseTwoRowHorizontalExport(steps, preset)
      ? "horizontal-2row"
      : "horizontal";
  }
  if (preset === "a4-portrait") return "vertical";
  return currentOrientation;
}

/** Build a sanitized download filename matching the chosen PNG export preset. */
export function buildFlowchartPngFilename(
  fiscalYearBE: string,
  preset: PngExportPreset
): string {
  const sanitized = String(fiscalYearBE || "")
    .trim()
    .replace(/[^0-9A-Za-z_-]+/g, "");
  const year = sanitized || "SAT";
  if (preset === "a4-landscape") {
    return `SAT-Flowchart-${year}-A4-Landscape.png`;
  }
  if (preset === "a4-portrait") {
    return `SAT-Flowchart-${year}-A4-Portrait.png`;
  }
  return `SAT-Flowchart-${year}.png`;
}

/** Compute crisp 300 DPI SVG viewBox, pixel canvas dimensions, and centered diagram transform. */
export function computePngExportFrame(
  layoutWidth: number,
  layoutHeight: number,
  preset: PngExportPreset
): PngExportFrameSpec {
  const safeW =
    Number.isFinite(layoutWidth) && layoutWidth > 0 ? layoutWidth : 820;
  const safeH =
    Number.isFinite(layoutHeight) && layoutHeight > 0 ? layoutHeight : 420;

  if (preset === "auto") {
    const headerHeight = 86;
    const footerHeight = 36;
    const svgWidth = Math.max(safeW, 820);
    const svgHeight = safeH + headerHeight + footerHeight;
    // Clamp max canvas edge to 12000px so huge expanded diagrams stay within browser canvas limits.
    const pixelScale = Math.min(2, 12000 / Math.max(svgWidth, svgHeight));
    return {
      preset,
      svgWidth,
      svgHeight,
      canvasWidth: Math.max(1, Math.round(svgWidth * pixelScale)),
      canvasHeight: Math.max(1, Math.round(svgHeight * pixelScale)),
      marginX: 0,
      marginY: 0,
      headerHeight,
      footerHeight,
      diagramScale: 1,
      diagramOffsetX: (svgWidth - safeW) / 2,
      diagramOffsetY: headerHeight,
      pageLabel: "ขนาดจริงตามผัง",
      badgeText: "",
    };
  }

  const cfg = A4_FRAMES[preset];
  const availW = cfg.svgWidth - cfg.marginX * 2;
  const availH =
    cfg.svgHeight -
    cfg.marginY * 2 -
    cfg.headerHeight -
    cfg.footerHeight -
    cfg.contentGap * 2;
  const diagramScale = Math.min(1.25, availW / safeW, availH / safeH);
  const diagramOffsetX = cfg.marginX + (availW - safeW * diagramScale) / 2;
  const diagramOffsetY =
    cfg.marginY +
    cfg.headerHeight +
    cfg.contentGap +
    (availH - safeH * diagramScale) / 2;

  return {
    preset,
    svgWidth: cfg.svgWidth,
    svgHeight: cfg.svgHeight,
    canvasWidth: cfg.canvasWidth,
    canvasHeight: cfg.canvasHeight,
    marginX: cfg.marginX,
    marginY: cfg.marginY,
    headerHeight: cfg.headerHeight,
    footerHeight: cfg.footerHeight,
    diagramScale,
    diagramOffsetX,
    diagramOffsetY,
    pageLabel: cfg.pageLabel,
    badgeText: cfg.badgeText,
  };
}

// ---------------------------------------------------------------------------
// Multi-Page A4 Export Pack & Print Helpers
// ---------------------------------------------------------------------------

export type ExportScopeMode = "all" | "phases" | "step-range";
export type ExportChecklistMode = "current" | "collapse-all" | "expand-all";
export type ExportPaperPreset = "a4-landscape" | "a4-portrait";
export type ExportPackTemplateId =
  | "standard-3page"
  | "by-phase"
  | "overview-only";

export interface ExportPageConfig {
  id: string;
  title: string;
  scopeMode: ExportScopeMode;
  selectedPhases: WorkflowPhaseId[];
  stepStart: number;
  stepEnd: number;
  checklistMode: ExportChecklistMode;
  paperPreset: ExportPaperPreset;
}

export interface PrintableA4SvgPage {
  svg: string;
  paperPreset: ExportPaperPreset;
  pageNumber: number;
  totalPages: number;
  title: string;
}

export const EXPORT_PHASE_META: Array<{
  id: WorkflowPhaseId;
  shortTitle: string;
  title: string;
}> = [
  { id: "prepare", shortTitle: "ระยะที่ 1", title: "เตรียมการและขออนุมัติโครงการ" },
  {
    id: "recruit",
    shortTitle: "ระยะที่ 2",
    title: "รับสมัคร ตรวจคุณสมบัติ และประกาศผล",
  },
  { id: "execute", shortTitle: "ระยะที่ 3", title: "ดำเนินการจัดอบรม" },
  { id: "closeout", shortTitle: "ระยะที่ 4", title: "ประเมินผล เบิกจ่าย และปิดโครงการ" },
];

export const EXPORT_PACK_TEMPLATES: Array<{
  id: ExportPackTemplateId;
  label: string;
  description: string;
  badge?: string;
}> = [
  {
    id: "standard-3page",
    label: "ชุดมาตรฐาน 3 หน้า",
    description: "หน้า 1 ภาพรวม · หน้า 2 ระยะ 1–2 · หน้า 3 ระยะ 3–4 (ขยายรายการย่อย)",
    badge: "แนะนำ",
  },
  {
    id: "by-phase",
    label: "เจาะลึกทีละระยะ (สูงสุด 5 หน้า)",
    description: "หน้า 1 ภาพรวม + แยกขยายรายละเอียดระยะละ 1 หน้าเต็ม",
  },
  {
    id: "overview-only",
    label: "หน้าเดียว (ภาพรวมทั้งโครงการ)",
    description: "สรุปทุกระยะลง A4 1 แผ่น ตามสถานะการขยายบนจอ",
  },
];

function getSortedStepBounds(steps: WorkflowStep[]): {
  minOrder: number;
  maxOrder: number;
} {
  if (steps.length === 0) return { minOrder: 1, maxOrder: 1 };
  let minOrder = steps[0].order;
  let maxOrder = steps[0].order;
  for (const s of steps) {
    if (s.order < minOrder) minOrder = s.order;
    if (s.order > maxOrder) maxOrder = s.order;
  }
  return { minOrder, maxOrder };
}

function makeExportPageId(seed: string): string {
  const rand = Math.random().toString(36).slice(2, 7);
  return `exp-${seed}-${Date.now().toString(36)}-${rand}`;
}

/** Build preset multi-page A4 configurations matched to the current workflow steps. */
export function createExportPackPages(
  template: ExportPackTemplateId,
  steps: WorkflowStep[]
): ExportPageConfig[] {
  const { minOrder, maxOrder } = getSortedStepBounds(steps);

  if (template === "overview-only") {
    return [
      {
        id: makeExportPageId("p1"),
        title: "ภาพรวมทุกระยะ",
        scopeMode: "all",
        selectedPhases: EXPORT_PHASE_META.map((p) => p.id),
        stepStart: minOrder,
        stepEnd: maxOrder,
        checklistMode: "current",
        paperPreset: "a4-landscape",
      },
    ];
  }

  if (template === "by-phase") {
    const pages: ExportPageConfig[] = [
      {
        id: makeExportPageId("ov"),
        title: "ภาพรวมทุกระยะ",
        scopeMode: "all",
        selectedPhases: EXPORT_PHASE_META.map((p) => p.id),
        stepStart: minOrder,
        stepEnd: maxOrder,
        checklistMode: "collapse-all",
        paperPreset: "a4-landscape",
      },
    ];
    for (const phase of EXPORT_PHASE_META) {
      const phaseSteps = steps
        .filter((s) => s.phase === phase.id)
        .sort((a, b) => a.order - b.order);
      if (phaseSteps.length === 0) continue;
      pages.push({
        id: makeExportPageId(phase.id),
        title: `${phase.shortTitle}: ${phase.title}`,
        scopeMode: "phases",
        selectedPhases: [phase.id],
        stepStart: phaseSteps[0].order,
        stepEnd: phaseSteps[phaseSteps.length - 1].order,
        checklistMode: "expand-all",
        paperPreset: phaseSteps.length <= 2 ? "a4-portrait" : "a4-landscape",
      });
    }
    return pages;
  }

  // standard-3page
  const overviewPage: ExportPageConfig = {
    id: makeExportPageId("std1"),
    title: "ภาพรวมทุกระยะ",
    scopeMode: "all",
    selectedPhases: EXPORT_PHASE_META.map((p) => p.id),
    stepStart: minOrder,
    stepEnd: maxOrder,
    checklistMode: "collapse-all",
    paperPreset: "a4-landscape",
  };
  const mid1Phases: WorkflowPhaseId[] = ["prepare", "recruit"];
  const mid2Phases: WorkflowPhaseId[] = ["execute", "closeout"];
  const group1Steps = steps
    .filter((s) => mid1Phases.includes(s.phase))
    .sort((a, b) => a.order - b.order);
  const group2Steps = steps
    .filter((s) => mid2Phases.includes(s.phase))
    .sort((a, b) => a.order - b.order);

  const result: ExportPageConfig[] = [overviewPage];
  if (group1Steps.length > 0) {
    result.push({
      id: makeExportPageId("std2"),
      title: "ระยะที่ 1–2 (เจาะลึกรายการย่อย)",
      scopeMode: "phases",
      selectedPhases: mid1Phases,
      stepStart: group1Steps[0].order,
      stepEnd: group1Steps[group1Steps.length - 1].order,
      checklistMode: "expand-all",
      paperPreset: "a4-landscape",
    });
  }
  if (group2Steps.length > 0) {
    result.push({
      id: makeExportPageId("std3"),
      title: "ระยะที่ 3–4 (เจาะลึกรายการย่อย)",
      scopeMode: "phases",
      selectedPhases: mid2Phases,
      stepStart: group2Steps[0].order,
      stepEnd: group2Steps[group2Steps.length - 1].order,
      checklistMode: "expand-all",
      paperPreset: "a4-landscape",
    });
  }
  return result;
}

/** Create a new custom page appended to an existing multi-page export pack. */
export function createCustomExportPage(
  existingPages: ExportPageConfig[],
  steps: WorkflowStep[]
): ExportPageConfig {
  const { minOrder, maxOrder } = getSortedStepBounds(steps);
  const lastPage = existingPages[existingPages.length - 1];
  let nextStart = minOrder;
  let nextEnd = maxOrder;
  if (lastPage) {
    const lastFiltered = filterStepsForExportPage(steps, lastPage);
    if (lastFiltered.length > 0) {
      const lastOrder = lastFiltered[lastFiltered.length - 1].order;
      if (lastOrder < maxOrder) {
        nextStart = lastOrder + 1;
        nextEnd = maxOrder;
      }
    }
  }
  return {
    id: makeExportPageId(`c${existingPages.length + 1}`),
    title: `ขั้นตอน #${nextStart}–#${nextEnd}`,
    scopeMode: "step-range",
    selectedPhases: EXPORT_PHASE_META.map((p) => p.id),
    stepStart: nextStart,
    stepEnd: nextEnd,
    checklistMode: "expand-all",
    paperPreset: "a4-landscape",
  };
}

/** Return sorted workflow steps matching a given page's scope filter. */
export function filterStepsForExportPage(
  steps: WorkflowStep[],
  page: ExportPageConfig
): WorkflowStep[] {
  const sorted = [...steps].sort((a, b) => a.order - b.order);
  if (page.scopeMode === "all") {
    return sorted;
  }
  if (page.scopeMode === "phases") {
    const phaseSet = new Set(page.selectedPhases);
    return sorted.filter((s) => phaseSet.has(s.phase));
  }
  const lo = Math.min(page.stepStart, page.stepEnd);
  const hi = Math.max(page.stepStart, page.stepEnd);
  return sorted.filter((s) => s.order >= lo && s.order <= hi);
}

/** Determine which step checklist trees should be expanded on this export page. */
export function resolveExpandedIdsForExportPage(
  filteredSteps: WorkflowStep[],
  checklistMode: ExportChecklistMode,
  currentExpandedIds: Set<string>
): Set<string> {
  if (checklistMode === "collapse-all") {
    return new Set();
  }
  if (checklistMode === "expand-all") {
    return new Set(
      filteredSteps.filter((s) => s.checklist.length > 0).map((s) => s.id)
    );
  }
  return new Set(
    filteredSteps.filter((s) => currentExpandedIds.has(s.id)).map((s) => s.id)
  );
}

function formatStepOrderList(orders: number[]): string {
  if (orders.length === 0) return "";
  const sorted = [...orders].sort((a, b) => a - b);
  const segments: string[] = [];
  let start = sorted[0];
  let prev = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === prev + 1) {
      prev = sorted[i];
    } else {
      segments.push(start === prev ? `#${start}` : `#${start}–#${prev}`);
      start = sorted[i];
      prev = sorted[i];
    }
  }
  segments.push(start === prev ? `#${start}` : `#${start}–#${prev}`);
  return segments.join(", ");
}

/** Build a concise human-readable Thai scope summary for page headers and cards. */
export function describeExportPageScope(
  page: ExportPageConfig,
  filteredSteps: WorkflowStep[],
  totalStepCount: number
): string {
  if (filteredSteps.length === 0) {
    return "ยังไม่มีขั้นตอนในช่วงที่เลือก";
  }
  const rangeText = formatStepOrderList(filteredSteps.map((s) => s.order));
  if (page.scopeMode === "all") {
    return `ภาพรวมทุกระยะ (ขั้นตอน ${rangeText})`;
  }
  if (page.scopeMode === "phases") {
    const phaseLabels = EXPORT_PHASE_META.filter((p) =>
      page.selectedPhases.includes(p.id)
    ).map((p) => p.shortTitle);
    const label =
      phaseLabels.length > 0 ? phaseLabels.join(", ") : "ช่วงที่เลือก";
    return `${label} (ขั้นตอน ${rangeText} จาก ${totalStepCount} ขั้นตอน)`;
  }
  return `ขั้นตอน ${rangeText} (จากทั้งหมด ${totalStepCount} ขั้นตอน)`;
}

/** Build a sanitized PNG filename for one page inside a multi-page export pack. */
export function buildMultiPagePngFilename(
  fiscalYearBE: string,
  pageNumber: number,
  totalPages: number,
  paperPreset: ExportPaperPreset
): string {
  const sanitized = String(fiscalYearBE || "")
    .trim()
    .replace(/[^0-9A-Za-z_-]+/g, "");
  const year = sanitized || "SAT";
  const orientLabel =
    paperPreset === "a4-landscape" ? "A4-Landscape" : "A4-Portrait";
  return `SAT-Flowchart-${year}-Page${pageNumber}of${totalPages}-${orientLabel}.png`;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// ---------------------------------------------------------------------------
// Thai Grapheme / Word-Safe Wrapping & Embedded Kanit Font Support
// ---------------------------------------------------------------------------

const THAI_COMBINING_MARK_RE = /[\u0E31\u0E34-\u0E3A\u0E47-\u0E4E\uFE0F]/g;
const THAI_COMBINING_MARK_START_RE = /^[\u0E31\u0E34-\u0E3A\u0E47-\u0E4E\uFE0F]/;

/** Count visual characters excluding zero-width Thai combining vowels/tone marks. */
export function visualThaiLength(text: string): number {
  if (!text) return 0;
  return Array.from(text.replace(THAI_COMBINING_MARK_RE, "")).length;
}

function splitThaiGraphemes(text: string): string[] {
  if (!text) return [];
  const rawTokens: string[] = [];
  if (typeof Intl !== "undefined" && typeof Intl.Segmenter === "function") {
    const seg = new Intl.Segmenter("th", { granularity: "grapheme" });
    for (const part of seg.segment(text)) {
      rawTokens.push(part.segment);
    }
  } else {
    const matches = text.match(
      /[^\u0E31\u0E34-\u0E3A\u0E47-\u0E4E\uFE0F][\u0E31\u0E34-\u0E3A\u0E47-\u0E4E\uFE0F]*|[\u0E31\u0E34-\u0E3A\u0E47-\u0E4E\uFE0F]+/g
    );
    if (matches) rawTokens.push(...matches);
  }
  const merged: string[] = [];
  for (const token of rawTokens) {
    if (THAI_COMBINING_MARK_START_RE.test(token) && merged.length > 0) {
      merged[merged.length - 1] += token;
    } else {
      merged.push(token);
    }
  }
  return merged;
}

function splitThaiWords(text: string): string[] {
  if (!text) return [];
  const rawTokens: string[] = [];
  if (typeof Intl !== "undefined" && typeof Intl.Segmenter === "function") {
    const seg = new Intl.Segmenter("th", { granularity: "word" });
    for (const part of seg.segment(text)) {
      rawTokens.push(part.segment);
    }
  } else {
    return splitThaiGraphemes(text);
  }
  const merged: string[] = [];
  for (const token of rawTokens) {
    if (THAI_COMBINING_MARK_START_RE.test(token) && merged.length > 0) {
      merged[merged.length - 1] += token;
    } else {
      merged.push(token);
    }
  }
  return merged;
}

/** Truncate Thai text at visual grapheme boundaries so combining marks never detach. */
export function truncateThaiText(
  text: string,
  maxVisualChars: number
): string {
  const clean = text.trim();
  if (!clean) return "";
  const limit = Math.max(1, maxVisualChars);
  if (visualThaiLength(clean) <= limit) return clean;
  if (limit === 1) return "…";

  const graphemes = splitThaiGraphemes(clean);
  let out = "";
  let count = 0;
  for (const g of graphemes) {
    const gLen = visualThaiLength(g);
    if (count + gLen > limit - 1) break;
    out += g;
    count += gLen;
  }
  return `${out.trimEnd()}…`;
}

/** Wrap Thai text onto lines by word boundaries without severing vowels/tone marks. */
export function wrapThaiTextLines(
  text: string,
  maxVisualChars: number,
  maxLines: number
): string[] {
  const clean = text.trim().replace(/\s+/g, " ");
  if (!clean || maxLines <= 0) return [];
  const limit = Math.max(4, maxVisualChars);
  const words = splitThaiWords(clean);
  const lines: string[] = [];
  let current = "";

  const pushCurrent = () => {
    const trimmed = current.trim();
    if (trimmed) lines.push(trimmed);
    current = "";
  };

  for (let wi = 0; wi < words.length; wi++) {
    const token = words[wi];
    const candidate = current ? current + token : token.trimStart();
    if (!candidate) continue;

    if (visualThaiLength(candidate) <= limit) {
      current = candidate;
      continue;
    }

    // Current line already has content and reached last allowed line -> append rest & truncate cleanly.
    if (lines.length === maxLines - 1) {
      const remainder = (current + words.slice(wi).join("")).trim();
      lines.push(truncateThaiText(remainder, limit));
      current = "";
      break;
    }

    if (current.trim()) {
      pushCurrent();
      const freshToken = token.trimStart();
      if (!freshToken) continue;
      if (visualThaiLength(freshToken) <= limit) {
        current = freshToken;
        continue;
      }
    }

    // Single long word exceeding line limit -> break cleanly on grapheme boundaries.
    const graphemes = splitThaiGraphemes(token.trimStart());
    let chunk = "";
    let gi = 0;
    while (gi < graphemes.length) {
      const g = graphemes[gi];
      if (visualThaiLength(chunk + g) <= limit || !chunk) {
        chunk += g;
        gi++;
      } else if (lines.length === maxLines - 1) {
        const tail =
          chunk + graphemes.slice(gi).join("") + words.slice(wi + 1).join("");
        lines.push(truncateThaiText(tail.trim(), limit));
        chunk = "";
        current = "";
        wi = words.length;
        break;
      } else {
        lines.push(chunk.trimEnd());
        chunk = "";
      }
    }
    if (wi < words.length) {
      current = chunk;
    }
  }

  if (current.trim() && lines.length < maxLines) {
    lines.push(truncateThaiText(current.trim(), limit));
  }

  return lines.slice(0, maxLines);
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(
      ...bytes.subarray(i, Math.min(i + chunkSize, bytes.length))
    );
  }
  return btoa(binary);
}

let cachedKanitFontCssPromise: Promise<string> | null = null;

/** Collect same-origin Kanit woff2 @font-face rules as base64 CSS for standalone SVG/Print rendering. */
export function loadEmbeddedKanitFontCss(): Promise<string> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return Promise.resolve("");
  }
  if (cachedKanitFontCssPromise) {
    return cachedKanitFontCssPromise;
  }

  cachedKanitFontCssPromise = (async () => {
    try {
      const entries: Array<{
        weight: string;
        style: string;
        unicodeRange: string;
        href: string;
      }> = [];
      const seenKeys = new Set<string>();
      const allowedWeights = new Set(["400", "500", "600", "700"]);

      for (const sheet of Array.from(document.styleSheets)) {
        let rules: CSSRuleList;
        try {
          rules = sheet.cssRules;
        } catch {
          continue;
        }
        const baseHref = sheet.href || window.location.href;
        for (const rule of Array.from(rules)) {
          if (rule.type !== 5) continue; // CSSRule.FONT_FACE_RULE
          const ffRule = rule as CSSFontFaceRule;
          const styleDecl = ffRule.style;
          const family = styleDecl.getPropertyValue("font-family");
          if (!/kanit/i.test(family) || /fallback/i.test(family)) continue;

          const weight = styleDecl.getPropertyValue("font-weight").trim() || "400";
          if (!allowedWeights.has(weight)) continue;

          const srcText = styleDecl.getPropertyValue("src");
          const urlMatches = Array.from(
            srcText.matchAll(/url\(["']?([^"')]+)["']?\)/g)
          );
          let woff2Url = "";
          for (const m of urlMatches) {
            const candidate = m[1];
            if (candidate && /\.woff2(?:[?#].*)?$/i.test(candidate)) {
              woff2Url = candidate;
              break;
            }
          }
          if (!woff2Url) continue;

          let resolved: URL;
          try {
            resolved = new URL(woff2Url, baseHref);
          } catch {
            continue;
          }
          if (resolved.origin !== window.location.origin) continue;

          const unicodeRange =
            styleDecl.getPropertyValue("unicode-range").trim() || "";
          const fontStyle =
            styleDecl.getPropertyValue("font-style").trim() || "normal";
          const dedupeKey = `${weight}|${unicodeRange}|${resolved.href}`;
          if (seenKeys.has(dedupeKey)) continue;
          seenKeys.add(dedupeKey);

          entries.push({
            weight,
            style: fontStyle,
            unicodeRange,
            href: resolved.href,
          });
        }
      }

      if (entries.length === 0) {
        cachedKanitFontCssPromise = null;
        return "";
      }

      const dataUrlCache = new Map<string, string>();
      const cssChunks = await Promise.all(
        entries.map(async (entry) => {
          try {
            let dataUrl = dataUrlCache.get(entry.href);
            if (!dataUrl) {
              const res = await fetch(entry.href, { credentials: "same-origin" });
              if (!res.ok) return "";
              const buf = await res.arrayBuffer();
              dataUrl = `data:font/woff2;base64,${arrayBufferToBase64(buf)}`;
              dataUrlCache.set(entry.href, dataUrl);
            }
            const rangeLine = entry.unicodeRange
              ? `unicode-range:${entry.unicodeRange};`
              : "";
            return `@font-face{font-family:'Kanit';font-style:${entry.style};font-weight:${entry.weight};font-display:swap;src:url('${dataUrl}') format('woff2');${rangeLine}}`;
          } catch {
            return "";
          }
        })
      );

      const combined = cssChunks.filter(Boolean).join("\n");
      if (!combined) {
        cachedKanitFontCssPromise = null;
      }
      return combined;
    } catch {
      cachedKanitFontCssPromise = null;
      return "";
    }
  })();

  return cachedKanitFontCssPromise;
}

/** Compile multiple rendered A4 vector SVGs into one standalone multi-page print/PDF HTML document. */
export function buildMultiPagePrintHtml(
  pages: PrintableA4SvgPage[],
  documentTitle: string,
  embeddedFontCss = ""
): string {
  const safeTitle = escapeHtml(documentTitle || "แผนผังขั้นตอนการดำเนินงาน (A4)");
  const defaultOrientation =
    pages[0]?.paperPreset === "a4-portrait" ? "portrait" : "landscape";

  const sheetBlocks = pages
    .map(
      (page) => `<section class="print-sheet sheet-${page.paperPreset}" aria-label="${escapeHtml(
        page.title
      )}">${page.svg}</section>`
    )
    .join("\n");

  return `<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="utf-8" />
  <title>${safeTitle}</title>
  <style>
${embeddedFontCss ? `    ${embeddedFontCss}\n` : ""}    @page {
      size: A4 ${defaultOrientation};
      margin: 0;
    }
    @page a4-landscape {
      size: A4 landscape;
      margin: 0;
    }
    @page a4-portrait {
      size: A4 portrait;
      margin: 0;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    html, body {
      margin: 0;
      padding: 0;
      background: #e2e8f0;
      font-family: ${WORKFLOW_EXPORT_FONT_FAMILY};
      color: #0f172a;
    }
    .no-print {
      position: sticky;
      top: 0;
      z-index: 50;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      background: #16265E;
      color: #ffffff;
      padding: 12px 20px;
      box-shadow: 0 4px 14px rgba(15, 23, 42, 0.2);
    }
    .no-print-title {
      font-size: 14px;
      font-weight: 700;
    }
    .no-print-tip {
      font-size: 12px;
      color: #cbd5e1;
      margin-top: 2px;
    }
    .no-print-actions {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .btn-print {
      background: #059669;
      color: #ffffff;
      border: none;
      border-radius: 8px;
      padding: 8px 16px;
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
    }
    .btn-print:hover {
      background: #047857;
    }
    .btn-close {
      background: rgba(255, 255, 255, 0.14);
      color: #ffffff;
      border: 1px solid rgba(255, 255, 255, 0.28);
      border-radius: 8px;
      padding: 8px 14px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }
    .print-stack {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 18px;
      padding: 20px 12px 32px;
    }
    .print-sheet {
      background: #ffffff;
      box-shadow: 0 10px 28px rgba(15, 23, 42, 0.16);
      overflow: hidden;
      page-break-after: always;
      break-after: page;
    }
    .print-sheet:last-child {
      page-break-after: auto;
      break-after: auto;
    }
    .sheet-a4-landscape {
      width: 297mm;
      height: 210mm;
      page: a4-landscape;
    }
    .sheet-a4-portrait {
      width: 210mm;
      height: 297mm;
      page: a4-portrait;
    }
    .print-sheet svg {
      width: 100%;
      height: 100%;
      display: block;
    }
    @media print {
      html, body {
        background: #ffffff;
      }
      .no-print {
        display: none !important;
      }
      .print-stack {
        display: block;
        padding: 0;
        gap: 0;
      }
      .print-sheet {
        box-shadow: none;
        margin: 0;
      }
    }
  </style>
</head>
<body>
  <div class="no-print">
    <div>
      <div class="no-print-title">${safeTitle} (${pages.length} หน้า A4)</div>
      <div class="no-print-tip">แนะนำ: เปิดตัวเลือก Background graphics (กราฟิกพื้นหลัง) ในหน้าต่างพิมพ์ เพื่อให้แถบหัวกระดาษสีกรมท่าครบสมบูรณ์</div>
    </div>
    <div class="no-print-actions">
      <button type="button" class="btn-print" onclick="window.print()">พิมพ์ / บันทึกเป็น PDF</button>
      <button type="button" class="btn-close" onclick="window.close()">ปิดหน้าต่าง</button>
    </div>
  </div>
  <main class="print-stack">
${sheetBlocks}
  </main>
  <script>
    window.addEventListener("load", function () {
      var ready = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
      ready.then(function () {
        setTimeout(function () {
          try {
            window.focus();
            window.print();
          } catch (e) {}
        }, 200);
      });
    });
  </script>
</body>
</html>`;
}
