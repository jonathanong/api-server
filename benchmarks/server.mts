import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { plainRows, streamedRows } from "./fixtures.mts";

// Usage: server.mts <checkout>. Serves the scenarios with that checkout's source.
const checkout = resolve(process.argv[2] ?? ".");
const entry = pathToFileURL(resolve(checkout, "src/index.mts")).href;
const { createApp, streamJsonObject } = (await import(entry)) as typeof import("../src/index.mts");

const SLOW_ENTRY_MS = 50;
const scenarios: Record<string, () => object> = {
  plain: () => ({ items: plainRows, total: 50, next: null }),
  streamed: () => ({ items: streamedRows, total: 50, next: null }),
  mixed: () => ({ items: plainRows, total: Promise.resolve(50), next: null }),
  fields: () => Object.fromEntries(plainRows.map((row, id) => [`row${id}`, Promise.resolve(row)])),
  slow: () => ({ items: streamedRows, late: delay(SLOW_ENTRY_MS, "late") }),
};

const app = createApp();
for (const [name, createInput] of Object.entries(scenarios)) {
  app.route(`/${name}`).get(async (ctx) => {
    ctx.setType("json");
    await ctx.pipeline(streamJsonObject(createInput()));
  });
}
// Sent in one piece, so the library's own work is most of `small`.
app.route("/small").get((ctx) => ctx.json({ id: 1, name: "amber" }));
app.route("/list").get((ctx) => ctx.json({ items: plainRows, total: 50, next: null }));
app.route("/cpu").get((ctx) => {
  const { user, system } = process.cpuUsage();
  ctx.json({ micros: user + system });
});

const server = createServer(app.callback());
// A side sits idle while the other one runs, which must not close its connections.
server.keepAliveTimeout = 0;
server.listen(0, "127.0.0.1", () => {
  process.stdout.write(`${(server.address() as AddressInfo).port}\n`);
});
