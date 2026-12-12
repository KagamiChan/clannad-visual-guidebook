# Reading CLANNAD Steam saves

Select the Steam `savedata` folder or its parent `CLANNAD` in My Progress.
The guide requests read-only directory access where supported and otherwise
uses a directory file input. You can also choose a single file, drop several
files, or drop a folder in browsers that expose directory entries. The guide
never uploads or modifies saves.

The scan covers the selected directory and its immediate `savedata/` child.
Only `.sav` files count, regardless of case. The reader identifies containers
by content and prefers a valid file named `global.sav` over renamed copies.
It skips unsupported files and reports an error without changing progress if
there is neither a valid global save nor a valid slot. A single file with any
other extension is rejected before reading its contents.

## Supported files

### `global.sav`

Current Chinese Steam build, SiglusEngine save version 2.0. The import uses the following
progress fields from the game's own `_CL_sys01.inc`:

| Field | Source | Guide result |
| --- | --- | --- |
| Current light orbs | `G[0]` (line 302) | Sets the current count exactly, from 0 to 13. A lower verified count replaces a higher manual count. |
| Fuko Master | `G[22]` (line 321), or achievement `G[117]` (line 371) | Adds the **Fuko Master** event mark. |
| Tomoyo's 64-hit combo | Achievement `G[118]` (line 372) | Adds the **64HIT** event mark. |
| Planner clears and first awards | Mapped flags in `G[1]` through `G[15]`, `G[30]` through `G[33]`, and `G[43]` | Replaces each mapped state with its verified value when it is 0 or 1. |

`G[0]` is a current count, not a lifetime total. The scripts decrement it when
an orb is spent (`seen6429.ss:414`, `seen6729.ss:322`), test it against 11 for
the P64 branch (`seen6800.ss:10667`), and test it against exactly 13 for the P67
branch (`seen6801.ss:5055`). The guide therefore labels the control “current
orbs of light” and imports the saved value rather than keeping the larger
number.

The report shows the orb count and the two event marks. If `G[0]` is absent or outside 0–13,
the orb count is treated as unknown and the reader's current count is left
alone. Verified events are still added.

The planner maps the After Story unlock flags from the title promotion at
`seen0001.ss:859` and the first-award flags from the sections' `clearAwards`.
It also reads `G[43]` for the repeat True Ending branch at `seen6803.ss:46`.
These are separate from visited cards and the current orb total. The target
panel shows which clears and awards are recorded and lets the reader edit them.
Other achievements, gallery/music/voice unlock tables, and the saved scene do
not change planner progress.

### Additional ending and event targets

Each of these five targets shares one mark between planner completion and
the chart’s visited tick. A verified 1 sets both and a verified 0 clears both,
even if you marked the card manually. Missing or nonbinary inputs leave the
mark alone. Other cards keep their visited ticks.

| Global flags | Target | Evidence |
| --- | --- | --- |
| `G[35]` | `after_story_1860` (Ushio) | `seen6802.ss:8122` |
| `G[42] OR G[119]` | `gunfight_0760` (Amateur Baseball) | `seen9999.ss:1002,1004` |
| `G[113]` | `fujibayashi_0490` (Ryou) | `seen3505.ss:1457` |
| `G[120]` | `apr20_0360` (Heartbeat ☆ High School) | `seen0555.ss:259` |
| `G[122]` | `apr23_0560` (Forbidden Route) | `seen0666.ss:561` |

### AFTER STORY carryover

Nagisa’s Good Ending stores School Life choices in `G[50..63]`
(`seen6514.ss:725–738`). AFTER STORY restores them at `seen6800.ss:8–21`.
Only when `G[1] === 1` and every field below is binary does import replace
the eight answers in `plannerHistoryAtom.school`. Otherwise the previous
answers remain intact. A dash represents a skipped choice stored as `null`.
The first matching set flag wins.

| Question | Set flag and answer | Default |
| --- | --- | --- |
| `nagisa_1780` | 56 → `nagisa_1790` | `nagisa_1800` |
| `apr20_0210` | 55 → `apr20_0220`, 62 → `apr20_0230` | — |
| `apr22_0180` | 52 → `apr22_0190` | `apr22_0200` |
| `nagisa_0520` | 58 → `nagisa_0520` | — |
| `apr22_0310` | 59 → `apr22_0320` | `apr22_0330` |
| `apr23_1100` | 57 → `apr23_1110` | `apr23_1120` |
| `nagisa_0110` | 60 → `nagisa_0120`, 61 or 57 → `nagisa_0130` | — |
| `nagisa_0930` | 63 → `nagisa_0930` | — |

At `seen6800.ss:10748`, helping Yoshino (`F[613]`) or clearing Ushio
(`G[35]`) opens `after_story_0650`. The planner honors either condition for
Yoshino’s Light Orb (`after_story_0970`) without rewriting the April 20 answer.

### Chart outcomes

Chart nodes declare their verified completion conditions in `progressRequirement`.

- `after-story` `after_story_0460` is confirmed at 11 or more current orbs.
- `after-story` `after_story_1620` is confirmed at exactly 13 current orbs.
- `fuuko` `fuuko_0850` (“Fuko Master” achieved) is confirmed by the
  **Master** event mark.
- `tomoyo` `tomoyo_0520` (“Tomoyo’s 64-hit combo”) is confirmed by the
  **64HIT** event mark.

Manual checkboxes and imported keys use the same marks, so both paths produce
the same chart state. The indicator is separate from the visited tick. A missing
mark never removes an edge or makes an unverified branch unreachable.

### Slot saves (`0000.sav`–`0003.sav` and other local slots)

Folder reports list up to three slots, newest first by the embedded timestamp.
Recognized April scenes offer a jump to the matching chapter. The report shows the slot's save date, title and scene name. This is reference
information only. The local 256 slot flags are not interpreted, and a slot
import does not change guide progress. A scene name identifies neither an
instruction within the scene nor the menu choices that brought the player
there. A slot's displayed metadata is therefore not a route-planning starting
state. A planner must obtain the relevant history separately or show the
ambiguity instead of selecting a branch on the player's behalf. The checked
April 24 regression in [`Checks/AprilHistory.lean`](../formal/Checks/AprilHistory.lean)
goes further: two legal runs reach the same complete VM state at scene 424,
PC 488, but retain different guide-relevant histories. Decoding local
registers alone would not resolve that case.

### `read.sav`

`read.sav` stores which dialogue text has been displayed. That is not route or
event completion, so the guide does not import it. Folder scans note its presence without reading its contents. A standalone file is rejected with the
same localized unsupported-format message as any other unsupported save.

## Import behaviour

- The 20 mapped clears and first awards and the five additional ending and
  event records replace manual values when verified. Only those five cards
  can lose their visited ticks. Other manual marks are preserved.
- A valid saved orb count replaces the current count exactly, including a lower
  count after the game spends an orb. An unknown count leaves the count alone.
- Verified event marks are added only when they are not already checked.
- Unavailable flag values leave the corresponding marks alone.
- A single malformed, unsupported or non-`.sav` file shows a concise localized error
  and makes no progress change.
- When the held count matches the checked sources minus the Fuko spend
  (bounded to 0–13), editing those marks updates the count. Otherwise the
  browser keeps the manual or imported count and offers a one-click sync.

The browser stores marks and the held count in `clannad:progress`. The
`clannad:lastSaveSync` entry contains only the filename, sync time, orb count
and School Life clear count. The planner stores the target, overlay preference,
run history and checked steps in `clannad:plannerTarget`, `clannad:plannerOverlay`,
`clannad:plannerHistory` and `clannad:plannerChecklist`. These entries stay in
local storage. The guide never persists or uploads raw save bytes.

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
node scripts/check-save.ts
```

Checks against copied samples (the path is outside the repository):

```sh
CLANNAD_SAVE_SAMPLES=/path/to/copied/saves node scripts/check-save.ts
```

The browser check imports a synthetic folder, verifies the two recent slots,
checks the five targets and plans Sanae’s Light Orb using the imported choices.
It rejects a wrong extension before `File.arrayBuffer`, rejects an
invalid `.sav`, imports a lower verified count, verifies both orb thresholds and
the manual/imported event outcomes in all three languages, and checks that
unrelated visits and event marks survive import. Two synthetic slots with the same displayed
metadata and different opaque values leave all progress unchanged. When `CLANNAD_SAVE_SAMPLES` is set it also imports
the real `global.sav`:

```sh
pnpm build
CLANNAD_SAVE_SAMPLES=/path/to/copied/saves pnpm check:save:browser
```
