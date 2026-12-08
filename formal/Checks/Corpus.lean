import Clannad.Verify.Discovery

namespace Clannad.Checks
open Verify Lean

def checkPackedForks : IO Unit := do
  let scene := Scene.mk 1 #[] (.branch 5 (.narration 5 0 0) (.flat #[⟨6,.returnmenu⟩]))
  let p := Program.mk [scene] #[⟨1,1,.lit 1⟩] ⟨.g,0⟩ #[] #[]
  let some root := ({} : Solver.Path).step p (.enter 0) | throw (IO.userError "missing entry")
  for fuel in [:8] do
    let slow := (List.range fuel).foldl (fun path _ => (path.step p .advance).getD path) root
    let fast := Solver.continueFork p root fuel
    unless fast.state == slow.state && fast.moves == slow.moves do
      throw (IO.userError "packed fork crossed its fuel boundary")
  let #[arm] ← IO.ofExcept (walkArms p root (.cursors [⟨1,4⟩]) (some ⟨1,2⟩))
    | throw (IO.userError "expected one ending arm")
  unless arm.path.state.cursor == some ⟨1,4⟩ && arm.suffix == some [⟨1,3⟩,⟨1,2⟩] do
    throw (IO.userError "packed arm crossed a stop or lost its interior ending marker")
  let db ← Corpus.indexTapes p {} #[⟨.steamDefault,#[(.enter 0,1),(.advance,5)]⟩]
  for throughStop in [false,true] do
    let #[saved] ← IO.ofExcept (savedArms p db root (.cursors [⟨1,4⟩]) (some ⟨1,2⟩) true throughStop)
      | throw (IO.userError "missing saved packed arm")
    let expected := if throughStop then some (⟨1,4⟩ :: arm.suffix.get!) else arm.suffix
    unless saved.suffix == expected && saved.path.state.cursor == some ⟨1,if throughStop then 5 else 4⟩ do
      throw (IO.userError "saved packed replay lost its stopping action or marker")

def checkCorpusMinimization : IO Unit := do
  let menu := Op.menu ⟨.f,0⟩ #[⟨1,none⟩,⟨2,none⟩]
  let scene := Scene.mk 1 #[] (.flat #[⟨1,menu⟩,⟨2,.returnmenu⟩])
  let write := Scene.mk 2 #[] (.flat #[⟨1,.set ⟨.g,9⟩ (.lit 1)⟩])
  let other := Scene.mk 3 #[] (.flat #[⟨1,menu⟩])
  let p := Program.mk [scene,write,other] #[⟨1,1,.lit 1⟩,⟨2,2,.lit 1⟩,⟨3,3,.lit 1⟩] ⟨.g,0⟩ #[] #[]
  let some root := ({} : Solver.Path).step p (.enter 0) | throw (IO.userError "missing menu")
  let short := fun i => Trace.mk .steamDefault #[(.enter 0,1),(.choose i,1)]
  let arm := fun i => {(short i) with moves := (short i).moves.push (.advance,1)}
  let writeOnly : Trace := ⟨.steamDefault,#[(.enter 1,1),(.advance,1)]⟩
  let branchOnly : Trace := ⟨.steamDefault,#[(.enter 2,1),(.choose 1,1)]⟩
  let joint := fun db => (savedArms p db root .title none).isOk
  let check := fun (db : Corpus) => pure (Report.mk #[
    ⟨"hiddenMenu","two completed arms",if joint db then "PASS" else "EVIDENCE_GAP","",none⟩])
  let index := fun (ts : Array Trace) => IO.ofExcept
    (ts.foldlM (fun db t => db.indexTrace p {} t) ({} : Corpus))
  for i in [0,1] do
    if joint (← index #[arm i,short (1-i)]) then throw (IO.userError "accepted an incomplete arm")
  let tapes := #[short 0,short 1,arm 0,arm 1,writeOnly,branchOnly]
  let repeated := Array.mkArray 17 (arm 0) ++ tapes
  let sequential ← index repeated
  let parallel ← Corpus.indexTapes p {} repeated
  let visits := fun (db : Corpus) => db.visits.map fun v =>
    (v[Cursor.mk 1 0]?.getD #[]).map fun h => (h.trace,h.start,h.stop)
  let points := fun (db : Corpus) => db.newPoints.map fun (pos,pt) => (pos,pt.path.moves,pt.origins)
  unless parallel.traces == sequential.traces && visits parallel == visits sequential &&
      points parallel == points sequential && parallel.titles.map (·.moves) == sequential.titles.map (·.moves) &&
      parallel.writes[Cursor.mk 2 0]!.trace == sequential.writes[Cursor.mk 2 0]!.trace do
    throw (IO.userError "parallel indexing changed trace order or first witnesses across batches")
  let all ← index (tapes.push (arm 0))
  let (localDb,_) ← all.minimize p {} check false
  unless localDb.traces == tapes do throw (IO.userError "scoped update lost distinct out-of-scope evidence")
  let (kept,report) ← all.minimize p {} check true
  let (again,_) ← kept.minimize p {} check true
  unless kept.traces == #[arm 0,arm 1,writeOnly,branchOnly] && report.count "PASS" == 1 &&
      again.traces == kept.traces do throw (IO.userError "joint arms, unique features or fixed point lost")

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
    let redundant ← IO.ofExcept (db.indexTrace p idx ⟨.steamDefault,#[(.enter 0,1)]⟩)
    let (kept,audit) ← redundant.minimize p idx (fun candidate =>
      pure ⟨missingObserved p c #[removed] candidate⟩) true
    unless kept.traces == #[tape] && audit.results.any isMissing do
      throw (IO.userError "compaction lost the undeclared saved prologue successor")

end Clannad.Checks
