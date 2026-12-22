import { Readable } from "node:stream";
import { JsonStreamStringify } from "json-stream-stringify";
import { describe, expect, it } from "vitest";
import { stringifyPlainJson } from "./plain-json.mts";
import { read } from "./test-helpers/stream-json-object.mts";

function nest(depth: number): unknown {
  let value: unknown = 1;
  for (let level = 0; level < depth; level += 1) value = [value];
  return value;
}

describe("stringifyPlainJson", () => {
  it.each([
    ["primitives", ["a", 1, true, null]],
    ["numbers JSON cannot hold", [Number.NaN, Infinity, -0]],
    ["undefined inside objects and arrays", { a: undefined, b: [undefined, 1] }],
    ["array holes", Array(2)],
    ["dates, valid and invalid", { a: new Date(0), b: new Date(Number.NaN) }],
    ["escapes and lone surrogates", { 'k"\ud800': '😀"\\\n\u2028\u0007\ud800' }],
    ["a __proto__ key", JSON.parse('{"__proto__":{"a":1}}') as unknown],
    ["an object without a prototype", Object.assign(Object.create(null), { a: 1 }) as unknown],
    ["empty containers", [{}, []]],
  ])("writes %s as the streaming serializer does", async (_name, value) => {
    const plain = stringifyPlainJson(value);
    expect(plain).not.toBeNull();
    expect(plain).toBe(await read(new JsonStreamStringify(value)));
  });

  it.each([
    ["undefined", undefined],
    ["a nested promise", { a: [Promise.resolve(1)] }],
    ["a nested thenable", { a: Object.assign({}, { ["then"]: () => {} }) }],
    ["a nested stream", { a: Readable.from([]) }],
    ["a function", { a() {} }],
    ["a symbol", [Symbol("a")]],
    ["a bigint", { a: 1n }],
    ["a class instance", new Map()],
    ["more than 10,000 values", Array.from({ length: 10_000 }, () => 1)],
    ["more than 64 levels", nest(65)],
  ])("leaves %s to the streaming serializer", (_name, value) => {
    expect(stringifyPlainJson(value)).toBeNull();
  });
});
