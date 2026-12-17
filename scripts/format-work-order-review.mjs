import { readFile } from "node:fs/promises";
import prettier from "prettier";
const paths = ["src/lib/server/report-page.ts","src/lib/server/work-order-report.ts","tests/report-page.test.ts"];
for (const path of paths) {
  const config = await prettier.resolveConfig(path);
  const content = await prettier.format(await readFile(path, "utf8"), { ...config, filepath: path });
  console.log("REVIEW_FORMAT " + JSON.stringify({ path, content }));
}
