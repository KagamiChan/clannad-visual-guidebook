import Clannad.Verify.History
import Clannad.Verify.Graph

namespace Clannad.Verify
open Solver

/-- Independent fresh-title replays through the actual April/May script. The
five cases share their route choices except for the stated interventions. -/
def tomoyoCatTest (p : Program) (c : Catalog) : IO Unit := do
  let hall ← IO.ofExcept (atLine p 418 636)
  let street ← IO.ofExcept (atLine p 420 115)
  let leave ← IO.ofExcept (atLine p 7100 56)
  let work ← IO.ofExcept (atLine p 7100 270)
  let writer ← IO.ofExcept (atLine p 7500 786)
  let gate ← IO.ofExcept (atLine p 2511 1445)
  let some chapter := c.chapters["tomoyo"]? | throw (IO.userError "missing Tomoyo guide")
  let some condition := c.nodes["tomoyo_0840"]? | throw (IO.userError "missing May cat condition")
  unless c.menuPairs.contains ("apr18_0860","apr18_0870") &&
      !c.historyChoices.contains "tomoyo_0850" && !c.historyChoices.contains "tomoyo_0860" do
    throw (IO.userError "the April 18 offer must remain on April 18, not the May cat results")
  let some ref := condition.conditionRef | throw (IO.userError "missing April 20 cat reference")
  let #[event] := eventWriters p c ref | throw (IO.userError "missing unique cat writer")
  let slot : Slot := ⟨.f,634⟩
  unless event.site.cursor == writer && event.slot == slot do
    throw (IO.userError "May cat condition no longer refers to the actual cat event")
  let defaultArms : List (Cursor × Nat) :=
    [(⟨415,587⟩,1),(⟨2415,15⟩,1),(⟨415,696⟩,1),(⟨416,481⟩,1),
     (⟨420,119⟩,1),(⟨555,146⟩,1),(⟨2422,113⟩,1),(⟨2423,625⟩,1),
     (⟨2505,19⟩,1),(⟨2506,483⟩,1)]
  let cases : List (String × List (Cursor × Nat) × Option Nat × Bool) :=
    [("leave argument",[],some 0,true),
     ("stay and decline",[(leave,1),(work,1)],some 0,true),
     ("stay and help",[(leave,1),(work,0)],some 0,false),
     ("watch Misae leave",[(hall,1)],some 1,false),
     ("skip April 18 encounter",[(⟨417,782⟩,1)],none,false)]
  let index := tags p #[chapter] c
  let mut paths : Array Path := #[]
  for (name,overrides,hallArm,found) in cases do
    let fail := fun why => IO.userError s!"May cat replay ({name}): {why}"
    let some start := ({} : Path).step p (.enter 0) | throw (fail "title entry rejected")
    let mut path := start
    let mut actual : List (Cursor × Nat) := []
    let mut wrote := false
    for _ in [:16000] do
      let some pos := path.state.cursor | throw (fail "returned to title before the guard")
      if pos == gate then break
      let some ins := p.fetch pos | throw (fail "missing instruction")
      let arm := ((overrides ++ defaultArms).lookup pos).getD 0
      let a := match ins.op with
        | .menu .. => .choose arm
        | .dialog _ => .answer false
        | _ => .advance
      if a matches .choose _ then actual := (pos,arm)::actual
      if pos == writer then wrote := true
      let some next := path.step p a | throw (fail "illegal action")
      path := next
    unless path.state.cursor == some gate && actual.lookup hall == hallArm &&
        actual.lookup street == some 0 && actual.lookup leave == some ((overrides.lookup leave).getD 0) &&
        actual.lookup work == overrides.lookup work && wrote == found &&
        path.state.regs.read slot == (if found then 1 else 0) do
      throw (fail "the specified choices did not produce the expected outcome")
    let matchesArm := fun id =>
      (c.goals[id]?.getD #[]).any (fun o => o.matches path.state .advance)
    unless matchesArm "tomoyo_0850" == found && matchesArm "tomoyo_0860" == !found do
      throw (fail "the player's Yes/No cards disagree with the script guard")
    paths := paths.push path
    let arm := if found then "tomoyo_0850" else "tomoyo_0860"
    let targets := if found then #["tomoyo_0870"] else #["tomoyo_0940","tomoyo_0950"]
    let some next := path.step p .advance | throw (fail "guard transition rejected")
    path := next
    let mut reached := false
    for _ in [:3000] do
      let some pos := path.state.cursor | break
      let some ins := p.fetch pos | throw (fail "missing successor instruction")
      let a := match ins.op with
        | .menu .. => .choose 0
        | .dialog _ => .answer false
        | _ => .advance
      let observed := targets.any fun id => (c.goals[id]?.getD #[]).any (fun o => o.matches path.state a)
      let some next := path.step p a | throw (fail "illegal successor action")
      path := next
      if observed then
        reached := true
        break
    unless reached do throw (fail "no following guide card")
    let db ← IO.ofExcept (({} : Corpus).add p index path)
    unless (edgeFromTrace p c chapter db "tomoyo_0840" arm).isOk &&
        targets.any (fun id => (edgeFromTrace p c chapter db arm id).isOk) do
      throw (fail "the declared branch and its immediate successor did not replay")

  let check := fun (ps : Array Path) =>
    conditionEvidence p c chapter condition ref {} (fun pos => if pos == gate then ps else #[])
  unless (check paths).isOk && !(check (paths.extract 0 2)).isOk &&
      !(check (paths.extract 2 paths.size)).isOk do
    throw (IO.userError "the May cat dependency requires both outcomes of the actual writer")
  IO.println "Checked the April 20 cat encounter and both May branches on five fresh plays."

end Clannad.Verify
