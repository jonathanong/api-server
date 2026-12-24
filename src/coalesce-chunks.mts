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

  constructor() {
    super({ highWaterMark: MAX_BATCH_BYTES });
  }

  override _transform(chunk: Buffer, _encoding: string, callback: TransformCallback): void {
    this.batch.push(chunk);
    this.batchBytes += chunk.length;
    if (this.batchBytes >= MAX_BATCH_BYTES) this.release();
    else this.scheduled ??= setImmediate(() => this.release());
    callback();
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
