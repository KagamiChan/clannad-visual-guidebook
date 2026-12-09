import Clannad.Verify

namespace Clannad.Verify

/-- One goal of an ordered persistent binding. The tag decides which checker
runs. Only the mapped card is matched with its prior, skip and exclusion
history; a plain goal matches the observation itself, including the register
change carried in its scope. Cursor equality is not evidence. -/
structure BindingGoal where
  observation : Observation
  /-- True exactly for the guide card's own mapped site. -/
  mappedCard : Bool := false
  deriving Inhabited

/-- A persistent effect may have a card on the changing instruction, or a
declared first-clear light card under the very guard disabled by the write. -/
structure PersistentBinding where
  card : String
  site : Observation
  goals : List BindingGoal
  span : Nat
  /-- A write that is not a general guide observation. It must occur in the
  same uninterrupted run as the mapped card site, and it is checked separately
  from the card's original graph timing. -/
  write : Option Observation := none
  deriving Inhabited

structure PersistentClaim where
  key : String
  change : Observation
  bindings : Array PersistentBinding
  deriving Inhabited

/-- Exact source sites withdrawn from the persistent outcome inventory because
they are cleanup/reset writes, internal counters or shared subtitle switches,
not guide outcomes. Entries are (scene, source line, register). -/
private def withdrawnStoryWrites : List (Nat × Nat × Nat) := [
  (2508, 340, 22), (2513, 240, 22), (2511, 740, 23),
  (415, 314, 20), (415, 367, 20), (415, 370, 20),
  (422, 1562, 21), (1422, 195, 21), (2422, 1195, 21),
  (9999, 265, 41)]

/-- Source-side inventory. G0 is the orb count. The low persistent story
flags record route and event progress. G117 and G118 are not guide outcomes:
their user events keep complete formal witnesses through G22
(`1430:1818` → `p50_box_22_0`) and G23 (`2511:1081` → `p30_return`).
Save-copy and system-register writes have separate semantics. -/
def storyWrites (p : Program) : Array (String × Observation) := Id.run do
  let mut out := #[]
  for scene in p.scenes do
    let code := scene.code
    for pc in [:code.size] do
      let ins := code[pc]!
      let .set slot value := ins.op | continue
      unless slot.bank == .g && slot.index < 50 do continue
      unless !withdrawnStoryWrites.contains (scene.id, ins.line, slot.index) do continue
      let changed := Expr.bin .ne (.read slot) value
      let goal : Observation := ⟨⟨scene.id,pc⟩,some .advance,none,some (changed,true),0⟩
      out := out.push (s!"{scriptKey scene.id ins.line}/G{slot.index}",goal)
  return out

/-- Decode a write-only persistent point from the chapter JSON. It must be a
plain source instruction; predicates and branches belong in `scriptPoints`,
where they are ordinary guide observations. -/
private def persistentPointObservation (p : Program) (n : Guide.Node)
    (point : Guide.ScriptPoint) : R Observation := do
  let cursor ← atLine p (← sceneId point.scene) point.line
  unless point.predicate.isNone && point.branch.isNone && point.conjunct.isNone do
    throw s!"{n.id}: persistent point may not carry a predicate or branch"
  let mut scope ← point.scope.mapM (sourceGuard p)
  for required in point.additionalScope.getD #[] do
    scope := requireGuard scope (← sourceGuard p required)
  for i in point.ifConjuncts.getD #[] do
    let some (.test e _) := (p.fetch cursor).map Instr.op
      | throw s!"{n.id}: persistent point expected a compound test"
    let some term := (conjuncts e)[i]?
      | throw s!"{n.id}: persistent point names a nonexistent conjunct {i}"
    scope := requireGuard scope (term,true)
  return {cursor, action := none, branch := none, scope, stage := point.stage.getD 0}

/-- The write observations declared on one guide card. These are read by the
persistent checker and by historical-event checks, never as graph observations. -/
def writeOnlySites (p : Program) (c : Catalog) (card : String) : Array Observation :=
  match c.nodes[card]? with
  | none => #[]
  | some n => (n.persistentPoints.getD #[]).filterMap fun point =>
    match persistentPointObservation p n point with
    | .ok o => some {o with action := some .advance}
    | .error _ => none

/-- A first-clear award may spend one light orb (`.sub`) as well as gain one
(`.add`). Both must still target the orb register and change it by exactly one. -/
private def lightChange (light : Slot) : Expr → Bool
  | .bin .add (.read l) (.lit 1) => l == light
  | .bin .sub (.read l) (.lit 1) => l == light
  | _ => false

def clearAwardBindings (p : Program) (c : Catalog) (ch : Guide.Section) (a : Guide.ClearAward) :
    R (Cursor × Array PersistentBinding) := do
  let sc ← sceneId a.scene
  let w ← atLine p sc a.line
  let slot := Slot.mk .g a.flag
  let clear := Expr.bin .eq (.read slot) (.lit 0)
  let gate := Cursor.mk sc (w.pc-1)
  let light := Slot.mk .g 0
  unless a.flag != 0 && w.pc > 0 && (p.fetch w).map Instr.op == some (.set slot (.lit 1)) do
    throw s!"{a.cardId}: expected the declared clear flag to be set to one"
  let some (.test e exitPC) := (p.fetch gate).map Instr.op | throw s!"{a.cardId}: missing clear test"
  unless e == clear && c.sectionsByNode[a.cardId]? == some ch.sectionId do
    throw s!"{a.cardId}: wrong first-clear guard or award chapter"
  let mut bindings := #[]
  for site in c.goals[a.cardId]?.getD #[] do
    let endPC := site.cursor.pc
    unless site.cursor.scene == sc && w.pc < endPC && endPC < exitPC &&
        (p.fetch site.cursor).any (fun ins => match ins.op with
          | .set l v => l == light && lightChange light v
          | _ => false) do continue
    -- Both arms of every internal test must progress to the increment. Menus,
    -- interruptible narration and any intervening change to either effect end the block.
    let straight := (List.range (endPC-w.pc-1)).all fun i =>
      let pc := w.pc+1+i
      (p.fetch ⟨sc,pc⟩).any fun ins => match ins.op with
        | .set k _ => k != light && k != slot
        | .test _ next | .go next => pc < next && next ≤ endPC
        | .event _ => true
        | _ => false
    unless straight do continue
    let start := Observation.mk gate (some .advance) (some (clear,true)) none 0
    let change := Observation.mk w (some .advance) none (some (clear,true)) 0
    bindings := bindings.push ⟨a.cardId,site,
      [⟨start,false⟩,⟨change,false⟩,⟨site,false⟩],endPC-gate.pc+1,none⟩
  if bindings.isEmpty then throw s!"{a.cardId}: no mapped light increment in the same uninterrupted clear award"
  return (w,bindings)

def persistentClaims (p : Program) (book : Array Guide.Section) (c : Catalog) : R (Array PersistentClaim) := do
  let writes := storyWrites p
  let changes := Std.HashMap.ofList (writes.toList.map fun (_,o) => (o.cursor,o))
  let mut bound : Std.HashMap Cursor (Array PersistentBinding) := {}
  for ch in book do
    for n in ch.nodes do
      for site in c.goals[n.id]?.getD #[] do
        let some o := changes[site.cursor]? | continue
        let some required := o.scope | continue
        let goal := {site with action := some .advance, scope := requireGuard site.scope required}
        bound := bound.insert site.cursor
          ((bound[site.cursor]?.getD #[]).push ⟨n.id,site,[⟨goal,false⟩],1,none⟩)
    for award in ch.clearAwards.getD #[] do
      let (w,bs) ← clearAwardBindings p c ch award
      unless changes.contains w do throw s!"{award.cardId}: write outside the persistent outcome inventory"
      bound := bound.insert w ((bound[w]?.getD #[]) ++ bs)
  for ch in book do
    for n in ch.nodes do
      for point in n.persistentPoints.getD #[] do
        let obs ← persistentPointObservation p n point
        let some o := changes[obs.cursor]?
          | throw s!"{n.id}: persistent point at {point.scene}:{point.line} is not a story write"
        let some changed := o.scope
          | throw s!"{n.id}: persistent point has no register change"
        let writeObs := {o with action := some .advance, scope := requireGuard obs.scope changed}
        let writeGoal : BindingGoal := ⟨writeObs,false⟩
        for site in c.goals[n.id]?.getD #[] do
          let cardGoal : BindingGoal := ⟨{site with action := some .advance},true⟩
          -- The run decides the order. Both statements are checked against the
          -- actual execution; a cross-scene numeric comparison would be wrong.
          for goals in [[writeGoal,cardGoal],[cardGoal,writeGoal]] do
            let binding : PersistentBinding :=
              { card := n.id, site := site, goals := goals, span := 0, write := some writeObs }
            bound := bound.insert o.cursor ((bound[o.cursor]?.getD #[]).push binding)
  return writes.map fun (key,o) => ⟨key,o,bound[o.cursor]?.getD #[]⟩

/-- The bounded suffix check shared by certificates and forward scans: apply
`count` consecutive advances to the given state and choices, observe the
binding goals, then require its site and the declared write. -/
def checkPersistentSpan (p : Program) (c : Catalog) (b : PersistentBinding)
    (start : State) (mem : Choices) (count : Nat) (target : State) : Bool := Id.run do
  let mut s := start
  let mut mem := mem
  let mut goals := b.goals.map (·.observation)
  for _ in [:count] do
    let some next := transition p s .advance | return false
    goals := observe s .advance goals
    mem := recordChoice p mem s .advance
    s := next
  unless (sitesFor c b.card).any (fun site => site.site == b.site && site.matches s .advance mem) do return false
  if b.span > 0 then goals := observe s .advance goals
  return goals.isEmpty && transition p s .advance == some target

/-- Consume the longest prefix of goals proved by the same executed action. A
write and the mapped card can be the same physical instruction, so one legal
execution can satisfy both. Each goal is still matched with its own checker:
the write enforces the register change even when it shares the card's cursor. -/
private def consumeOrdered (p : Program) (c : Catalog) (b : PersistentBinding)
    (s : State) (a : Action) (mem : Choices) : List BindingGoal → List BindingGoal × Bool
  | [] => ([],false)
  | g :: rest =>
    let hit := if g.mappedCard then
        (sitesFor c b.card).any fun site => site.site == b.site && site.matches s a mem
      else g.observation.matches s a
    if hit then
      let (tail, _) := consumeOrdered p c b s a mem rest
      (tail,true)
    else (g :: rest,false)

/-- A write-only binding is complete only when every stated goal is visited in
order in one uninterrupted run. In particular, the write alone cannot stand in
for the mapped card, and a title entry between the write and that card breaks
the claim. -/
private def checkOrderedRun (p : Program) (c : Catalog) (b : PersistentBinding)
    (goals : List BindingGoal) (cert : Certificate) : Bool := Id.run do
  let some (start,mem) := withHistory p {names := cert.names} {} cert.history | return false
  let mut s := start
  let mut mem := mem
  let mut pending := goals
  let mut started := false
  for a in cert.actions do
    -- A title entry between the write and its card breaks that arm. Start a new
    -- arm instead of rejecting the whole run, so an earlier incomplete arm
    -- cannot hide a later valid pair in the same saved trace.
    if started && !pending.isEmpty && (a matches .enter _ | .interrupt) then
      pending := goals
      started := false
    let (remaining, matched) := consumeOrdered p c b s a mem pending
    if matched then
      started := true
      pending := remaining
    let some next := transition p s a | return false
    mem := recordChoice p mem s a
    s := next
  return pending.isEmpty && started && s == cert.target

/-- Cut a stored run at the first step that completes both the write and the
mapped card site. The returned certificate is replayed independently from the
title and never relies on a later title entry to justify the pair. -/
def completionCut (p : Program) (c : Catalog) (b : PersistentBinding)
    (goals : List BindingGoal) (names : NameMode) (moves : List Action) :
    Option (Nat × List Action × State) := Id.run do
  let some (start,mem) := withHistory p {names} {} [] | return none
  let mut s := start
  let mut mem := mem
  let mut pending := goals
  let mut count := 0
  let mut started := false
  for a in moves do
    if started && !pending.isEmpty && (a matches .enter _ | .interrupt) then
      pending := goals
      started := false
    let (remaining, matched) := consumeOrdered p c b s a mem pending
    if matched then
      started := true
      pending := remaining
    let some next := transition p s a | return none
    mem := recordChoice p mem s a
    s := next
    count := count + 1
    if pending.isEmpty then return some (count, moves.take count, s)
  return none

/-- The certificate ends on the named card. Only the bounded suffix of consecutive
advances can witness the ordered guard, changing write and light increment. -/
def checkPersistent (p : Program) (c : Catalog) (b : PersistentBinding) (cert : Certificate) : Bool := Id.run do
  unless validProfile p cert.names do return false
  if b.write.isSome then return checkOrderedRun p c b b.goals cert
  let .advance :: earlier := cert.actions.reverse ++ cert.history.reverse | return false
  let count := ((earlier.take (b.span-1)).takeWhile (· == .advance)).length
  let some (start,history) := withHistory p {names := cert.names} {} (earlier.drop count).reverse | return false
  return checkPersistentSpan p c b start history count cert.target

end Clannad.Verify
