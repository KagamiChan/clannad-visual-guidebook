import Checks.SchoolRoutes
import Clannad.Verify.Explore
import Clannad.Verify.Worklist

namespace Clannad.Verify
open Generated Solver Lean

set_option compiler.extract_closed false in
/-- The same cafeteria and combo inputs reach both outcomes of the real
Koumura clear test. Extract both entries again from their checked histories. -/
def inventoryProfileTest (sections : Array Guide.Section) (table : Guide.Menus) : IO Unit := do
  let p := program
  let catalog ← IO.ofExcept (catalog p sections table)
  let ch := (sections.find? (·.sectionId == "tomoyo")).get!
  let idx := tags p #[ch] catalog
  let initial ← initialCorpus idx
  let some clear := initial.titles.find? (fun path => path.state.regs.read ⟨.g,15⟩ == 1)
    | throw (IO.userError "no reachable G15 title in the certified segments")
  let lunch ← IO.ofExcept (atLine p 2426 155)
  let graph := buildGraph p ((idx.sites.toList.map fun (pc,_) => Observation.mk pc none none none 0).toArray)
  -- Both partial runs end immediately after the same new-game entry. Their
  -- empty input tapes coincide. Their reachable title prefixes must survive.
  let mut sample : Corpus := {}
  for title in [({} : Path),clear] do
    let some start := title.step p (.enter 0) | throw (IO.userError "new game unavailable")
    sample ← IO.ofExcept (sample.add p idx start)
  let entries := (inputRuns p idx sample.traces).runs.filter (·.tape.isEmpty)
  unless entries.size == 2 do throw (IO.userError "profile extraction lost a reachable title inventory")
  let src := "tomoyo_0800"
  let dests := #["tomoyo_0820","tomoyo_0810"]
  for run in (inputRuns p idx initial.traces).runs do
    if !run.tape.contains lunch then continue
    let tape := run.tape.insert lunch #[.choose 1]
    let mut steps := #[0,0]
    for entry in entries do
      let k := if entry.start.path.state.regs.read ⟨.g,15⟩ == 1 then 1 else 0
      let (stop,_,_) := scanInputs p graph idx {entry with tape} {} false
      let db ← IO.ofExcept (({} : Corpus).add p idx stop.path)
      let .ok (cert,_) := edgeFromTrace p catalog ch db src dests[k]! | break
      steps := steps.set! k (cert.history.length+cert.actions.length)
    if steps.all (· > 0) then
      for k in [:2] do IO.println s!"64-hit G15={k}: {src} → {dests[k]!}, {steps[k]!} checked steps"
      return
  throw (IO.userError "no checked opposite 64-hit outcomes for the same tape")

set_option compiler.extract_closed false in
/-- Both source histories reach exactly the same menu state. Searching that
state from the first history cannot discharge a claim about the other one. -/
private def slicedHistoryTest : IO Unit := do
  let r : Slot := ⟨.f,0⟩
  let menu := Op.menu r #[⟨1,some 1⟩,⟨2,some 2⟩]
  let scene := Scene.mk 1 #[] (.flat #[⟨1,menu⟩,⟨2,.set r (.lit 0)⟩,⟨3,menu⟩,⟨4,.returnmenu⟩])
  let p := Program.mk [scene] #[⟨1,1,.lit 1⟩] ⟨.g,0⟩ #[] #[]
  let some start := ({} : Path).step p (.enter 0) | throw (IO.userError "missing entry")
  let arm := fun i => (start.step p (.choose i)).bind (·.step p .advance)
  let some a := arm 0 | throw (IO.userError "missing first history")
  let some b := arm 1 | throw (IO.userError "missing second history")
  unless a.state == b.state do throw (IO.userError "histories did not converge")
  let goal : Observation := ⟨⟨1,2⟩,some (.choose 0),none,none,0⟩
  let exclusions := #[#[{goal with cursor := ⟨1,0⟩}], #[goal]]
  let visits := fun i j => ({current := [(a.state,j),(start.state,i)]} : Choices)
  unless allowsHistory exclusions (visits 1 1) &&
      !allowsHistory exclusions (visits 0 1) && !allowsHistory exclusions (visits 1 0) do
    throw (IO.userError "a later menu masked an independently excluded earlier option")
  let graph := buildGraph p #[goal]
  let ret := graph.returnDistances
  let slices := prepare graph ret #[goal]
  let accept := fun (path : Path) (_ : Nat) =>
    expand path.moves == [.enter 0,.choose 1,.advance,.choose 0] &&
      checkWitness p ⟨{},expand path.moves,path.state⟩
  for order in [#[a,b],#[b,a]] do
    let starts := predecessorSeeds graph ret slices[0]! goal
      (({} : Std.HashMap Cursor (Array Path)).insert goal.cursor order) #[] id
    unless starts.size == 2 do throw (IO.userError "lost a converged search prefix")
    unless findPrepared p graph ret #[goal] slices starts 100 accept matches .found .. do
      throw (IO.userError "candidate rejection masked another reachable history")
  let relevant := Std.HashSet.ofList [Cursor.mk 1 0]
  unless findPrepared p graph ret #[goal] slices #[start] 100 accept relevant matches .found .. do
    throw (IO.userError "slice merged a relevant choice before its guard")

  let contexts := callGraph p graph
  unless (searchEntry p graph contexts [goal] #[{}] #[] relevant false accept).isSome do
    throw (IO.userError "context search lost the earlier choice at a merged state")
  if (searchEntry p graph contexts [goal] #[{}] #[] relevant true accept).isSome then
    throw (IO.userError "context search crossed an excluded menu")

  let flag : Slot := ⟨.g,1⟩
  let first := Scene.mk 1 #[] (.flat #[⟨1,.set flag (.lit 1)⟩,⟨2,.nar none⟩,
    ⟨3,.set flag (.lit 0)⟩,⟨4,.returnmenu⟩])
  let second := Scene.mk 2 #[] (.flat #[⟨5,.returnmenu⟩])
  let p := Program.mk [first,second] #[⟨1,1,.lit 1⟩,⟨2,2,.read flag⟩] ⟨.g,0⟩ #[] #[]
  let goal : Observation := ⟨⟨2,0⟩,some .advance,none,none,0⟩
  let graph := buildGraph p #[goal]
  let ret := graph.returnDistances
  let accept := fun (path : Path) (cut : Nat) =>
    let moves := expand path.moves
    checkCertificate p [goal] ⟨.steamDefault,moves.take cut,moves.drop cut,path.state⟩
  let .found path _ := findPrepared p graph ret #[goal] (prepare graph ret #[goal]) #[{}] 100 accept
    | throw (IO.userError "second entry unreachable through the legal narration interrupt")
  unless findPrepared p graph ret #[goal] (prepare graph ret #[goal]) #[{}] 1 accept matches .limit .. do
    throw (IO.userError "unfinished title frontier reported exhaustion")
  unless expand path.moves == [.enter 0,.advance,.interrupt,.enter 1,.advance] do
    throw (IO.userError "unexpected second-entry replay")

/-- Both calls of seen1004 return through the same instruction. Replay their
scoped exits in the ordinary chapter graph, then exchange the successors. -/
private def fukoMasterExitsTest (sections : Array Guide.Section) (table : Guide.Menus) : IO Unit := do
  let c ← IO.ofExcept (catalog program sections table)
  let ch := c.chapters["public/apr-24"]!
  let idx := tags program #[ch] c
  let graph := idx.graph program
  let some start := ({} : Path).step program (.enter 0) | throw (IO.userError "missing title entry")
  let common := [(1417,75),(1418,288)]
  let callers := [common ++ [(415,1500),(6421,104),(6423,1073),(6423,1113)],
    common ++ [(7500,626),(421,59),(1002,7),(422,914),(423,756),(424,1422)]]
  let mut db : Corpus := {}
  for choices in callers do
    let tape ← IO.ofExcept (routeTape program (choices.map fun (sc,line) => (sc,line,[.choose 1])))
    let (stop,_,_) := scanInputs program graph idx {start := {path := start},tape} {} false
    db ← IO.ofExcept (db.add program idx stop.path)
  let arms := [("apr24_0740","apr24_0750","apr24_0820"),
    ("apr24_0810","apr24_0820","apr24_0750")]
  for (arm,dst,wrong) in arms do
    let some e := ch.edges.find? (fun edge => edge.fromId == arm && edge.to == dst)
      | throw (IO.userError s!"missing Fuko Master exit {arm} → {dst}")
    discard <| IO.ofExcept (edgeFromTrace program c ch db arm dst)
    let changed := {ch with edges := ch.edges.map fun edge =>
      if edge.id == e.id then {edge with to := wrong} else edge}
    let rows := graphFindings program c changed db {}
    unless rows.any (fun r => r.kind == "edge" && r.id == ch.sectionId ++ "/" ++ e.id &&
        r.status != "PASS") && rows.any (fun r => r.kind == "missingSuccessor" &&
        r.id == arm ++ " → " ++ dst && r.status == "ERROR") do
      throw (IO.userError s!"miswired Fuko Master exit {arm} → {wrong} passed")

def worklistHistoryTest (sections : Array Guide.Section) (table : Guide.Menus) : IO Unit := do
  fukoMasterExitsTest sections table
  slicedHistoryTest
  savedProfileTest
  bridgeRunTest
  inventoryProfileTest sections table

end Clannad.Verify
