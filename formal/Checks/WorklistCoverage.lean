import Clannad.Report

namespace Clannad.Verify
open Generated Solver

set_option compiler.extract_closed false in
/-- Compare production discovery with chapters independently checked against the
original script. Only the catalog and the distributed reachability seeds enter discovery. -/
def worklistCoverageTest : IO Unit := do
  let p := program
  let c ← IO.ofExcept (catalog p)
  let idx := watchLight p (tags sections c)
  let db ← expandInputs p idx (← seedCorpus p idx)
  for id in ["public/18","public/21","fuuko/46"] do
    let some ch := sections.find? (·.sectionId == id) | throw (IO.userError s!"missing section {id}")
    for e in ch.edges do
      let evidence := (edgeFromTrace p c ch db e.fromId e.to).bind (validateEnding p c e)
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
