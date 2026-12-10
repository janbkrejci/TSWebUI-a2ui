# Developer guide

This guide covers the three tasks a contributor does most: adding a component, adding a demo scenario, and passing the quality gate. Decisions in [decisions.md](../plan/decisions.md) win over everything else.

The conventions P1–P8 the sections below cite:

| | Convention |
|---|---|
| P1 | One folder per component: `packages/schemas/src/components/<Name>/` and `packages/catalog/src/components/<Name>/`. Components are discovered by folder; never edit a shared index. |
| P2 | The catalog, its rules and its binding map are built from the schemas and committed as the snapshot `packages/catalog/catalogs/tswebui/v1/`; run `catalog:build` after a schema change. |
| P3 | No new dependency without a good reason; every dependency is pinned to an exact version. |
| P4 | Library strings per namespace in `packages/catalog/src/runtime/strings/<ns>.ts`, Czech and English in one file. |
| P5 | Tests next to the code, in the same change. |
| P6 | Every component has a `minimal` and a `full` example: message lists starting with `createSurface` on the TSWebUI catalogId. |
| P7 | Demo scenarios, one per folder. |
| P8 | Package `exports` use wildcards; adding a module never edits a shared `index.ts`. |

## 1. Adding a component (P1, P4, P5, P6, P8)

A component has one folder of its name in two packages (P1): `packages/schemas/src/components/<Name>/` holds `schema.ts`, `constants.ts` and `examples/`, `packages/catalog/src/components/<Name>/` the rest. The schemas are apart so that a server needs no React. See `Badge` for a small complete one.

| File | Content |
|---|---|
| `schema.ts` | TypeBox schema of the props. It is the source of truth for the catalog JSON Schema ([architecture.md §4.2](../plan/architecture.md)). |
| `constants.ts` (optional) | Constants the component reads at runtime, without TypeBox. `schema.ts` re-exports them; client code takes only types from `schema.ts` (`import type`). |
| `<Name>.tsx` | React implementation, typed from the schema. |
| `index.ts` | Default export `defineComponent({ name, impl })`. |
| `<Name>.test.tsx` | DOM tests next to the code (P5). |
| `examples/minimal.json`, `examples/full.json` | Message lists starting with `createSurface` on the TSWebUI catalogId (P6). `full.json` uses every prop. |

Rules:

1. Discovery is by folder: `import.meta.glob` in the client, `fs` on the server. Never edit a shared index (P1, P8).
2. Props of a component that exists in the official basic catalog keep their names. Extend only with optional props (D9, D20). [catalog.md](../plan/catalog.md) is the master for names and props.
3. Library strings go into the component's own namespace `packages/catalog/src/runtime/strings/<ns>.ts`, with `cs` and `en` in the same file (P4). The `form` and `common` namespaces are frozen. A parity test checks that both languages have the same keys.
4. The test file covers the 8 points of [architecture.md §10.2](../plan/architecture.md): examples render, bound read, two-way write, dispatched actions, checks and errors, keyboard and ARIA, axe, and one `cs` and one `en` assertion.
5. No new dependency (P3). Dependencies are pinned exactly.
6. Regenerate the catalog snapshot `packages/catalog/catalogs/tswebui/v1/` with `corepack pnpm catalog:build` and add an entry to [`packages/catalog/CHANGELOG.md`](../../packages/catalog/CHANGELOG.md) in the same commit. `catalog:check` in `verify` fails when the snapshot is stale, and the client binds props by its `binding-map.json`.

The component gets its page in the showcase (`just showcase`) by itself, from the schema and the examples.

Packages are consumed as TypeScript source with wildcard exports, so import module paths directly, for example `@tswebui/catalog/runtime/theme`.

The look comes from design tokens, which a skin changes at runtime: see [How to create a skin](skin-guide.md).

## 2. Adding a demo scenario (P7)

A scenario is a folder `apps/server/src/scenarios/<name>/` with an `index.ts` and a test. The registry `apps/server/src/scenarios/registry.ts` is not edited: `loadScenarios` reads every folder at startup.

1. `index.ts` exports a `Scenario` (types in `apps/server/src/scenarios/types.ts`) as the default export or as `scenario`. Its `name` must equal the folder name. It implements `start(ctx)`, which returns the first batch, and `onAction(action, ctx)`, which returns the reply batch. `onError` is optional.
2. Build messages with the helpers in `@tswebui/agent/msg`. Content strings follow `ctx.locale` (`cs` or `en`, from `Accept-Language`).
3. Keep per-session state in a map keyed by `ctx.sessionId` and drop it when `ctx.signal` aborts. Use `ctx.setTimeout`, `ctx.setInterval` and `ctx.push` for timed pushes.
4. In dev and test every outgoing batch is validated against the schemas and the integrity rules (`@tswebui/agent/validateOutgoing`). An invalid batch throws, so scenario bugs fail tests. A deliberately invalid demo message is wrapped in `markUnvalidated` (see the `errors` scenario).
5. Add a test next to the scenario and an e2e spec `e2e/scenarios/<name>.spec.ts`.
6. Add the scenario to the table in [architecture.md §11.1](../plan/architecture.md) and to the README.

The scenario is reachable at `http://localhost:5173/<name>`, hosted by the shell once its page is listed in `apps/server/src/scenarios/shell/pages.ts` (D43).

## 3. Quality gate

A task is done only when all points of [architecture.md §10.6](../plan/architecture.md) hold. The command output is the evidence; judge by exit code.

1. `corepack pnpm verify` exits 0. It runs `biome ci .`, `tsc -b` (including `packages/catalog/scripts`), `vitest run --coverage` with the coverage thresholds (protocol 95%, schemas 80%, renderer core 90%, renderer react 85%, catalog 80%, server 80% of lines) and `catalog:check`.
2. `corepack pnpm e2e` exits 0 when the task touches `apps/*`, ShellHost, transport, Form, Table or Window. Install Chromium once with `corepack pnpm exec playwright install chromium`.
3. New or changed behaviour has tests in the same task. Component tasks add both examples.
4. A component task touches only its folder and the files listed in the task. Catalog changes regenerate the snapshot and the CHANGELOG in the same commit.
5. New library strings exist in `cs` and `en`.
6. No `any` in exported types, no `biome-ignore` without a reason comment, no unpinned dependency.

`corepack pnpm perf` runs the strict Table check (1000 rows under 1 s CPU).

The guides themselves are tested: `tswebui-docs/guide/docs.test.ts` validates every A2UI example in the [agent guide](agent-guide.md) against the committed catalog and checks that every file the guides and the README reference exists.
