import Clannad.Report

namespace Clannad.Verify
open Generated Solver

set_option compiler.extract_closed false in
/-- Compare production discovery with chapters independently checked against the
original script. Only the catalog and the distributed reachability seeds enter discovery. -/
def worklistCoverageTest (sections : Array Guide.Section) (pages : Array Guide.Page) : IO Unit := do
  let p := program
  let c ← IO.ofExcept (catalog p sections pages)
  let idx := watchLight p (tags p sections c)
  let db ← inputCorpus p idx (idx.graph p) (← seedCorpus p idx)
  let claims ← IO.ofExcept (persistentClaims p sections c)
  for key in ["7100:4934/G0","7200:2371/G0"] do
    let some claim := claims.find? (·.key == key) | throw (IO.userError s!"missing award {key}")
    let evidence ← IO.ofExcept (persistentEvidence p c db claim)
    IO.println s!"{key}: {evidence.steps} checked steps"
  let sequence ← ["7000:2090/G0","7100:4934/G0","6802:4030/G0","6802:5624/G0",
    "6802:5757/G0","7200:2371/G0"].mapM fun key => do
      let some claim := claims.find? (·.key == key) | throw (IO.userError s!"missing source write {key}")
      return claim.change
  let last := sequence.getLast!
  let chain := (db.atSite last.cursor).findSome? fun point => do
    guard (point.state.regs.read ⟨.g,0⟩ == 12)
    let endPath ← point.step p .advance
    let moves := expand endPath.moves
    guard (checkCertificate p sequence ⟨endPath.state.names,[],moves,endPath.state⟩ .acrossRuns)
    return moves.length
  let some count := chain | throw (IO.userError "missing continuous changing-award history through Akio")
  IO.println s!"All six orb increments on one legal history: {count} checked steps"
  let strategy ← IO.ofExcept (atLine p 6428 4542)
  for empty in [true,false] do
    let arms := (db.atSite strategy).findSome? fun path => do
      let regs := path.state.regs
      guard (regs.read ⟨.g,2⟩ == 1 && regs.read ⟨.g,32⟩ == 0 && (regs.read ⟨.g,0⟩ == 0) == empty)
      (lightArmsAt p path).toOption
    let some arms := arms | throw (IO.userError s!"missing strategy inventory, empty={empty}")
    for (i,arm) in arms.toList.enum do
      let row := outcomeFinding p c sections arm 6429 (!empty && i == 1) (i == 1)
      unless row.status == "PASS" do throw (IO.userError row.message)
      IO.println s!"{row.id} empty={empty}: {row.steps.get!} checked steps"
  for m in gameMenus p do
    for i in [:m.choices.size] do
      unless db.seenChoices.contains (m.cursor,i) do
        throw (IO.userError s!"missing physical option {scriptKey m.cursor.scene m.line}/{i}")
  IO.println s!"All {(gameMenus p).size} physical menus checked on every arm."
  for id in ["public/18","public/21","fuuko/46"] do
    let some ch := sections.find? (·.sectionId == id) | throw (IO.userError s!"missing section {id}")
    for e in ch.edges do
      let evidence := ((edgeFromTrace p c ch db e.fromId e.to).map Prod.fst).bind (validateEnding p c e)
      if let .error why := evidence then throw (IO.userError s!"{id}/{e.id}: {why}")
    IO.println s!"{id}: {ch.edges.size}/{ch.edges.size} checked edges"
  for page in pages do
    for menu in page.menus do
      for variant in menu.variants.getD #[] do
        let scene ← IO.ofExcept (sceneId menu.scene)
        let #[site] := (gameMenus p).filter (fun s => s.cursor.scene == scene && exactOptions s.choices variant.choices)
          | throw (IO.userError s!"ambiguous menu for {variant.id}")
        let some arms := (db.atSite site.cursor).findSome? (fun path => (partnerArmsAt p site variant path).toOption)
          | throw (IO.userError s!"no checked final shots for {variant.id}")
        IO.println s!"{variant.id}: {arms.size} checked final shots"

end Clannad.Verify
