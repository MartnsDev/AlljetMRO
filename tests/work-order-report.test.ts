import { expect, it } from "vitest";
import { PDFDocument, StandardFonts } from "pdf-lib";
import {
  pdfText,
  reportPage,
  workOrderPDF,
  wrapPDFText,
  type WorkOrderReport,
} from "../src/lib/domain/work-order-report";

const report: WorkOrderReport = {
  number: "000123",
  name: "Inspeção — TESTE",
  generatedAt: "2026-12-14T12:00:00.000Z",
  page: 1,
  summary: [{ label: "Descrição", value: "A".repeat(500) }],
  sections: [
    {
      title: "Tarefas",
      total: 26,
      items: [{ title: "Inspeção", lines: ["Série 00001234"] }],
    },
  ],
};
it("rejects ambiguous and unbounded report pagination", () => {
  expect(reportPage(new URLSearchParams())).toBe(1);
  expect(reportPage(new URLSearchParams("page=2"))).toBe(2);
  for (const query of [
    "page=0",
    "page=-1",
    "page=1.5",
    "page=10001",
    "page=",
    "page=1&page=2",
    "entity=tools",
  ])
    expect(() => reportPage(new URLSearchParams(query))).toThrow();
});
it("preserves identifiers and explicitly encodes unsupported Unicode", async () => {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  expect(pdfText("S/N 00001234 Ω 🚀", font)).toBe(
    "S/N 00001234 [U+03A9] [U+1F680]",
  );
  const identifier = "00001234".repeat(120);
  const lines = wrapPDFText(identifier, font, 10, 200);
  expect(lines.join("")).toBe(identifier);
  expect(lines.every((line) => font.widthOfTextAtSize(line, 10) <= 200)).toBe(
    true,
  );
});
it("produces a readable multipage PDF without truncating lengthy records", async () => {
  const bytes = await workOrderPDF({
    ...report,
    sections: [
      {
        title: "Histórico",
        total: 25,
        items: Array.from({ length: 25 }, (_, i) => ({
          title: "Componente " + i,
          lines: [
            "Série: " + "0000".repeat(80),
            "Descrição: " + "Inspeção completa ".repeat(80),
          ],
        })),
      },
    ],
  });
  const pdf = await PDFDocument.load(bytes);
  expect(pdf.getTitle()).toContain("000123");
  expect(pdf.getPageCount()).toBeGreaterThan(1);
  expect(pdf.getSubject()).toContain("não autoriza");
});
it("fails explicitly on excessive content rather than silently dropping it", async () => {
  await expect(
    workOrderPDF({ ...report, name: "X".repeat(250001) }),
  ).rejects.toThrow("REPORT_TOO_LARGE");
});
