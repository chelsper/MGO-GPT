import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { revenueMoney } from "./fyRevenueGoals";
import { revenueExportStamp } from "./revenueGoalExport";

// Browser-only download: donor labels never leave the authorized page for export.
export async function renderRevenueGoalPdf(report) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${report.title} - ${report.period}`);
  pdf.setAuthor("Jacksonville University Advancement");
  pdf.setCreationDate(new Date(report.generatedAt));
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const green = rgb(0.05, 0.29, 0.25), ink = rgb(0.13, 0.18, 0.22), muted = rgb(0.34, 0.40, 0.43), rule = rgb(0.81, 0.86, 0.85);
  const left = 44, right = 568, bottom = 58;
  let page, y;
  const clean = value => String(value ?? "").replace(/[\u2010-\u2015\u2212]/g, "-").replace(/[\r\n\t]+/g, " ").replace(/[\x00-\x1f\x7f]/g, "");
  function wrap(value, font, size, width) {
    const result = []; let line = "";
    for (const word of clean(value).split(/\s+/).filter(Boolean)) {
      if (line && font.widthOfTextAtSize(`${line} ${word}`, size) > width) { result.push(line); line = ""; }
      const prefix = line ? " " : "";
      for (const char of prefix + word) {
        if (font.widthOfTextAtSize(line + char, size) > width) { result.push(line); line = ""; }
        line += char;
      }
    }
    if (line) result.push(line);
    return result;
  }
  function newPage() {
    if (pdf.getPageCount() >= 80) throw new Error("This report is too long to export safely.");
    page = pdf.addPage([612, 792]); y = 682;
    page.drawText("JACKSONVILLE UNIVERSITY", { x: left, y: 752, size: 10, font: bold, color: green });
    page.drawText(report.title, { x: left, y: 727, size: 21, font: bold, color: ink });
    page.drawText(clean(report.period), { x: left, y: 708, size: 10, font: regular, color: muted });
    page.drawLine({ start: { x: left, y: 697 }, end: { x: right, y: 697 }, thickness: 0.7, color: rule });
  }
  function paragraph(value, { size = 9, font = regular, color = muted, gap = 7 } = {}) {
    for (const line of wrap(value, font, size, right - left)) {
      if (y < bottom + size + 3) newPage();
      page.drawText(line, { x: left, y, size, font, color }); y -= size + 4;
    }
    y -= gap;
  }
  function rowLayout(item) {
    const font = item.emphasis ? bold : regular;
    const label = wrap(item.label, font, 10, 326);
    const notes = item.note ? wrap(item.note, regular, 8, 326) : [];
    const value = wrap(item.text ?? (Number.isSafeInteger(item.cents) ? revenueMoney(item.cents) : "Awaiting source"), font, 10, 178);
    const height = Math.max(label.length * 14 + notes.length * 11, value.length * 14) + 10 + (item.kind === "total" ? 6 : 0);
    return { font, label, notes, value, height };
  }
  function row(item) {
    const { font, label, notes, value, height } = rowLayout(item);
    if (height > 610) throw new Error("A report entry is too long for one PDF row.");
    if (y - height < bottom) newPage();
    if (item.kind === "subtotal" || item.kind === "total") {
      page.drawLine({ start: { x: left, y: y + 12 }, end: { x: right, y: y + 12 }, thickness: item.kind === "total" ? 1.2 : 0.7, color: green });
    }
    label.forEach((text, i) => page.drawText(text, { x: left, y: y - i * 14, size: 10, font, color: ink }));
    notes.forEach((text, i) => page.drawText(text, { x: left, y: y - label.length * 14 - i * 11, size: 8, font: regular, color: muted }));
    value.forEach((text, i) => page.drawText(text, { x: right - font.widthOfTextAtSize(text, 10), y: y - i * 14, size: 10, font, color: item.emphasis ? green : ink }));
    y -= height;
    const ruleY = y + (item.kind === "total" ? 16 : 10);
    page.drawLine({ start: { x: left, y: ruleY }, end: { x: right, y: ruleY }, thickness: 0.3, color: rule });
    if (item.kind === "total") page.drawLine({ start: { x: left, y: ruleY - 3 }, end: { x: right, y: ruleY - 3 }, thickness: 0.7, color: green });
  }
  newPage();
  paragraph(`Exported ${revenueExportStamp(report.generatedAt)} | Internal planning report`, { size: 8 });
  if (report.warning) paragraph(report.warning, { font: bold, color: ink });
  for (const block of report.blocks) {
    const height = wrap(block.title, bold, 13, right - left).length * 17 + 10 +
      block.rows.reduce((sum, item) => sum + rowLayout(item).height, 0) +
      block.notes.reduce((sum, note) => sum + wrap(note, regular, 9, right - left).length * 13 + 7, 0) + 9;
    // Keep a short table and its explanation together instead of orphaning its
    // last line or placing unlabeled continuation rows on the next page.
    if (block.newPage || y < bottom + 95 || (height <= 682 - bottom && y - height < bottom)) newPage();
    paragraph(block.title, { size: 13, font: bold, color: green, gap: 10 });
    for (const item of block.rows) row(item);
    for (const note of block.notes) paragraph(note);
    y -= 9;
  }
  const pages = pdf.getPages();
  pages.forEach((page, index) => {
    page.drawLine({ start: { x: left, y: 43 }, end: { x: right, y: 43 }, thickness: 0.5, color: rule });
    page.drawText(`Saved report | ${revenueExportStamp(report.generatedAt)}`, { x: left, y: 29, size: 7, font: regular, color: muted });
    const label = `Page ${index + 1} of ${pages.length}`;
    page.drawText(label, { x: right - regular.widthOfTextAtSize(label, 8), y: 29, size: 8, font: regular, color: muted });
  });
  return pdf.save();
}

export function downloadRevenueGoalPdf(bytes, filename) {
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
  const link = document.createElement("a");
  link.href = url; link.download = filename; link.style.display = "none";
  document.body.appendChild(link);
  try { link.click(); }
  finally { link.remove(); setTimeout(() => URL.revokeObjectURL(url), 60_000); }
}
