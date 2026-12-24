import { Readable } from "node:stream";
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

  it("stops the source while the reader is stalled, and loses nothing when it resumes", async () => {
    let produced = 0;
    const source = Readable.from(
      (async function* () {
        for (; produced < 200; produced += 1) {
          // One small chunk per turn, so every batch is released after its write returned.
          await tick();
          yield Buffer.alloc(1024, produced);
        }
      })(),
    );
    const stream = source.pipe(new CoalesceChunks());
    for (let turn = 0; turn < 1000; turn += 1) await tick();
    expect(produced).toBeLessThan(100);
    const received = Buffer.concat((await stream.toArray()) as Buffer[]);
    const expected = Array.from({ length: 200 }, (_, index) => Buffer.alloc(1024, index));
    expect(received.equals(Buffer.concat(expected))).toBe(true);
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
