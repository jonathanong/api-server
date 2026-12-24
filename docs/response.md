# Response

## Buffered responses

The buffered send methods collect the entire body in memory, compute an ETag,
apply compression if eligible, set `Content-Type`, `Content-Length`, and
`ETag` headers, then write the response in one shot.

```ts
ctx.json({ hello: "world" });
// Content-Type: application/json; charset=utf-8

ctx.response.text("plain text");
// Content-Type: text/plain; charset=utf-8

ctx.response.html("<h1>Hello</h1>");
// Content-Type: text/html; charset=utf-8

ctx.response.xml("<root/>");
// Content-Type: application/xml; charset=utf-8

ctx.response.buffer(Buffer.from([0x89, 0x50, 0x4e, 0x47]), "image/png");
// Content-Type: image/png
```

`ctx.json(data)` is shorthand for `ctx.response.json(data)`.

### Status code

Set the status code with `ctx.setStatus()` before the send call:

```ts
ctx.setStatus(201);
ctx.json({ created: true });
```

Status codes `204` and `205` are handled specially — calling `ctx.setStatus(204)`
immediately sends an empty response; no additional send call is required or
permitted.

```ts
app.route("/item/:id").delete((ctx) => {
  ctx.setStatus(204); // sends immediately
});
```

### ETag and conditional GET

All 2xx buffered responses automatically include an `ETag` header (SHA-256,
base64url). If the client sends a matching `If-None-Match`, the framework
returns `304 Not Modified` without sending the body. Non-2xx responses do not
get an ETag. See [etag-and-caching.md](etag-and-caching.md).

## Streaming responses (pipeline)

Use `ctx.pipeline()` (or `ctx.response.pipeline()`) to stream a readable
source — optionally through transform streams — to the client.

```ts
import { createReadStream } from "node:fs";

app.route("/file").get(async (ctx) => {
  ctx.setType("application/octet-stream");
  await ctx.pipeline(createReadStream("/path/to/file"));
});
```

With transform streams:

```ts
import { createGunzip } from "node:zlib";

app.route("/decompressed").get(async (ctx) => {
  ctx.setType("text/plain");
  await ctx.pipeline(createReadStream("file.gz"), createGunzip());
});
```

`pipeline()` returns a `Promise` that resolves when the stream finishes. The
`Server-Timing` header is sent as an HTTP trailer for streaming responses.

### Streaming JSON objects

`streamJsonObject()` produces a backpressure-safe readable JSON object. Use it
with `ctx.pipeline()` for object fields whose values may settle asynchronously.
Synchronous properties are emitted first in object order; promise properties
are emitted in settlement order, and `undefined` properties are omitted.
`streamJsonObject()` observes only top-level properties; nested values are
passed unchanged to the JSON stream serializer. Pass a plain data object: its
property enumeration follows `Object.entries()`.

A value that is already plain data (strings, numbers, booleans, `null`, arrays,
plain objects, and dates) is serialized with `JSON.stringify` and written as one
chunk. A value is streamed in smaller chunks when it holds anything else, such
as a promise, stream, class instance, object getter, or custom `toJSON`, or when
it has more than 64 levels or more than 10,000 values, counting itself.

```ts
import { streamJsonObject } from "@jongleberry/api-server";

app.route("/dashboard").get(async (ctx) => {
  ctx.setType("application/json; charset=utf-8");
  await ctx.pipeline(
    streamJsonObject({
      profile: getProfile(),
      recommendations: getRecommendations(),
      optional: undefined,
    }),
  );
});
```

When every value is already plain data and the whole object is within those
limits, there is nothing to stream. `ctx.pipeline()` then sends the body the way
`ctx.json()` does, with `Content-Length`, an `ETag` on 2xx responses,
`Server-Timing` as a header, and no compression under 1024 bytes. It still
streams when you pass transforms, when the handler set its own `ETag`, or when
the body is over 1 MB.

If a top-level promise rejects or a value cannot be serialized, the stream
errors and `pipeline()` rejects. Destroying the consumer cancels the active
serializer.

### HEAD handling

For both buffered and streaming responses, `HEAD` requests receive the same
headers as a `GET` but no response body. The handler code is identical — the
framework suppresses the body automatically.

```ts
app.route("/data").get((ctx) => {
  ctx.json({ value: 42 }); // HEAD /data returns headers only
});
```

## Double-send protection

Calling any response method after the response has already been sent throws
`"Response already sent"`. The error is emitted via `app.on('error', ...)` —
the client already has a response, so it does not produce another one.

```ts
app.route("/bad").get((ctx) => {
  ctx.json({ first: true });
  ctx.json({ second: true }); // throws — caught and emitted as 'error'
});
```
