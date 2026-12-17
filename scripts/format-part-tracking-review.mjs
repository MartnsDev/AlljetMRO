import fs from "node:fs/promises";
import prettier from "prettier";
const files = [
  "src/lib/domain/part-tracking.ts",
  "src/lib/domain/commands.ts",
  "src/lib/server/part-tracking.ts",
  "src/app/api/parts/locations/route.ts",
  "src/app/api/parts/update/route.ts",
  "src/app/api/confirm/route.ts",
  "src/app/api/auth/[action]/route.ts",
  "src/app/api/operations/route.ts",
  "src/lib/server/errors.ts",
  "src/components/operation-form.tsx",
  "src/lib/photo.ts",
  "src/components/part-editor.tsx",
  "src/app/api/documents/[id]/route.ts",
  "src/lib/domain/resources.ts",
  "src/components/part-tracking-panel.tsx",
  "src/app/(hangar)/parts/new/page.tsx",
  "src/app/(hangar)/search/page.tsx",
  "src/app/(hangar)/records/[entity]/[id]/page.tsx",
  "src/app/(hangar)/components/new/page.tsx",
  "src/components/component-list.tsx",
  "src/components/tracked-photo-viewer.tsx",
  "tests/part-tracking.test.ts",
  "tests/part-photo-batch.test.ts",
  "tests/full/part-tracking.spec.ts",
  "playwright.full.config.ts",
  "src/components/part-tracking-tabs.tsx",
  "tests/part-signed-photo.test.ts",
  "docs/part-location-history.md",
  "scripts/format-part-tracking-review.mjs",
];
for (const path of files) {
  const source = await fs.readFile(path, "utf8");
  const content = await prettier.format(source, {
    ...(await prettier.resolveConfig(path)),
    filepath: path,
  });
  await fs.writeFile(path, content);
  console.log("REVIEW_FORMAT " + JSON.stringify({ path, content }));
}
