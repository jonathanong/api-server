import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import Router from "find-my-way";
import { compressSync } from "../src/compression.mts";
import { generateETag } from "../src/etag.mts";
import { createApp } from "../src/index.mts";
import { plainRows } from "./fixtures.mts";

// Usage: bun bun-serve-server.mts <library|node-http|bun-serve>. Serves the same list page three
// ways, to split the cost of `node:http` on Bun from the cost of this library:
// - library:   `createApp()` on `node:http`, as it runs today
// - node-http: the minimal handler below on `node:http`
// - bun-serve: the same minimal handler on `Bun.serve`
type BunServer = { port: number };
declare const Bun: {
  serve(options: {
    hostname: string;
    port: number;
    fetch: (request: Request) => globalThis.Response;
  }): BunServer;
};

const createBody = () => ({ items: plainRows, total: 50, next: null });
const readCpu = () => {
  const { user, system } = process.cpuUsage();
  return { micros: user + system };
};

const router = Router();
router.on("GET", "/plain", () => createBody());
router.on("GET", "/cpu", () => readCpu());

/** The work both adapters share: routing, serializing, hashing, compressing, and headers. */
function respond(url: string, accepted: string) {
  const route = router.find("GET", url);
  const body = Buffer.from(JSON.stringify((route!.handler as unknown as () => object)()));
  const encoding = ["br", "gzip"].find((name) => accepted.includes(name));
  const payload = encoding ? compressSync(encoding, body) : body;
  const headers: Record<string, string> = {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": String(payload.length),
    ETag: generateETag(body),
    "X-Content-Type-Options": "nosniff",
    ...(encoding && { "Content-Encoding": encoding, Vary: "Accept-Encoding" }),
  };
  return { headers, payload };
}

function listen(handler: Parameters<typeof createServer>[1]): void {
  const server = createServer(handler);
  server.keepAliveTimeout = 0;
  server.listen(0, "127.0.0.1", () => {
    process.stdout.write(`${(server.address() as AddressInfo).port}\n`);
  });
}

const variants: Record<string, () => void> = {
  library() {
    const app = createApp();
    app.route("/plain").get((ctx) => ctx.json(createBody()));
    app.route("/cpu").get((ctx) => ctx.json(readCpu()));
    listen(app.callback());
  },
  "node-http"() {
    listen((req, res) => {
      const accepted = String(req.headers["accept-encoding"]);
      const { headers, payload } = respond(req.url!, accepted);
      res.writeHead(200, headers).end(payload);
    });
  },
  "bun-serve"() {
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(request) {
        const accepted = String(request.headers.get("accept-encoding"));
        // `node:http` gives a path. Slicing it out costs less than parsing the whole URL.
        const path = request.url.slice(request.url.indexOf("/", "http://".length));
        const { headers, payload } = respond(path, accepted);
        return new globalThis.Response(payload as Uint8Array<ArrayBuffer>, { headers });
      },
    });
    process.stdout.write(`${server.port}\n`);
  },
};
variants[process.argv[2]]();
