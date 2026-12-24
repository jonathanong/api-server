import { Readable } from "node:stream";

// Limits on what is serialized in one synchronous step. They count values and levels, not bytes,
// so long strings are still written in one chunk. Circular values run into the depth limit.
const MAX_VALUES = 10_000;
const MAX_DEPTH = 64;

/**
 * Serializes data that is already resolved: primitives, arrays, plain objects, and dates.
 * Returns `null` for anything else, such as a nested promise, stream, or class instance, whose
 * output only the streaming serializer can produce.
 */
export function stringifyPlainJson(value: unknown): string | null {
  return isPlain(value, { left: MAX_VALUES }, 0) ? JSON.stringify(value) : null;
}

export type SettledEntry = { key: string; value: unknown };
const bodies = new WeakMap<object, string>();

/**
 * A stream of settled entries as one chunk, or `null` when a value is not plain. The response
 * reads the body back with `getSettledJsonBody` to send it without streaming.
 */
export function createSettledJsonStream(entries: SettledEntry[]): Readable | null {
  const body = stringifyPlainJson(
    Object.fromEntries(entries.map(({ key, value }) => [key, value])),
  );
  if (body === null) return null;
  const stream = Readable.from([body]);
  bodies.set(stream, body);
  return stream;
}

/** The body of an unread stream from `createSettledJsonStream`. */
export function getSettledJsonBody(stream: NodeJS.ReadableStream): string | undefined {
  const { destroyed, readableDidRead } = stream as Readable;
  return destroyed || readableDidRead ? undefined : bodies.get(stream);
}

function isPlain(value: unknown, budget: { left: number }, depth: number): boolean {
  budget.left -= 1;
  if (budget.left < 0) return false;
  if (value === null) return true;
  switch (typeof value) {
    case "string":
    case "number":
    case "boolean":
      return true;
    case "undefined":
      // Omitted from an object and `null` in an array, but an entry of its own has no output.
      return depth > 0;
    case "object":
      return depth < MAX_DEPTH && isPlainObject(value, budget, depth);
    default:
      return false;
  }
}

function isPlainObject(value: object, budget: { left: number }, depth: number): boolean {
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype === Date.prototype) return !Object.hasOwn(value, "toJSON");
  if ("toJSON" in value) return false;
  if (Array.isArray(value)) {
    // `every` skips holes, but `JSON.stringify` writes a `null` for each one.
    if (value.length > budget.left) return false;
    return value.every((item) => isPlain(item, budget, depth + 1));
  }
  if (prototype !== Object.prototype && prototype !== null) return false;
  for (const key of Object.keys(value)) {
    // Reading through the descriptor leaves a getter for the serializer to run, once.
    const property = Object.getOwnPropertyDescriptor(value, key)!;
    if (property.get || !isPlain(property.value, budget, depth + 1)) return false;
  }
  return true;
}
