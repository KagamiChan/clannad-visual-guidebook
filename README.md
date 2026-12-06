# CLANNAD Visual Guidebook

An interactive edition of Kamikey / KeyFC’s 2008 CLANNAD guide. Follow a route, inspect the conditions behind a choice, or mark a scene as visited. The guide supports Simplified Chinese, English and Japanese. Player choices use the wording of the Steam release. The Japanese choices come from the Japanese column shipped in the Simplified Chinese depot.

## Reading the guide

The common route has one chart per day. Personal routes continue across the original page boundaries. Special events, Fuko’s ending conditions and After Story’s graduation ceremony have their own charts. Use the contents or search to jump to a scene. A node’s detail panel includes its notes, options, conditions and links where applicable.

Routes are canonical, server-visible and shareable:

| URL | Contents |
| --- | --- |
| `/` | Redirects to the prologue. |
| `/guide/public/12` | The April 20 chapter, rendered on the server. |
| `/guide/public/12?node=p12_box_22_0` | The same chapter with a node detail panel. |
| `/about` | Credits and copyright. |

The topbar **Guide** dialog on any chapter explains the chart cards, badges and event icons.

The guide has no locale prefix in the URL. The active language is stored in the `clannad:lang` cookie, which the server reads before SSR and the client reads after hydration. Reading progress is stored in `clannad:progress` in the browser.

The progress panel can read a current Chinese Steam save locally. Choosing a **global.sav** sets the current orb count from `G[0]` and adds the verified Fuko Master and 64-hit combo marks; a slot save shows its date, title and scene without changing progress. Only `.sav` files are accepted. A lower verified orb count replaces a higher manual count, because the game spends orbs. Visited nodes and manual event checks are preserved. See [Reading CLANNAD Steam saves](docs/save-reading.md).

## Requirements

- Node.js `^22.18.0` or `>=24.0.0` (native TypeScript execution for the geometry check, and the range supported by ESLint 10).
- pnpm 12.26.0 (pinned by `packageManager`).
- A Chromium browser for the browser and chart checks (installed by `playwright-chromium`).

## Development

```sh
pnpm install --frozen-lockfile
pnpm dev             # Vite + Cloudflare Workers development server
pnpm storybook       # isolated component workbench on http://localhost:6006
pnpm storybook:build # static Storybook build in web/storybook-static
pnpm i18n:compile    # regenerate web/src/paraglide from web/messages
pnpm lint            # ESLint on maintained scripts, web source and Storybook files
pnpm typecheck       # native TypeScript check of the web app
pnpm validate        # validate guide data, locale chunks and UI messages
pnpm check:geometry  # verify chart card/edge/order geometry for all sections
pnpm build           # compile messages, build client/server bundles and type-check
pnpm check           # validate data, verify geometry, lint and build
pnpm check:browser   # run Playwright user-flow checks against Vite
pnpm check:chart     # run rendered card/edge/order and minimap checks
pnpm check:http      # build, start the local Workers preview and fetch SSR HTML
pnpm check:save      # verify save parsing, current-count replacement and additive import rules
pnpm check:save:browser # verify browser save import, orb counts, chart thresholds and localized progress
```

`check:browser`, `check:chart`, `check:http` and `check:save:browser` start the built app in the local Workers runtime. Run `pnpm build` first. The first three also accept an existing preview base URL:

```sh
pnpm build
pnpm --filter web exec vite preview --host 127.0.0.1 --port 4321
# in another terminal
node scripts/check-browser.mjs http://127.0.0.1:4321
node scripts/check-chart.mjs --quick http://127.0.0.1:4321
node scripts/check-http.mjs http://127.0.0.1:4321
```

`node scripts/check-http.mjs` without a URL starts its own Worker preview on a free local port.

## Storybook workbench

`pnpm storybook` starts the isolated workbench on port 6006 and `pnpm storybook:build` writes a static build to `web/storybook-static/`. Both commands compile the Paraglide catalogs first. Storybook 11.0.2 supports the app's existing Vite 8.4.1, so no Vite bump is needed.

Storybook uses its own minimal Vite config (`web/.storybook/vite.config.ts`) with Tailwind v4, `src/style.css` and the `@/*` alias. It deliberately does not load the Cloudflare or TanStack Start app plugins, so Miniflare and Wrangler never boot in the workbench. The preview toolbar switches the guide UI and domain data between 简体中文, English and 日本語.

The initial stories cover the real shadcn/ui primitives, the `RouteIcon` and `EventIcon` matrices, the extracted `FlowchartNodeCard`, and the real Guide dialog and comment body. Story files live in `web/src/stories/`.

## Cloudflare Workers

The app uses TanStack Start SSR with the official Cloudflare Vite plugin.

```sh
pnpm build
pnpm preview                    # local workerd preview of the built Worker
pnpm run deploy:dry-run         # wrangler deploy --dry-run, no upload
pnpm run deploy                 # deploy to the configured Cloudflare account
```

`web/wrangler.jsonc` declares the Worker name, `compatibility_date`, `nodejs_compat` and `@tanstack/react-start/server-entry`. No secrets or bindings are required. The build output is written by the Cloudflare Vite plugin; do not deploy `dist/` manually.

## UI chrome and data

UI chrome is compiled by [Paraglide JS](https://paraglidejs.com) from `web/messages/*.json` through `web/project.inlang`. The generated `web/src/paraglide/` directory is not edited by hand. The server loader loads only the active locale’s UI catalog, and the client entry waits for that catalog before hydrating. Switching language re-runs the route loader, which loads the new catalog and guide chunks. There is no mutable global “active locale”, so concurrent server requests in different languages stay isolated.

Guide data is loaded lazily by route loaders on the client and directly during SSR. Only the requested section, its locale chunk, and (when a node is open) its Steam page and node index are sent to the browser.

## Editing the guide

| Path | Contents |
| --- | --- |
| `data/manifest.json` | Route and section index, navigation targets and counts. |
| `data/sections/` | Language-independent charts, identified by route and section. |
| `data/menus/pages/` | Choices in game order, their script serials, conditions, outcomes and variants. |
| `data/provenance/` | Evidence for manuscript corrections and the audited Steam build. |
| `data/locales/` | Chinese, English and Japanese guide text, menus and domain core values keyed by stable identities. |
| `web/messages/` | Chinese, English and Japanese UI chrome catalogs compiled by Paraglide. |
| `web/project.inlang/` | Inlang project settings for the message catalogs. |
| `web/src/paraglide/` | Generated message functions and runtime; do not edit. |
| `web/src/routes/` | TanStack Start file-based routes. |
| `web/` | React, TanStack Start, chart layout and reader assets. |
| `docs/` | English proofreading reports, game-script evidence and historical design notes. |

Keep node IDs stable when changing a chart. They identify translations, bookmarks and saved progress. Record evidence for corrections to the walkthrough in the English audit documentation.

The [Steam script audit](docs/steam-script-audit.md) identifies the editions, message serials and route conditions used to check the guide. The [proofreading report](docs/proofreading-report.md) records discrepancies found in the manuscript and the decisions made about them. Original author credits appear on `/about`. The original 2008 manuscript is retained locally as a legacy archive at [guidebook/index.html](guidebook/index.html); `archive/` keeps the later experimental copies and conversion scripts. The modern `data/` and `web/` build is independent of both and does not load them at runtime.
