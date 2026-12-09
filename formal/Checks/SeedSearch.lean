import Clannad.Verify.SeedSearch
import Clannad.Verify.Graph
import Clannad.Generated.Program

namespace Clannad.Verify
open Generated Solver

def findEdge (p : Program) (c : Catalog) (ch : Guide.Section) (db : Corpus)
    (e : Guide.Edge) : R Certificate := do
  let some sources := c.goals[e.fromId]? | throw s!"missing source anchor {e.fromId}"
  let some dests := c.goals[e.to]? | throw s!"missing target anchor {e.to}"
  unless sources.any (fun a => dests.any (fun b => directCoverage c ch a b)) do
    throw s!"incomplete intermediate card coverage in {ch.sectionId}"
  if let .ok (cert,_) := edgeFromTrace p c ch db e.fromId e.to then return cert
  for a in sources do
    for seed in db.atSite a.cursor do
      if let .ok cert := directEdge p c ch e.fromId e.to seed 2000 then return cert
  directEdge p c ch e.fromId e.to {} 3000

def missingMenuEdges (c : Catalog) (book : Array Guide.Section) : Array (String × String) :=
  let edges := Std.HashSet.ofList <| book.toList.flatMap fun chapter =>
    chapter.edges.toList.map fun e => (e.fromId,e.to)
  c.menuPairs.filter (!edges.contains ·)

set_option compiler.extract_closed false in
def historyTest (sections : Array Guide.Section) (pages : Array Guide.Page) : IO Unit := do
  let p := program
  let c ← IO.ofExcept (catalog p sections pages)
  let opts ← IO.ofExcept (objectives c ["p1_box_8_0","p1_box_12_1"])
  let first := opts.head!
  let start ← IO.ofExcept (gain p {} 20)
  let (cert,_) ← IO.ofExcept (search p first start)
  let crossed := {cert with history := [], actions := cert.history ++ cert.actions}
  unless !checkCertificate p first crossed do throw (IO.userError "same-run checker accepted a restart")
  let (choiceA,_) ← IO.ofExcept (search p [first[0]!])
  let aEnd : Path := ⟨choiceA.target, (choiceA.history ++ choiceA.actions).foldl (fun ms a => push ms a) []⟩
  let again ← IO.ofExcept (returnToTitle p aEnd)
  let alternative := { first[0]! with action := some (.choose 1) }
  let (_,bEnd) ← IO.ofExcept (search p [alternative] again)
  let ab := expand bEnd.moves
  let spanning := Certificate.mk .steamDefault choiceA.history (ab.drop choiceA.history.length) bEnd.state
  unless checkCertificate p [first[0]!,alternative] spanning .acrossRuns &&
      !checkCertificate p [first[0]!,alternative] spanning .sameRun do
    throw (IO.userError "mutually exclusive choices spliced by a title return")
  let chapter ← IO.ofExcept <| (sections.find? (·.sectionId == "public/1")).elim (.error "missing section") pure
  let cards := sectionCards c chapter
  if checkDirect p cards first[0]! first[1]! cert then
    throw (IO.userError "intervening condition accepted as a direct successor")
  for (src,dst) in [("p1_box_6_0","p1_box_7_0"),("p1_box_7_0","p1_box_8_0"),
      ("p1_box_9_0","p1_box_10_1")] do
    discard <| IO.ofExcept (directEdge p c chapter src dst)
  for (src,dst) in [("p1_box_6_0","p1_box_8_0"),("p1_box_8_0","p1_box_10_1")] do
    if (directEdge p c chapter src dst).isOk then throw (IO.userError s!"skipped parent between {src} and {dst}")
  let unbound := {chapter with nodes := chapter.nodes.map fun n =>
    if ["p1_box_9_0","p1_box_10_1"].contains n.id then {n with scriptPoints := none} else n}
  let incomplete ← IO.ofExcept (catalog p (sections.map fun ch =>
    if ch.sectionId == chapter.sectionId then unbound else ch) pages)
  if (directEdge p incomplete unbound "p1_box_8_0" "p1_box_13_0").isOk then
    throw (IO.userError "unbound intermediate cards permitted a fictitious direct edge")
  let removed := sections.map fun ch => {ch with edges := ch.edges.filter fun e =>
    !(e.fromId == "p1_box_7_0" && e.to == "p1_box_8_0")}
  unless missingMenuEdges c sections == #[] &&
      missingMenuEdges c removed == #[("p1_box_7_0","p1_box_8_0")] do
    throw (IO.userError "missing menu successor was not detected")
  let deleted := sections.map fun ch => {ch with edges := ch.edges.filter fun e =>
    !(e.fromId == "p1_box_7_0" && e.to == "p1_box_8_1")}
  let truncated := pages.map fun page => {page with menus := page.menus.map fun m =>
    if m.id == "1:p1_box_7_0:0414:697" then {m with choices := m.choices.filter (·.index != 1)} else m}
  if (catalog p deleted truncated).isOk then
    throw (IO.userError "removing both the game option mapping and its guide edge passed")
  IO.println s!"Rap path: {cert.history.length} setup steps, {cert.actions.length} in one run."

end Clannad.Verify
