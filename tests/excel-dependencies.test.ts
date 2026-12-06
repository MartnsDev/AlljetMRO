import { expect, it } from "vitest";
import ExcelJS from "exceljs";
import { createRequire } from "node:module";
import { Readable } from "node:stream";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
it("preserves PN and serial strings through XLSX buffer and streaming readers", async () => {
  const workbook = new ExcelJS.Workbook();
  workbook.addWorksheet("Componentes").addRows([
    ["P/N", "S/N"],
    ["PITOT-34", "0000-ABC"],
  ]);
  const bytes = await workbook.xlsx.writeBuffer();
  const read = new ExcelJS.Workbook();
  await read.xlsx.load(bytes);
  expect(read.worksheets[0].getCell("B2").value).toBe("0000-ABC");
  const reader = new ExcelJS.stream.xlsx.WorkbookReader(
    Readable.from([bytes]),
    { worksheets: "emit", sharedStrings: "cache" },
  );
  const rows = [];
  for await (const sheet of reader)
    for await (const row of sheet) rows.push(row.getCell(2).value);
  expect(rows).toContain("0000-ABC");
});
it("archiver utility preserves absolute exclusions when the folder contains braces", async () => {
  const folder = await mkdtemp(join(tmpdir(), "alljet-glob{7,8}-"));
  try {
    await writeFile(join(folder, "keep.txt"), "ok");
    await writeFile(join(folder, "skip.txt"), "private");
    const req = createRequire(import.meta.url);
    const excelRequire = createRequire(req.resolve("exceljs"));
    const archiveRequire = createRequire(excelRequire.resolve("archiver"));
    const utils = archiveRequire("archiver-utils") as {
      file: {
        expand: (options: Record<string, unknown>, pattern: string) => string[];
      };
    };
    expect(
      utils.file.expand(
        { cwd: folder, root: folder, ignore: ["/skip.txt"] },
        "*",
      ),
    ).toEqual(["keep.txt"]);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
