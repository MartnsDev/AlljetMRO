// Trusted local worker. No private file is sent to an external scanner service.
import { createClient } from "@supabase/supabase-js";
import WebSocket from "ws";
import { execFileSync } from "node:child_process";
import {
  mkdir,
  readFile,
  writeFile,
  mkdtemp,
  rename,
  rm,
  lstat,
} from "node:fs/promises";
import { userInfo, tmpdir } from "node:os";
import { join } from "node:path";
import { scannerSignatureDate } from "./lib/document-scanner.mjs";
import { pendingScanQueue } from "./lib/pending-scan-queue.mjs";
const endpoint = new URL(process.env.SUPABASE_URL || "invalid");
if (
  !["ecyzjuhryfqqpqoskyth.supabase.co", "localhost", "127.0.0.1"].includes(
    endpoint.hostname,
  )
)
  throw Error("Unexpected scanner project");
if (
  endpoint.hostname.endsWith(".supabase.co") &&
  endpoint.protocol !== "https:"
)
  throw Error("HTTPS required");
const database = process.env.CLAM_DATABASE_DIR || "/tmp/lavilli-clamav-camera";
if (!/^\/[\w/.-]+$/.test(database))
  throw Error("Configure an absolute scanner database path without spaces");
process.env.CLAM_DATABASE_DIR = database;
await mkdir(database, { recursive: true, mode: 0o700 });
const databaseInfo = await lstat(database);
if (
  !databaseInfo.isDirectory() ||
  databaseInfo.isSymbolicLink() ||
  databaseInfo.uid !== userInfo().uid ||
  databaseInfo.mode & 0o022
)
  throw Error(
    "Scanner database must be owned by the operator and protected from other writers",
  );
await mkdir(".local-secrets", { recursive: true, mode: 0o700 });
const client = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false }, realtime: { transport: WebSocket } },
);
const cursorFile =
  ".local-secrets/scanner-cursor-" +
  endpoint.hostname +
  "-" +
  (endpoint.port || "default") +
  ".json";
let initialCursor = "";
try {
  const info = await lstat(cursorFile);
  if (
    !info.isFile() ||
    info.isSymbolicLink() ||
    info.uid !== userInfo().uid ||
    (info.mode & 0o077) !== 0
  )
    throw Error("Scanner checkpoint must be private and owned by the operator");
  const saved = JSON.parse(await readFile(cursorFile, "utf8"));
  if (
    saved.version !== 1 ||
    saved.project !== endpoint.origin ||
    typeof saved.cursor !== "string"
  )
    throw Error("Invalid scanner checkpoint");
  initialCursor = saved.cursor;
} catch (error) {
  if (error?.code !== "ENOENT") throw Error("Scanner checkpoint unavailable");
}
const pending = pendingScanQueue(client, {
  initialCursor,
  persist: async (cursor) => {
    const folder = await mkdtemp(".local-secrets/scanner-cursor-");
    try {
      const temporary = join(folder, "cursor.json");
      await writeFile(
        temporary,
        JSON.stringify({ version: 1, project: endpoint.origin, cursor }),
        { mode: 0o600, flag: "wx" },
      );
      await rename(temporary, cursorFile);
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  },
});
let running = true,
  refreshAt = 0;
process.on("SIGINT", () => {
  running = false;
});
process.on("SIGTERM", () => {
  running = false;
});
async function cycle() {
  if (Date.now() > refreshAt) {
    let fresh = false;
    try {
      fresh = Date.now() - scannerSignatureDate() < 86400000;
    } catch {}
    if (!fresh) {
      const configFolder = await mkdtemp(join(tmpdir(), "lavilli-freshclam-"));
      const config = join(configFolder, "freshclam.conf");
      try {
        await writeFile(
          config,
          `DatabaseDirectory ${database}\nDatabaseMirror database.clamav.net\nDatabaseOwner ${userInfo().username}\nMaxAttempts 1\nConnectTimeout 15\nReceiveTimeout 60\n`,
          { mode: 0o600, flag: "wx" },
        );
        execFileSync("freshclam", ["--config-file=" + config], {
          stdio: "ignore",
          timeout: 300000,
        });
      } finally {
        await rm(configFolder, { recursive: true, force: true });
      }
    }
    scannerSignatureDate();
    refreshAt = Date.now() + 12 * 3600000;
  }
  scannerSignatureDate();
  const data = await pending.batch();
  let completed = 0,
    failed = 0;
  for (const version of data) {
    if (!running) break;
    try {
      execFileSync(
        process.execPath,
        ["scripts/scan-document.mjs", version.id],
        {
          env: process.env,
          stdio: "ignore",
          timeout: 90000,
        },
      );
      completed++;
    } catch {
      failed++;
    }
  }
  const status = {
    checkedAt: new Date().toISOString(),
    ready: failed === 0,
    pendingInBatch: data.length,
    completed,
    failed,
  };
  await writeFile(
    ".local-secrets/scanner-status.json",
    JSON.stringify(status),
    { mode: 0o600 },
  );
  console.log(JSON.stringify(status));
}
do {
  try {
    await cycle();
  } catch {
    const status = {
      checkedAt: new Date().toISOString(),
      ready: false,
      error: "Scanner unavailable; files stay pending",
    };
    await writeFile(
      ".local-secrets/scanner-status.json",
      JSON.stringify(status),
      { mode: 0o600 },
    );
    console.log(JSON.stringify(status));
  }
  if (process.argv.includes("--once") || !running) break;
  await new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      process.removeListener("SIGTERM", finish);
      process.removeListener("SIGINT", finish);
      resolve();
    };
    const timer = setTimeout(finish, 30000);
    process.once("SIGTERM", finish);
    process.once("SIGINT", finish);
  });
} while (running);
