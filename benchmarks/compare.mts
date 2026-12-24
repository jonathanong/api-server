import { parseArgs } from "node:util";
import { load, readEarly, start, stop, type Target } from "./client.mts";
import { median, medianInterval, percent } from "./stats.mts";

const { values } = parseArgs({
  options: {
    base: { type: "string" },
    head: { type: "string", default: "." },
    runtime: { type: "string", default: "node" },
    scenarios: { type: "string", default: "plain,streamed,fields" },
    encodings: { type: "string", default: "gzip,br,identity" },
    rounds: { type: "string", default: "31" },
    requests: { type: "string", default: "64" },
  },
});
if (!values.base) throw new Error("--base <checkout> is required, such as a worktree of main");
const rounds = Number(values.rounds);
const requests = Number(values.requests);

type Pair = { base: number; head: number };
const targets: Record<keyof Pair, Target> = {
  base: await start(values.runtime, "./server.mts", [values.base]),
  head: await start(values.runtime, "./server.mts", [values.head]),
};

/** Runs both sides once per round, swapping which goes first, so drift hits both. */
async function pairs<T>(count: number, run: (target: Target) => Promise<T>) {
  const results: Array<Record<keyof Pair, T>> = [];
  for (let round = 0; round < count; round += 1) {
    const order = round % 2 === 0 ? (["base", "head"] as const) : (["head", "base"] as const);
    const result: Partial<Record<keyof Pair, T>> = {};
    for (const side of order) result[side] = await run(targets[side]);
    results.push(result as Record<keyof Pair, T>);
  }
  return results;
}

function row(name: string, measured: Pair[]): void {
  const base = median(measured.map((pair) => pair.base)).toFixed(1);
  const head = median(measured.map((pair) => pair.head)).toFixed(1);
  const changes = measured.map((pair) => (pair.head - pair.base) / pair.base);
  console.log(
    `| ${name} | ${base} | ${head} | ${percent(median(changes))} | ${medianInterval(changes)} |`,
  );
}

console.log(`${values.runtime}: ${rounds} paired rounds of ${requests} requests\n`);
console.log("| Measure | Base | Head | Median paired change | 95% interval |");
console.log("| --- | --- | --- | --- | --- |");
const encodings = values.encodings.split(",");
for (const scenario of values.scenarios.split(",")) {
  for (const encoding of encodings) {
    await pairs(1, (target) => load(target, `/${scenario}`, encoding, 400));
    const samples = await pairs(rounds, (target) =>
      load(target, `/${scenario}`, encoding, requests),
    );
    const pick = (key: "cpuMicros" | "bytes") =>
      samples.map(({ base, head }) => ({ base: base[key], head: head[key] }));
    row(`${scenario}, ${encoding}: server CPU µs/request`, pick("cpuMicros"));
    row(`${scenario}, ${encoding}: body bytes`, pick("bytes"));
  }
}
for (const encoding of encodings.filter((name) => name !== "identity")) {
  const samples = await pairs(rounds, (target) => readEarly(target, encoding));
  const at = (index: 0 | 1) =>
    samples.map(({ base, head }) => ({ base: base[index], head: head[index] }));
  row(`slow entry, ${encoding}: ready entry decoded, ms`, at(0));
  row(`slow entry, ${encoding}: whole body, ms`, at(1));
}
await Promise.all(Object.values(targets).map(stop));
