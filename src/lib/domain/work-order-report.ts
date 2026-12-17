import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import { z } from "zod";
import { company } from "../company";
import { dateBR } from "../utils";

export type ReportSection = {
  title: string;
  total: number | null;
  items: { title: string; lines: string[] }[];
  note?: string;
};
export type WorkOrderReport = {
  number: string;
  name: string;
  generatedAt: string;
  page: number;
  summary: { label: string; value: string }[];
  sections: ReportSection[];
};
export const reportPageSize = 25;
const maxCharacters = 250000;

export function reportPage(params: URLSearchParams) {
  if (
    [...params.keys()].some((key) => key !== "page") ||
    params.getAll("page").length > 1
  )
    throw Error("INVALID_OPERATION");
  return z.coerce
    .number()
    .int()
    .min(1)
    .max(10000)
    .parse(params.get("page") ?? 1);
}

export function pdfText(value: string, font: PDFFont) {
  const supported = new Set(font.getCharacterSet());
  return Array.from(value.replace(/\r\n?/g, "\n"))
    .map((character) => {
      if (character === "\n") return character;
      if (character === "\t") return "    ";
      const code = character.codePointAt(0)!;
      return supported.has(code)
        ? character
        : "[U+" + code.toString(16).toUpperCase().padStart(4, "0") + "]";
    })
    .join("");
}

export function wrapPDFText(
  text: string,
  font: PDFFont,
  size: number,
  width: number,
) {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const character of paragraph) {
      if (line && font.widthOfTextAtSize(line + character, size) > width) {
        const space = line.lastIndexOf(" ");
        if (space > 0) {
          lines.push(line.slice(0, space));
          line = line.slice(space + 1) + character;
        } else {
          lines.push(line);
          line = character;
        }
      } else line += character;
    }
    lines.push(line);
  }
  return lines;
}

export async function workOrderPDF(report: WorkOrderReport) {
  if (JSON.stringify(report).length > maxCharacters)
    throw Error("REPORT_TOO_LARGE");
  const pdf = await PDFDocument.create();
  pdf.setTitle(company.systemName + " | Ordem de serviço " + report.number);
  pdf.setAuthor(company.name);
  pdf.setSubject(
    "Controle operacional interno; não autoriza retorno ao serviço.",
  );
  pdf.setCreationDate(new Date(report.generatedAt));
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let page = pdf.addPage([595, 842]);
  let y = 760;
  let written = 0;
  function header() {
    page.drawText(company.systemName + " | OS " + report.number, {
      x: 42,
      y: 800,
      size: 15,
      font: bold,
      color: rgb(0.65, 0.08, 0.06),
    });
    page.drawText("Gerado em " + dateBR(report.generatedAt), {
      x: 42,
      y: 782,
      size: 8,
      font: regular,
    });
    page.drawLine({
      start: { x: 42, y: 773 },
      end: { x: 553, y: 773 },
      color: rgb(0.65, 0.08, 0.06),
      thickness: 1,
    });
  }
  function line(value: string, size = 10, strong = false) {
    const font = strong ? bold : regular;
    const text = pdfText(value, font);
    written += text.length;
    if (written > maxCharacters) throw Error("REPORT_TOO_LARGE");
    for (const wrapped of wrapPDFText(text, font, size, 511)) {
      if (y < 65) {
        if (pdf.getPageCount() >= 200) throw Error("REPORT_TOO_LARGE");
        page = pdf.addPage([595, 842]);
        y = 760;
        header();
      }
      page.drawText(wrapped, { x: 42, y, size, font });
      y -= size + 5;
    }
  }
  header();
  line(report.name, 14, true);
  line("Controle operacional interno. Responsáveis são autodeclarados.", 8);
  line("Conclusão administrativa não autoriza voo ou retorno ao serviço.", 8);
  line(
    "Página de registros " + report.page + "; até 25 registros por seção.",
    8,
  );
  for (const field of report.summary) line(field.label + ": " + field.value);
  for (const section of report.sections) {
    line("");
    line(section.title, 12, true);
    if (section.total === null) line("Informação indisponível neste ambiente.");
    else {
      const first = (report.page - 1) * reportPageSize + 1;
      const last = first + section.items.length - 1;
      line(
        section.items.length
          ? "Registros " + first + " a " + last + " de " + section.total
          : "Nenhum registro nesta página. Total: " + section.total,
        8,
      );
      if (last < section.total)
        line("Há mais registros. Gere a próxima página na ficha da OS.", 8);
    }
    if (section.note) line(section.note, 8);
    for (const item of section.items) {
      line(item.title, 10, true);
      for (const value of item.lines) line(value, 9);
      line("");
    }
  }
  const pages = pdf.getPages();
  for (const [index, sheet] of pages.entries()) {
    sheet.drawText(
      "Controle operacional interno | Folha " +
        (index + 1) +
        "/" +
        pages.length,
      { x: 42, y: 28, size: 8, font: regular },
    );
  }
  return pdf.save();
}
