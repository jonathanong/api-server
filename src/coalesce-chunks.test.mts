import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { CoalesceChunks } from "./coalesce-chunks.mts";
import { tick } from "./test-helpers/stream-json-object.mts";

function collect(stream: CoalesceChunks): string[] {
  const chunks: string[] = [];
  stream.on("data", (chunk: Buffer) => chunks.push(chunk.toString()));
  return chunks;
}

describe("CoalesceChunks", () => {
  it("joins chunks written in one turn and releases them without waiting for more", async () => {
    const stream = new CoalesceChunks();
    const chunks = collect(stream);
    stream.write("a");
    stream.write("b");
    await tick();
    expect(chunks).toEqual(["ab"]);
    stream.write("c");
    await tick();
    expect(chunks).toEqual(["ab", "c"]);
  });

  it("releases a full batch at once and the rest when the source ends", async () => {
    const stream = new CoalesceChunks();
    const half = "x".repeat(8 * 1024);
    stream.write(half);
    expect(stream.readableLength).toBe(0);
    stream.write(half);
    expect(stream.readableLength).toBe(16 * 1024);
    stream.end("tail");
    const chunks = (await stream.toArray()) as Buffer[];
    expect(Buffer.concat(chunks).toString()).toBe(`${half}${half}tail`);
  });

  it("stops accepting data while its reader is stalled", async () => {
    const stream = new CoalesceChunks();
    const source = new PassThrough({ highWaterMark: 1024 });
    source.pipe(stream);
    let written = 0;
    while (written < 100 && source.write(Buffer.alloc(1024))) written += 1;
    for (let turn = 0; turn < 100; turn += 1) {
      await tick();
      if (!source.writableNeedDrain) source.write(Buffer.alloc(1024));
    }
    expect(stream.readableLength + stream.writableLength).toBeLessThanOrEqual(48 * 1024);
    expect(source.writableNeedDrain).toBe(true);
    source.destroy();
    stream.destroy();
  });

  it("drops a pending batch when it is destroyed", async () => {
    const stream = new CoalesceChunks();
    const errors: Error[] = [];
    stream.on("error", (error) => errors.push(error));
    const chunks = collect(stream);
    stream.write("a");
    stream.destroy();
    await tick();
    expect(chunks).toEqual([]);
    expect(errors).toEqual([]);
  });
});
