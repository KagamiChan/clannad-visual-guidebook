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

## Formal verification (`formal/`)

Requires the Lean version pinned in `formal/lean-toolchain` (Lean 4.16.0). Run from `formal/`:

```sh
lake build
lake env lean Axioms.lean
lake exe test-engine
lake exe clannad-verify --test
lake exe clannad-verify --strict-gaps --json verification.json
```

To check model compilation reproducibility against an extracted Steam build `6751983` script directory:

```sh
lake exe compile-source <extracted-script-directory> --check
```

GitHub Actions runs both the web checks and the Lean verification suite on pull requests and pushes to `master` (`.github/workflows/check.yml`).

## Symbolic reachability & local explorer

Standalone reachability results for the exported Steam build `6751983` model live in [formal/results/steam-6751983/README.md](formal/results/steam-6751983/README.md) (including `query.py` and reproduction steps using `formal/ExportModel.lean`, `tools/symbolic_reachability.py`, and `tools/quotient_explorer.py`).

## Documentation

- [Contributor & agent guidelines](AGENTS.md)
- [Repository architecture](docs/architecture.md)
- [Reading CLANNAD Steam saves](docs/save-reading.md)
- [Steam script audit](docs/steam-script-audit.md)
- [Provenance data notes](data/provenance/README.md)
- [Historical 2008 manuscript proofreading report](docs/archive/proofreading-report.md)
- [Original 2008 guidebook](guidebook/index.html)
