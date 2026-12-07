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

## Links

- [Original 2008 guidebook](guidebook/index.html)
- [Reading CLANNAD Steam saves](docs/save-reading.md)
- [Steam script audit](docs/steam-script-audit.md)
- [Proofreading report](docs/proofreading-report.md)
