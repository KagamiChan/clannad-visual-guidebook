import Clannad.Verify.Discovery

namespace Clannad.Checks
open Verify Lean

def checkTitleFrontier : IO Unit := do
  let flag : Slot := ⟨.g,1⟩
  let menu := Op.menu ⟨.f,0⟩ #[⟨1,none⟩]
  let code := (Array.range 193).map fun i => Instr.mk i menu
  let first := Scene.mk 1 #[] (.flat (code ++ #[⟨194,.set flag (.lit 1)⟩,⟨195,.nar none⟩,
    ⟨196,.set flag (.lit 0)⟩,⟨197,.returnmenu⟩]))
  let second := Scene.mk 2 #[] (.flat #[⟨1,.returnmenu⟩])
  let p := Program.mk [first,second] #[⟨1,1,.lit 1⟩,⟨2,2,.read flag⟩] ⟨.g,0⟩ #[] #[]
  let db ← IO.ofExcept (({} : Corpus).indexTrace p {} ⟨.steamDefault,#[(.enter 0,1),(.choose 0,193)]⟩)
  let goal : Observation := ⟨⟨2,0⟩,some .advance,none,none,0⟩
  let key := ("fixture","title after the first batch")
  let task : Verify.Task := ⟨key,[[goal]],fun _ => false,(fun cert => checkCertificate p [goal] cert),false,{},none⟩
  let found ← discover p (Solver.buildGraph p #[goal]) #[task] {} db
  unless db.newPoints.size == 193 && found.proved.contains key do
    throw (IO.userError "pending title successors were lost at the worklist batch boundary")

def checkSavedSuccessor (p : Program) (book : Array Guide.Section) (pages : Array Guide.Page) : IO Unit :=
  IO.FS.withTempDir fun dir => do
    let file := dir / "corpus.json"
    let tape : Trace := ⟨.steamDefault, #[(.enter 0,1),(.advance,308),(.choose 0,1)]⟩
    let invalid := {tape with names := .custom p.nameProfiles.size}
    if (({} : Corpus).indexTrace p {} invalid).isOk then
      throw (IO.userError "an out-of-range name profile supplied physical menu coverage")
    IO.FS.writeFile file (toJson #[tape]).compress
    let c ← IO.ofExcept (catalog p book pages)
    let ch := c.chapters["public/1"]!
    let src := "p1_box_7_0"
    let dst := "p1_box_8_0"
    let idx := tags p book c
    let derived := c.nodes["p13_box_12_1"]!.conditionRef.get!
    let opts := (conditionMenuRefs p c derived).flatMap fun r => (liveOptions p c r).toOption.getD #[]
    let pos : Cursor := ⟨2421,12⟩
    unless opts.any (·.1 == pos) && idx.historySites.contains pos do
      throw (IO.userError "lost the menu used by the Yoshino condition")
    let state : State := {cursor := some pos}
    let visit := idx.record p {} state (.choose 1)
    let other : State := {cursor := some ⟨0,0⟩}
    let omitted := idx.record p visit other (.choose 0)
    let save := idx.record p omitted {cursor := some (← IO.ofExcept (atLine p 6514 738))} .advance
    let enter := idx.record p save {} (.enter 1)
    let load := idx.record p enter {cursor := some (← IO.ofExcept (atLine p 6800 21))} .advance
    unless omitted.current == [(state,1)] && enter.current.isEmpty && load.loaded == some [(state,1)] do
      throw (IO.userError "irrelevant choice, title entry or school transfer changed retained menu history")
    let db ← Corpus.read p idx file
    let cert ← IO.ofExcept (edgeFromTrace p c ch db src dst)
    unless cert.history.length + cert.actions.length == 310 do
      throw (IO.userError "wrong length for the saved prologue choice")
    let removed := {ch with edges := ch.edges.filter fun e => !(e.fromId == src && e.to == dst)}
    let isMissing := fun (f : Finding) =>
      f.kind == "missingSuccessor" && f.id == src ++ " → " ++ dst && f.status == "ERROR" && f.steps == some 310
    unless !(missingObserved p c #[ch] db).any isMissing && (missingObserved p c #[removed] db).any isMissing do
      throw (IO.userError "deleting the declared prologue choice did not expose the saved counterexample")

end Clannad.Checks
