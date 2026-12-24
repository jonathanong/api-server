import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { Agent, get, type IncomingMessage } from "node:http";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

const CONCURRENCY = 16;
export type Target = { child: ChildProcess; port: number; agent: Agent };
export type Sample = { cpuMicros: number; bytes: number };

/** Starts a benchmark server script and resolves once it prints its port. */
export async function start(command: string, script: string, args: string[]): Promise<Target> {
  const path = fileURLToPath(new URL(script, import.meta.url));
  const child = spawn(command, [path, ...args], {
    env: { ...process.env, NODE_ENV: "production" },
    stdio: ["ignore", "pipe", "inherit"],
  });
  // A failed run must not leave its servers behind.
  process.once("exit", () => child.kill());
  const port = await Promise.race([
    once(child.stdout!, "data").then(([chunk]) => Number(String(chunk))),
    once(child, "exit").then(([code]) => Promise.reject(new Error(`${command} exited: ${code}`))),
    once(child, "error").then(([error]) => Promise.reject(error)),
  ]);
  return { child, port, agent: new Agent({ keepAlive: true, maxSockets: CONCURRENCY }) };
}

export async function stop(target: Target): Promise<void> {
  target.agent.destroy();
  target.child.kill();
  await once(target.child, "exit");
}

async function open(target: Target, path: string, encoding: string): Promise<IncomingMessage> {
  const headers = { "Accept-Encoding": encoding };
  const request = get({ agent: target.agent, headers, host: "127.0.0.1", path, port: target.port });
  const [response] = (await once(request, "response")) as [IncomingMessage];
  if (response.statusCode !== 200) throw new Error(`${path} returned ${response.statusCode}`);
  return response;
}

async function readCpu(target: Target): Promise<number> {
  const chunks = await (await open(target, "/cpu", "identity")).toArray();
  return (JSON.parse(Buffer.concat(chunks).toString()) as { micros: number }).micros;
}

/** Server CPU and body bytes per request, with a fixed number of requests in flight. */
export async function load(
  target: Target,
  path: string,
  encoding: string,
  requests: number,
): Promise<Sample> {
  let left = requests;
  let bytes = 0;
  const worker = async () => {
    while (left-- > 0) {
      for await (const chunk of await open(target, path, encoding)) bytes += chunk.length;
    }
  };
  const before = await readCpu(target);
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  const cpu = (await readCpu(target)) - before;
  return { cpuMicros: cpu / requests, bytes: bytes / requests };
}

/** Milliseconds until the ready entry can be decoded, and until the whole body has arrived. */
export async function readEarly(target: Target, encoding: string): Promise<[number, number]> {
  const startedAt = performance.now();
  const response = await open(target, "/slow", encoding);
  // `createUnzip` detects gzip and deflate.
  const decoder = encoding === "br" ? zlib.createBrotliDecompress() : zlib.createUnzip();
  let text = "";
  let readyAt = Number.NaN;
  for await (const chunk of response.pipe(decoder)) {
    text += String(chunk);
    if (Number.isNaN(readyAt) && text.includes("}]")) readyAt = performance.now() - startedAt;
  }
  JSON.parse(text);
  return [readyAt, performance.now() - startedAt];
}
