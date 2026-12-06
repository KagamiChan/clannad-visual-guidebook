# CLANNAD Visual Guidebook

An interactive edition of Kamikey / KeyFC’s 2008 CLANNAD guide. Follow a route, inspect the conditions behind a choice, or mark a scene as visited. The guide supports Simplified Chinese, English and Japanese. Player choices use the wording of the Steam release. The Japanese choices come from the Japanese column shipped in the Simplified Chinese depot.

## Reading the guide

The common route has one chart per day. Personal routes continue across the original page boundaries. Special events, Fuko’s ending conditions and After Story’s graduation ceremony have their own charts. Use the contents or search to jump to a scene. A node’s detail panel includes its notes, options, conditions and links where applicable.

A bookmark can identify a section and node, for example `/#section=public%2F12&node=p12_box_3_0`. Links to older sections, block anchors and `/day/04-20?anchor=p12_A` resolve to the corresponding place in the current guide. Reading progress is stored in the browser.

## Development

```sh
yarn install
yarn dev             # Vite development server (compiles messages on demand)
yarn i18n:compile    # regenerate web/src/paraglide from web/messages
yarn validate        # validate guide data, locale chunks and UI messages
yarn check:geometry  # verify chart card/edge/order geometry for all sections
yarn build           # compile messages, type-check and build the web app
yarn check           # validate data, verify chart geometry and build
yarn check:browser   # run Playwright user-flow checks
yarn check:chart     # run rendered card/edge/order and minimap checks
```

UI chrome is compiled by [Paraglide JS](https://paraglidejs.com) from
`web/messages/*.json` through `web/project.inlang`. The generated
`web/src/paraglide/` directory is not edited by hand. Locale selection is
explicit: components pass the active `lang` to each compiled message function
and to the guide-data loaders. There are no locale prefixes in the URL; the
existing `/#section=…&node=…` bookmarks and `/day/…` redirects are unchanged.
Only the active language's UI catalog and guide chunks are fetched at runtime.
Each locale's UI chrome is its own chunk; switching language fetches only the
new catalog before re-rendering.

## Editing the guide

| Path | Contents |
| --- | --- |
| `data/manifest.json` | Route and section index, navigation targets and legacy redirects. |
| `data/sections/` | Language-independent charts, identified by route and section. |
| `data/menus/pages/` | Choices in game order, their script serials, conditions, outcomes and variants. |
| `data/provenance/` | Evidence for manuscript corrections and the audited Steam build. |
| `data/locales/` | Chinese, English and Japanese guide text, menus and domain core values keyed by stable identities. |
| `web/messages/` | Chinese, English and Japanese UI chrome catalogs compiled by Paraglide. |
| `web/project.inlang/` | Inlang project settings for the message catalogs. |
| `web/src/paraglide/` | Generated message functions and runtime; do not edit. |
| `web/` | React and Vite application, chart layout and reader assets. |
| `docs/` | English proofreading reports, game-script evidence and historical design notes. |

Keep node IDs stable when changing a chart. They identify translations, bookmarks and saved progress. Record evidence for corrections to the walkthrough in the English audit documentation.

The [Steam script audit](docs/steam-script-audit.md) identifies the editions, message serials and route conditions used to check the guide. The [proofreading report](docs/proofreading-report.md) records discrepancies found in the manuscript and the decisions made about them. Original author credits appear in the in-app guide. The original 2008 manuscript is retained locally as a legacy archive at [guidebook/index.html](guidebook/index.html); `archive/` keeps the later experimental copies and conversion scripts. The modern `data/` and `web/` build is independent of both and does not load them at runtime. The retired conversion pipeline and its generated files remain in [Git history](https://github.com/KagamiChan/clannad-visual-guidebook/tree/e77e6a657469445f8b8a3e8018171bbaa7261aed).
