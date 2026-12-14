// @vitest-environment node
import { expect, it, vi } from "vitest";
import { PDFDocument, PDFPage } from "pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { revenueGoalExport } from "./revenueGoalExport";
import { renderRevenueGoalPdf } from "./revenueGoalPdf";
import { revenueExportFixture, exportTime } from "../../test/fixtures/revenueExport.mjs";

async function inspect(report) {
  const bytes = await renderRevenueGoalPdf(report);
  const doc = await PDFDocument.load(bytes);
  expect(doc.getTitle()).toContain("Revenue for P+L and Campaign Goals");
  const task = getDocument({ data: bytes, isEvalSupported: false, useSystemFonts: true });
  try {
    const pdf = await task.promise, texts = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i), content = await page.getTextContent();
      texts.push(content.items.map(item => item.str || "").join(" "));
      for (const item of content.items.filter(item => item.str)) {
        expect(item.transform[4]).toBeGreaterThanOrEqual(43);
        expect(item.transform[4] + item.width).toBeLessThanOrEqual(569);
        expect(item.transform[5]).toBeGreaterThanOrEqual(28);
        expect(item.transform[5]).toBeLessThanOrEqual(753);
      }
      expect(texts.at(-1)).toContain(`Page ${i} of ${pdf.numPages}`);
    }
    return texts;
  } finally { await task.destroy(); }
}
it("creates readable letter-size pages with exact totals, all sections and bounded text", async () => {
  const pages = await inspect(revenueGoalExport(revenueExportFixture(), exportTime));
  const text = pages.join(" ");
  expect(pages.length).toBeGreaterThanOrEqual(4); expect(pages.length).toBeLessThanOrEqual(8);
  for (const label of ["$810,000.00", "$1,230,000.00", "$850,000.00", "Conservative", "High-end", "Fictional estate", "Source dates and reporting basis", "31162", "31163"])
    expect(text).toContain(label);
  expect(text).not.toMatch(/NaN|undefined|null/);
  expect(text).not.toContain("-$0.00");
  const obligation = pages.find(page => page.includes("Campaign funding obligation"));
  expect(obligation).toContain("May need operating-budget support at year end");
  const overlaps = pages.find(page => page.includes("Historical cash overlap adjustments"));
  expect(overlaps).toContain("Net historical cash estimate");
  for (const goal of ["P&L goal", "Campaign goal"]) {
    const statement = pages.find(page => page.includes(`${goal}: funding statement`));
    expect(statement).toContain(`${goal}: year-end outlook`);
    expect(statement).toContain("Projected year-end total");
  }
});
it("prints missing amounts as awaiting source instead of fabricated zero values", async () => {
  const input = revenueExportFixture(); input.cashData = null;
  const pages = await inspect(revenueGoalExport(input, exportTime));
  expect(pages.join(" ")).toContain("Awaiting source");
  expect(pages[0]).toContain("Some totals are awaiting");
});
it("prints custom percentages and matching scenario totals within page margins", async () => {
  const input = revenueExportFixture();
  input.data.goal.comparisonPercentages = { rates: { tax: { conservativeBps: 5000, highEndBps: 12000 }, cash: { conservativeBps: 6000, highEndBps: 15000 } } };
  const report = revenueGoalExport(input, exportTime), pages = await inspect(report), text = pages.join(' ');
  for (const label of ['$1,030,000.00', '$1,450,000.00', '50% / 100% / 120%', '60% / 100% / 150%']) expect(text).toContain(label);
  expect(text).toMatch(/Projected gift re-investment \(10%\)\s+\$100,000\.00/);
  expect(text).toMatch(/Projected Impact Fund cash\s+\$30,000\.00/);
  const salary = report.blocks.find(block => block.title === 'Campaign funding year-end scenarios');
  expect(salary.rows.map(row => row.cents)).toEqual([83000000, 85000000, 85000000]);
  expect(pages.length).toBeLessThanOrEqual(8);
});
it("paginates long manual lists and unbroken labels without dropping or clipping rows", async () => {
  const input = revenueExportFixture();
  input.data.goal.fixedContributions = Array.from({ length: 55 }, (_, i) => ({ key: String(i), label: `Fictional-${i}-` + "X".repeat(130), cents: 100000, status: "expected" }));
  const pages = await inspect(revenueGoalExport(input, exportTime));
  expect(pages.length).toBeGreaterThan(6);
  for (let i = 0; i < 55; i++) expect(pages.join(" ")).toContain(`Fictional-${i}-`);
});
it("fails visibly rather than silently corrupting an unsupported label", async () => {
  const report = revenueGoalExport(revenueExportFixture(), exportTime);
  report.blocks[0].rows[0].label = "\u4e2d";
  await expect(renderRevenueGoalPdf(report)).rejects.toThrow();
});
it("keeps the double rule below a total clear of the following row", async () => {
  const text = vi.spyOn(PDFPage.prototype, "drawText"), lines = vi.spyOn(PDFPage.prototype, "drawLine");
  try {
    await renderRevenueGoalPdf({ title: "Revenue for P+L and Campaign Goals", period: "FY27", generatedAt: exportTime,
      blocks: [{ title: "Year-end outlook", notes: [], rows: [
        { label: "Projected year-end total", kind: "total", emphasis: true, cents: 10000 },
        { label: "Annual revenue goal", cents: 12000 },
      ] }] });
    const totalY = text.mock.calls.find(([label]) => label === "Projected year-end total")[1].y;
    const nextY = text.mock.calls.find(([label]) => label === "Annual revenue goal")[1].y;
    const rules = lines.mock.calls.map(([line]) => line.start.y).filter(y => y < totalY && y > nextY);
    expect(rules).toHaveLength(2);
    expect(Math.min(...rules) - nextY).toBeGreaterThan(10);
  } finally { text.mockRestore(); lines.mockRestore(); }
});
