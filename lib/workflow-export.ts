export type PngExportPreset = "a4-landscape" | "a4-portrait" | "auto";
export type ExportDiagramOrientation = "horizontal" | "vertical";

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
    description: "จัดผังแนวนอนพอดี 1 หน้า · 300 DPI",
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

/** Resolve which diagram orientation maximizes readability for the selected PNG preset. */
export function resolveExportDiagramOrientation(
  preset: PngExportPreset,
  currentOrientation: ExportDiagramOrientation
): ExportDiagramOrientation {
  if (preset === "a4-landscape") return "horizontal";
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
