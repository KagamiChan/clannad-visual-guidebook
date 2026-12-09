# CLANNAD Visual Guidebook

An interactive edition of the 2008 CLANNAD walkthrough by Kamikey / KeyFC, available in Simplified Chinese, English and Japanese. It uses the Steam release’s choice wording and supports reading progress from local saves. Full credits appear on `/about`.

## Install and check

Requires Node `^22.18.0` or `>=24.0.0` and pnpm 12 (pinned in `package.json`).

```sh
pnpm install --frozen-lockfile
pnpm dev                # development server
pnpm build              # production build
pnpm check              # validate data, chart geometry, typecheck scripts, lint and build
pnpm check:http         # SSR and redirects in the local Workers runtime
pnpm check:browser      # Playwright reader flows
pnpm check:chart        # rendered chart geometry and minimap
pnpm check:save         # save parsing
pnpm check:save:browser # browser save import and progress
```

The browser and HTTP checks run the built app in the local Cloudflare Workers runtime, so run `pnpm build` first. Deploy with `pnpm deploy`.

GitHub Actions runs the same checks on pull requests and pushes to `master` (`.github/workflows/check.yml`).

## Local model explorer

Use Python 3.9+ on Linux or macOS and the Lean version pinned in `formal/lean-toolchain`. The input is the generated model for [Steam build 6751983](data/provenance/steam-build-6751983.json). From the repository root, export it once to a directory with room for the search database.

```sh
(cd formal && lake build Clannad.Generated.Program && lake env lean --run ExportModel.lean > "$HOME/clannad-model.stream")
```

For a quick check from the first school entry, run the following. At depth 12, direct Lean enumeration gives 128 decision sites counted by depth, 200 options counted by depth and 7 distinct title states.

```sh
python3 tools/quotient_explorer.py check --model "$HOME/clannad-model.stream" --depth 12
```

For the full search, the explorer starts at a fresh title with default names and follows every enabled entry across returns to title. Rerun the same command to resume. States, pending work and labelled transitions live in SQLite with a 16 MiB page cache. On Linux, run `ulimit -v 31250000` in the shell first to cap process virtual memory at 32 GB.

```sh
python3 tools/quotient_explorer.py explore --model "$HOME/clannad-model.stream" --db "$HOME/clannad-q131.sqlite"
sqlite3 "$HOME/clannad-q131.sqlite" 'SELECT key, value FROM meta'
sqlite3 "$HOME/clannad-q131.sqlite" 'SELECT scene, pc, val FROM options ORDER BY scene, pc, val LIMIT 20'
```

`closed` means the search exhausted its pending states for that model and starting scope. Guide claims that depend on earlier choices still need their Lean checks.

## Links

- [Original 2008 guidebook](guidebook/index.html)
- [Reading CLANNAD Steam saves](docs/save-reading.md)
- [Steam script audit](docs/steam-script-audit.md)
- [Proofreading report](docs/proofreading-report.md)
