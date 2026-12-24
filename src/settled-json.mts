import { Readable } from "node:stream";
import { MAX_SYNC_COMPRESSION_BYTES } from "./compression-limit.mts";
import { stringifyPlainJson } from "./plain-json.mts";

type SettledEntry = { key: string; value: unknown };
export type Entry = SettledEntry | { error: unknown };
const bodies = new WeakMap<object, string>();

/**
 * A stream of the entries as one chunk, or `null` when one is pending or not plain, or when the
 * body is too large to compress in one step. The response reads the body back with
 * `getSettledJsonBody` to send it without streaming.
 */
export function createSettledJsonStream(pending: {
  count: number;
  entries: Entry[];
}): Readable | null {
  if (pending.count > 0) return null;
  // Only a pending entry can turn into an error.
  const entries = pending.entries as SettledEntry[];
  const input = Object.fromEntries(entries.map(({ key, value }) => [key, value]));
  const body = stringifyPlainJson(input, MAX_SYNC_COMPRESSION_BYTES);
  if (body === null || Buffer.byteLength(body) > MAX_SYNC_COMPRESSION_BYTES) return null;
  const stream = Readable.from([body]);
  bodies.set(stream, body);
  return stream;
}

/** The body of an unread stream from `createSettledJsonStream`. */
export function getSettledJsonBody(stream: NodeJS.ReadableStream): string | undefined {
  const { destroyed, readableDidRead } = stream as Readable;
  return destroyed || readableDidRead ? undefined : bodies.get(stream);
}
