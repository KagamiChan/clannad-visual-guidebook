import Clannad.Verify

namespace Clannad.Verify

/-- A persistent effect may have a card on the changing instruction, or a
declared first-clear light card under the very guard disabled by the write. -/
structure PersistentBinding where
  card : String
  site : Observation
  goals : List Observation
  span : Nat
  deriving Inhabited

structure PersistentClaim where
  key : String
  change : Observation
  bindings : Array PersistentBinding
  deriving Inhabited

/-- Source-side inventory. G0 is the orb count. The low persistent story
flags record route and event progress; G117 and G118 are the two mapped event
achievements. Save-copy and system-register writes have separate semantics. -/
def storyWrites (p : Program) : Array (String × Observation) := Id.run do
  let mut out := #[]
  for scene in p.scenes do
    let code := scene.code
    for pc in [:code.size] do
      let ins := code[pc]!
      let .set slot value := ins.op | continue
      unless slot.bank == .g && (slot.index < 50 || [117,118].contains slot.index) do continue
      let changed := Expr.bin .ne (.read slot) value
      let goal : Observation := ⟨⟨scene.id,pc⟩,some .advance,none,some (changed,true),0⟩
      out := out.push (s!"{scriptKey scene.id ins.line}/G{slot.index}",goal)
  return out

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
        (p.fetch site.cursor).map Instr.op == some (.set light (.bin .add (.read light) (.lit 1))) do continue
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
    bindings := bindings.push ⟨a.cardId,site,[start,change,site],endPC-gate.pc+1⟩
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
        bound := bound.insert site.cursor ((bound[site.cursor]?.getD #[]).push ⟨n.id,site,[goal],1⟩)
    for award in ch.clearAwards.getD #[] do
      let (w,bs) ← clearAwardBindings p c ch award
      unless changes.contains w do throw s!"{award.cardId}: write outside the persistent outcome inventory"
      bound := bound.insert w ((bound[w]?.getD #[]) ++ bs)
  return writes.map fun (key,o) => ⟨key,o,bound[o.cursor]?.getD #[]⟩

/-- The bounded suffix check shared by certificates and forward scans: apply
`count` consecutive advances to the given state and choices, observe the
binding goals, then require its site and the declared write. -/
def checkPersistentSpan (p : Program) (c : Catalog) (b : PersistentBinding)
    (start : State) (mem : Choices) (count : Nat) (target : State) : Bool := Id.run do
  let mut s := start
  let mut mem := mem
  let mut goals := b.goals
  for _ in [:count] do
    let some next := transition p s .advance | return false
    goals := observe s .advance goals
    mem := recordChoice p mem s .advance
    s := next
  unless (sitesFor c b.card).any (fun site => site.site == b.site && site.matches s .advance mem) do return false
  if b.span > 0 then goals := observe s .advance goals
  return goals.isEmpty && transition p s .advance == some target

/-- The certificate ends on the named card. Only the bounded suffix of consecutive
advances can witness the ordered guard, changing write and light increment. -/
def checkPersistent (p : Program) (c : Catalog) (b : PersistentBinding) (cert : Certificate) : Bool := Id.run do
  unless validProfile p cert.names do return false
  let .advance :: earlier := cert.actions.reverse ++ cert.history.reverse | return false
  let count := ((earlier.take (b.span-1)).takeWhile (· == .advance)).length
  let some (start,history) := withHistory p {names := cert.names} {} (earlier.drop count).reverse | return false
  return checkPersistentSpan p c b start history count cert.target

end Clannad.Verify
