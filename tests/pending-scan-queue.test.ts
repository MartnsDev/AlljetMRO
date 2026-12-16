import { expect, it } from "vitest";
import { pendingScanQueue } from "../scripts/lib/pending-scan-queue.mjs";

function database(ids: string[]) {
  const pending = new Set(ids);
  let unavailable = false;
  let reads = 0;
  const client = {
    from(table: string) {
      expect(table).toBe("document_versions");
      let cursor: string | null = null;
      let size = 0;
      const query = {
        select(columns: string) {
          expect(columns).toBe("id");
          return query;
        },
        eq(column: string, value: string) {
          expect([column, value]).toEqual(["scan_status", "pending"]);
          return query;
        },
        order(column: string, options: { ascending: boolean }) {
          expect([column, options.ascending]).toEqual(["id", true]);
          return query;
        },
        limit(count: number) {
          size = count;
          return query;
        },
        gt(column: string, after: string) {
          expect(column).toBe("id");
          cursor = after;
          return query;
        },
        then(
          resolve: (result: {
            data: { id: string }[] | null;
            error: Error | null;
          }) => unknown,
        ) {
          reads++;
          return Promise.resolve(
            resolve({
              data: unavailable
                ? null
                : [...pending]
                    .sort()
                    .filter((id) => !cursor || id > cursor)
                    .slice(0, size)
                    .map((id) => ({ id })),
              error: unavailable ? Error("offline") : null,
            }),
          );
        },
      };
      return query;
    },
  };
  return {
    client,
    pending,
    fail(value: boolean) {
      unavailable = value;
    },
    reads: () => reads,
  };
}
const ids = Array.from(
  { length: 12 },
  (_, i) => "00000000-0000-4000-8000-" + String(i + 1).padStart(12, "0"),
);
it("continues beyond five persistent failures and revisits them on the next pass", async () => {
  const fake = database(ids);
  const queue = pendingScanQueue(fake.client);
  expect((await queue.batch()).map((row: { id: string }) => row.id)).toEqual(
    ids.slice(0, 5),
  );
  expect((await queue.batch()).map((row: { id: string }) => row.id)).toEqual(
    ids.slice(5, 10),
  );
  expect((await queue.batch()).map((row: { id: string }) => row.id)).toEqual(
    ids.slice(10),
  );
  expect((await queue.batch()).map((row: { id: string }) => row.id)).toEqual(
    ids.slice(0, 5),
  );
  expect(fake.pending.size).toBe(12);
});
it("finds newly inserted pending files behind the cursor without unbounded reads", async () => {
  const fake = database(ids.slice(5));
  const queue = pendingScanQueue(fake.client);
  await queue.batch();
  fake.pending.add(ids[0]);
  await queue.batch();
  const before = fake.reads();
  expect((await queue.batch()).map((row: { id: string }) => row.id)).toContain(
    ids[0],
  );
  expect(fake.reads() - before).toBe(2);
});
it("does not advance past a metadata failure or treat it as an empty queue", async () => {
  const fake = database(ids);
  const queue = pendingScanQueue(fake.client);
  await queue.batch();
  fake.fail(true);
  await expect(queue.batch()).rejects.toThrow("Scanner metadata unavailable");
  fake.fail(false);
  expect((await queue.batch()).map((row: { id: string }) => row.id)).toEqual(
    ids.slice(5, 10),
  );
});
it("returns an empty queue with one bounded metadata query", async () => {
  const fake = database([]);
  expect(await pendingScanQueue(fake.client).batch()).toEqual([]);
  expect(fake.reads()).toBe(1);
});

it("continues after five failed files across worker restarts", async () => {
  const fake = database(ids);
  let checkpoint = "";
  const persist = async (cursor: string) => {
    checkpoint = cursor;
  };
  await pendingScanQueue(fake.client, { persist }).batch();
  const restarted = pendingScanQueue(fake.client, {
    initialCursor: checkpoint,
    persist,
  });
  expect(
    (await restarted.batch()).map((row: { id: string }) => row.id),
  ).toEqual(ids.slice(5, 10));
  expect(fake.pending.size).toBe(12);
});
it("does not advance when a checkpoint cannot be saved", async () => {
  const fake = database(ids);
  let fail = true;
  const queue = pendingScanQueue(fake.client, {
    persist: async () => {
      if (fail) throw Error("checkpoint unavailable");
    },
  });
  await expect(queue.batch()).rejects.toThrow("checkpoint unavailable");
  fail = false;
  expect((await queue.batch()).map((row: { id: string }) => row.id)).toEqual(
    ids.slice(0, 5),
  );
});
it("rejects malformed saved cursors before accessing metadata", () => {
  const fake = database(ids);
  expect(() =>
    pendingScanQueue(fake.client, { initialCursor: "invalid,id.gt.any" }),
  ).toThrow("Invalid scanner cursor");
  expect(fake.reads()).toBe(0);
});
