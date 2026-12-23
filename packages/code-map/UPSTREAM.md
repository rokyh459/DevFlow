# Where this comes from

Copied from [wiremap](https://github.com/sami999khan999/wiremap) at commit `3ffd1b3`:

| Here | There |
|---|---|
| `src/analyzer/` | `packages/analyzer/src/` |
| `src/graph/graph-*.ts` | `packages/graph/src/graph/` |
| `src/graph/types.ts` | `packages/contracts/src/graph/graph.contract.ts`, as plain types |
| `tests/` | `packages/analyzer/tests/`, `packages/graph/tests/` |

It has changed since: Rust and Laravel Rust, more entry points, Inertia pages, and what Node 18 lacks. A fix in one is
copied to the other by hand.
