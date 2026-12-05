# CLANNAD Visual Guidebook

An interactive, searchable edition of the 2008 CLANNAD visual guidebook by
Kamikey / KeyFC. The original DHTML guide is preserved byte-for-byte under
`guidebook/`; the modern app is rebuilt from its data rather than re-authored.

## Layout

| Path | Contents |
| --- | --- |
| `guidebook/` | Original guide (HTML/CSS/JS, page images). Read-only reference. |
| `scripts/pipeline/` | VM extractor (`extract.mjs`), wire-network reconstruction, route/section assembly, validation and browser checks. |
| `generated/pages/` | Per-page `VerifiedPageGraph` (nodes, edges, raw legacy geometry, corrections). |
| `generated/guide/` | `manifest.json` (routes, indexes, search, legacy days) and `sections/*.json`. |
| `web/` | React 19 + Vite front end. |

## Commands

```sh
yarn install

yarn convert:graph   # run the 69-page pipeline; a validation failure writes no output
yarn check:pipeline  # prove the validation gates reject broken input
yarn dev             # http://localhost:5173 (Vite dev server)
yarn build           # convert + type-check + production build

yarn check           # convert + validation self-check + web build
yarn check:browser   # requires `yarn dev`; defaults to http://127.0.0.1:5173
```

`yarn check:browser` exercises search, comment/option display, progress
persistence, board navigation, original contents entries, legacy URLs, mobile
navigation and the side-by-side geometry overlay for the complex pages. Run it
against the Vite **dev** server (`yarn dev`, default port 5173), not
`vite preview`: the `/debug` route and the `/guidebook` middleware exist only in
development.

## Data and corrections

- Route → section groups live in `scripts/pipeline/routeCatalog.mjs`; pages are
  never merged across routes.
- Corrections to the manuscript are pinned to exact source calls in
  `corrections.mjs` together with `pageNN.js:line`. A changed source fails the
  build instead of silently reusing an override.
- Accepted overrides: P46, P57 (×2), P59, P61, P64 (×2), P67, plus restored
  missing exits on P21/P22. Each appears in `generated/validation-report.json`.
- The only accepted dead ends are the seven verified "仓库剧情" outcomes on P33;
  they are listed explicitly in `validate.mjs`.
- `yarn convert:graph` validates before writing, so a validation failure writes
  no output. It then overwrites files in place with no transactional commit: an
  interruption during the write phase can leave a mixed tree, so rerun the
  pipeline. Section files the current run no longer produces are removed only
  after the new set has been written.

## URLs

- Current: `/#section=public%2F12&node=p12_box_3_0`.
- Legacy public links: `/day/04-20` and `/day/04-20?anchor=p12_A` are resolved
  on load. An anchor wins; otherwise the best date-matching section opens and
  the other same-day routes are offered in a banner. The address bar is
  rewritten to the current form.

## Notes

- `docs/*.md` are historical design notes from earlier iterations; this README
  describes the shipped architecture.
- The `/debug/page/:page` overlay is development-only and loads the original
  guide from `guidebook/` through the Vite dev server.
- Guide text, artwork and the original layout remain the work of the original
  authors; see the credits on the in-app 使用指南 page.
