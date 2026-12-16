import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import prettier from "prettier";
if (process.argv.includes("--prepare-lock")) {
  execFileSync("npm", ["audit", "fix", "--package-lock-only", "--ignore-scripts", "--no-fund"], { stdio: "inherit" });
  const content = await readFile("package-lock.json", "utf8");
  const total = Math.ceil(content.length / 4000);
  for (let index = 0; index < total; index++) {
    console.log("REVIEW_LOCK " + JSON.stringify({ index, total, content: content.slice(index * 4000, (index + 1) * 4000) }));
  }
}
const paths = ["scripts/lib/pending-scan-queue.mjs","scripts/security-worker.mjs","tests/pending-scan-queue.test.ts"];
for (const path of paths) {
  const config = await prettier.resolveConfig(path);
  const content = await prettier.format(await readFile(path, "utf8"), { ...config, filepath: path });
  console.log("REVIEW_FORMAT " + JSON.stringify({ path, content }));
}
