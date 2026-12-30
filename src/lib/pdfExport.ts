/**
 * Zero-dependency client-side PDF 1.4 generator for CoachPRO 3-page executive athlete reports.
 * Produces a sharp vector `.pdf` binary using standard Helvetica Type-1 fonts and native PDF
 * drawing commands (bars, line charts, muscle splits, wellness trend, RPE bars, 28-day heatmap).
 */

import type {
  AthleteReportBundle,
  ReportHeatmapCell,
  ReportLiftPoint,
  ReportMuscleSplitItem,
  ReportSundayRpeSummary,
  ReportWeeklyVolumePoint,
  ReportWellnessPoint,
} from "@/lib/reportAnalytics";

export interface AthleteReportPdfData {
  athleteName: string;
  athleteEmail: string;
  coachName: string;
  squad: string;
  programTitle: string;
  periodLabel: string;
  generatedDate: string;
  adherencePct: number;
  workoutsCompleted: number;
  activeInjurySummary: string;
  prs: Array<{
    exercise: string;
    weight: number;
    reps: number;
    est1Rm: number;
    date: string;
    rpe?: number;
  }>;
  assessmentLines: string[];
  // Optional enriched fields (backwards-compatible with legacy callers/tests)
  biometricsLine?: string;
  goalLine?: string;
  scheduledDaysLabel?: string;
  streakDays?: number;
  windowLabel?: string;
  activeInjuries?: Array<{
    location: string;
    severity: string;
    flaggedAt?: string;
    details?: string;
  }>;
  sundayRpe?: ReportSundayRpeSummary | null;
  bundle?: AthleteReportBundle;
}

function toAsciiPdfText(raw: string): string {
  return String(raw ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

function truncate(raw: string, maxLen: number): string {
  const s = String(raw ?? "").trim();
  if (s.length <= maxLen) return s;
  return `${s.slice(0, Math.max(1, maxLen - 2))}..`;
}

function wrapText(text: string, maxChars: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    if (!line) {
      line = w;
    } else if (line.length + 1 + w.length <= maxChars) {
      line = `${line} ${w}`;
    } else {
      lines.push(line);
      line = w;
    }
  }
  if (line) lines.push(line);
  return lines;
}

const PAGE_W = 595; // A4 pt
const PAGE_H = 842; // A4 pt
const MARGIN = 40;
const CONTENT_W = PAGE_W - MARGIN * 2; // 515 pt

class PdfCanvas {
  cmds: string[] = [];

  text(x: number, y: number, str: string, size: number, bold = false, rgb = "0.1 0.1 0.12") {
    const f = bold ? "/F2" : "/F1";
    this.cmds.push(
      `${rgb} rg BT ${f} ${size} Tf 1 0 0 1 ${x.toFixed(1)} ${y.toFixed(1)} Tm (${toAsciiPdfText(str)}) Tj ET`
    );
  }

  textRight(rightX: number, y: number, str: string, size: number, bold = false, rgb = "0.1 0.1 0.12") {
    // Approximate Helvetica char width (~0.52 * size avg) for crisp right alignment
    const clean = toAsciiPdfText(str);
    const estW = clean.length * size * (bold ? 0.54 : 0.5);
    this.text(rightX - estW, y, clean, size, bold, rgb);
  }

  rect(x: number, y: number, w: number, h: number, fillRgb: string, strokeRgb?: string, lw = 0.6) {
    this.cmds.push(`${fillRgb} rg ${x.toFixed(1)} ${y.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)} re f`);
    if (strokeRgb) {
      this.cmds.push(
        `${strokeRgb} RG ${lw} w ${x.toFixed(1)} ${y.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)} re S`
      );
    }
  }

  line(x1: number, y1: number, x2: number, y2: number, rgb = "0.84 0.86 0.9", lw = 0.6, dashed = false) {
    if (dashed) this.cmds.push("[3 3] 0 d");
    this.cmds.push(
      `${rgb} RG ${lw} w ${x1.toFixed(1)} ${y1.toFixed(1)} m ${x2.toFixed(1)} ${y2.toFixed(1)} l S`
    );
    if (dashed) this.cmds.push("[] 0 d");
  }

  polyline(pts: Array<[number, number]>, rgb: string, lw = 1.6) {
    if (pts.length < 2) return;
    const path = pts
      .map(([x, y], i) => `${x.toFixed(1)} ${y.toFixed(1)} ${i === 0 ? "m" : "l"}`)
      .join(" ");
    this.cmds.push(`${rgb} RG ${lw} w ${path} S`);
  }

  polygon(pts: Array<[number, number]>, fillRgb: string) {
    if (pts.length < 3) return;
    const path = pts
      .map(([x, y], i) => `${x.toFixed(1)} ${y.toFixed(1)} ${i === 0 ? "m" : "l"}`)
      .join(" ");
    this.cmds.push(`${fillRgb} rg ${path} h f`);
  }

  dot(cx: number, cy: number, r: number, fillRgb: string, strokeRgb?: string) {
    // 4-segment cubic Bezier circle approximation
    const k = 0.5522847498 * r;
    this.cmds.push(
      `${fillRgb} rg ` +
        `${(cx + r).toFixed(1)} ${cy.toFixed(1)} m ` +
        `${(cx + r).toFixed(1)} ${(cy + k).toFixed(1)} ${(cx + k).toFixed(1)} ${(cy + r).toFixed(1)} ${cx.toFixed(1)} ${(cy + r).toFixed(1)} c ` +
        `${(cx - k).toFixed(1)} ${(cy + r).toFixed(1)} ${(cx - r).toFixed(1)} ${(cy + k).toFixed(1)} ${(cx - r).toFixed(1)} ${cy.toFixed(1)} c ` +
        `${(cx - r).toFixed(1)} ${(cy - k).toFixed(1)} ${(cx - k).toFixed(1)} ${(cy - r).toFixed(1)} ${cx.toFixed(1)} ${(cy - r).toFixed(1)} c ` +
        `${(cx + k).toFixed(1)} ${(cy - r).toFixed(1)} ${(cx + r).toFixed(1)} ${(cy - k).toFixed(1)} ${(cx + r).toFixed(1)} ${cy.toFixed(1)} c f`
    );
    if (strokeRgb) {
      this.cmds.push(
        `${strokeRgb} RG 0.8 w ` +
          `${(cx + r).toFixed(1)} ${cy.toFixed(1)} m ` +
          `${(cx + r).toFixed(1)} ${(cy + k).toFixed(1)} ${(cx + k).toFixed(1)} ${(cy + r).toFixed(1)} ${cx.toFixed(1)} ${(cy + r).toFixed(1)} c ` +
          `${(cx - k).toFixed(1)} ${(cy + r).toFixed(1)} ${(cx - r).toFixed(1)} ${(cy + k).toFixed(1)} ${(cx - r).toFixed(1)} ${cy.toFixed(1)} c ` +
          `${(cx - r).toFixed(1)} ${(cy - k).toFixed(1)} ${(cx - k).toFixed(1)} ${(cy - r).toFixed(1)} ${cx.toFixed(1)} ${(cy - r).toFixed(1)} c ` +
          `${(cx + k).toFixed(1)} ${(cy - r).toFixed(1)} ${(cx + r).toFixed(1)} ${(cy - k).toFixed(1)} ${(cx + r).toFixed(1)} ${cy.toFixed(1)} c S`
      );
    }
  }

  cardHeader(x: number, y: number, w: number, h: number, title: string, rightLabel?: string) {
    this.rect(x, y, w, h, "1 1 1", "0.87 0.89 0.92", 0.7);
    this.text(x + 12, y + h - 18, title, 8.5, true, "0.14 0.16 0.2");
    if (rightLabel) {
      this.textRight(x + w - 12, y + h - 18, rightLabel, 7.5, false, "0.42 0.46 0.52");
    }
    this.line(x + 12, y + h - 25, x + w - 12, y + h - 25, "0.92 0.94 0.96", 0.6);
  }

  kpiCard(
    x: number,
    y: number,
    w: number,
    h: number,
    label: string,
    value: string,
    sub: string,
    accentBg = "0.96 0.97 0.98",
    valueRgb = "0.1 0.11 0.14",
    accentBarRgb?: string
  ) {
    this.rect(x, y, w, h, accentBg, "0.87 0.89 0.92", 0.6);
    if (accentBarRgb) {
      this.rect(x, y + h - 2.5, w, 2.5, accentBarRgb);
    }
    this.text(x + 8, y + h - 14, label, 6.4, true, "0.42 0.45 0.52");
    this.text(x + 8, y + 18, truncate(value, 14), 11.5, true, valueRgb);
    this.text(x + 8, y + 6.5, truncate(sub, 19), 6.2, false, "0.46 0.5 0.56");
  }

  footer(pageNum: number, totalPages: number, coachName: string) {
    this.line(MARGIN, 46, PAGE_W - MARGIN, 46, "0.84 0.86 0.9", 0.6);
    this.text(MARGIN, 32, `Evaluated by: ${truncate(coachName, 40)}`, 7.5, false, "0.45 0.48 0.54");
    this.text(PAGE_W / 2 - 22, 32, `Page ${pageNum} of ${totalPages}`, 7.5, true, "0.35 0.38 0.44");
    this.textRight(PAGE_W - MARGIN, 32, "CoachPRO Performance Telemetry", 7.5, false, "0.45 0.48 0.54");
  }
}

function drawWeeklyVolumeChart(
  c: PdfCanvas,
  x: number,
  y: number,
  w: number,
  h: number,
  points: ReportWeeklyVolumePoint[]
) {
  const totalTonnage = points.reduce((s, p) => s + p.tonnageKg, 0);
  c.cardHeader(
    x,
    y,
    w,
    h,
    "WEEKLY TRAINING VOLUME (MAIN SET KG)",
    points.length > 0 ? `Total: ${totalTonnage.toLocaleString()} kg` : undefined
  );
  if (points.length === 0) {
    c.text(x + 12, y + h / 2 - 6, "No Main Set volume recorded in this window yet.", 8.5, false, "0.48 0.51 0.56");
    return;
  }

  const plotX = x + 38;
  const plotY = y + 26;
  const plotW = w - 52;
  const plotH = h - 62;
  const maxVal = Math.max(100, ...points.map((p) => p.tonnageKg));
  const avgVal = totalTonnage / points.length;

  // Grid lines
  for (let i = 0; i <= 3; i++) {
    const gy = plotY + (plotH * i) / 3;
    c.line(plotX, gy, plotX + plotW, gy, "0.91 0.93 0.95", 0.5);
    const val = Math.round((maxVal * i) / 3);
    c.textRight(plotX - 5, gy - 2.5, val >= 1000 ? `${(val / 1000).toFixed(1)}k` : String(val), 6.5, false, "0.48 0.51 0.56");
  }

  // Average dashed line
  const avgY = plotY + (avgVal / maxVal) * plotH;
  c.line(plotX, avgY, plotX + plotW, avgY, "0.85 0.52 0.12", 0.8, true);
  c.textRight(plotX + plotW, avgY + 3, `Avg ${Math.round(avgVal)} kg`, 6.2, true, "0.75 0.43 0.08");

  const slotW = plotW / points.length;
  const barW = Math.min(34, Math.max(12, slotW * 0.56));
  points.forEach((pt, idx) => {
    const bh = Math.max(3, (pt.tonnageKg / maxVal) * plotH);
    const bx = plotX + slotW * idx + (slotW - barW) / 2;
    c.rect(bx, plotY, barW, bh, "0.11 0.52 0.3");
    const valLabel = pt.tonnageKg >= 1000 ? `${(pt.tonnageKg / 1000).toFixed(1)}k` : String(pt.tonnageKg);
    c.text(bx + barW / 2 - valLabel.length * 1.6, plotY + bh + 3.5, valLabel, 6.2, true, "0.18 0.22 0.26");
    c.text(bx + barW / 2 - pt.label.length * 1.5, plotY - 11, pt.label, 6.0, false, "0.45 0.48 0.54");
  });
}

function drawLiftCurveChart(
  c: PdfCanvas,
  x: number,
  y: number,
  w: number,
  h: number,
  liftName: string | null,
  series: ReportLiftPoint[],
  deltaKg: number | null,
  deltaPct: number | null
) {
  const rightTag =
    deltaKg !== null && deltaPct !== null
      ? `${deltaKg >= 0 ? "+" : ""}${deltaKg} kg (${deltaPct >= 0 ? "+" : ""}${deltaPct}%)`
      : series.length === 1
        ? `Baseline ${series[0].est1rm} kg`
        : undefined;
  c.cardHeader(
    x,
    y,
    w,
    h,
    liftName ? `TOP LIFT EST. 1RM TREND — ${truncate(liftName.toUpperCase(), 32)}` : "TOP LIFT EST. 1RM TREND",
    rightTag
  );

  if (!liftName || series.length === 0) {
    c.text(x + 12, y + h / 2 - 6, "Log loaded Main Set exercises to plot estimated 1RM progression.", 8.5, false, "0.48 0.51 0.56");
    return;
  }

  const plotX = x + 38;
  const plotY = y + 26;
  const plotW = w - 54;
  const plotH = h - 62;
  const vals = series.map((s) => s.est1rm);
  const rawMin = Math.min(...vals);
  const rawMax = Math.max(...vals);
  const pad = Math.max(4, (rawMax - rawMin) * 0.22);
  const minV = Math.max(0, Math.floor(rawMin - pad));
  const maxV = Math.ceil(rawMax + pad);
  const span = Math.max(1, maxV - minV);

  for (let i = 0; i <= 3; i++) {
    const gy = plotY + (plotH * i) / 3;
    c.line(plotX, gy, plotX + plotW, gy, "0.91 0.93 0.95", 0.5);
    const v = Math.round(minV + (span * i) / 3);
    c.textRight(plotX - 5, gy - 2.5, `${v}kg`, 6.5, false, "0.48 0.51 0.56");
  }

  const pts: Array<[number, number]> = series.map((s, idx) => {
    const px = series.length === 1 ? plotX + plotW / 2 : plotX + (plotW * idx) / (series.length - 1);
    const py = plotY + ((s.est1rm - minV) / span) * plotH;
    return [px, py];
  });

  if (pts.length >= 2) {
    const areaPts: Array<[number, number]> = [
      [pts[0][0], plotY],
      ...pts,
      [pts[pts.length - 1][0], plotY],
    ];
    c.polygon(areaPts, "0.9 0.96 0.92");
    c.polyline(pts, "0.1 0.5 0.28", 1.8);
  }

  pts.forEach(([px, py], idx) => {
    c.dot(px, py, 2.7, "1 1 1", "0.1 0.5 0.28");
    const step = series.length > 6 ? 2 : 1;
    if (idx % step === 0 || idx === series.length - 1) {
      c.text(px - series[idx].label.length * 1.5, plotY - 11, series[idx].label, 6.0, false, "0.45 0.48 0.54");
    }
    if (idx === 0 || idx === series.length - 1 || series.length <= 4) {
      c.text(px - 8, py + 5.5, `${series[idx].est1rm}`, 6.2, true, "0.12 0.38 0.22");
    }
  });
}

function drawMuscleSplitChart(
  c: PdfCanvas,
  x: number,
  y: number,
  w: number,
  h: number,
  items: ReportMuscleSplitItem[]
) {
  c.cardHeader(x, y, w, h, "MUSCLE GROUP VOLUME SPLIT (MAIN SETS)", items.length > 0 ? "Top 6 Groups" : undefined);
  if (items.length === 0) {
    c.text(x + 12, y + h / 2 - 6, "No muscle-group set data recorded yet.", 8.5, false, "0.48 0.51 0.56");
    return;
  }

  const barColors = [
    "0.11 0.52 0.3",
    "0.18 0.44 0.72",
    "0.85 0.52 0.12",
    "0.42 0.33 0.72",
    "0.08 0.58 0.62",
    "0.5 0.53 0.58",
  ];
  const barAreaX = x + 98;
  const barAreaW = w - 208;
  const rowStep = Math.min(18, (h - 38) / Math.max(1, items.length));
  let ry = y + h - 41;

  items.forEach((item, idx) => {
    c.text(x + 12, ry + 1, truncate(item.label, 14), 7.6, true, "0.22 0.25 0.3");
    c.rect(barAreaX, ry - 1, barAreaW, 9, "0.93 0.94 0.96");
    const fw = Math.max(3, (item.pct / 100) * barAreaW);
    c.rect(barAreaX, ry - 1, fw, 9, barColors[idx % barColors.length]);
    c.text(
      barAreaX + barAreaW + 8,
      ry + 1,
      `${item.pct}% (${item.sets} sets, ${item.tonnageKg.toLocaleString()} kg)`,
      6.8,
      false,
      "0.35 0.38 0.44"
    );
    ry -= rowStep;
  });
}

function drawWellnessTrendChart(
  c: PdfCanvas,
  x: number,
  y: number,
  w: number,
  h: number,
  points: ReportWellnessPoint[]
) {
  c.cardHeader(
    x,
    y,
    w,
    h,
    "READINESS & SLEEP TREND (LAST 14 CHECK-INS)",
    points.length > 0 ? "Bars: Sleep (h)  |  Line: Readiness (1-10)" : undefined
  );
  if (points.length === 0) {
    c.text(x + 12, y + h / 2 - 6, "No wellness check-ins recorded in this window yet.", 8.5, false, "0.48 0.51 0.56");
    return;
  }

  const plotX = x + 32;
  const plotY = y + 26;
  const plotW = w - 48;
  const plotH = h - 62;
  const maxScale = 10;

  for (let i = 0; i <= 2; i++) {
    const gy = plotY + (plotH * i) / 2;
    c.line(plotX, gy, plotX + plotW, gy, "0.91 0.93 0.95", 0.5);
    c.textRight(plotX - 4, gy - 2.5, String(i * 5), 6.5, false, "0.48 0.51 0.56");
  }

  const slotW = plotW / points.length;
  const barW = Math.min(22, Math.max(8, slotW * 0.48));
  const linePts: Array<[number, number]> = [];

  points.forEach((pt, idx) => {
    const cx = slotW * idx + plotX + slotW / 2;
    const sleepH = Math.max(2, (Math.min(10, Math.max(0, pt.sleepHours)) / maxScale) * plotH);
    c.rect(cx - barW / 2, plotY, barW, sleepH, "0.78 0.87 0.96");
    const readyY = plotY + (Math.min(10, Math.max(0, pt.readiness)) / maxScale) * plotH;
    linePts.push([cx, readyY]);

    const step = points.length > 8 ? 2 : 1;
    if (idx % step === 0 || idx === points.length - 1) {
      c.text(cx - pt.label.length * 1.4, plotY - 11, pt.label, 5.8, false, "0.45 0.48 0.54");
    }
  });

  if (linePts.length >= 2) c.polyline(linePts, "0.11 0.52 0.3", 1.7);
  linePts.forEach(([px, py]) => c.dot(px, py, 2.3, "0.11 0.52 0.3", "1 1 1"));
}

function drawWeeklyRpeChart(
  c: PdfCanvas,
  x: number,
  y: number,
  w: number,
  h: number,
  points: ReportWeeklyVolumePoint[]
) {
  const rpePts = points.filter((p) => p.avgRpe !== null && p.avgRpe > 0);
  c.cardHeader(x, y, w, h, "WEEKLY AVG SET RPE (1-10)", rpePts.length > 0 ? "Target ~7.5-8.5" : undefined);
  if (rpePts.length === 0) {
    c.text(x + 12, y + h / 2 - 4, "No RPE values logged yet.", 7.8, false, "0.48 0.51 0.56");
    return;
  }

  const plotX = x + 26;
  const plotY = y + 22;
  const plotW = w - 38;
  const plotH = h - 54;

  // Target 8.0 dashed line
  const y8 = plotY + (8 / 10) * plotH;
  c.line(plotX, y8, plotX + plotW, y8, "0.85 0.52 0.12", 0.7, true);
  c.textRight(plotX - 3, y8 - 2, "8", 6.0, true, "0.75 0.43 0.08");
  c.line(plotX, plotY, plotX + plotW, plotY, "0.88 0.9 0.92", 0.5);

  const slotW = plotW / rpePts.length;
  const barW = Math.min(22, Math.max(8, slotW * 0.55));
  rpePts.forEach((pt, idx) => {
    const val = pt.avgRpe || 0;
    const bh = Math.max(3, (Math.min(10, val) / 10) * plotH);
    const bx = plotX + slotW * idx + (slotW - barW) / 2;
    const fill = val >= 9 ? "0.8 0.22 0.2" : val >= 7.5 ? "0.86 0.52 0.12" : "0.18 0.44 0.72";
    c.rect(bx, plotY, barW, bh, fill);
    c.text(bx + barW / 2 - 4.5, plotY + bh + 2.5, val.toFixed(1), 5.8, true, "0.2 0.22 0.26");
    c.text(bx + barW / 2 - pt.label.length * 1.2, plotY - 9, pt.label.slice(0, 6), 5.4, false, "0.45 0.48 0.54");
  });
}

function drawHeatmap28(
  c: PdfCanvas,
  x: number,
  y: number,
  w: number,
  h: number,
  cells: ReportHeatmapCell[]
) {
  c.cardHeader(x, y, w, h, "28-DAY CONSISTENCY (MON-SUN)");
  const dayLabels = ["M", "T", "W", "T", "F", "S", "S"];
  const gap = 4;
  const cellW = Math.floor((w - 24 - gap * 6) / 7);
  const cellH = 14;
  const startX = x + 12;
  const topY = y + h - 42;

  dayLabels.forEach((dl, col) => {
    c.text(startX + col * (cellW + gap) + cellW / 2 - 2, topY + 6, dl, 5.8, true, "0.48 0.51 0.56");
  });

  cells.slice(0, 28).forEach((cell, idx) => {
    const row = Math.floor(idx / 7);
    const col = idx % 7;
    const cx = startX + col * (cellW + gap);
    const cy = topY - (row + 1) * cellH - row * gap;
    const color =
      cell.status === "completed"
        ? "0.14 0.62 0.34"
        : cell.status === "partial"
          ? "0.91 0.64 0.14"
          : cell.status === "missed"
            ? "0.94 0.78 0.78"
            : "0.92 0.93 0.95";
    c.rect(cx, cy, cellW, cellH, color);
  });

  // Compact legend
  const ly = y + 9;
  const items: Array<[string, string]> = [
    ["0.14 0.62 0.34", "Done"],
    ["0.91 0.64 0.14", "Partial"],
    ["0.94 0.78 0.78", "Missed"],
    ["0.92 0.93 0.95", "Rest"],
  ];
  let lx = startX;
  for (const [col, label] of items) {
    c.rect(lx, ly, 7, 7, col);
    c.text(lx + 10, ly + 1, label, 5.8, false, "0.42 0.45 0.5");
    lx += 48;
  }
}

export function buildAthleteReportPdfBytes(data: AthleteReportPdfData): Uint8Array {
  const b = data.bundle;
  const totalPages = 3;
  const pages: PdfCanvas[] = [];

  // ════════════════════════════════════════════════════════════════
  // PAGE 1 — EXECUTIVE OVERVIEW & PERFORMANCE CHARTS
  // ════════════════════════════════════════════════════════════════
  const p1 = new PdfCanvas();
  p1.rect(0, PAGE_H - 82, PAGE_W, 82, "0.07 0.08 0.1");
  p1.text(MARGIN, PAGE_H - 36, "CoachPRO  |  BONOBO", 17, true, "1 1 1");
  p1.text(MARGIN, PAGE_H - 56, "Athlete Performance, Recovery & RPE Report", 10.5, false, "0.78 0.82 0.87");
  p1.textRight(PAGE_W - MARGIN, PAGE_H - 34, `Generated: ${data.generatedDate}`, 8.5, false, "0.78 0.82 0.87");
  p1.textRight(
    PAGE_W - MARGIN,
    PAGE_H - 50,
    data.windowLabel ? `CONFIDENTIAL  |  ${data.windowLabel.toUpperCase()}` : "CONFIDENTIAL REPORT",
    7.6,
    true,
    "0.29 0.88 0.46"
  );

  // Athlete snapshot box
  const snapY = PAGE_H - 166;
  p1.rect(MARGIN, snapY, CONTENT_W, 70, "0.96 0.97 0.98", "0.87 0.89 0.92", 0.6);
  p1.text(MARGIN + 12, snapY + 55, "ATHLETE PROFILE", 6.8, true, "0.42 0.45 0.5");
  p1.text(MARGIN + 12, snapY + 39, truncate(data.athleteName, 34), 12, true);
  p1.text(MARGIN + 12, snapY + 25, truncate(data.athleteEmail || "-", 42), 7.6, false, "0.42 0.45 0.5");
  p1.text(MARGIN + 12, snapY + 11, truncate(data.biometricsLine || `Squad: ${data.squad}`, 46), 7.6, false, "0.26 0.29 0.34");

  const col2 = MARGIN + 266;
  p1.line(col2 - 12, snapY + 10, col2 - 12, snapY + 60, "0.84 0.86 0.9", 0.6);
  p1.text(col2, snapY + 55, "COACH & ACTIVE PROGRAM", 6.8, true, "0.42 0.45 0.5");
  p1.text(col2, snapY + 39, truncate(data.programTitle, 36), 10, true);
  p1.text(col2, snapY + 25, truncate(`${data.coachName}  |  ${data.squad}  |  ${data.periodLabel}`, 44), 7.6, false, "0.32 0.35 0.4");
  p1.text(
    col2,
    snapY + 11,
    truncate(
      data.scheduledDaysLabel
        ? `Schedule: ${data.scheduledDaysLabel}${data.goalLine ? `  |  ${data.goalLine}` : ""}`
        : data.goalLine || "Individualized performance block",
      48
    ),
    7.4,
    false,
    "0.42 0.45 0.5"
  );

  // 5 KPI cards
  const kpiY = snapY - 64;
  const kpiGap = 7;
  const kpiW = (CONTENT_W - kpiGap * 4) / 5;
  p1.kpiCard(
    MARGIN,
    kpiY,
    kpiW,
    52,
    "7D COMPLIANCE",
    `${data.adherencePct}%`,
    `${data.workoutsCompleted} sessions total`,
    "0.93 0.98 0.94",
    "0.11 0.45 0.24",
    "0.14 0.62 0.34"
  );
  p1.kpiCard(
    MARGIN + (kpiW + kpiGap),
    kpiY,
    kpiW,
    52,
    "ACTIVE STREAK",
    `${data.streakDays ?? 0}d`,
    "Consecutive sched.",
    "0.96 0.97 0.98",
    "0.1 0.11 0.14",
    "0.86 0.52 0.12"
  );
  p1.kpiCard(
    MARGIN + (kpiW + kpiGap) * 2,
    kpiY,
    kpiW,
    52,
    "TOTAL TONNAGE",
    b ? `${(b.totalTonnageKg / 1000).toFixed(1)}t` : "-",
    b ? `${b.totalMainSets} Main Sets` : "No window data",
    "0.96 0.97 0.98",
    "0.1 0.11 0.14",
    "0.18 0.44 0.72"
  );
  p1.kpiCard(
    MARGIN + (kpiW + kpiGap) * 3,
    kpiY,
    kpiW,
    52,
    "AVG SET RPE",
    b?.avgSetRpe !== null && b?.avgSetRpe !== undefined ? `${b.avgSetRpe}` : "-",
    "Scale 1-10 effort",
    "0.96 0.97 0.98",
    "0.1 0.11 0.14",
    "0.42 0.33 0.72"
  );
  const hasInj = Boolean(data.activeInjuries && data.activeInjuries.length > 0) ||
    (data.activeInjurySummary.toLowerCase() !== "no active injuries" && data.activeInjurySummary.trim() !== "");
  p1.kpiCard(
    MARGIN + (kpiW + kpiGap) * 4,
    kpiY,
    kpiW,
    52,
    "INJURY STATUS",
    hasInj ? "Flagged" : "Cleared",
    truncate(data.activeInjurySummary, 18),
    hasInj ? "0.99 0.94 0.94" : "0.93 0.98 0.94",
    hasInj ? "0.75 0.18 0.18" : "0.11 0.45 0.24",
    hasInj ? "0.82 0.22 0.2" : "0.14 0.62 0.34"
  );

  drawWeeklyVolumeChart(p1, MARGIN, 434, CONTENT_W, 162, b?.weeklyVolume || []);
  drawLiftCurveChart(
    p1,
    MARGIN,
    252,
    CONTENT_W,
    166,
    b?.topLiftName ?? null,
    b?.topLiftSeries || [],
    b?.topLiftDeltaKg ?? null,
    b?.topLiftDeltaPct ?? null
  );
  drawMuscleSplitChart(p1, MARGIN, 68, CONTENT_W, 168, b?.muscleSplit || []);
  p1.footer(1, totalPages, data.coachName);
  pages.push(p1);

  // ════════════════════════════════════════════════════════════════
  // PAGE 2 — RECOVERY, SLEEP, SORENESS, RPE & CONSISTENCY
  // ════════════════════════════════════════════════════════════════
  const p2 = new PdfCanvas();
  p2.rect(0, PAGE_H - 48, PAGE_W, 48, "0.07 0.08 0.1");
  p2.text(MARGIN, PAGE_H - 30, "Recovery, Sleep, Soreness, RPE & Consistency", 12, true, "1 1 1");
  p2.textRight(PAGE_W - MARGIN, PAGE_H - 30, truncate(data.athleteName, 32), 8.5, false, "0.78 0.82 0.87");

  const wkY = PAGE_H - 116;
  p2.kpiCard(
    MARGIN,
    wkY,
    kpiW,
    52,
    "AVG READINESS",
    b?.avgReadiness !== null && b?.avgReadiness !== undefined ? `${b.avgReadiness}/10` : "-",
    "Check-in average",
    "0.93 0.98 0.94",
    "0.11 0.45 0.24",
    "0.14 0.62 0.34"
  );
  p2.kpiCard(
    MARGIN + (kpiW + kpiGap),
    wkY,
    kpiW,
    52,
    "AVG SLEEP",
    b?.avgSleepHours !== null && b?.avgSleepHours !== undefined ? `${b.avgSleepHours}h` : "-",
    "Target 7.5-9h",
    "0.94 0.97 0.99",
    "0.14 0.36 0.62",
    "0.18 0.44 0.72"
  );
  p2.kpiCard(
    MARGIN + (kpiW + kpiGap) * 2,
    wkY,
    kpiW,
    52,
    "AVG SORENESS",
    b?.avgSoreness !== null && b?.avgSoreness !== undefined ? `${b.avgSoreness}/5` : "-",
    "1 fresh - 5 sore",
    "0.96 0.97 0.98",
    "0.1 0.11 0.14",
    "0.86 0.52 0.12"
  );
  p2.kpiCard(
    MARGIN + (kpiW + kpiGap) * 3,
    wkY,
    kpiW,
    52,
    "LATEST FATIGUE",
    b?.latestFatigue ? truncate(b.latestFatigue.toUpperCase(), 11) : "-",
    "Self-reported",
    "0.96 0.97 0.98",
    "0.1 0.11 0.14",
    "0.42 0.33 0.72"
  );
  const srpe = data.sundayRpe;
  p2.kpiCard(
    MARGIN + (kpiW + kpiGap) * 4,
    wkY,
    kpiW,
    52,
    "SUNDAY RPE",
    srpe?.submitted && srpe.rpeScore ? `${srpe.rpeScore}/10` : srpe ? "Missing" : "N/A",
    srpe?.submitted
      ? `${srpe.sessionType || "session"} (${srpe.sundayDate.slice(5)})`
      : srpe
        ? `Due ${srpe.sundayDate.slice(5)}`
        : "Verin FC only",
    srpe?.submitted ? "0.93 0.98 0.94" : "0.96 0.97 0.98",
    srpe?.submitted ? "0.11 0.45 0.24" : "0.38 0.41 0.46",
    "0.11 0.52 0.3"
  );

  drawWellnessTrendChart(p2, MARGIN, 536, CONTENT_W, 174, b?.wellnessTrend || []);

  // Side-by-side: Weekly Avg RPE + 28-Day Consistency Heatmap
  const halfW = (CONTENT_W - 14) / 2;
  drawWeeklyRpeChart(p2, MARGIN, 384, halfW, 136, b?.weeklyVolume || []);
  drawHeatmap28(p2, MARGIN + halfW + 14, 384, halfW, 136, b?.heatmap28 || []);

  // Check-in history table
  p2.cardHeader(
    MARGIN,
    170,
    CONTENT_W,
    198,
    "RECENT WELLNESS & RECOVERY CHECK-INS",
    `${b?.recentCheckIns.length ?? 0} entries`
  );
  const chkRows = b?.recentCheckIns || [];
  if (chkRows.length === 0) {
    p2.text(MARGIN + 12, 266, "No daily readiness / sleep check-ins logged in this period yet.", 8.5, false, "0.48 0.51 0.56");
  } else {
    let cy = 328;
    p2.text(MARGIN + 12, cy, "Date", 7.2, true, "0.42 0.45 0.5");
    p2.text(MARGIN + 78, cy, "Ready", 7.2, true, "0.42 0.45 0.5");
    p2.text(MARGIN + 122, cy, "Sleep", 7.2, true, "0.42 0.45 0.5");
    p2.text(MARGIN + 166, cy, "Sore", 7.2, true, "0.42 0.45 0.5");
    p2.text(MARGIN + 206, cy, "Fatigue", 7.2, true, "0.42 0.45 0.5");
    p2.text(MARGIN + 264, cy, "Injury / Notes", 7.2, true, "0.42 0.45 0.5");
    cy -= 15;
    for (const row of chkRows.slice(0, 7)) {
      p2.line(MARGIN + 12, cy + 9, PAGE_W - MARGIN - 12, cy + 9, "0.93 0.94 0.96", 0.5);
      p2.text(MARGIN + 12, cy, row.label, 7.4, true);
      p2.text(MARGIN + 78, cy, `${row.readiness}/10`, 7.4, false, row.readiness <= 5 ? "0.75 0.18 0.18" : "0.14 0.52 0.3");
      p2.text(MARGIN + 122, cy, `${row.sleepHours}h`, 7.4);
      p2.text(MARGIN + 166, cy, `${row.soreness}/5`, 7.4);
      p2.text(MARGIN + 206, cy, row.fatigue, 7.4);
      const noteText = row.hasInjury
        ? `[PAIN: ${row.injuryLocation || "Flagged"}] ${row.notes || ""}`
        : row.notes || "-";
      p2.text(MARGIN + 264, cy, truncate(noteText, 46), 7.2, false, row.hasInjury ? "0.75 0.18 0.18" : "0.35 0.38 0.44");
      cy -= 19;
    }
  }

  // Active injuries summary card
  p2.cardHeader(MARGIN, 68, CONTENT_W, 86, "ACTIVE INJURIES & MEDICAL FLAGS");
  const injList = data.activeInjuries || [];
  if (injList.length === 0 && !hasInj) {
    p2.text(MARGIN + 12, 108, "No active injuries reported. Athlete is cleared for full prescribed loading.", 8.5, false, "0.14 0.5 0.28");
  } else if (injList.length === 0) {
    p2.text(MARGIN + 12, 108, data.activeInjurySummary, 8.5, true, "0.75 0.18 0.18");
  } else {
    let iy = 114;
    for (const inj of injList.slice(0, 3)) {
      p2.text(
        MARGIN + 12,
        iy,
        `${inj.location} (${inj.severity.toUpperCase()})${inj.flaggedAt ? ` - ${inj.flaggedAt}` : ""}${inj.details ? `: ${truncate(inj.details, 54)}` : ""}`,
        7.8,
        true,
        "0.72 0.2 0.18"
      );
      iy -= 14;
    }
  }

  p2.footer(2, totalPages, data.coachName);
  pages.push(p2);

  // ════════════════════════════════════════════════════════════════
  // PAGE 3 — PEAK PERFORMANCES, SESSION LOG & COACH ASSESSMENT
  // ════════════════════════════════════════════════════════════════
  const p3 = new PdfCanvas();
  p3.rect(0, PAGE_H - 48, PAGE_W, 48, "0.07 0.08 0.1");
  p3.text(MARGIN, PAGE_H - 30, "Peak Performances, Session Log & Coach Assessment", 12, true, "1 1 1");
  p3.textRight(PAGE_W - MARGIN, PAGE_H - 30, truncate(data.athleteName, 32), 8.5, false, "0.78 0.82 0.87");

  // Top 8 Verified PRs
  p3.cardHeader(MARGIN, 548, CONTENT_W, 224, "VERIFIED PEAK PERFORMANCES (MAIN SET ONLY)", `Top ${Math.min(8, data.prs.length)} PRs`);
  if (data.prs.length === 0) {
    p3.text(MARGIN + 12, 650, "No verified workout sets or personal records have been logged for this athlete yet.", 8.8, false, "0.48 0.51 0.56");
  } else {
    let py = 732;
    p3.text(MARGIN + 12, py, "Exercise", 7.5, true, "0.42 0.45 0.5");
    p3.text(MARGIN + 240, py, "Top Set", 7.5, true, "0.42 0.45 0.5");
    p3.text(MARGIN + 340, py, "Est. 1RM", 7.5, true, "0.42 0.45 0.5");
    p3.text(MARGIN + 408, py, "RPE", 7.5, true, "0.42 0.45 0.5");
    p3.text(MARGIN + 448, py, "Date", 7.5, true, "0.42 0.45 0.5");
    py -= 16;
    for (const pr of data.prs.slice(0, 8)) {
      p3.line(MARGIN + 12, py + 10, PAGE_W - MARGIN - 12, py + 10, "0.93 0.94 0.96", 0.5);
      p3.text(MARGIN + 12, py, truncate(pr.exercise, 38), 8.0, true);
      const loadLabel = pr.weight > 0 ? `${pr.weight} kg x ${pr.reps}` : `${pr.reps} reps`;
      p3.text(MARGIN + 240, py, loadLabel, 8.0);
      p3.text(MARGIN + 340, py, pr.weight > 0 ? `${pr.est1Rm} kg` : "-", 8.0, true, "0.11 0.48 0.26");
      p3.text(MARGIN + 408, py, pr.rpe ? String(pr.rpe) : "-", 7.8, false, "0.35 0.38 0.44");
      p3.text(MARGIN + 448, py, pr.date, 7.6, false, "0.42 0.45 0.5");
      py -= 20;
    }
  }

  // Recent 8 sessions table
  const sessRows = b?.recentSessions || [];
  p3.cardHeader(MARGIN, 314, CONTENT_W, 218, "RECENT TRAINING SESSIONS LOG", `Last ${Math.min(8, sessRows.length)} sessions`);
  if (sessRows.length === 0) {
    p3.text(MARGIN + 12, 420, "No completed workout sessions logged in this window yet.", 8.8, false, "0.48 0.51 0.56");
  } else {
    let sy = 492;
    p3.text(MARGIN + 12, sy, "Date", 7.5, true, "0.42 0.45 0.5");
    p3.text(MARGIN + 78, sy, "Key Lifts", 7.5, true, "0.42 0.45 0.5");
    p3.text(MARGIN + 322, sy, "Main Sets", 7.5, true, "0.42 0.45 0.5");
    p3.text(MARGIN + 388, sy, "Tonnage", 7.5, true, "0.42 0.45 0.5");
    p3.text(MARGIN + 458, sy, "Avg RPE", 7.5, true, "0.42 0.45 0.5");
    sy -= 16;
    for (const s of sessRows.slice(0, 8)) {
      p3.line(MARGIN + 12, sy + 10, PAGE_W - MARGIN - 12, sy + 10, "0.93 0.94 0.96", 0.5);
      p3.text(MARGIN + 12, sy, s.label, 7.8, true);
      p3.text(MARGIN + 78, sy, truncate(s.topExercises, 42), 7.8);
      p3.text(MARGIN + 322, sy, String(s.mainSets), 7.8);
      p3.text(MARGIN + 388, sy, `${s.tonnageKg.toLocaleString()} kg`, 7.8);
      p3.text(MARGIN + 458, sy, s.avgRpe !== null ? String(s.avgRpe) : "-", 7.8, false, "0.35 0.38 0.44");
      sy -= 20;
    }
  }

  // Coach Assessment & Shared Coach Notes
  p3.cardHeader(MARGIN, 68, CONTENT_W, 230, "COACH ASSESSMENT & PERIODIZATION NOTES");
  let ny = 258;
  for (const rawLine of data.assessmentLines) {
    for (const wrapped of wrapText(rawLine, 94)) {
      if (ny < 92) break;
      p3.text(MARGIN + 12, ny, wrapped, 8.2, false, "0.18 0.2 0.24");
      ny -= 13;
    }
    ny -= 4;
  }

  const sharedNotes = b?.sharedNotes || [];
  if (sharedNotes.length > 0 && ny > 110) {
    ny -= 4;
    p3.line(MARGIN + 12, ny + 8, PAGE_W - MARGIN - 12, ny + 8, "0.9 0.92 0.94", 0.6);
    p3.text(MARGIN + 12, ny - 4, "COACH NOTES", 7.2, true, "0.42 0.45 0.5");
    ny -= 18;
    for (const note of sharedNotes) {
      if (ny < 82) break;
      const prefix = `${note.date} (${note.isPrivate ? "Private" : "Shared"}): `;
      for (const wrapped of wrapText(`${prefix}${note.content}`, 94)) {
        if (ny < 80) break;
        p3.text(MARGIN + 12, ny, wrapped, 7.8, false, "0.24 0.27 0.32");
        ny -= 12;
      }
      ny -= 3;
    }
  }

  p3.footer(3, totalPages, data.coachName);
  pages.push(p3);

  // Assemble multi-page PDF 1.4 binary cleanly with exact UTF-8 byte xref offsets
  const encoder = new TextEncoder();
  const objects: string[] = [];
  // 1: Catalog, 2: Pages, 3: F1, 4: F2
  const pageObjNums = pages.map((_, i) => 5 + i * 2);
  objects.push(`1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n`);
  objects.push(
    `2 0 obj << /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(" ")}] /Count ${pages.length} >> endobj\n`
  );
  objects.push(`3 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n`);
  objects.push(`4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >> endobj\n`);

  pages.forEach((canvas, idx) => {
    const pageObj = 5 + idx * 2;
    const contentObj = pageObj + 1;
    const stream = canvas.cmds.join("\n");
    const streamLen = encoder.encode(stream).length;
    objects.push(
      `${pageObj} 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentObj} 0 R >> endobj\n`
    );
    objects.push(
      `${contentObj} 0 obj << /Length ${streamLen} >> stream\n${stream}\nendstream endobj\n`
    );
  });

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(encoder.encode(pdf).length);
    pdf += obj;
  }
  const xrefStart = encoder.encode(pdf).length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += "0000000000 65535 f \n";
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;

  return encoder.encode(pdf);
}

export function downloadAthleteReportPdf(data: AthleteReportPdfData): void {
  const bytes = buildAthleteReportPdfBytes(data);
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: "application/pdf" });
  const safeSlug =
    data.athleteName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "athlete";
  const filename = `CoachPRO-${safeSlug}-Report.pdf`;
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
