import Clannad
import Clannad.Verify
import Checks.ControlFlow
import Checks.Corpus
import Checks.Compiler
import Checks.Diagnostics
import Checks.Persistent
import Checks.StructuralClosure
import Checks.GraphEvidence
import Checks.Display
import Checks.Segment
import Lean.Data.Json.Elab

open Clannad Clannad.Generated
abbrev Test := Except String

private def expect (ok : Bool) (msg : String) : Test Unit := unless ok do throw msg

private def atSource (id line : Nat) : Test State := do
  let some sc := program.findScene? id | throw s!"missing scene {id}"
  let some pc := sc.code.findIdx? (·.line == line) | throw s!"missing seen{id}:{line}"
  return { cursor := some ⟨id,pc⟩ }

private def step (s : State) (a := Action.advance) : Test State :=
  (transition program s a).elim (.error s!"rejected {repr a} at {repr s.cursor}") pure

private def runToTitle (start : State) (answer := true) : Test (State × List (Cursor × Instr)) := do
  let mut s := start
  let mut actions := #[]
  while s.cursor.isSome do
    unless actions.size < 4096 do throw "unexpected cycle"
    let some ins := s.cursor.bind (program.fetch ·) | throw "fell off scene"
    let a := if ins.op matches .dialog _ then Action.answer answer else .advance
    s ← step s a
    actions := actions.push a
  let w := Witness.mk start actions.toList s
  expect (checkWitness program w) "witness replay"
  let some path := replayTrace program start actions.toList | throw "trace failed"
  return (s,path)

private def g (n : Nat) := Slot.mk .g n
private def f (n : Nat) := Slot.mk .f n

private def opMentionsSkillRegister (op : Op) : Bool :=
  op.destination == some ⟨.a,100⟩ ||
  match op with
  | .set _ e | .test e _ => (Solver.readSlots e).contains ⟨.a,100⟩
  | _ => false

private def titleTests : Test Unit := do
  let required := [1,2,3,4,5,6,9,12,13,15,30,31]
  let cleared : Store := required.map (fun i => (g i,1))
  let t := title program { regs := cleared ++ [(g 45,1),(f 29,7)] }
  expect (t.regs.read (g 1007) == 3 && t.regs.read (f 29) == 0) "title redraw and reset"
  for i in required do
    let partialTitle := title program { regs := cleared.write (g i) 0 }
    expect (partialTitle.regs.read (g 1007) == 1 &&
      (transition program partialTitle (.enter 1)).isNone) s!"After Story missing G{i}"
  expect ((← step {} (.enter 0)).cursor == some ⟨414,0⟩) "new game"
  let afterStory ← step t (.enter 1)
  expect (afterStory.cursor == some ⟨6800,0⟩) "After Story"
  expect ((title program {regs := [(g 1007,3)]}).regs.read (g 1007) == 3) "title monotonicity"
  -- Exercise both popup responses through the actual post-credits tail and title entry.
  let atClear ← atSource 6514 713
  let seed := (cleared.write (g 1007) 2).write (f 29) 7
  for yes in [false,true] do
    let (saved,_) ← runToTitle {atClear with regs := seed} yes
    expect (saved.regs.read (g 51) == (if yes then 7 else 0)) "playdata copy on confirmation"
    let entry ← step saved (.enter 1)
    let some restored := replay program entry (List.replicate 14 .advance) | throw "restore replay"
    expect (restored.regs.read (f 29) == (if yes then 7 else 0)) "After Story restore"
  let popup ← atSource 6514 721
  for b in [false,true] do
    let decided ← step popup (.answer b)
    expect (decided.regs.read (f 1140) == truth b) "dialog destination"
    expect ((← step decided).regs.read (f 1090) == truth b) "dialog result"
  let mut atomic := { (← atSource 415 367) with regs := [(g 20,7)] }
  for _ in [:3] do
    expect ((transition program atomic .interrupt).isNone) "interrupt inside atomic wraparound"
    atomic ← step atomic
  expect (atomic.regs.read (g 20) == 1) "rap counter wraparound"

private def sceneIndexTests : Test Unit := do
  let scene := fun id line => Scene.mk id #[] (.flat #[⟨line, .ret⟩])
  let p : Program := ⟨[scene 9001 11, scene 7 12, scene 9001 13], #[], f 0, #[], #[]⟩
  expect ((p.fetch ⟨9001,0⟩).map Instr.line == some 11 &&
    (p.fetch ⟨7,0⟩).map Instr.line == some 12) "first scene at each ID"
  expect ((p.fetch ⟨8,0⟩).isNone && (p.fetch ⟨9001,1⟩).isNone) "missing scene or instruction"
  let changed := {p with sceneTable := [scene 7 14]}
  expect ((changed.fetch ⟨9001,0⟩).isNone && (changed.fetch ⟨7,0⟩).map Instr.line == some 14)
    "scene replacement rebuilds the index"

private def narrationReplayTests : Test Unit := do
  let code := Code.branch 3 (.narration 3 0 0) (.branch 1
    (.flat #[⟨10,.set (g 8) (.lit 7)⟩]) (.narration 3 0 0))
  let p : Program := ⟨[Scene.mk 42 #[] code],#[⟨1,42,.lit 1⟩],g 0,#[],#[]⟩
  let start : State := {cursor := some ⟨42,1⟩}
  let stop : State := {cursor := some ⟨42,5⟩, regs := [(g 8,7)]}
  let advances := List.replicate 4 Action.advance
  expect (replay p start advances == some stop) "advance count across a narration leaf and write"
  expect ((replay p stop (List.replicate 3 .advance)).isNone) "advance past the final leaf"
  let cert : Certificate := ⟨.steamDefault,[.enter 0,.advance],advances ++ [.interrupt],title p stop⟩
  let atPC := fun pc => Observation.mk ⟨42,pc⟩ none none none 0
  expect (checkCertificate p [atPC 2,atPC 4] cert) "ordered observations inside narration leaves"
  expect (!checkCertificate p [atPC 5] cert) "interrupt counted as an observation"
  expect ((replay p {start with syscomEnabled := false} [.advance,.interrupt]).isNone)
    "interrupt in a disabled narration leaf"
  -- Returning to the title crosses one whole narration leaf without the menu,
  -- but keeps the first legal interrupt and the original step bound.
  let retry := Code.branch 5 (.narration 5 0 0) (.flat #[⟨6,.returnmenu⟩])
  let q : Program := ⟨[Scene.mk 43 #[] retry],#[⟨1,43,.lit 1⟩],g 0,#[],#[]⟩
  let atNarration : Solver.Path := {state := {cursor := some ⟨43,0⟩, syscomEnabled := false}}
  let skipped ← Verify.returnToTitle q atNarration
  expect (skipped.state.cursor.isNone && skipped.moves == [(.advance,6)])
    "disabled title return skipped one narration leaf"
  let interrupted ← Verify.returnToTitle q {atNarration with state := {atNarration.state with syscomEnabled := true}}
  expect (interrupted.state.cursor.isNone && interrupted.moves == [(.interrupt,1)])
    "enabled title return kept the first legal interrupt"
  let long := Code.branch 100001 (.narration 100001 0 0) (.flat #[⟨1,.returnmenu⟩])
  let r : Program := ⟨[Scene.mk 44 #[] long],#[⟨1,44,.lit 1⟩],g 0,#[],#[]⟩
  match Verify.returnToTitle r {state := {cursor := some ⟨44,0⟩, syscomEnabled := false}} with
  | .error _ => pure ()
  | .ok _ => throw "disabled title return crossed the step bound"

private def controlTests : Test Unit := do
  for (off,nar) in [(592,596),(612,616)] do
    let reading ← step (← atSource 9071 off)
    expect (reading.cursor == (← atSource 9071 nar).cursor && !reading.syscomEnabled &&
      (transition program reading .interrupt).isNone) "disabled narration window"
  let nar ← atSource 414 42
  expect ((← step nar .interrupt).cursor.isNone) "enabled narration interrupt"
  let menu ← atSource 414 697
  expect ((← step menu (.choose 1)).regs.read (f 1089) == 1 &&
    (transition program menu (.choose 2)).isNone && (← step menu .interrupt).cursor.isNone) "menu choices"
  expect ((transition program {menu with syscomEnabled := false} .interrupt).isNone) "disabled menu"
  let caller ← atSource 9071 599
  let called ← step caller
  expect (called.cursor == (← atSource 9071 532).cursor && called.stack.length == 1) "macro call #Z17"
  let mut s := called
  while !s.stack.isEmpty do s ← step s
  expect (s.cursor == (← atSource 9071 602).cursor) "return pc"
  let jump ← step (← atSource 414 810)
  expect (jump.cursor == some ⟨415,0⟩ && jump.stack.isEmpty) "scene jump"
  -- The Fuko skill-master macro stores a `$mes_sel` message, then calls
  -- seen9070 #Z01. Its A[100] search is presentation-only in the exported
  -- model, so the call must be automatic: no answer action is accepted, the
  -- system-menu writes still run, and RETURN reaches the caller.
  expect (program.scenes.all fun sc => sc.code.all fun ins => !opMentionsSkillRegister ins.op)
    "presentation-only Fuko skill register reached the story model"
  for (id,line) in [(1002,84),(1009,574),(1430,1810)] do
    let caller ← atSource id line
    let some entry := caller.cursor.bind (program.fetch ·) | throw s!"missing skill call at seen{id}:{line}"
    expect (entry.op matches .call 9070 _) s!"expected skill call at seen{id}:{line}"
    expect ((transition program caller (.answer true)).isNone) "skill call accepted a player answer"
    let mut called ← step caller
    expect (called.cursor == some ⟨9070,1⟩ && called.stack.length == 1) "skill call did not enter #Z01"
    called ← step called
    expect (!called.syscomEnabled) "skill entry did not disable the system menu"
    called ← step called
    expect (called.syscomEnabled) "skill return did not restore the system menu"
    called ← step called
    expect (called.cursor == caller.cursor.map (fun c => ⟨c.scene,c.pc+1⟩) &&
      called.stack.isEmpty) "skill return did not reach the caller"
  let skillEntry : State := {cursor := some ⟨9070,1⟩}
  expect ((transition program skillEntry (.answer true)).isNone &&
    (transition program skillEntry (.answer false)).isNone) "skill #Z01 still prompts"
  expect ((transition program skillEntry .advance).isSome) "skill #Z01 is not automatic"
  expect (!checkWitness program ⟨menu,[.choose 2],menu⟩) "rejected witness"

private def nameTests : Test Unit := do
  let inputs ← [1717,1724,1725,1735,1736,1767,1768,1769,1770,1771,1772].mapM (atSource 6417)
  let ids ← inputs.mapM fun s => do
    let some i := s.cursor.bind (program.fetch ·) | throw "missing name check"
    let .nameCheck r id defVal := i.op | throw s!"name instruction at {i.line}"
    expect ((← step s).regs.read r == truth defVal) "default name result"
    return id
  let mut longer := false
  let mut multiple := false
  for h : i in [:program.nameProfiles.size] do
    let mask := program.nameProfiles[i]
    let yes := fun n => mask.testBit ids[n]!
    expect (!yes 1 || (yes 3 && yes 9 && !yes 0 && !yes 2)) "full surname and given name"
    expect (!yes 2 || (yes 4 && yes 7 && !yes 0 && !yes 1)) "second full name"
    expect (!(yes 3 && yes 4) && (!yes 3 || yes 9) && (!yes 4 || yes 7)) "surname equal/contains"
    expect (!yes 0 || !(yes 7 || yes 8 || yes 9 || yes 10)) "character-set disjointness"
    longer := longer || (yes 9 && !yes 3 && !yes 1 && !yes 0)
    multiple := multiple || (yes 5 && yes 7 && yes 9 && !yes 3 && !yes 4)
    let s := { inputs[3]! with names := .custom i }
    expect ((← step s).regs.read (f 1091) == truth (yes 3)) "custom profile execution"
  expect (longer && multiple) "missing realizable custom surname"
  let yo ← atSource 2417 527
  expect ((← step yo).regs.read (f 1090) == 1) "default given name"

private def endingTests : Test Unit := do
  let start ← atSource 444 10
  let mut paths := #[]
  for (d,y1,y2,k) in [(0,0,0,0),(1,0,0,0),(0,1,0,0),(0,0,1,0),(0,0,0,1)] do
    let (_,path) ← runToTitle { start with regs := [(f 314,d),(f 512,y1),(f 513,y2),(f 307,k)] }
    let lines := path.map (·.2.line)
    expect (lines.contains 129 && lines.contains (if d == 0 then 14 else 20) &&
      lines.contains (if y1 != 0 || y2 != 0 then 70 else if k != 0 then 78 else 90)) "0444 branch"
    paths := paths.push lines
  expect (paths.toList.eraseDups.length == paths.size) "distinct ending traces"
  let credits ← atSource 9999 8
  for (flag,line) in [(0,77),(417,73),(820,69),(638,55)] do
    let (_,trace) ← runToTitle {credits with regs := [(f flag,1)]}
    expect (trace.any (fun (_,i) => i.line == line && (i.op matches .event (.creditArt _)))) "credits artwork"
  let (_,movie) ← runToTitle (← atSource 9081 58)
  expect (movie.any (fun (_,i) => i.line == 106 && i.op == .event .movie)) "movie"
  let ep ← atSource 6803 440
  expect ((ep.cursor.bind (program.fetch ·)).map (·.op) == some (.event .epilogue)) "epilogue"

open Lean.Json in
private def guideReloadTest : IO Unit := IO.FS.withTempDir fun dir => do
  let sectionDir := dir / "sections" / "route"
  IO.FS.createDirAll sectionDir
  for id in ["first", "edited"] do
    let chapter := json% {schemaVersion: 2, sectionId: $(id), route: "route", subgraphs: [], nodes: [], edges: []}
    let table := json% {schemaVersion: 2, nodes: {}, bindings: [], menus: {
      "0001:1": {scene: "seen0001.ss", menuLine: 1, choices: [], visibility: "hidden", sectionId: $(id)}}}
    IO.FS.writeFile (sectionDir / "chapter.json") chapter.compress
    IO.FS.writeFile (dir / "menus.json") table.compress
    let (sections, menus) ← loadGuide dir
    unless sections.map (·.sectionId) == #[id] && menus.hidden.map (·.sectionId) == #[some id] do
      throw (IO.userError "guide loader did not read the current section and menu files")

private def guideTests (sections : Array Guide.Section) (table : Guide.Menus) : Test (Nat × Nat) := do
  expect (sections.size == 24 && table.hidden.size == 16 && table.bindings.size == 399 && program.scenes.size == 212) "input inventory"
  let mut refs := 0
  let mut sharedRefs := 0
  let nodes := sections.flatMap (·.nodes)
  for chapter in sections do
    for n in chapter.nodes do
      let links := ((n.comment.bind (·.selectRefs)).getD #[])
      refs := refs + links.size
      if let some id := n.comment.bind (·.sharedFrom) then
        let some source := nodes.find? (·.id == id) | throw s!"missing shared comment {id}"
        let some comment := source.comment | throw s!"missing shared comment body {id}"
        let inherited := comment.selectRefs.getD #[]
        expect (comment.sharedFrom.isNone && !inherited.isEmpty) s!"invalid shared comment {id}"
        sharedRefs := sharedRefs + inherited.size
    for e in chapter.edges do
      let some w := e.endingWitness | continue
      let some id := ((w.scene.drop 4).dropRight 3).toNat? | throw w.scene
      let state ← atSource id w.line
      let some ins := state.cursor.bind (program.fetch ·) | throw e.id
      if let some serial := w.serial then expect (ins.op == .nar serial.toNat?) e.id
      if let some asset := w.asset then
        let .event (.background n) := ins.op | throw e.id
        expect ((String.mk (Nat.toDigits 16 n)).toLower == asset) e.id
  -- Four comments reuse their source's rules and links across days.
  expect (refs == 329) "stored guide selectRefs"
  expect (refs + sharedRefs == 366) "expanded guide selectRefs"
  let occurrences := table.bindings.size
  let physical := (Verify.gameMenus program).size
  expect (physical == 309) s!"expected 309 physical script menus, found {physical}"
  -- Catalog checks coverage at every physical cursor, including hidden menus and partner variants.
  let _ ← Verify.catalog program sections table
  return (occurrences, physical)

def main (_args : List String) : IO Unit := do
  guideReloadTest
  Checks.centeredDisplayRegression
  Checks.Compiler.run
  Checks.GraphEvidence.run
  Clannad.Verify.persistentTest
  Checks.checkBatchThreeCorrectness
  Clannad.Verify.diagnosticsTest
  let (sections, table) ← loadGuide "../data"
  Checks.checkPackedForks
  Checks.checkParallelIndex
  Checks.checkSavedSuccessor program sections table
  Checks.checkGraphDuplicateEdgeId program sections table
  Checks.checkTitleFrontier
  Verify.checkTitleBudgetCache
  let (occurrences, physical) ← IO.ofExcept do
    sceneIndexTests
    narrationReplayTests
    titleTests
    controlTests
    nameTests
    endingTests
    let inventory ← guideTests sections table
    Checks.checkControlFlow program
    return inventory
  IO.println <| "Passed title, playdata, syscom, calls, names, ending traces and guide mapping. " ++
    s!"Checked {occurrences} guide menu occurrences and coverage of {physical} physical menus."
