# Steam official-text data contract

This directory produces the modern guide’s official-text layer from Steam build
`6751983`. The committed artifacts are complete enough for a normal clone/build;
regenerating them requires the local Steam extraction described below.

**Do not import `generated/steam/bindings.json` from the first screen.** It is the
full audit artifact (about 1.7 MB). The frontend should use the compact per-page
files plus the editorial map.

## Frontend files

### `generated/steam/ui/meta.json`

```json
{
  "schemaVersion": 1,
  "edition": { "appId": "324160", "buildId": "6751983", "sourceLocale": "zh-CN", "...": "..." },
  "coverage": {
    "pages": { "bound": "…", "total": "…" },
    "menus": { "total": "…", "scriptMenus": "…", "live": "…" },
    "choices": { "total": "…", "occurrences": "…", "zh": "…", "ja": "…", "en": "…" },
    "english": { "missing": "…" }
  }
}
```

Read the actual counts from this file; do not hardcode them in docs or tests.

### `generated/steam/ui/pages/<page>.json`

One file per story page (`1`–`68`); page `0` is credits and has no choices.

```json
{
  "page": 49,
  "nodes": {
    "p49_box_18_0": {
      "guide": "风子恶作剧（五）",
      "zh": null, "ja": null, "en": null,
      "status": "author-only", "role": "author-only",
      "page": 49, "scene": null, "line": null, "serial": null, "index": null,
      "parentId": null, "menuId": null,
      "witnesses": null,
      "menuRefs": null,
      "i18n": { "text": { "en": "...", "ja": "..." }, "comment": null }
    }
  },
  "menus": [
    {
      "id": "49:p49_box_18_0:1006:52",
      "scriptMenuId": "1006:52",
      "page": 49,
      "parentId": "p49_box_18_0",
      "scene": "seen1006.ss",
      "menuLine": 52,
      "role": "live-choice",
      "note": { "zh": "...", "en": "...", "ja": "..." },
      "variants": null,
      "variantNote": null,
      "choices": [
        {
          "nodeId": "p49_box_19_0",
          "guide": "让风子用鼻子喝果汁",
          "serial": "17001020",
          "index": 0,
          "zh": "用鼻子喝饮料",
          "ja": "鼻からジュースを飲ませる",
          "en": "Make her drink juice with her nose",
          "extra": false,
          "outcome": { "zh": "前进/达成", "en": "Advance / complete", "ja": "進行／達成" }
        }
      ]
    }
  ],
  "referencedMenus": []
}
```

Fields that matter to the UI:

- `nodes[nodeId].en|ja|zh` — official game text for a bound choice node.
- `nodes[nodeId].i18n.text` / `.i18n.comment.{title,summary,caution,eventNote,selectText}`
  — the guide author’s text translated by the editorial team. Fall back to the
  Chinese page text when absent. `scriptNote` and `asideNotes` are copied from
  the generated page so the compact view can show the same trilingual audit
  notes and corrected side notes as the graph.
- `menus` — one entry per **guide occurrence**, not per script menu.
  - `id` includes `page`, `parentId`, and `scriptMenuId`.
  - `scriptMenuId` is the shared script menu identifier (`scene:menuLine`).
  - `parentId` is the guide node that owns this occurrence. The same
    `scriptMenuId` may appear under two parents (for example P06
    `p6_box_12_0` and `p6_box_18_0` both use `1417:75`); their choices must stay
    with their own occurrence.
  - `extra: true` means the option exists in the game menu but has no separate
    guide node (for example P49 `04013310` “算了”). Render it in the menu list.
  - `outcome` describes failure/quit/advance behaviour where verified.
    `outcome.kind` is the structured classifier: `retry`, `conditional-retry`,
    `advance` or `exit`. Use `kind`; do not infer the category from the
    translated text. The `zh`/`en`/`ja` strings are display copy only.
  - `variants` holds all official wording variants for the same menu (P53’s five
    teammates). `active: true` marks the variant drawn by the guide.
- `referencedMenus` — script menus referenced by a node but belonging to another
  page (P43 references `1006:52`). Render them as supplementary evidence.
- `witnesses` — multiple official serials/scenes for the same multi-site guide
  node (P46 common/Nagisa hallway encounters). Show all; do not collapse to one.

### `generated/steam/ui/search.json`

```json
{ "p53_box_17_0": { "en": "...", "ja": "...", "zh": "..." } }
```

A compact per-node search string. Build the locale-specific search index from
this plus the normal guide search text. It is about 200 KB and can be loaded
after first paint if preferred.

### `generated/steam/editorial.json`

```json
{
  "schemaVersion": 1,
  "sourceLocale": "zh-CN",
  "entries": {
    "原始中文字符串": { "en": "English", "ja": "日本語" }
  },
  "pending": ["..."],
  "missing": [],
  "conflicts": []
}
```

Read `counts` and `pending` from the file; do not copy changing totals into documentation.

Lookup is exact-match on the Chinese source string (trimmed). The build already
pre-resolves the common fields into each page node’s `i18n`, so the UI normally
does not need this file. Load it lazily for comments/prose not present in `i18n`.
This file is the **single persistent author-translation source** shared by the
UI and any separate author-dictionary consumer; do not create a second copy.

Translation values are stored verbatim. Do not `trim()` the saved English or
Japanese string: a leading/trailing space may be significant when token
fragments are joined. Trim only for emptiness checks and lookup keys.

- `pending` lists source strings that still have no editorial translation. Fall
  back to Chinese and optionally mark them.
- `missing` lists entries that lack one language.
- `conflicts` must stay empty.

## Rendering rules

1. **Official game text** always comes from `en`/`ja`/`zh` on a node or menu
   choice. Never machine-translate or back-translate it.
2. **Author text** comes from `i18n` / `editorial.json`. If absent, show the
   Chinese manuscript text; do not invent a translation.
3. **Japanese** is a game-text language plus an author-text translation. Steam
   does not expose a Japanese in-game UI; do not claim that it does.
4. **Menus are parallel**, not a forced sequence. Show `note`, all choices
   (including `extra`), and `outcome` where present.
5. **Shared script menus** keep per-occurrence `parentId`; navigation from a
   choice must use its own occurrence’s tree, never the first occurrence.
6. **P23** keeps the existing terminal override and disabled P51 jump; the
   original label/tooltip/jump remain in `generated/pages/23.json`.
7. **B02** is corrected to `11111001`: 64HIT, Spell, Basketball, FakeGF,
   Master and Graduation are lit. Basketball/Graduation are route-gated by the
   only Nagisa-route entry chain; Fuuko Master has one story entry
   (`seen6444.ss:470` / `SEEN6444.org:1514`), reached from `seen6426.ss:38,554`
   or `seen6445.ss:409` (from `seen6430.ss:5247`), while ordinary `seen0426.ss`
   never jumps to `seen1426.ss`. Impression and Baseball stay off because the
   flag only changes ordinary dialogue there. The 64HIT evidence shows the
   option affects the combo; it does not show that it alone triggers the full
   64-hit result or that Nagisa attacks.

## Regenerating the artifacts

### Public flow (no private Steam files)

The repository’s **persistent sources** are committed:

- `generated/steam/bindings.json` — compact node → scene/line/serial/menu/witness
  mapping, plus coverage and provenance;
- `generated/steam/editorial.json` — the single author-translation dictionary
  used by the UI and any separate author-dictionary consumer;
- `scripts/steam/*.json` — maintainable manual overlays (witnesses, P49/P50 menu
  notes, P53 variants, page menu references, editorial overrides);
- `generated/pages/*.json` and `generated/guide/*` — the normal guide output.

These are derived, minimal strings and evidence pointers. They contain no full
scripts, `.pck` files, or complete text tables.

From a normal clone:

```sh
yarn steam:ui      # rebuild generated/steam/ui/* from bindings.json + editorial.json
yarn check:steam   # verify compact pages, official text, editorial, P42/P46/P49/P50/P53
yarn workspace web check:locales
yarn check         # convert + pipeline + steam:ui + check:steam + check:locales + web build
```

`yarn steam:ui` does **not** need `bindings-*.json`, `english-shape-candidates.json`,
or `editorial-out-*`. Those are maintainer-only raw inputs.

### Optional maintainer import (raw evidence refresh)

Use this only when updating the official bindings or editorial translations from
a local Steam installation. It is not required to build or check the guide.

1. Steam app `324160`, build `6751983`, Simplified Chinese `SceneZH.pck`
   (`SHA-256 65FE798EF89A8B019556B2CF87301355A97BB68AA9E1D9CFDA42A8DD09B55E3A`).
2. Export `seen*.ss` and `text00`–`text23` tables. Columns: `500` serial,
   `0` Japanese, `2` Simplified Chinese.
3. English depot `324161`, manifest `6844585286245687145`, public build
   `6751983`; export `SEEN####.org` with RLdev `kprl16`.
4. Put private inputs under `%TEMP%\clannad-steam-pilot-6751983` (or set
   `CLANNAD_STEAM_DIR`):
   - `bindings-01-23.json`, `bindings-24-46.json`, `bindings-47-68.json`
   - `english-shape-candidates.json`, `english-dynamic-evidence.json`
   - `english/SEEN####.org`, `tables/text*.dbs.csv`
   - `editorial-out-{1,2,3}.json`, `editorial-corrections*.json`
5. Run:

   ```sh
   yarn convert:graph
   yarn steam:bindings
   yarn steam:editorial
   yarn steam:ui
   yarn check:steam
   ```

`steam:bindings` writes `bindings.json` and `coverage.json` and refreshes the UI.
`steam:editorial` merges the raw editorial files, local overrides, and correction
addenda into `editorial.json`, preserving leading/trailing spaces in translations.
Only derived minimal strings and provenance are committed.

## Shard contract

The builder accepts both shard shapes in use today:

- flat `{ scope, nodes: [{ page, nodeId, guide, status, children, sites, ... }] }`;
- paged `{ pages: [{ page, groups, nodes: [{ id, guide, status, scene, menuLine,
  line, serial, steamIndex, zh, role, guideNext }] }] }`.

New shards should preferably use the paged shape. Required for `confirmed`
nodes: `id`, `page`, `guide`, `status`, `scene`, `menuLine`, `line`, `serial`,
`steamIndex`, `zh`, `role`, `guideNext`. Author-only/ambiguous nodes must not
invent a serial or official text. `groups[].guideNodeIds` may list one node per
option or all options; the builder merges single-node groups that share
`scene:menuLine` into one occurrence, then derives the guide parent.

Per-field provenance (`scene`, `line`, `serial`, `menuLine`, `steamIndex`) is
per-edition. Do not use a serial as a cross-language join key. Bind by story
context, choice group, and destination.
