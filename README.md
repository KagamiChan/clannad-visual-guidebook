# CLANNAD Visual Guidebook

An interactive, searchable edition of the 2008 CLANNAD visual guidebook by
Kamikey / KeyFC. The original DHTML guide is preserved byte-for-byte under
`guidebook/`. The modern guide combines the original charts and editorial notes
with verified choices from the Steam release. Readers can switch between
Simplified Chinese, English and Japanese. The Japanese choice text comes from
the Japanese column included in the Simplified Chinese Steam release.

See the [Steam script audit](docs/steam-script-audit.md) for the editions,
evidence and route corrections, and the [proofreading report](docs/proofreading-report.md)
for the original manuscript audit.

## Layout

| Path | Contents |
| --- | --- |
| `guidebook/` | Original guide (HTML/CSS/JS, page images). Read-only reference. |
| `scripts/pipeline/` | VM extractor (`extract.mjs`), wire-network reconstruction, route/section assembly, validation and browser checks. |
| `generated/pages/` | Per-page `VerifiedPageGraph` (nodes, edges, raw legacy geometry, corrections). |
| `generated/guide/` | `manifest.json` (routes, indexes, search, legacy days) and `sections/*.json`. |
| `generated/steam/` | Official choice bindings, editorial translations and localized menu data for each page. |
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
persistence, board navigation, original contents entries, legacy URLs, node
comment/jump actions, debug jump targets, mobile navigation and the side-by-side
geometry overlay for the complex pages. Run it against the Vite **dev** server
(`yarn dev`, default port 5173), not `vite preview`: the `/debug` route and the
`/guidebook` middleware exist only in development.

## Verification

- The VM runs only `guidebook/cvg.js` and `guidebook/Data/pageN.js` from fixed
  repository paths; no external input reaches it. Each `Linkline` keeps its
  original `Points` **and** `Lines` geometry in `generated/pages/*.json`.
- P01 is split at the real second `HeaderBase` creation (not a row count) into
  legend and 4月14日 prologue, preserving both header anchors.
- Every `addClick` callback is parsed with a restricted literal parser and then
  executed under a mocked `gotopage`/`gotolink`; a mismatch fails the build.
  Jump titles are retained and all box/line targets are validated before
  section assembly, reporting `pageNN.js` line, page, object and target.
- `yarn convert:graph` prints the exact P00 / P01 legend / P01 prologue /
  P02–68 / story / total table and stores it in `validation-report.json`
  (`stats`). All 14 continuation ports are checked for unique reverse pairing
  and for exact agreement with the final section stitching edges.
- Visible geometry is re-audited from `Lines`: 2115 manuscript edges (5709
  orthogonal segments) versus 2118 converted edges. Four manuscript-only
  links (P42 and P57) and seven converted-only links (P21, P22, P42×2, P57×2, P61)
  are allowed; P46/P59/P64 corrections already match the drawing.
- The development overlay draws in-page `gotolink` dashed targets, links every
  cross-page target/port in both directions with its target node, resolves an
  anchorless `gotopage` to that page's entry node (P00→P01 legend, while
  `p1_header2` reaches the P01 prologue), supports `?node=` / `?anchor=` focus,
  separates direct, reconstructed, corrected and adjudicated edges, and sizes
  its SVG to include every node, port, path and label (the sheet scrolls).
- Option arrows reproduce the verified legacy bitmaps `Comment_Option[A]` (→)
  and `Comment_Option[B]` (↓); both directions are valid choices (P2's `-吃`
  and `-再继续谈话` are not "rejected" markers).
- Nodes that carry both a comment and a jump show two separate actions on the
  card (注释 / → Pn), so either can be opened without entering the other.
- The main chart uses solid flow edges and brown dashed links only for `Board`
  entries and event title badges; P48–P50 aside notes are rendered inside the
  card, not as separate linked nodes.
- The crossing statistic is summed from the wire network's existing crossing
  gate, not maintained as a second hard-coded algorithm.

## Data and corrections

- Route → section groups live in `scripts/pipeline/routeCatalog.mjs`; pages are
  never merged across routes.
- Corrections to the manuscript are pinned to exact source calls in
  `corrections.mjs` together with `pageNN.js:line`. A changed source fails the
  build instead of silently reusing an override.
- Accepted overrides: P46, P57 (×2), P59, P61, P64 (×2), P67, plus restored
  missing exits on P21/P22. The P23 outcome correction is recorded separately under `nodeOverrides` in `generated/validation-report.json`.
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

- The [proofreading report](docs/proofreading-report.md) contains the 69-page audit, manuscript discrepancies and external walkthrough evidence. Other files in `docs/` are historical design notes. This README
  describes the shipped architecture.
- The `/debug/page/:page` overlay is development-only and loads the original
  guide from `guidebook/` through the Vite dev server.
- Guide text, artwork and the original layout remain the work of the original
  authors; see the credits on the in-app 使用指南 page.
