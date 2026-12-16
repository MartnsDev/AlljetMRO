// A checkpoint is a queue position, never a verdict that a document is clean.
/** @param {{ initialCursor?: string, persist?: (cursor: string) => Promise<void> }} options */
export function pendingScanQueue(client, options = {}) {
  const validCursor = (value) =>
    typeof value === "string" &&
    (value === "" ||
      /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value));
  let cursor = options.initialCursor ?? "";
  if (!validCursor(cursor)) throw Error("Invalid scanner cursor");
  const persist = options.persist ?? (async () => {});
  async function read(after) {
    let query = client
      .from("document_versions")
      .select("id")
      .eq("scan_status", "pending")
      .order("id", { ascending: true })
      .limit(5);
    if (after) query = query.gt("id", after);
    const { data, error } = await query;
    if (error || !Array.isArray(data))
      throw Error("Scanner metadata unavailable");
    if (data.some((row) => !row || !validCursor(row.id) || !row.id))
      throw Error("Invalid scanner metadata");
    return data;
  }
  return {
    async batch() {
      let rows = await read(cursor);
      let nextCursor = cursor;
      if (!rows.length && cursor) {
        rows = await read("");
        nextCursor = "";
      }
      if (rows.length) nextCursor = rows[rows.length - 1].id;
      if (nextCursor !== cursor) await persist(nextCursor);
      cursor = nextCursor;
      return rows;
    },
  };
}
