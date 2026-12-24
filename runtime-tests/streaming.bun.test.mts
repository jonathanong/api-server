import { describe, expect, test } from "bun:test";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { createApp, streamJsonObject } from "../src/index.mts";

async function withApp(input: () => object, run: (url: string) => Promise<void>): Promise<void> {
  const app = createApp({ logger: {} });
  app.route("/").get(async (ctx) => {
    ctx.setType("json");
    await ctx.pipeline(streamJsonObject(input()));
  });
  const server = createServer(app.callback());
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe("streamed JSON on Bun", () => {
  for (const encoding of ["br", "gzip", "deflate", "identity"]) {
    test(`sends the ready entry before the pending one with ${encoding}`, async () => {
      const pending = Promise.withResolvers<string>();
      const input = () => ({ ready: "x".repeat(20), pending: pending.promise });
      await withApp(input, async (url) => {
        const response = await fetch(url, { headers: { "accept-encoding": encoding } });
        expect(response.headers.get("content-encoding")).toBe(
          encoding === "identity" ? null : encoding,
        );
        const decoder = new TextDecoder();
        let text = "";
        for await (const chunk of response.body!) {
          text += decoder.decode(chunk, { stream: true });
          if (text.includes("xxx")) pending.resolve("late");
        }
        expect(JSON.parse(text)).toEqual({ ready: "x".repeat(20), pending: "late" });
      });
    });
  }
});
