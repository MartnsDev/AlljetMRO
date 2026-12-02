import { beforeEach, expect, it, vi } from "vitest";
const fake = vi.hoisted(() => ({
  error: null as unknown,
  rows: {} as Record<string, Record<string, unknown>[]>,
  patterns: [] as string[],
}));
vi.mock("../src/lib/server/db", () => ({
  db: () => ({
    from: (entity: string) => {
      const builder = {
        select: () => builder,
        limit: () => builder,
        eq: () => builder,
        ilike: (_key: string, pattern: string) => {
          fake.patterns.push(pattern);
          return builder;
        },
        is: () => builder,
        abortSignal: async () => ({
          data: fake.rows[entity] ?? [],
          error: fake.error,
        }),
      };
      return builder;
    },
  }),
}));
import { resolveScan } from "../src/lib/server/scan";
beforeEach(() => {
  fake.error = null;
  fake.rows = {};
  fake.patterns = [];
});
it("never converts a failed database lookup into a nonexistent label", async () => {
  fake.error = { message: "network failure" };
  await expect(
    resolveScan({ kind: "identifier", value: "PN-001" }),
  ).rejects.toThrow("SCAN_UNAVAILABLE");
});
it("deduplicates the same tool matching code and serial but retains different matching records", async () => {
  fake.rows.tools = [
    { id: "a", name: "A", code: "0001" },
    { id: "b", name: "B", serial_number: "0001" },
  ];
  const result = await resolveScan({ kind: "identifier", value: "0001" });
  expect(result.matches.map((r) => r.id)).toEqual(["a", "b"]);
  expect(result.truncated).toBe(false);
});
it("does not broaden underscores or percent characters to fuzzy searches", async () => {
  await resolveScan({ kind: "identifier", value: "PN_1%" });
  expect(fake.patterns.every((p) => p === "PN\\_1\\%")).toBe(true);
});
it("reports truncation instead of pretending a large ambiguous set is complete", async () => {
  fake.rows.tools = Array.from({ length: 21 }, (_, i) => ({
    id: String(i),
    name: "Tool " + i,
  }));
  const result = await resolveScan({ kind: "identifier", value: "DUP" });
  expect(result.matches).toHaveLength(20);
  expect(result.truncated).toBe(true);
});
