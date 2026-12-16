import { readFile } from "node:fs/promises";
import prettier from "prettier";
const paths = ["src/lib/domain/work-order-report.ts","src/lib/server/work-order-report.ts","src/app/api/work-orders/[id]/report/route.ts","src/lib/server/errors.ts","src/components/record-actions.tsx","tests/work-order-report.test.ts","tests/work-order-report-data.test.ts","tests/work-order-report-route.test.ts","tests/full/work-order-report.spec.ts","playwright.full.config.ts"];
for (const path of paths) {
  const config = await prettier.resolveConfig(path);
  const content = await prettier.format(await readFile(path, "utf8"), { ...config, filepath: path });
  console.log("REVIEW_FORMAT " + JSON.stringify({ path, content }));
}
