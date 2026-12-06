# Reading CLANNAD Steam saves

The guide can read a save file in the browser through a normal file picker. The
file is never uploaded and the original is never modified. Importing only adds
progress that the save proves; it never clears a checkbox that the reader marked
by hand.

## Supported files

### `global.sav`

Current Chinese Steam build, SiglusEngine save version 2.0. The import uses three
persistent fields from the game's own `_CL_sys01.inc`:

| Field | Source | Guide result |
| --- | --- | --- |
| Orbs of light | `G[0]` (line 302) | Adds missing orb slots until the saved count is represented, without removing any. |
| Fuko Master | `G[22]` (line 321), or achievement `G[117]` (line 371) | Adds the **Fuko Master** event mark. |
| Tomoyo's 64-hit combo | Achievement `G[118]` (line 372) | Adds the **64HIT** event mark. |

The report also shows these three values. If `G[0]` is absent or outside 0–13,
the orb count is treated as unknown and the reader's current orb marks are left
alone.

Not applied: route-clear flags, other achievements, gallery/music/voice unlock
tables, opaque nonzero flags, and the saved scene. None of those have an exact
mapping to the guide's node and event checkboxes.

### Slot saves (`0000.sav`–`0003.sav` and other local slots)

The report shows the slot's save date, title and scene name. This is reference
information only. The local 256 slot flags are not interpreted, and a slot
import does not change guide progress.

### `read.sav`

`read.sav` stores which dialogue text has been displayed. That is not route or
event completion, so the guide does not import it. The file is rejected with the
same localized unsupported-format message as any other unsupported save.

## Import behaviour

- Existing progress is preserved. Verified orbs and events are added only when
  they are not already checked.
- A saved orb count only fills missing orb slots up to that count. A lower count
  never clears manual orb marks, and an unknown count leaves them alone.
- A malformed or unsupported file shows a concise localized error and makes no
  progress change.
- There is no new storage key, background worker, upload or dependency. The
  existing `clannad:progress` list is the only persistence.

## Format evidence

The container and compression details were checked with
[Jirehlov/SiglusSceneScriptUtility](https://github.com/Jirehlov/SiglusSceneScriptUtility)
0.5.9 (`siglus-ssu -a` on copies of the installed files). That project is
dual-licensed under the Unlicense or 0BSD. The parser here is a small browser
implementation of the same documented format; it does not run the utility.

The verified current layout is:

- `global.sav`: 12-byte header, XOR-obfuscated LZSS payload, fixed `G`/`Z` int
  arrays, message and name string arrays, then the remaining tables.
- Slot save: 40-byte timestamp header, seven fixed strings, 256 slot ints,
  payload size, then the XOR-obfuscated LZSS payload.
- The XOR table and LZSS framing are Siglus format data, not game content.

The 64-hit and Fuko Master meanings come from the installed
`SceneZH.pck` original sources. The Japanese comments in `_CL_sys01.inc` name
`G[22]` as `@風子マスター` and `G[118]` as the 64-hit achievement; `G[0]` is
`@光`, the orb count.

## Checks

Synthetic checks, with no save content in the repository:

```sh
node scripts/check-save.mjs
```

Checks against copied samples (the path is outside the repository):

```sh
CLANNAD_SAVE_SAMPLES=/path/to/copied/saves node scripts/check-save.mjs
```

The small browser check imports an invalid buffer and, when
`CLANNAD_SAVE_SAMPLES` is set, a real `global.sav` and slot save. It asserts that
manually checked progress survives every case:

```sh
pnpm build
CLANNAD_SAVE_SAMPLES=/path/to/copied/saves pnpm check:save:browser
```
