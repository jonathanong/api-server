import { Transform, type TransformCallback } from "node:stream";

const MAX_BATCH_BYTES = 16 * 1024;

/**
 * Joins chunks written in the same event loop turn. The compressor flushes after every write, so
 * fewer, larger writes cost less and compress better. A batch never waits for more data than its
 * turn produced, so output that is ready still leaves while the source waits for the rest.
 */
export class CoalesceChunks extends Transform {
  private batch: Buffer[] = [];
  private batchBytes = 0;
  private scheduled: NodeJS.Immediate | null = null;
  private acceptNext: TransformCallback | null = null;

  constructor() {
    super({ highWaterMark: MAX_BATCH_BYTES });
  }

  override _transform(chunk: Buffer, _encoding: string, callback: TransformCallback): void {
    this.batch.push(chunk);
    this.batchBytes += chunk.length;
    if (this.batchBytes >= MAX_BATCH_BYTES) this.release();
    else this.scheduled ??= setImmediate(() => this.release());
    // `Transform` only sees output pushed inside this call, and most batches are pushed later. Wait
    // here for a stalled reader, or the source would keep going and its output would pile up.
    if (this.readableLength < MAX_BATCH_BYTES) callback();
    else this.acceptNext = callback;
  }

  override _read(size: number): void {
    const callback = this.acceptNext;
    this.acceptNext = null;
    callback?.();
    super._read(size);
  }

  override _flush(callback: TransformCallback): void {
    this.release();
    callback();
  }

  private release(): void {
    this.cancelScheduled();
    if (this.batch.length === 0) return;
    const batch = this.batch.length === 1 ? this.batch[0] : Buffer.concat(this.batch);
    this.batch = [];
    this.batchBytes = 0;
    this.push(batch);
  }

  private cancelScheduled(): void {
    if (this.scheduled) clearImmediate(this.scheduled);
    this.scheduled = null;
  }
}
