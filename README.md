# CLANNAD Visual Guidebook

An interactive edition of the CLANNAD walkthrough (based on the 2008 Kamikey / KeyFC guide) in Simplified Chinese, English, and Japanese. Choice wording is aligned with Steam build `6751983`, local `.sav` import tracks player progress in the browser, and `formal/` formally verifies the guide against a Lean 4 model compiled from the Steam script pack. Full credits appear on `/about`.

## Web app

Requires Node `^22.18.0` or `>=24.0.0` and pnpm 12 (pinned in `package.json`).

```sh
pnpm install --frozen-lockfile
pnpm dev                # development server
pnpm build              # production build
pnpm check              # validate data, chart geometry, typecheck, lint and build
pnpm check:http         # SSR and redirects in local Workers runtime
pnpm check:browser      # Playwright reader flows
pnpm check:chart        # rendered chart geometry and minimap
pnpm check:save         # save parsing
pnpm check:save:browser # browser save import and progress
```

The browser and HTTP checks run the built app in the local Cloudflare Workers runtime, so run `pnpm build` first. Deploy with `pnpm deploy`.

### Guide search

Vite generates a separate search index for each locale from the public guide data. The guide loads its index on the first search. `pnpm test` checks deterministic output, public labels, and the labeled retrieval benchmark.

Use a manifest route ID for an alternate route name, a kanji term from a Japanese title or choice with its hiragana reading for `readings`, or a `sectionId` and `nodeId` pair for a card alias. Add a labeled query when the form covers new behavior. Titles and choice wording come from the localized guide data. [Editorial search forms](data/search-aliases.json) · [Search benchmark](scripts/fixtures/search-benchmark.json)

### Public chapter URLs and exports

The `/zh/`, `/en/`, and `/ja/` prefixes select the language of editorial pages and guide chapters. Canonical chapters live at `/{lang}/guide/{sectionId}`, including section IDs with a slash such as `public/apr-20`. Older `/guide/…` links still use the reader's language preference, and `?node={nodeId}` still opens the focused card. The chapter's text section works without JavaScript and links to public nodes using `#{nodeId}`.

Each `/{lang}/guide-markdown/{sectionId}` URL serves one chapter as UTF-8 Markdown. The text section and export use the same localized guide data as the chart and node drawer. [Sitemap](https://clannad.moe/sitemap.xml) · [Markdown discovery](https://clannad.moe/llms.txt)

## Formal verification (`formal/`)

Requires the Lean version pinned in `formal/lean-toolchain` (Lean 4.16.0). Run from `formal/`:

```sh
lake build
lake env lean Axioms.lean
lake exe test-engine
lake exe clannad-verify --test
lake exe clannad-verify --strict-gaps --json verification.json
```

The verifier replays certified unlock and ending segments from the fresh title. It searches reachable entries for witnesses to the guide’s mapped declarations and checks each witness against the VM.

To check model compilation reproducibility against an extracted Steam build `6751983` script directory:

```sh
lake exe compile-source <extracted-script-directory> --check
```

On pull requests and pushes to `master`, `.github/workflows/check.yml` runs the web checks. `.github/workflows/verify-lean.yml` runs when `formal/**`, `data/sections/**`, `data/menus.json`, `data/locales/*/menus.json`, or the Lean workflow itself changes. It also supports manual runs.

## Symbolic reachability & local explorer

Standalone BDD reachability results, `query.py`, and `tools/symbolic_reachability.py` reproduction steps for Steam build `6751983` live in [formal/results/steam-6751983/README.md](formal/results/steam-6751983/README.md).

To run or resume the local SQLite explorer (`tools/quotient_explorer.py`, Python 3.9+):

```sh
(cd formal && lake build Clannad.Generated.Program Clannad.Presentation Clannad.Replay && lake env lean --run ExportModel.lean > "$HOME/clannad-model.stream")
python3 tools/quotient_explorer.py check --model "$HOME/clannad-model.stream" --depth 12
python3 tools/quotient_explorer.py explore --model "$HOME/clannad-model.stream" --db "$HOME/clannad-q131.sqlite"
```

Rerun the `explore` command with the same `--db` path to resume; on Linux, set `ulimit -v 31250000` to cap virtual memory at 32 GB.

## Documentation

- [Contributor & agent guidelines](AGENTS.md)
- [Repository architecture](docs/architecture.md)
- [Reading CLANNAD Steam saves](docs/save-reading.md)
- [Steam script audit](docs/steam-script-audit.md)
- [Provenance data notes](data/provenance/README.md)
- [Historical 2008 manuscript proofreading report](docs/archive/proofreading-report.md)
- [Original 2008 guidebook](guidebook/index.html)
