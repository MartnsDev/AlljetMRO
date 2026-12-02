export const labelEntities = [
  "tools",
  "tool_kits",
  "locations",
  "part_instances",
  "stock_lots",
  "part_catalog",
] as const;
export type LabelEntity = (typeof labelEntities)[number];
export type ScanInput =
  | { kind: "record"; entity: LabelEntity; id: string }
  | { kind: "identifier"; value: string };
export type ScanMatch = {
  entity: LabelEntity;
  id: string;
  title: string;
  href: string;
  details: { label: string; value: string }[];
};
export type ScanResult = { matches: ScanMatch[]; truncated: boolean };

// Reject rather than silently truncate: a shortened serial can identify another item.
export function parseScanInput(value: string, origin: string): ScanInput {
  if (typeof value !== "string" || value.length > 500)
    throw Error("INVALID_SCAN");
  const code = value.trim();
  if (!code || /[\p{Cc}\p{Cf}]/u.test(code)) throw Error("INVALID_SCAN");
  if (/^(?:[a-z][a-z0-9+.-]*:|\/)/i.test(code)) {
    let url: URL;
    try {
      url = new URL(code, origin);
    } catch {
      throw Error("INVALID_SCAN");
    }
    const match =
      /^\/records\/([a-z_]+)\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i.exec(
        url.pathname,
      );
    if (
      !match ||
      url.origin !== origin ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !labelEntities.includes(match[1] as LabelEntity)
    )
      throw Error("INVALID_SCAN");
    return {
      kind: "record",
      entity: match[1] as LabelEntity,
      id: match[2].toLowerCase(),
    };
  }
  if (!/^[\p{L}\p{N}][\p{L}\p{N} ._/#()+%-]{0,99}$/u.test(code))
    throw Error("INVALID_SCAN");
  return { kind: "identifier", value: code };
}

// Kept for callers that need a safe internal destination; the scanner resolves on the server first.
export function scanDestination(value: string, origin: string): string | null {
  try {
    const code = parseScanInput(value, origin);
    return code.kind === "record"
      ? `/records/${code.entity}/${code.id}`
      : "/search?q=" + encodeURIComponent(code.value);
  } catch {
    return null;
  }
}
export function exactScanPattern(value: string) {
  return value.replace(/[\\%_]/g, (c) => "\\" + c);
}
