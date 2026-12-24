import { load, start, stop, type Target } from "./client.mts";
import { median, medianInterval, percent } from "./stats.mts";

// Usage: node benchmarks/bun-serve.mts [bun command] [rounds]
const [command = "bun", rounds = "81"] = process.argv.slice(2);
const REQUESTS = 128;
const names = ["library", "node-http", "bun-serve"] as const;
type Name = (typeof names)[number];

const targets = {} as Record<Name, Target>;
for (const name of names) targets[name] = await start(command, "./bun-serve-server.mts", [name]);

/** Server CPU per request for every variant in each round, rotating which one goes first. */
async function measure(encoding: string) {
  for (const name of names) await load(targets[name], "/plain", encoding, 1000);
  const samples: Array<Record<Name, number>> = [];
  for (let round = 0; round < Number(rounds); round += 1) {
    const sample = {} as Record<Name, number>;
    for (let offset = 0; offset < names.length; offset += 1) {
      const name = names[(round + offset) % names.length];
      sample[name] = (await load(targets[name], "/plain", encoding, REQUESTS)).cpuMicros;
    }
    samples.push(sample);
  }
  return samples;
}

console.log(`${rounds} rounds of ${REQUESTS} requests, server CPU µs/request\n`);
console.log("| Encoding | From | To | From, µs | To, µs | Median change | 95% interval |");
console.log("| --- | --- | --- | --- | --- | --- | --- |");
for (const encoding of ["identity", "gzip", "br"]) {
  const samples = await measure(encoding);
  const at = (name: Name) => median(samples.map((sample) => sample[name])).toFixed(1);
  const compare = (from: Name, to: Name) => {
    const changes = samples.map((sample) => (sample[to] - sample[from]) / sample[from]);
    const change = `${percent(median(changes))} | ${medianInterval(changes)}`;
    console.log(`| ${encoding} | ${from} | ${to} | ${at(from)} | ${at(to)} | ${change} |`);
  };
  compare("node-http", "bun-serve");
  compare("library", "node-http");
}
await Promise.all(Object.values(targets).map(stop));
