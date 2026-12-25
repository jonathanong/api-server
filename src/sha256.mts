import { hash } from "node:crypto";

/** Returns the SHA-256 digest bytes for a string or visible ArrayBufferView bytes. */
export function sha256(input: string | NodeJS.ArrayBufferView): Buffer {
  return hash("sha256", input, "buffer");
}
