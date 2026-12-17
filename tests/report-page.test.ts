import { expect, it, vi } from "vitest";
import { reportPageRows } from "../src/lib/server/report-page";
const rangeError = { code: "PGRST103" };
it("preserves totals for sections whose requested page is already empty", async () => {
  const recount = vi.fn().mockResolvedValue({ count: 0, error: null });
  const result = await reportPageRows(
    Promise.resolve({ data: null, count: null, error: rangeError }),
    25,
    recount,
  );
  expect(result).toEqual({ data: [], count: 0, error: null });
  expect(recount).toHaveBeenCalledOnce();
});
it("does not hide failed count queries", async () => {
  await expect(
    reportPageRows(
      Promise.resolve({ data: null, count: null, error: rangeError }),
      25,
      async () => ({ count: null, error: Error("database unavailable") }),
    ),
  ).rejects.toThrow("database unavailable");
});
it("does not mask an inconsistent range response", async () => {
  await expect(
    reportPageRows(
      Promise.resolve({ data: null, count: null, error: rangeError }),
      25,
      async () => ({ count: 26, error: null }),
    ),
  ).rejects.toEqual(rangeError);
});
it("preserves database errors other than an empty range", async () => {
  const error = { code: "42501" };
  const recount = vi.fn();
  const result = await reportPageRows(
    Promise.resolve({ data: null, count: null, error }),
    25,
    recount,
  );
  expect(result.error).toEqual(error);
  expect(recount).not.toHaveBeenCalled();
});
it("returns successful pages without a separate count query", async () => {
  const expected = { data: [{ id: "record" }], count: 26, error: null };
  const recount = vi.fn();
  expect(await reportPageRows(Promise.resolve(expected), 25, recount)).toEqual(
    expected,
  );
  expect(recount).not.toHaveBeenCalled();
});
