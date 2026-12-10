import Clannad.HistoryClaim
import Clannad.SeedTraces
import Clannad.Verify

namespace Clannad.Verify
open Generated

private def expandTape (t : Trace) : List Action :=
  t.moves.toList.flatMap fun (a,n) => List.replicate n a

private def seekState (p : Program) (s : State) (actions : List Action) (target : Cursor) :
    Option (Nat × State × List Action) := Id.run do
  let mut s := s
  let mut i := 0
  let mut rest := actions
  for a in actions do
    if s.cursor == some target then return (i,s,rest)
    match transition p s a with
    | none => return none
    | some t => s := t
    i := i + 1
    rest := rest.drop 1
  if s.cursor == some target then return (i,s,rest) else return none

private def advanceUntil (p : Program) (s : State) (stop : State → Bool) (fuel : Nat) :
    Option (Nat × State) := Id.run do
  let mut s := s
  let mut k := 0
  for _ in [:fuel] do
    if stop s then return (k,s)
    match transition p s .advance with
    | none => return none
    | some t => s := t
    k := k + 1
  if stop s then return (k,s) else return none

private def replayActions (p : Program) (s : State) (actions : List Action) : Option State := Id.run do
  let mut s := s
  for a in actions do
    match transition p s a with
    | none => return none
    | some t => s := t
  return s

/-- Advance to `target`, taking option 0 at every menu. Used only to extend the
two page-21 histories to their common continuation. -/
private def walkTo (p : Program) (s : State) (target : Cursor) (fuel : Nat) :
    Option (List Action × State) := Id.run do
  let mut s := s
  let mut actions : List Action := []
  for _ in [:fuel] do
    if s.cursor == some target then return (actions.reverse,s)
    let a ← match s.cursor.bind (p.fetch ·) with
      | some ins => match ins.op with
        | .menu _ _ => pure (.choose 0)
        | .dialog _ => pure (.answer true)
        | _ => pure .advance
      | none => pure .advance
    match transition p s a with
    | none => return none
    | some t => s := t
    actions := a :: actions
  if s.cursor == some target then return (actions.reverse,s) else return none

set_option compiler.extract_closed false in
/-- Checkpoint 1 page-21 history reuse. The two page-20 options `p20_box_7_1`
and `p20_box_7_2` (arms 0 and 2 at `seen2423:1927`) both reach the page-21
observation `seen2424:748`. Each page-21 row must keep its own earlier choice:
the projected row of one arm accepts its own run and rejects the other, and the
declared-skip row on `p21_box_6_2` accepts a memory without the menu visit and
rejects a run that visited it with the other arm. After 214 more steps (a menu
choice included) the complete VM states coincide, so a state-only comparison
cannot distinguish the histories. -/
def page21HistoryTest (sections : Array Guide.Section) (pages : Array Guide.Page) : IO Unit := do
  let p := program
  let c ← IO.ofExcept (catalog p sections pages)
  let menu ← IO.ofExcept (atLine p 2423 1927)
  let guardPos ← IO.ofExcept (atLine p 2424 748)
  let mergeMenu ← IO.ofExcept (atLine p 424 1422)
  -- A bundled fresh-title trace locates a legal entry state for the page-20
  -- menu. The reusable theorem does not depend on this comparison input.
  let mut found : Option (Trace × Nat × State × List Action) := none
  for tr in supplementalTraces do
    if found.isSome then break
    let actions := expandTape tr
    if let some (mi,pre,_) := seekState p {names := tr.names} actions menu then
      if let some (gi,_,_) := seekState p pre (actions.drop mi) guardPos then
        if gi > 0 then found := some (tr,mi,pre,actions)
  let some (tr,mi,pre,actions) := found
    | throw (IO.userError "page 21: no fresh-title trace reaches the page-20 menu")
  let some (guardRel,_,_) := seekState p pre (actions.drop mi) guardPos
    | throw (IO.userError "page 21: the located run does not reach the page-21 observation")
  -- The shared continuation after the menu's return comes from the located
  -- run. Both arms return to the same caller and follow the same control
  -- flow; only their choice registers differ until the merge.
  let some post := transition p pre (actions[mi]!)
    | throw (IO.userError "page 21: located action is not the menu choice")
  let isRet := fun (s : State) => s.cursor.any fun pos => pos.scene == 2423 &&
    (p.fetch pos).any (·.op == .ret)
  let some (retRel,retState) := advanceUntil p post isRet 100000
    | throw (IO.userError "page 21: located run does not return from the page-20 scene")
  unless (transition p retState .advance).isSome do
    throw (IO.userError "page 21: invalid return")
  let route := (actions.drop (mi+1+retRel)).take (guardRel - 1 - retRel - 1)
  let nodeA := c.nodes["p21_box_6_1"]!
  let nodeB := c.nodes["p21_box_6_2"]!
  let some goalA := (c.goals[nodeA.id]?.getD #[]).find? (·.branch.isSome)
    | throw (IO.userError "page 21: missing p21_box_6_1 observation")
  let some goalB := (c.goals[nodeB.id]?.getD #[]).find? (·.branch.isSome)
    | throw (IO.userError "page 21: missing p21_box_6_2 observation")
  unless goalA == goalB do
    throw (IO.userError "page 21: the two claims no longer share one branch observation")
  let cardA := mappedSite c nodeA goalA
  let cardB := mappedSite c nodeB goalB
  unless cardA.skipped == false && cardB.skipped == true do
    throw (IO.userError "page 21: projected skip declarations changed")
  let makeCert : Nat → Option (Nat × Certificate × State) := fun arm => do
    let post ← transition p pre (.choose arm)
    let (k,preRet) ← advanceUntil p post isRet 10000
    let _ ← transition p preRet .advance
    let head := (actions.take mi) ++ [.choose arm] ++ List.replicate k .advance ++
      [.advance] ++ route
    let state ← replayActions p {names := tr.names} head
    guard (state.cursor == some guardPos)
    let target ← transition p state .advance
    return (head.length, ⟨tr.names,head,[.advance],target⟩, state)
  let some (sizeA,certA,guardStateA) := makeCert 0
    | throw (IO.userError "page 21: arm 0 does not reach the observation")
  let some (sizeB,certB,_) := makeCert 2
    | throw (IO.userError "page 21: arm 2 does not reach the observation")
  -- Each claim's projected row accepts its own history.
  unless historySiteCheck p cardA certA && historySiteCheck p cardB certB do
    throw (IO.userError "page 21: an own history was rejected")
  -- Swapping the histories must fail even though the later VM states coincide.
  if historySiteCheck p cardA certB then
    throw (IO.userError "page 21: p21_box_6_1 accepted the other arm's history")
  if historySiteCheck p cardB certA then
    throw (IO.userError "page 21: p21_box_6_2 accepted the other arm's history")
  -- The production certificate checker must preserve the same distinction.
  let optsA := referencedOptions c nodeA |>.getD #[]
  let optsB := referencedOptions c nodeB |>.getD #[]
  let some chosenA := optsA.find? (·.action.isSome)
    | throw (IO.userError "page 21: missing arm 0 option")
  let some chosenB := optsB.find? (·.action.isSome)
    | throw (IO.userError "page 21: missing arm 2 option")
  unless choiceProof p optsA chosenA goalA certA false (excludedOptions c nodeA) &&
      choiceProof p optsB chosenB goalB certB false (excludedOptions c nodeB) do
    throw (IO.userError "page 21: production checker rejected an own history")
  if choiceProof p optsA chosenA goalA certB false (excludedOptions c nodeA) ||
      choiceProof p optsB chosenB goalB certA false (excludedOptions c nodeB) then
    throw (IO.userError "page 21: production checker conflated the two histories")
  -- The declared-skip row accepts a memory without visiting the referenced
  -- menu, and rejects a run that visited it with the other arm.
  unless cardB.matches guardStateA .advance {} do
    throw (IO.userError "page 21: declared-skip row rejected an empty history")
  if cardA.matches guardStateA .advance {} then
    throw (IO.userError "page 21: positive row accepted an empty history")
  -- The two histories merge to one complete VM state after 213 advances and
  -- the option at seen0424:1422. A state-only test would conflate them here.
  let some (walk,mergeState) := walkTo p guardStateA mergeMenu 100000
    | throw (IO.userError "page 21: no continuation to the common merge menu")
  unless walk.length == 213 && walk.all (· == .advance) do
    throw (IO.userError "page 21: unexpected continuation to the merge menu")
  let some endA := replayActions p {names := tr.names} (certA.history ++ walk ++ [.choose 0])
    | throw (IO.userError "page 21: arm 0 merge replay failed")
  let some endB := replayActions p {names := tr.names} (certB.history ++ walk ++ [.choose 0])
    | throw (IO.userError "page 21: arm 2 merge replay failed")
  unless endA == endB do
    throw (IO.userError "page 21: the two histories did not merge to one VM state")
  unless mergeState.cursor == some mergeMenu do
    throw (IO.userError "page 21: merge state is not the seen0424 menu")
  IO.println (s!"page 21 histories: p21_box_6_1 {sizeA} actions, p21_box_6_2 {sizeB} actions; " ++
    s!"own accepted, swapped rejected; {walk.length}+1 steps to equal VM state {repr endA.cursor}")

end Clannad.Verify
