import { Readable, Transform } from "node:stream";
import { finished } from "node:stream/promises";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { Application } from "./application.mts";
import type { Context } from "./context.mts";
import { streamJsonObject } from "./stream-json-object.mts";
import { read } from "./test-helpers/stream-json-object.mts";
import { withServer } from "./test-helpers/with-server.mts";

const JSON_TYPE = "application/json; charset=utf-8";

async function respond(
  handler: (ctx: Context) => Promise<void>,
  headers: Record<string, string> = {},
): Promise<request.Response> {
  const app = new Application();
  app.route("/").get(handler);
  let response!: request.Response;
  await withServer(app.callback(), async (server) => {
    response = await request(server).get("/").set("Accept-Encoding", "gzip").set(headers);
  });
  return response;
}

describe("streamJsonObject with nothing pending", () => {
  it("writes the whole object as one chunk", async () => {
    const stream = streamJsonObject({ a: 1, omitted: undefined, b: [{ c: "d" }] });
    expect(await stream.toArray()).toEqual(['{"a":1,"b":[{"c":"d"}]}']);
  });

  it("writes arrays and dates as an object of their entries", async () => {
    expect(await read(streamJsonObject(["a", "b"]))).toBe('{"0":"a","1":"b"}');
    expect(await read(streamJsonObject(new Date(0)))).toBe("{}");
  });

  it.each([
    ["strings over 1 MB in total", "x".repeat(600 * 1024)],
    ["strings over 1 MB only once encoded", "é".repeat(300 * 1024)],
  ])("writes %s one entry at a time", async (_name, value) => {
    const chunks = (await streamJsonObject({ a: value, b: value }).toArray()) as string[];
    expect(chunks).toEqual(["{", `"a":"${value}"`, `,"b":"${value}"`, "}"]);
  });

  it("is sent with a length and an ETag, like json()", async () => {
    const data = { items: Array.from({ length: 200 }, (_, id) => ({ id })) };
    const streamed = await respond((ctx) => ctx.pipeline(streamJsonObject(data)));
    const buffered = await respond(async (ctx) => ctx.json(data));
    expect(streamed.body).toEqual(data);
    expect(streamed.headers["content-encoding"]).toBe("gzip");
    for (const name of ["content-type", "content-length", "etag", "vary", "transfer-encoding"]) {
      expect(streamed.headers[name], name).toBe(buffered.headers[name]);
    }
    expect(streamed.headers["content-length"]).toBeDefined();
  });

  it("answers a matching If-None-Match with 304", async () => {
    const handler = (ctx: Context) => ctx.pipeline(streamJsonObject({ a: 1 }));
    const first = await respond(handler);
    const second = await respond(handler, { "If-None-Match": first.headers["etag"]! });
    expect(second.status).toBe(304);
  });

  it("keeps the handler's status and content type", async () => {
    const response = await respond(async (ctx) => {
      ctx.setStatus(201);
      ctx.setType("application/problem+json");
      await ctx.pipeline(streamJsonObject({ a: 1 }));
    });
    expect(response.status).toBe(201);
    expect(response.headers["content-type"]).toBe("application/problem+json");
  });

  it("lets the source it did not read end normally", async () => {
    const source = streamJsonObject({ a: 1 });
    const ended = finished(source);
    await respond((ctx) => ctx.pipeline(source));
    await ended;
    expect(source.readableEnded).toBe(true);
  });

  const upperCase = () =>
    new Transform({
      transform: (chunk: Buffer, _encoding, callback) =>
        callback(null, chunk.toString().toUpperCase()),
    });
  it.each<[string, (ctx: Context) => Promise<void>, unknown]>([
    [
      "a pending value",
      (ctx) => ctx.pipeline(streamJsonObject({ a: Promise.resolve(1) })),
      { a: 1 },
    ],
    [
      "a value that is not plain",
      (ctx) => ctx.pipeline(streamJsonObject({ a: { b: Promise.resolve(1) } })),
      { a: { b: 1 } },
    ],
    [
      "a nested stream",
      (ctx) => ctx.pipeline(streamJsonObject({ a: Readable.from(["b"]) })),
      { a: ["b"] },
    ],
    ["a transform", (ctx) => ctx.pipeline(streamJsonObject({ a: 1 }), upperCase()), { A: 1 }],
    [
      "a body too large to compress in one step",
      (ctx) => ctx.pipeline(streamJsonObject({ a: "x".repeat(1024 * 1024) })),
      { a: "x".repeat(1024 * 1024) },
    ],
  ])("still streams %s", async (_name, run, body) => {
    const response = await respond((ctx) => {
      ctx.setType("json");
      return run(ctx);
    });
    expect(response.headers["content-type"]).toBe(JSON_TYPE);
    expect(response.headers["content-length"]).toBeUndefined();
    expect(response.headers["content-encoding"]).toBe("gzip");
    expect(response.body).toEqual(body);
  });

  it("still streams when the handler set its own ETag", async () => {
    const response = await respond(async (ctx) => {
      ctx.set("ETag", '"v1"');
      await ctx.pipeline(streamJsonObject({ a: 1 }));
    });
    expect(response.headers["etag"]).toBe('"v1"');
    expect(response.headers["content-length"]).toBeUndefined();
  });

  it("does not resend a source that was already read", async () => {
    const source = streamJsonObject({ a: 1 });
    await read(source);
    const response = await respond((ctx) => {
      ctx.setType("json");
      return ctx.pipeline(source);
    });
    expect(response.text).toBe("");
  });
});
