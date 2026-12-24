/**
 * Zero-dependency client-side PDF 1.4 generator for CoachPRO executive athlete reports.
 * Produces a genuine downloadable `.pdf` binary using standard Helvetica Type-1 fonts
 * (no Chromium/Puppeteer or heavy client bundles required).
 */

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
  }>;
  assessmentLines: string[];
}

function toAsciiPdfText(raw: string): string {
  // Standard Type-1 Helvetica uses WinAnsi/ASCII; strip diacritics/non-ASCII cleanly
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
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

export function buildAthleteReportPdfBytes(data: AthleteReportPdfData): Uint8Array {
  const pageWidth = 595; // A4 width pt
  const pageHeight = 842; // A4 height pt
  const margin = 48;
  const cmds: string[] = [];

  const drawText = (
    text: string,
    x: number,
    y: number,
    size: number,
    bold = false,
    rgb = "0.1 0.1 0.12"
  ) => {
    const fontKey = bold ? "/F2" : "/F1";
    cmds.push(`${rgb} rg BT ${fontKey} ${size} Tf 1 0 0 1 ${x} ${y} Tm (${toAsciiPdfText(text)}) Tj ET`);
  };

  const drawRect = (x: number, y: number, w: number, h: number, rgb: string) => {
    cmds.push(`${rgb} rg ${x} ${y} ${w} ${h} re f`);
  };

  const drawLine = (x1: number, y1: number, x2: number, y2: number, rgb = "0.82 0.84 0.88") => {
    cmds.push(`${rgb} RG 0.75 w ${x1} ${y1} m ${x2} ${y2} l S`);
  };

  // Header band
  drawRect(0, pageHeight - 86, pageWidth, 86, "0.07 0.08 0.1");
  drawText("CoachPRO  |  BONOBO", margin, pageHeight - 40, 18, true, "1 1 1");
  drawText("Athlete Performance & Progress Report", margin, pageHeight - 62, 11, false, "0.75 0.8 0.85");
  drawText(`Generated: ${data.generatedDate}`, pageWidth - margin - 170, pageHeight - 40, 9, false, "0.75 0.8 0.85");
  drawText("CONFIDENTIAL REPORT", pageWidth - margin - 170, pageHeight - 58, 8, true, "0.29 0.88 0.46");

  // Summary cards block
  let y = pageHeight - 122;
  drawRect(margin, y - 62, pageWidth - margin * 2, 74, "0.96 0.97 0.98");
  drawText("ATHLETE", margin + 12, y - 4, 8, true, "0.42 0.45 0.5");
  drawText(data.athleteName, margin + 12, y - 20, 12, true);
  drawText(data.athleteEmail || "-", margin + 12, y - 34, 8, false, "0.42 0.45 0.5");
  drawText(`Squad: ${data.squad}`, margin + 12, y - 48, 8, false, "0.3 0.32 0.36");

  const col2 = margin + 258;
  drawText("HEAD COACH / PROGRAM", col2, y - 4, 8, true, "0.42 0.45 0.5");
  drawText(data.coachName, col2, y - 20, 11, true);
  drawText(data.programTitle, col2, y - 34, 8, false, "0.3 0.32 0.36");
  drawText(`Period: ${data.periodLabel}`, col2, y - 48, 8, false, "0.42 0.45 0.5");

  y -= 92;
  drawRect(margin, y - 34, 158, 46, "0.94 0.98 0.95");
  drawText("ADHERENCE", margin + 10, y - 2, 8, true, "0.18 0.52 0.28");
  drawText(`${data.adherencePct}%`, margin + 10, y - 22, 16, true, "0.12 0.45 0.22");

  drawRect(margin + 170, y - 34, 158, 46, "0.96 0.97 0.98");
  drawText("SESSIONS COMPLETED", margin + 180, y - 2, 8, true, "0.42 0.45 0.5");
  drawText(String(data.workoutsCompleted), margin + 180, y - 22, 16, true);

  drawRect(margin + 340, y - 34, pageWidth - margin * 2 - 340, 46, "0.96 0.97 0.98");
  drawText("INJURY STATUS", margin + 350, y - 2, 8, true, "0.42 0.45 0.5");
  drawText(data.activeInjurySummary.slice(0, 26), margin + 350, y - 20, 10, true);

  // Peak Performances Table
  y -= 66;
  drawText("VERIFIED PEAK PERFORMANCES", margin, y, 10, true, "0.18 0.2 0.24");
  y -= 10;
  drawLine(margin, y, pageWidth - margin, y);
  y -= 18;

  if (data.prs.length === 0) {
    drawText("No verified workout sets or personal records have been logged for this athlete yet.", margin, y, 10, false, "0.42 0.45 0.5");
    y -= 24;
  } else {
    drawText("Exercise", margin, y, 9, true, "0.42 0.45 0.5");
    drawText("Top Set", margin + 235, y, 9, true, "0.42 0.45 0.5");
    drawText("Est. 1RM", margin + 355, y, 9, true, "0.42 0.45 0.5");
    drawText("Date", margin + 435, y, 9, true, "0.42 0.45 0.5");
    y -= 14;
    for (const pr of data.prs.slice(0, 5)) {
      drawLine(margin, y + 10, pageWidth - margin, y + 10, "0.9 0.92 0.94");
      drawText(pr.exercise.slice(0, 38), margin, y - 2, 10, true);
      const loadLabel = pr.weight > 0 ? `${pr.weight} kg x ${pr.reps}` : `${pr.reps} reps`;
      drawText(loadLabel, margin + 235, y - 2, 10);
      drawText(pr.weight > 0 ? `${pr.est1Rm} kg` : "-", margin + 355, y - 2, 10, true, "0.12 0.45 0.22");
      drawText(pr.date, margin + 435, y - 2, 9, false, "0.42 0.45 0.5");
      y -= 22;
    }
  }

  // Coach Assessment
  y -= 18;
  drawText("COACH ASSESSMENT & PERIODIZATION OUTLOOK", margin, y, 10, true, "0.18 0.2 0.24");
  y -= 10;
  drawLine(margin, y, pageWidth - margin, y);
  y -= 20;

  for (const rawLine of data.assessmentLines) {
    for (const wrapped of wrapText(rawLine, 86)) {
      if (y < 72) break;
      drawText(wrapped, margin, y, 10, false, "0.18 0.2 0.24");
      y -= 15;
    }
    y -= 6;
  }

  drawLine(margin, 54, pageWidth - margin, 54);
  drawText(`Evaluated by: ${data.coachName}`, margin, 38, 9, false, "0.42 0.45 0.5");
  drawText("CoachPRO Performance Telemetry", pageWidth - margin - 150, 38, 9, false, "0.42 0.45 0.5");

  const stream = cmds.join("\n");
  const encoder = new TextEncoder();
  const streamByteLen = encoder.encode(stream).length;

  const objects: string[] = [
    "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n",
    "2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n",
    `3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >> endobj\n`,
    "4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n",
    "5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >> endobj\n",
    `6 0 obj << /Length ${streamByteLen} >> stream\n${stream}\nendstream endobj\n`,
  ];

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
  const safeSlug = data.athleteName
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
