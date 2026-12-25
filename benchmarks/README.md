# Benchmarks

`compare.mts` measures two checkouts of this repository against each other: server CPU per
request, body size, and how soon a ready entry can be decoded while another is pending.

```sh
git worktree add --detach /var/tmp/api-server-base origin/main
(cd /var/tmp/api-server-base && pnpm install --frozen-lockfile)

pnpm run bench --base /var/tmp/api-server-base
pnpm run bench --base /var/tmp/api-server-base --runtime bun
```

`--runtime` takes any command that runs TypeScript files. `--scenarios`, `--encodings`, `--rounds`
and `--requests` narrow or lengthen a run.

Each round measures both checkouts, one after the other, and rounds alternate which goes first. The
table reports the median of the change within each round and a 95% interval on that median. An
interval that includes zero shows no measurable difference.

| Scenario   | Response                                                                  |
| ---------- | ------------------------------------------------------------------------- |
| `plain`    | A list page of 50 resolved, plain rows                                    |
| `streamed` | The same page with a self-serializing value in each row                   |
| `fields`   | 50 top-level promises that have already resolved, each written on its own |
| slow entry | `streamed` rows followed by an entry that resolves after 50 ms            |
| `small`    | A two-field object sent with `ctx.json()`                                 |
| `list`     | The `plain` page sent with `ctx.json()`                                   |

## `Bun.serve` spike

`bun-serve.mts` asks how much of a request's CPU on Bun is the `node:http` compatibility layer. It
serves one buffered list page three ways: this library on `node:http`, a minimal handler on
`node:http`, and the same minimal handler on `Bun.serve`. The minimal handler routes, serializes,
hashes and compresses, but has no context, cookies, body reading, logging or streaming, so
`node-http` to `bun-serve` bounds what an adapter could save, and `library` to `node-http` is the
cost of the library itself.

```sh
pnpm run bench:bun-serve bun
```
