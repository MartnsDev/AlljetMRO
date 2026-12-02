// Local verification only. The production deployment continues to use next start/Vercel.
import { createServer } from "node:https";
import { readFileSync } from "node:fs";
import next from "next";

if (process.env.FULL_VERIFICATION !== "local-only")
  throw Error("HTTPS verification server is local-only");
const app = next({ dev: false, hostname: "localhost", port: 3100 });
await app.prepare();
const handle = app.getRequestHandler();
const server = createServer(
  {
    cert: readFileSync(process.env.VERIFICATION_TLS_CERT),
    key: readFileSync(process.env.VERIFICATION_TLS_KEY),
  },
  (req, res) => {
    req.headers["x-forwarded-proto"] = "https";
    void handle(req, res);
  },
);
server.listen(3100, "127.0.0.1", () => console.log("Ready in local HTTPS"));
for (const signal of ["SIGTERM", "SIGINT"])
  process.on(signal, () => {
    server.closeAllConnections();
    server.close(() => process.exit(0));
  });
