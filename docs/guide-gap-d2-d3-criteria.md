# Batch D2, D3, G43 and the remaining B5/B6 criteria

This branch implements the historical checker work for Batch D2, Batch D3, the
G43 composition from C1, and the two B5 plus one B6 condition references. It
does not modify `data/sections/nagisa/51.json`, `formal/Clannad/Persistent.lean`
or the other Batch C chapter files; those remain owned by the Batch C worker.

## D2: `.f` events saved across playthroughs

`Clannad/GuideHistory.lean` now recognises a saved `.f` event only through the
declared school copy:

- `schoolTransferOf` locates exactly one save and one restore with
  `schoolTransferPair`, so the direction, source slot, archive slot and source
  lines all have to match the real instruction.
- `schoolChainOf` requires every writer of the event register to be either the
  source write or this restore, and every writer of the archive register to be
  the save. An extra source write or an extra archive write is not a chain.
- `transferRun` replays the certificate and rejects any other write to either
  register, a title entry between the write and the save, a title entry between
  the restore and the guard, or a later save that the restore actually consumes
  with a different value.
- The two declared pairs, `F826/G58` (`6514:733`/`6800:16`) and `F833/G63`
  (`6514:738`/`6800:21`), are both covered. `schoolTransfer` itself keeps its
  original F833/G63-only meaning because `recordChoice` uses it for the whole
  fourteen-transfer menu block; the per-register D2 checks use
  `schoolTransferPair`.

`Checks/Criteria.lean` adds positive and negative fixtures for both pairs: a
later save with no new write, a new entry after the restore, an extra source
writer and an extra archive writer.

## D3: sibling source guards

`Clannad/GuideHistory.lean` adds an independent sibling check rather than
reusing the ordinary `precedingChoice` path:

- A sibling pair is two children of one condition card. Both children must cite
  different options of the same physical menu.
- The shared physical test, its scope and the declared branch are read from the
  live child mapping. The `not-triggered` badge is **not** used to infer
  polarity: `kotomi/40 p40_box_12_3` is a skipped card whose declared branch is
  true. A swapped mapping or an unrelated child predicate is rejected.
- `siblingChoiceCheck` only succeeds when the existing `checkFork` checker can
  take the child's option and the sibling option to opposite outcomes of that
  same test under one tape. `siblingChoiceCheck_sound` exposes the checked fork
  (including `checkFork_sound`) rather than a weaker correlation claim.
- `includesSkipped` is a separate task and a separate certificate check: the
  referenced option must be absent in the current run and the shared test must
  still be reached. It is not accepted incidentally with the sibling fork.

The data cleanup keeps exactly the live point of each card and drops only the
opposite, zero-hit sites: `p51_box_12_0` keeps `seen6727.ss:12` and drops
`seen6427.ss:12`; `p51_box_12_1` keeps `seen6427.ss:12` and drops
`seen6727.ss:12`; `p53_box_4_0` keeps `seen6729.ss:13` and drops
`seen6429.ss:13`; `p53_box_4_1` keeps `seen6429.ss:13` and drops
`seen6729.ss:13`. The kept branch and scope values are unchanged. This is the
C-authored live-point selection; C agreed it is delivered in this PR (the
duplicate #122 was closed), so the tested state lands in one branch. The earlier
patch that kept the zero-hit sites broke `basketballTest` and is not used.

## G43: completed ending before history

`completedEnding` requires a run to pass the real G43 write at `6803:433` and
then reach the ending card's own quit site (`6803:663` or `6803:1282`) inside
the same ending interval. A write alone is rejected, and an empty return mapping
fails closed. The write observation itself comes from the Batch C worker's
`writeOnlySites` binding (PR #120 `ab0dbdc`), so it is not added to the graph
observations and does not create early successor edges. `eventWriters` appends
`writeOnlySites p c ref.nodeId` to the referenced card's observations; the G43
quit sites `6803:663/1282` remain ordinary guide observations.

## B5 and B6

- B5 (`p10_box_10_0`, `p12_box_4_2`) now references the live lunch option
  `public/7 p9_box_11_1`. `menuOptionWriters` finds the unique writer of the
  tested register after that option, and `optionExclusive` requires the selected
  arm to reach the write while every other arm is either excluded by the
  existing symbolic `ArmExclusion` checker or provably stops at a title. A
  stuck or fuel-exhausted arm is unknown and rejects the claim.
- B6 (`p60_box_7_0`) keeps its declared `p59_box_15_1` dependency. The new
  carry checker requires a real occurrence of that branch, the later guard with
  the same predicate and polarity, no write to any read register in between and
  no title entry. A bare same-value state at the guard is not evidence.

## Verification

The four required commands pass locally:

```
lake build
lake env lean Axioms.lean
lake exe test-engine
lake exe clannad-verify --test
```

Full-book integration is tested on master `0ca2ade` (the squash of PR #120)
with this checker branch and the C-authored D3 JSON hunk. The combined state is
3839 PASS, 0 ERROR, 46 EVIDENCE_GAP with no lost `#119` PASS; the four commands
above pass, including `basketballTest`.
