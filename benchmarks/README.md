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
