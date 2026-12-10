# Vendored A2UI conformance suite (`conformance/core/`)

## Source

- Repository: https://github.com/a2ui-project/a2ui
- Commit: `36725eee042da90c526f469f94246f96e16fdc35` (commit date 2026-11-26)
- Source directory: `conformance/core/`
- Vendored on: 2026-11-29, from the codeload tarball of the commit
- License: Apache-2.0, the same upstream license as `../schemas/a2ui/LICENSE`. Each YAML file keeps its
  upstream license header.

Every file under `core/` is a verbatim copy of the file with the same name in upstream `conformance/core/`.
Nothing is reformatted or edited. `SHA256SUMS` lists the SHA-256 of every file and `src/conformance/load.test.ts`
checks it, so a hand edit, a missing or an extra file fails the tests.

Not vendored: `conformance/core/node_resolution.md` (prose) and everything outside `conformance/core/`.

## Files that do not run

`skip/files.json` names whole files that stay vendored for the hash test but do not run, with the reason: the suites
of the protocol versions before 1.0, which the library no longer supports.

## Catalog path mapping

Implemented by `resolveCatalogPath` in `src/conformance/load.ts`:

| conformance path | vendored file |
|---|---|
| `catalogs/basic/v1/catalog.json` | `schemas/a2ui/v1_0/catalogs/basic/catalog.json` |
| `specification/v1_0/catalogs/basic/catalog.json` | `schemas/a2ui/v1_0/catalogs/basic/catalog.json` |
| `specification/v1_0/common_types.json` | `schemas/a2ui/v1_0/json/common_types.json` |

Any other path excludes the case with `katalog není vendorovaný: <path>`.

## Selection rules (architecture.md §10.3)

A case is selected only if its file runs and no rule fires. The loader records every rule that fired. The keys
`name`, `description`, `features` and `action` are metadata and never reach a runner's `input`.

- **R1 action.** `action` is one of `MAPPED_ACTIONS` in `src/conformance/load.ts`. Otherwise `akce mimo rozsah klienta`:
  the remaining actions test an SDK's own models, its node resolver or the routing of agent functions.
- **R2 protocolVersion.** Every version the case declares or requests (`args.version`) is `1.0`. `resolve_path` and `data_model` have no wire shape,
  so they are version-neutral and their declared version is ignored. A case that declares none is read as 1.0.
- **R3 message version.** A message with another `version`, or a v0.8 message, excludes the case. Under
  `expectError` / `expect_error` such a message is a negative test and the case runs.
- **R7 catalog paths.** Every catalog path of the case maps to a vendored file (table above).
- **R8 skip list.** `skip/<action>.json` never excludes; it marks selected cases as skipped.

The version-neutral cases of `functions.yaml` and similar files write bindings and calls as `{path}` / `{call}`; the
renderer's runners map them to the 1.0 wire (`packages/renderer/test/conformance/notation.ts`).

## Counts

879 cases, 539 selected, 340 excluded. The inline snapshot in `src/conformance/load.test.ts` holds the counts per file.

| action | selected | skipped |
|---|---|---|
| accessibility_check | 7 | 1 (in the runner) |
| data_model | 52 | 1 |
| dispatch_action | 18 | 6 |
| evaluate_function | 100 | 9 |
| get_renderer_capabilities | 2 | 0 |
| get_renderer_data_model | 1 | 0 |
| handle_rpc | 40 | 0 |
| parse_expression_template | 92 | 0 |
| process_messages | 86 | 35 |
| resolve_path | 11 | 0 |
| validate | 118 | 23 |
| validate_common_type | 12 | 0 |

## Skip list

`skip/<action>.json` is an object `{"<file>#<name>": "<reason>"}`; the reason names the decision or the task that adds
the behaviour. A key that matches no selected case of the action fails the loader, so a stale entry cannot stay.

## Updating

An update is a deliberate separate task: re-download the files at the new commit, regenerate `SHA256SUMS` with
`(cd core && shasum -a 256 *.yaml > ../SHA256SUMS)` and review the counts snapshot.
