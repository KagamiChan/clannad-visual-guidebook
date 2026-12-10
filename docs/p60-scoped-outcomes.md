# p60 production-scoped outcomes

This branch adds a narrow proof for the two gunfight/59 refusal claims:

- `choiceRef p60_box_10_3`
- `conditionRef p60_box_10_2`

Both rows previously stayed `EVIDENCE_GAP` because the production guard at
`seen0444.ss:77` (compiled `pc 37`) is scoped to the gunfight chapter:

```text
branch  F[307] == 1
scope   F[838] != 0   (seen0425.ss:27 taken=false)
```

The tested same-tape counterfactuals reach the guard outside chapter scope: the
explored donor with `F[307] = 0` also has `F[838] = 0`, so `checkFork` correctly
rejects it. This scope conclusion is specifically about tested same-tape
counterfactuals, not skip history: genuine skip trace 6 bypasses the menu and
reaches the guard with `F[307] = 0` and `F[838] = 1`. The unscoped synthetic
guard that would fork is not production history.

## Narrow checker

`scopedDefUseWitness` is a companion to `defUseWitness`. It keeps the existing
global-writer contract unchanged and adds one scoped form:

1. The selected recorded arm at the physical menu is bound to the declared
   literal-one writer.
2. On the selected run, that writer is the only write to the tested register
   between the recorded choice and the final scope-matched guard. A later menu
   visit or chapter entry resets the local selection.
3. The current run replays with its name profile and exclusions, and the
   declared guard consumes the register value.
4. A separate genuine skip run bypasses the referenced menu entirely and
   reaches the opposite scope-matched guard.
5. Every other physical arm is followed under the fixed recorded subsequent
   inputs. A missing record is never filled with a default menu option or
   dialog answer. Any declared guard hit, fuel exhaustion, stuck transition,
   missing input without a structural cut, or later in-scope revisit rejects
   the claim.
6. The structural cut runs the reachable-scene closure once from the current
   scene plus every live return-stack scene, checking writes and jump/call
   transfers in the same pass. It requires the scope to be currently false and
   no reachable scene to write a slot the scope reads.

`checkFork` and `uniqueWrite` are unchanged. The scoped form is used only after
the existing generic def-use form fails.

## Regression fixtures

`formal/Checks/fixtures/p60-scoped.json` contains the compact production traces:

- `cold-127`: refusal arm, on-path `F[307] = 1`, scope `F[838] = 1`
- `cold-6`: genuine skip run, no referenced-menu choice, opposite scoped guard
- `cold-62`: out of gunfight scope (`F[838] = 0`) and not a production skip

The `cold-62` recording was replayed on the corrected model after removing its
two old Fuko skill-prompt answers; its menu choices and genuine dialog inputs are
unchanged.

`p60ScopedTest` exercises the production `historyFindings` rows plus wrong
writer, unrelated arm, wrong guard, positive-only, skip-only and out-of-scope
negatives. `p60OtherArmReportTest` is the report-level alternate-writer negative:
another arm writes the same register at a different site and reaches the same
positive guard, while an unrelated skipped path supplies the negative.
`p60AlternateMenuReportTest` is the alternate-only-menu negative: the other arm
reaches an unrecorded menu and choosing 1 reaches the scoped positive guard.
`p60ScopeCutTest` directly covers a frozen-scope positive and writers reachable
through the live stack, a jump or a call. `p60OverwriteTest` rejects a second
on-path write to the tested register while accepting the single-writer shape.

## Verification

On the #132 production corpus with the #133 mapping merged:

```text
3882 PASS, 0 ERROR, 0 WARN, 3 EVIDENCE_GAP
```

Only `conditionRef p60_box_10_2` and `choiceRef p60_box_10_3` gained `PASS`;
no previously passing key was lost. The original three-trace corpus still
leaves both rows as gaps because it has no in-scope skip run.
