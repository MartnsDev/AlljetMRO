import { readFile } from "node:fs/promises";
import prettier from "prettier";
const paths = ["scripts/lib/pending-scan-queue.mjs","scripts/security-worker.mjs","tests/pending-scan-queue.test.ts"];
for (const path of paths) {
  const config = await prettier.resolveConfig(path);
  const content = await prettier.format(await readFile(path, "utf8"), { ...config, filepath: path });
  console.log("REVIEW_FORMAT " + JSON.stringify({ path, content }));
}
