import Clannad.Verify.Worklist
import Checks.Basketball
import Checks.Successors
import Checks.AprilHistory
import Checks.Hidden
import Checks.SeedSearch

namespace Clannad.Verify
open Generated Solver Lean

private def beforeLastMove : Moves → Moves
  | [] => []
  | (_,0)::rest => beforeLastMove rest
  | (_,1)::rest => rest
  | (a,n+2)::rest => (a,n+1)::rest

private def priorWaypoints (p : Program) (menu current : Cursor) (skip : Bool) : R (List Observation) := do
  let mut coords : List (Nat × Nat) := match menu.scene with
    | 6424 => if [1426,1516].contains current.scene then [(1418,498),(6421,379)] else [(6421,379)]
    | 1003 => [(1418,498)]
    | 4417 => if current.scene == 4419 then [(4415,382)] else []
    | _ => []
  if skip then
    if menu.scene == 6424 then coords := coords ++ [(6424,645)]
    if menu.scene == 1003 then coords := coords ++ [(1003,65)]
  coords.mapM fun (sc,line) => do return ⟨← atLine p sc line,none,none,none,0⟩

private abbrev GuardPool := Std.HashMap Cursor (Array Path)

/-- Add the searched path's pre-final-action prefix at its cursor. The production
evidence checker replays this prefix and applies the final advance itself. -/
private def addPrefix (p : Program) (pool : GuardPool) (path : Path) : GuardPool :=
  let history := beforeLastMove path.moves
  match replay p {names := path.state.names} (expand history) with
  | none => pool
  | some state =>
    match state.cursor with
    | none => pool
    | some pos => pool.insert pos ((pool[pos]?.getD #[]).push ⟨state,history⟩)

private def mergePool (a b : GuardPool) : GuardPool :=
  b.toList.foldl (fun acc (pos,xs) => acc.insert pos ((acc[pos]?.getD #[]) ++ xs)) a

/-- Search only supplies candidate prefixes. -/
private def searchedChoicePool (p : Program) (c : Catalog) (n : Guide.Node) (skipped : Bool)
    (atMenu : Cursor → Array Path) : R GuardPool := do
  let (opts,guards) ← historyAnchors p c n
  let mut pool : GuardPool := {}
  for chosen in opts do
    let menu := chosen.cursor
    let some (.choose i) := chosen.action | continue
    for g in guards do
      let attempts := if skipped then #[({} : Path)] else (atMenu menu).push ({} : Path)
      for seed in attempts do
        let lead ← if seed.moves.isEmpty then priorWaypoints p menu g.cursor skipped else pure []
        let goals := lead ++ (if skipped then [g] else [chosen,g])
        if let .ok (_,path) := search p goals seed (if lead.isEmpty then 5000 else 500000) then
          pool := addPrefix p pool path
      if !skipped then
        let some (expr,taken) := g.branch | continue
        let some (.menu _ options) := (p.fetch menu).map Instr.op | continue
        let alt := {g with branch := some (expr,!taken)}
        for j in [:options.size] do
          if i == j then continue
          for seed in attempts do
            let lead ← if seed.moves.isEmpty then priorWaypoints p menu g.cursor false else pure []
            let goals := lead ++ [{chosen with action := some (.choose j)},alt]
            if let .ok (_,path) := search p goals seed (if lead.isEmpty then 5000 else 500000) then
              pool := addPrefix p pool path
  return pool

/-- `precedingChoice` performs every choice, fork and def-use check. Only add
searched candidates when the caller's existing lookup has no evidence. -/
private def precedingChoiceSearched (p : Program) (c : Catalog) (n : Guide.Node) (skipped : Bool)
    (lookup : Cursor → Array Path) : R Evidence := do
  match precedingChoice p c n skipped lookup with
  | .ok evidence => return evidence
  | .error _ =>
    let pool ← searchedChoicePool p c n skipped lookup
    precedingChoice p c n skipped fun pos => lookup pos ++ (pool[pos]?.getD #[])

/-- Generate only event/choice routes, then hand them to the production
`conditionEvidence` checker. -/
private def conditionEvidenceSearched (p : Program) (c : Catalog) (ch : Guide.Section) (n : Guide.Node)
    (ref : Guide.Ref) (choices : Std.HashMap String (R Evidence))
    (lookup : Cursor → Array Path) : R Evidence := do
  if let .ok evidence := conditionEvidence p c ch n ref choices lookup then return evidence
  let mut pool : GuardPool := {}
  let some sites := c.conditionTests[n.id]? | throw "missing current script guard"
  for writer in eventWriters p c ref do
    let k := writer.slot
    for (o,e) in sites do
      for positive in [true,false] do
        let some on := eventGuard e k o 1 positive | continue
        let some off := eventGuard e k o 0 (!positive) | continue
        for (value,g) in [(1,on),(0,off)] do
          let goals := if value == 1 then [writer.site,g] else [g]
          let seed ← if value == 0 || k.bank != .g then pure {} else gain p {} k.index
          let lead := if k.bank == .g && g.cursor.scene == 2511 then
            (if k.index == 13 then [(7500,786)] else []) ++ [(2421,1120),(2422,447),(2422,1835),(424,160),(2428,252),(2510,583)] else []
          let via ← lead.mapM (fun (sc,line) => do return Observation.mk (← atLine p sc line) none none none 0)
          if let .ok (_,path) := search p (via ++ (if k.bank == .f then goals else [g])) seed then
            pool := addPrefix p pool path
  let children := (ch.edges.filter (·.fromId == n.id)).filterMap (fun e => c.nodes[e.to]?)
  let refs := conditionMenuRefs p c ref
  for child in children do
    for opt in refs do
      let arm := {child with choiceRef := some opt}
      match searchedChoicePool p c arm false lookup with
      | .ok extra => pool := mergePool pool extra
      | .error _ => pure ()
  conditionEvidence p c ch n ref choices fun pos => lookup pos ++ (pool[pos]?.getD #[])

def hiddenCoverage (p : Program) (c : Catalog) (table : Guide.Menus) (byPC : Tags)
    (initial : Corpus) (book : Array Guide.Section) : R (Corpus × Array Finding) := do
  let mut db := initial
  let mut records := #[]
  let mut seen : Std.HashSet (Cursor × Nat) := {}
  let mut arms := (← misaeArms p) ++ (← bookArms p)
  let graph := byPC.graph p
  for j in localJoins do
    let localRuns ← localArms p j
    localAgreement p graph c j localRuns
    arms := arms ++ localRuns
  for arm in arms do
    for opt in arm.decisions do seen := seen.insert opt
    db ← db.add p byPC arm.path
  let strategy ← atLine p 6428 4542
  let empty ← gain p {} 2
  unless empty.state.regs.read ⟨.g,0⟩ == 0 do throw "expected the Fuko clear with an empty inventory"
  let emptyPaths ← hiddenLightPathsFrom p empty
  for (i,path) in emptyPaths.toList.enum do
    db ← db.add p byPC path
    let finding := outcomeFinding p c book path 6429 false (i == 1)
    records := records.push {finding with id := finding.id ++ "/empty"}
  let paths ← hiddenLightPathsFrom p (← gain p empty 4)
  for (index,path) in paths.toList.enum do
    db ← db.add p byPC path
    records := records.push (outcomeFinding p c book path 6429 (index == 1))
    seen := seen.insert (strategy,index)
  -- Reuse the persistent title immediately before the fork's run to reach the
  -- other April 29 script. Its visually identical event has a separate guide card.
  let tape := expand paths[0]!.moves
  let before := tape.reverse.dropWhile (fun a => !(a matches .enter _))
  let prefixMoves := before.drop 1 |>.reverse
  let some title := replay p {} prefixMoves | throw "invalid persistent title prefix"
  let seed := Path.mk title (prefixMoves.foldl (fun ms a => push ms a) [])
  let route ← [(6421,379),(424,43),(6425,2109),(6426,1935),(6727,114),(6729,463)].mapM
    fun (scene,line) => do return Observation.mk (← atLine p scene line) none none none 0
  let (_,other) ← search p route seed
  db ← db.add p byPC other
  records := records.push (outcomeFinding p c book other 6729 true)
  for m in table.hidden do
    let pos ← atLine p (← sceneId m.scene) m.menuLine
    for opt in m.choices do
      unless seen.contains (pos,opt.index) do throw s!"{m.scriptMenuId}/{opt.index}: unexplored branch"
      records := records.push (finding "hiddenMenu" s!"{m.scriptMenuId}/{opt.index}" "PASS"
        "replayed from a shared legal menu state to the downstream outcome" none)
  return (db,records)

set_option compiler.extract_closed false in
def testHidden (sections : Array Guide.Section) (table : Guide.Menus) : IO Unit := do
  let c ← IO.ofExcept (catalog program sections table)
  let (db,items) ← IO.ofExcept (hiddenCoverage program c table (watchLight program (tags program sections c)) {} sections)
  for item in items do
    unless item.status == "PASS" do throw (IO.userError s!"{item.id}: {item.message}")
  for (sc,trace,id) in [(6429,db.traces.size-2,"nagisa_1330"),(6729,db.traces.size-1,"nagisa_1360")] do
    let tape := db.traces[trace]!
    let moves := expand tape.moves.toList.reverse
    let some t := replay program {names := tape.names} moves | throw (IO.userError "invalid hidden trace")
    let path := Path.mk t (moves.foldl (fun ms a => push ms a) [])
    let changed := {c with goals := c.goals.erase id}
    let missing := sections.map fun ch => {ch with edges := ch.edges.filter (·.to != id)}
    unless (outcomeFinding program changed sections path sc true).status == "ERROR" &&
        (outcomeFinding program c missing path sc true).status == "ERROR" do
      throw (IO.userError s!"{id}: missing mapped light outcome or incoming edge passed")
  let cutLight := sections.map fun ch => {ch with edges := ch.edges.filter fun e =>
    !(e.fromId == "nagisa_1340" && e.to == "nagisa_1360")}
  unless (secondLightFinding program c sections db).status == "PASS" &&
      (secondLightFinding program c cutLight db).status == "ERROR" &&
      (secondLightFinding program c cutLight {}).status == "EVIDENCE_GAP" do
    throw (IO.userError "second light report lost the distinction between a missing trace and a missing edge")
  let removed := sections.map fun ch => {ch with edges := ch.edges.filter fun e =>
    !(e.fromId == "misae_0110" && e.to == "misae_0140")}
  let baseline := missingObserved program c sections db
  let mutation := missingObserved program c removed db
  for f in baseline do IO.println s!"{f.kind}: {f.id}"
  let date ← IO.ofExcept (atLine program 425 11)
  let gunfight ← IO.ofExcept (atLine program 425 984)
  let mut witnessed := false
  for path in db.atSite gunfight do
    let mut run : State := {}
    let mut entry := false
    for a in expand path.moves do
      if a matches .enter _ then entry := false
      if run.cursor == some date then
        if (sitesFor c "apr25_0010").any (fun o => o.site.matches run a) then
          throw (IO.userError "gunfight's April 25 appeared as the public chapter entry")
        entry := true
      let some next := transition program run a | throw (IO.userError "invalid gunfight prefix")
      run := next
    if entry && run == path.state then witnessed := true
  unless witnessed do throw (IO.userError "missing real gunfight counterexample at 0425:984")
  for (src,dst) in [("apr16_0300","apr16_0010"),
      ("apr17_0220","apr17_0320"),("apr17_0270","apr17_0320"),
      ("apr17_0300","apr17_0360"),("apr17_0330","apr17_0290")] do
    let some sectionId := c.sectionsByNode[src]?
      | throw (IO.userError s!"missing negative successor source: {src}")
    let some targetSection := c.sectionsByNode[dst]?
      | throw (IO.userError s!"missing negative successor target: {dst}")
    unless sectionId == targetSection do
      throw (IO.userError s!"negative successor pair spans sections: {src} → {dst}")
    unless (db.edgeHits sectionId src dst).isEmpty do
      throw (IO.userError s!"illustration or wrong date accepted as a successor: {src} → {dst}")
  unless (mutation.filter (fun f => !baseline.any (·.id == f.id))).map (·.id) ==
      #["misae_0110 → misae_0140"] do
    throw (IO.userError "deleted Misae clear edge missing from reverse audit")
  IO.println s!"{(items.filter (·.kind == "hiddenMenu")).size} hidden menu arms and {(items.filter (·.kind == "hiddenOutcome")).size} light outcomes checked."

def affectionTest (p : Program) (c : Catalog) : R Unit := do
  let root ← menuCheckpoint p 4505 184 [(4415,382),(4417,907),(4418,1180),(4420,1060),(424,187)]
  let loc ← atLine p 4505 753
  let some (.test (.bin .or _ threshold) _) := (p.fetch loc).map Instr.op
    | throw "expected the confession or affection test"
  for i in [0,1] do
    let some chosen := root.step p (.choose i) | throw "invalid confession choice"
    let (cert,_) ← search p [⟨loc,some .advance,none,none,0⟩] chosen
    let some (state,mem) := withHistory p {} {} cert.history | throw "illegal confession history"
    let hit := fun id => (sitesFor c id).any (fun card => card.matches state .advance mem)
    let low := threshold.eval state.regs != 0
    unless cert.actions == [.advance] && hit "kotomi_0650" == (i == 0) &&
        hit "kotomi_0660" == (i == 0 && low) && hit "kotomi_0670" == (i == 0 && !low) do
      throw s!"4505:184/{i}: affection cards disagree with the actual nested test"

private def eventWriterTest : IO Unit := do
  let flag : Slot := ⟨.f,1⟩
  let other : Slot := ⟨.f,2⟩
  let test := Expr.bin .or (.read flag) (.read other)
  let scene := Scene.mk 1 #[] (.flat #[⟨1,.set flag (.lit 1)⟩,⟨2,.test test 2⟩,⟨3,.returnmenu⟩])
  let p := Program.mk [scene] #[⟨0,1,.lit 1⟩] ⟨.g,0⟩ #[] #[]
  let writer : Observation := ⟨⟨1,0⟩,some .advance,none,none,0⟩
  let target := {writer with cursor := ⟨1,1⟩}
  let some sensitive := sensitiveGuard test flag target 1 | throw (IO.userError "missing sensitive register")
  let moves := [.enter 0,.advance,.advance]
  let some state := replay p {} moves | throw (IO.userError "invalid writer fixture")
  unless uniqueWrite p flag writer.cursor &&
      checkEventRun p flag [writer,sensitive] ⟨.steamDefault,[],moves,state⟩ do
    throw (IO.userError "missed a local event and its sensitive guard")
  let masked : State := {cursor := some target.cursor,regs := [(flag,1),(other,1)]}
  if sensitive.matches masked .advance then throw (IO.userError "masked OR literal accepted")
  let second := moves ++ [.advance,.enter 0]
  let some entry := replay p {} second | throw (IO.userError "invalid second entry")
  if checkEventRun p flag [writer] ⟨.steamDefault,[],second,entry⟩ then
    throw (IO.userError "an earlier run satisfied a local event claim")

/-- The mapped first conjunct and an explicit predicate at the same source
instruction depend on different event writers. Both physical flags vary. -/
private def mappedEventTest : IO Unit := do
  let a : Slot := ⟨.f,1⟩
  let b : Slot := ⟨.f,2⟩
  let writer := fun id slot => Scene.mk id #[] (.flat #[⟨1,.set slot (.lit 1)⟩,⟨2,.ret⟩])
  let dest := Scene.mk 30 #[] (.flat #[⟨1,.test (.bin .and (.read a) (.read b)) 1⟩,
    ⟨2,.test (.read b) 2⟩,⟨3,.test (.bin .eq (.read a) (.read b)) 3⟩,
    ⟨4,.test (.bin .eq (.read a) (.lit 0)) 4⟩,⟨5,.returnmenu⟩])
  let first := Scene.mk 1 #[] (.flat #[⟨1,.call 10 0⟩,⟨2,.call 20 0⟩,⟨3,.jump 30 0⟩])
  let onlyA := Scene.mk 2 #[] (.flat #[⟨1,.call 10 0⟩,⟨2,.jump 30 0⟩])
  let onlyB := Scene.mk 3 #[] (.flat #[⟨1,.call 20 0⟩,⟨2,.jump 30 0⟩])
  let empty := Scene.mk 4 #[] (.flat #[⟨1,.jump 30 0⟩])
  let p := Program.mk [first,onlyA,onlyB,writer 10 a,writer 20 b,dest,empty]
    #[⟨1,1,.lit 1⟩,⟨2,2,.lit 1⟩,⟨3,3,.lit 1⟩,⟨4,4,.lit 1⟩] ⟨.g,0⟩ #[] #[]
  let node := fun id kind (point : Guide.ScriptPoint) =>
    ({id,kind,scriptPoints := some #[point],jumps := #[],routeBadges := #[]} : Guide.Node)
  let wa := node "A" "option" {scene := "seen10.ss",line := 1}
  let wb := node "B" "option" {scene := "seen20.ss",line := 1}
  let parent := node "conjunct" "condition" {scene := "seen30.ss",line := 1,conjunct := some 0,stage := some 1}
  let explicit := node "predicate" "condition" {
    scene := "seen30.ss",line := 1
    predicate := some {scene := "seen30.ss",line := 2,taken := true}}
  let equal := node "equal" "condition" {scene := "seen30.ss",line := 3}
  let inverted := node "inverted" "condition" {scene := "seen30.ss",line := 4}
  let ch : Guide.Section := {
    sectionId := "test",route := ""
    subgraphs := #[],nodes := #[wa,wb,parent,explicit,equal,inverted], edges := #[]}
  let c ← IO.ofExcept (catalog p #[ch] {})
  let mut db : Corpus := {}
  let mut correlated : Corpus := {}
  for i in [0,3,1,2] do
    let some entry := ({} : Path).step p (.enter i) | throw (IO.userError "unreachable test entry")
    db ← IO.ofExcept (db.add p (tags p #[ch] c) (continueFork p entry))
    if i == 3 then correlated := db
  let event := fun (question : Guide.Node) (pool : Corpus) =>
    conditionEvidence p c ch question ⟨"test",wa.id⟩ {} (pool.atSite)
  if (event equal correlated).isOk then throw (IO.userError "equal predicate outcomes accepted")
  discard <| IO.ofExcept (event equal db)
  discard <| IO.ofExcept (event inverted correlated)
  for (question,yes,no) in [(parent,wa,wb),(explicit,wb,wa)] do
    let check := fun (event : Guide.Node) => conditionEvidence p c ch question ⟨"test",event.id⟩ {} (db.atSite)
    discard <| IO.ofExcept (check yes)
    if (check no).isOk then throw (IO.userError "an unrelated event satisfied a mapped predicate")

private def internalSuccessorTest : IO Unit := do
  let scene := Scene.mk 1 #[] (.flat #[⟨1,.nar none⟩,⟨2,.nar none⟩,⟨3,.returnmenu⟩,⟨4,.returnmenu⟩])
  let p := Program.mk [scene] #[⟨0,1,.lit 1⟩] ⟨.g,0⟩ #[] #[]
  let node := fun id kind line =>
    ({id,kind,scriptPoints := some #[{scene := "seen1.ss",line}],
      jumps := #[],routeBadges := #[]} : Guide.Node)
  let menu := node "menu" "selection" 3
  let jump : Guide.Jump := {kind := .menuReturn,internal := some true,target := ⟨"test",menu.id⟩}
  let some entry := ({} : Path).step p (.enter 0) | throw (IO.userError "unreachable test entry")
  let run := continueFork p entry
  for (link,expected) in [(jump,true),({jump with target := ⟨"test","wrong"⟩},false)] do
    let src := {node "retry" "option" 1 with jumps := #[link]}
    let ch : Guide.Section := {
      sectionId := "test",route := ""
      subgraphs := #[],nodes := #[src,menu],edges := #[]}
    let c ← IO.ofExcept (catalog p #[ch] {})
    let db ← IO.ofExcept (({} : Corpus).add p (tags p #[ch] c) run)
    if expected then
      let invalid := {src with jumps := #[{link with kind := .transition}]}
      let wrong := {ch with nodes := #[invalid,menu]}
      unless (jumpFindings p c wrong db {}).any (·.status == "ERROR") do
        throw (IO.userError "a cross-section transition was accepted as a local retry")
    discard <| IO.ofExcept (edgeFromTrace p c ch db src.id menu.id)
    unless (missingObserved p c #[ch] db).isEmpty == expected do
      throw (IO.userError s!"wrong internal successor result for {repr link}")

private def lunchDefUseTest (p : Program) (c : Catalog) : R Nat := do
  let ch := c.chapters["sunohara"]!
  let parent := c.nodes["sunohara_0180"]!
  let card := c.nodes["sunohara_0190"]!
  let (opts,guards) ← historyAnchors p c card
  let g := guards[0]!
  let some (e,b) := g.branch | throw "missing lunch guard"
  let writer ← atLine p 6421 238
  let mut paths : Array Path := #[]
  let point := fun sc line action => do return Observation.mk (← atLine p sc line) action none none 0
  for hadLunch in [true,false] do
    let prior ← if hadLunch then point 6421 238 none else point 416 1170 (some (.choose 1))
    let via := [← point 415 1796 (some (.choose 0)),prior,
      ← point 424 989 (some (.choose 1)),← point 7400 183 (some (.choose 1))]
    let (_,path) ← search p (via ++ [{g with branch := some (e,if hadLunch then b else !b)}])
    let history := (expand path.moves).dropLast
    let some state := replay p {} history | throw "invalid lunch path"
    paths := paths.push ⟨state,history.foldl (fun ms a => push ms a) []⟩
  let lookup := fun pos => if pos == g.cursor then paths else #[]
  let evidence ← precedingChoice p c card false (lookup)
  let steps := evidence.steps
  discard <| conditionEvidence p c ch parent parent.conditionRef.get!
    (({} : Std.HashMap String (R Evidence)).insert card.id (.ok evidence)) (lookup)
  let other := {opts[0]! with action := some (.choose 1)}
  let wrong ← atLine p 6421 379
  if (defUseWitness p opts opts[0]! g wrong paths #[]).isSome ||
      (defUseWitness p opts other g writer paths #[]).isSome then
    throw "unrelated write or opposite lunch option accepted"
  let some mem := (withHistoryMoves p {names := .steamDefault} {} paths[0]!.moves).map Prod.snd
    | throw "missing physical lunch menu"
  let some (origin,_) := lastVisit opts mem.current | throw "missing physical lunch menu"
  if ArmExclusion.excludes p opts[0]!.cursor writer origin 0 then throw "actual writer arm excluded"
  unless ArmExclusion.excludes p opts[0]!.cursor writer origin 1 do throw "window arm lacks an exclusion"
  return steps

private def skipOwnerTest (p : Program) (c : Catalog) : IO Unit := do
  let ch := c.chapters["public/apr-24"]!
  let plain := c.nodes["apr24_0110"]!
  let owner := c.nodes["apr24_0120"]!
  let other := c.nodes["apr24_0100"]!
  let classify := fun (a b : Guide.Node) (first second : Bool) (ev : R Nat) =>
    let n := {a with includesSkipped := some first}
    let sibling := {b with includesSkipped := some second}
    let chapter := {ch with nodes := #[n,sibling]}
    (skipFinding p c chapter n (.ok 1) ev).map (·.status)
  let hit : R Nat := .ok 1
  unless classify plain owner false true hit == none &&
      classify owner plain true false hit == some "PASS" &&
      classify owner plain false false hit == some "ERROR" &&
      classify plain owner true false hit == some "ERROR" &&
      classify owner plain true true hit == some "ERROR" &&
      classify plain other false true hit == some "ERROR" &&
      classify owner plain true false (.error "no replay") == some "EVIDENCE_GAP" do
    throw (IO.userError "skipped historical answers must have one owner at the matching guard")

/-- Production p60 scoped outcomes: the positive refusal trace owns the only
on-path F307 write, while the genuine skip trace bypasses the menu and reaches
the opposite scope-matched guard. The narrow proof is accepted; wrong writer,
unrelated arm, wrong guard, positive-only, skip-only and out-of-scope traces
are not. -/
private def p60ScopedTest (sections : Array Guide.Section) (table : Guide.Menus) : IO Unit := do
  let p := program
  let c ← IO.ofExcept (catalog p sections table)
  let idx := tags p sections c
  let json ← IO.ofExcept (Json.parse (← IO.FS.readFile "Checks/fixtures/p60-scoped.json"))
  let traces ← IO.ofExcept (fromJson? (α := Array Trace) json)
  unless traces.size == 3 do throw (IO.userError "p60 fixture must contain positive, skip and out-of-scope traces")
  let positive := traces[0]!
  let skip := traces[1]!
  let out := traces[2]!
  let chapter := c.chapters["gunfight"]!
  let rowsOf := fun (ts : Array Trace) => do
    let db ← Corpus.indexTapes p idx ts
    return (← historyFindings p c #[chapter] db {}).toList
  let row := fun (rows : List Finding) (id kind : String) =>
    rows.find? fun f => f.kind == kind && f.id == id
  for ts in [#[positive,skip], #[out,positive,skip]] do
    let rows ← rowsOf ts
    for (kind,id) in [("choiceRef","gunfight_0440"),("conditionRef","gunfight_0430")] do
      unless (row rows id kind).any (fun f => f.status == "PASS") do
        throw (IO.userError s!"p60 scoped row {kind} {id} rejected a complete in-scope witness")
  for ts in [#[positive], #[skip], #[out], #[positive,out], #[skip,out]] do
    let rows ← rowsOf ts
    for (kind,id) in [("choiceRef","gunfight_0440"),("conditionRef","gunfight_0430")] do
      unless (row rows id kind).any (fun f => f.status != "PASS") do
        throw (IO.userError s!"p60 scoped row {kind} {id} passed without both positive and in-scope skip evidence")
  let db ← Corpus.indexTapes p idx #[positive,skip]
  let node := c.nodes["gunfight_0440"]!
  let (opts,guards) ← IO.ofExcept (historyAnchors p c node)
  let some chosen := opts.find? (fun o => o.action == some (.choose 1))
    | throw (IO.userError "p60 fixture lost the refusal option")
  let some g := guards.find? (·.branch.isSome)
    | throw (IO.userError "p60 fixture lost the production guard")
  let pool := db.atSite g.cursor
  let writer ← IO.ofExcept (atLine p 3424 1559)
  let wrongWriter ← IO.ofExcept (atLine p 3425 688)
  unless (scopedDefUseWitness p opts chosen g writer pool #[]).isSome do
    throw (IO.userError "p60 on-path writer was rejected")
  if (scopedDefUseWitness p opts chosen g wrongWriter pool #[]).isSome then
    throw (IO.userError "p60 accepted an off-path writer")
  let other := {chosen with action := some (.choose 0)}
  if (scopedDefUseWitness p opts other g writer pool #[]).isSome then
    throw (IO.userError "p60 accepted an unrelated menu arm")
  let some (e,taken) := g.branch | throw (IO.userError "p60 guard lost its branch")
  if (scopedDefUseWitness p opts chosen {g with branch := some (e,!taken)} writer pool #[]).isSome then
    throw (IO.userError "p60 accepted the wrong guard polarity")

/-- Direct structural-cut coverage: a frozen scope with no reachable writer is
accepted, while a writer reached through the live stack, a jump or a call is
rejected. -/
private def p60ScopeCutTest : IO Unit := do
  let f838 : Slot := ⟨.f,838⟩
  let e : Expr := .bin .eq (.read f838) (.lit 0)
  let g : Observation := ⟨⟨1,0⟩,none,none,some (e,false),0⟩
  let writer := Scene.mk 10 #[] (.flat #[⟨1,.set f838 (.lit 1)⟩,⟨2,.ret⟩])
  let programWith := fun (op : Op) =>
    Program.mk [Scene.mk 1 #[] (.flat #[⟨1,op⟩]),writer]
      #[⟨1,1,.lit 1⟩,⟨2,10,.lit 1⟩] ⟨.g,0⟩ #[] #[]
  let state := fun (stack : List Cursor) => ({cursor := some ⟨1,0⟩,stack} : State)
  unless scopeClosed (programWith .returnmenu) (state []) g do
    throw (IO.userError "frozen scope was not accepted")
  if scopeClosed (programWith (.jump 10 0)) (state []) g then
    throw (IO.userError "jump-reachable scope writer was accepted")
  if scopeClosed (programWith (.call 10 0)) (state []) g then
    throw (IO.userError "call-reachable scope writer was accepted")
  if scopeClosed (programWith .returnmenu) (state [⟨10,0⟩]) g then
    throw (IO.userError "stack-reachable scope writer was accepted")

/-- Another menu arm can write the same slot at a different site and reach the
same in-scope positive guard; the unrelated skipped negative must not make the
selected writer exclusive. This is a report-level negative through
`historyFindings`. -/
private def p60OtherArmReportTest : IO Unit := do
  let slot : Slot := ⟨.f,0⟩
  let flag : Slot := ⟨.f,1⟩
  let menu : Cursor := ⟨60,0⟩
  let guard : Cursor := ⟨60,6⟩
  let e : Expr := .bin .eq (.read flag) (.lit 1)
  let scene := Scene.mk 60 #[] (.flat #[
    ⟨1,.menu slot #[⟨1,some 1⟩,⟨2,some 2⟩]⟩,
    ⟨2,.test (.bin .eq (.read slot) (.lit 1)) 4⟩,
    ⟨3,.set flag (.lit 1)⟩, ⟨4,.jump 60 6⟩,
    ⟨5,.set flag (.lit 1)⟩, ⟨6,.jump 60 6⟩,
    ⟨7,.test e 9⟩, ⟨8,.returnmenu⟩, ⟨9,.returnmenu⟩])
  let bypass := Scene.mk 61 #[] (.flat #[⟨1,.jump 60 6⟩])
  let p := Program.mk [scene,bypass] #[⟨1,60,.lit 1⟩,⟨2,61,.lit 1⟩] ⟨.g,0⟩ #[] #[]
  let bare : String → String → Guide.Node := fun id kind =>
    ({id,kind,jumps := #[],routeBadges := #[]} : Guide.Node)
  let card : Guide.Node := {bare "card" "selection" with choiceRef := some ⟨"test","opt1"⟩}
  let nodes : Std.HashMap String Guide.Node :=
    ({} : Std.HashMap String Guide.Node).insert "card" card
      |>.insert "opt0" (bare "opt0" "option") |>.insert "opt1" (bare "opt1" "option")
  let sections : Std.HashMap String String :=
    (["card","opt0","opt1"].foldl (fun m id => m.insert id "test") ({} : Std.HashMap String String))
  let choose := fun i => (⟨menu,some (.choose i),none,none,0⟩ : Observation)
  let goals : Std.HashMap String (Array Observation) :=
    ({} : Std.HashMap String (Array Observation))
      |>.insert "opt0" #[choose 0] |>.insert "opt1" #[choose 1]
      |>.insert "card" #[⟨guard,none,some (e,true),none,0⟩]
  let ch : Guide.Section := {
    sectionId := "test", route := ""
    subgraphs := #[], nodes := #[card], edges := #[]}
  let c : Catalog := {
    chapters := ({} : Std.HashMap String Guide.Section).insert "test" ch
    nodes, sectionsByNode := sections, goals }
  let pathOf := fun (moves : List Action) => do
    let some state := replay p {names := .steamDefault} moves
      | throw (IO.userError "p60 other-arm fixture lost a replay path")
    return (⟨state,moves.foldl (fun ms a => push ms a) []⟩ : Path)
  let selected ← pathOf [.enter 0,.choose 1,.advance,.advance,.advance]
  let other ← pathOf [.enter 0,.choose 0,.advance,.advance,.advance]
  let skipped ← pathOf [.enter 1,.advance]
  let points := #[selected,other,skipped].map fun path =>
    ({path := path,memory := ({} : Choices),hit := default,origins := []} : Checkpoint)
  let db : Corpus := {pool := ({} : Std.HashMap Cursor (Array Checkpoint)).insert guard points}
  let rows := (← historyFindings p c #[ch] db {}).toList
  unless (rows.find? fun f => f.kind == "choiceRef" && f.id == "card").any
      (fun f => f.status != "PASS") do
    throw (IO.userError "another arm reaching the same positive guard was accepted")

/-- Arm 0 reaches an alternate-only menu that is absent from the selected run's
tape; choosing 1 there writes the flag and reaches the same positive guard. An
arbitrary default choose-0 fallback must not clear the claim. -/
private def p60AlternateMenuReportTest : IO Unit := do
  let slot : Slot := ⟨.f,0⟩
  let flag : Slot := ⟨.f,1⟩
  let menu : Cursor := ⟨60,0⟩
  let guard : Cursor := ⟨60,8⟩
  let e : Expr := .bin .eq (.read flag) (.lit 1)
  let scene := Scene.mk 60 #[] (.flat #[
    ⟨1,.menu slot #[⟨1,some 1⟩,⟨2,some 2⟩]⟩,
    ⟨2,.test (.bin .eq (.read slot) (.lit 1)) 4⟩,
    ⟨3,.set flag (.lit 1)⟩, ⟨4,.jump 60 8⟩,
    ⟨5,.menu slot #[⟨1,some 1⟩,⟨2,some 2⟩]⟩,
    ⟨6,.test (.bin .eq (.read slot) (.lit 1)) 10⟩,
    ⟨7,.set flag (.lit 1)⟩, ⟨8,.jump 60 8⟩,
    ⟨9,.test e 10⟩, ⟨10,.returnmenu⟩, ⟨11,.returnmenu⟩])
  let bypass := Scene.mk 61 #[] (.flat #[⟨1,.jump 60 8⟩])
  let p := Program.mk [scene,bypass] #[⟨1,60,.lit 1⟩,⟨2,61,.lit 1⟩] ⟨.g,0⟩ #[] #[]
  let bare : String → String → Guide.Node := fun id kind =>
    ({id,kind,jumps := #[],routeBadges := #[]} : Guide.Node)
  let card : Guide.Node := {bare "card" "selection" with choiceRef := some ⟨"test","opt1"⟩}
  let nodes : Std.HashMap String Guide.Node :=
    ({} : Std.HashMap String Guide.Node).insert "card" card
      |>.insert "opt0" (bare "opt0" "option") |>.insert "opt1" (bare "opt1" "option")
  let sections : Std.HashMap String String :=
    (["card","opt0","opt1"].foldl (fun m id => m.insert id "test") ({} : Std.HashMap String String))
  let choose := fun i => (⟨menu,some (.choose i),none,none,0⟩ : Observation)
  let goals : Std.HashMap String (Array Observation) :=
    ({} : Std.HashMap String (Array Observation))
      |>.insert "opt0" #[choose 0] |>.insert "opt1" #[choose 1]
      |>.insert "card" #[⟨guard,none,some (e,true),none,0⟩]
  let ch : Guide.Section := {
    sectionId := "test", route := ""
    subgraphs := #[], nodes := #[card], edges := #[]}
  let c : Catalog := {
    chapters := ({} : Std.HashMap String Guide.Section).insert "test" ch
    nodes, sectionsByNode := sections, goals }
  let pathOf := fun (moves : List Action) => do
    let some state := replay p {names := .steamDefault} moves
      | throw (IO.userError "p60 alternate-menu fixture lost a replay path")
    return (⟨state,moves.foldl (fun ms a => push ms a) []⟩ : Path)
  let selected ← pathOf [.enter 0,.choose 1,.advance,.advance,.advance]
  let skipped ← pathOf [.enter 1,.advance]
  let counterexample ← pathOf [.enter 0,.choose 0,.advance,.choose 1,.advance,.advance,.advance]
  unless counterexample.state.cursor == some guard && counterexample.state.regs.read flag == 1 do
    throw (IO.userError "alternate-only menu counterexample no longer reaches the guard")
  let points := #[selected,skipped].map fun path =>
    ({path := path,memory := ({} : Choices),hit := default,origins := []} : Checkpoint)
  let db : Corpus := {pool := ({} : Std.HashMap Cursor (Array Checkpoint)).insert guard points}
  let rows := (← historyFindings p c #[ch] db {}).toList
  unless (rows.find? fun f => f.kind == "choiceRef" && f.id == "card").any
      (fun f => f.status != "PASS") do
    throw (IO.userError "alternate-only menu input was not explored")

/-- The narrow writer proof rejects a second on-path write to the tested slot;
the same shape with one write is accepted. -/
private def p60OverwriteTest : IO Unit := do
  let slot : Slot := ⟨.f,0⟩
  let flag : Slot := ⟨.f,1⟩
  let e : Expr := .bin .eq (.read flag) (.lit 1)
  let build := fun (overwrite : Bool) => Id.run do
    let guardPc := if overwrite then 4 else 3
    let code := if overwrite then #[
      ⟨1,.menu slot #[⟨1,some 1⟩,⟨2,some 2⟩]⟩,
      ⟨2,.test (.bin .eq (.read slot) (.lit 1)) 6⟩,
      ⟨3,.set flag (.lit 1)⟩, ⟨4,.set flag (.lit 1)⟩,
      ⟨5,.test e 7⟩, ⟨6,.returnmenu⟩, ⟨7,.returnmenu⟩, ⟨8,.returnmenu⟩]
    else #[
      ⟨1,.menu slot #[⟨1,some 1⟩,⟨2,some 2⟩]⟩,
      ⟨2,.test (.bin .eq (.read slot) (.lit 1)) 5⟩,
      ⟨3,.set flag (.lit 1)⟩, ⟨4,.test e 6⟩,
      ⟨5,.returnmenu⟩, ⟨6,.returnmenu⟩, ⟨7,.returnmenu⟩]
    let p := Program.mk [Scene.mk 60 #[] (.flat code),Scene.mk 61 #[] (.flat #[⟨1,.jump 60 guardPc⟩])]
      #[⟨1,60,.lit 1⟩,⟨2,61,.lit 1⟩] ⟨.g,0⟩ #[] #[]
    return (p,⟨60,guardPc⟩)
  for overwrite in [false,true] do
    let (p,guard) := build overwrite
    let moves := if overwrite then
      [.enter 0,.choose 1,.advance,.advance,.advance]
      else [.enter 0,.choose 1,.advance,.advance]
    let some state := replay p {names := .steamDefault} moves
      | throw (IO.userError "p60 overwrite fixture lost its selected path")
    let selected : Path := ⟨state,moves.foldl (fun ms a => push ms a) []⟩
    let skipMoves := [.enter 1,.advance]
    let some skipState := replay p {names := .steamDefault} skipMoves
      | throw (IO.userError "p60 overwrite fixture lost its skip path")
    let skipped : Path := ⟨skipState,skipMoves.foldl (fun ms a => push ms a) []⟩
    let chosen : Observation := ⟨⟨60,0⟩,some (.choose 1),none,none,0⟩
    let other : Observation := {chosen with action := some (.choose 0)}
    let g : Observation := ⟨guard,none,some (e,true),none,0⟩
    let evidence := scopedDefUseWitness p #[chosen,other] chosen g ⟨60,2⟩ #[selected,skipped] #[]
    if overwrite then
      if evidence.isSome then
        throw (IO.userError "p60 accepted an on-path overwrite of the tested register")
    else unless evidence.isSome do
      throw (IO.userError "p60 rejected a single on-path writer")

set_option compiler.extract_closed false in
def referenceTests (sections : Array Guide.Section) (table : Guide.Menus) : IO Unit := do
  eventWriterTest
  mappedEventTest
  internalSuccessorTest
  let p := program
  let c ← IO.ofExcept (catalog p sections table)
  skipOwnerTest p c
  aprilHistoryTest p c
  p60ScopedTest sections table
  p60ScopeCutTest
  p60OtherArmReportTest
  p60AlternateMenuReportTest
  p60OverwriteTest
  IO.println s!"page 39 lunch choice and condition: {← IO.ofExcept (lunchDefUseTest p c)} checked actions"
  let ref : Guide.Ref := ⟨"public/apr-15","apr15_0120"⟩
  let status := fun r => (commentOptionFinding p c {} "option/0/0" r).status
  unless status ref == "EVIDENCE_GAP" && status {ref with sectionId := "missing"} == "ERROR" &&
      status {ref with nodeId := "missing"} == "ERROR" do
    throw (IO.userError "invalid comment option and missing replay evidence were misclassified")
  let card := "apr22_0400"
  let chapter := c.chapters["public/apr-22"]!
  unless (mappingFindings {c with goals := c.goals.erase card} chapter).any
      (fun r => r.id == card && r.status == "EVIDENCE_GAP") do
    throw (IO.userError "missing event card mapping passed")
  IO.ofExcept (affectionTest p c)
  let empty := fun (_ : Cursor) => (#[] : Array Path)
  for id in ["apr25_0030","apr26_0040","fuuko_0060","fuuko_1430","apr24_0650"] do
    let n := c.nodes[id]!
    for skipped in [false,true] do
      match precedingChoiceSearched p c n skipped (empty) with
      | .ok evidence => IO.println s!"{id} skipped={skipped}: {evidence.steps} checked actions"
      | .error msg => throw (IO.userError s!"{id} skipped={skipped}: {msg}")
  for id in ["apr19_0400","apr19_0410"] do
    let evidence ← IO.ofExcept (precedingChoiceSearched p c c.nodes[id]! false (empty))
    IO.println s!"{id}: {evidence.steps} checked actions through the lunch gate"
  let n := c.nodes["tomoyo_0900"]!
  let some ref := n.conditionRef | throw (IO.userError "missing Misae clear reference")
  let chapter := (sections.find? (·.sectionId == "tomoyo")).get!
  discard <| IO.ofExcept (conditionEvidenceSearched p c chapter n ref {} (empty))
  if (conditionEvidenceSearched p c chapter n {ref with nodeId := "misae_0150"} {} (empty)).isOk then
    throw (IO.userError "Misae bad ending accepted as the source of the clear flag")
  let opposite := c.nodes["apr25_0040"]!
  if (precedingChoiceSearched p c opposite true (empty)).isOk then
    throw (IO.userError "the confession branch accepted a skipped menu")

set_option compiler.extract_closed false in
def endingCardTests (sections : Array Guide.Section) (table : Guide.Menus) : IO Unit := do
  let p := program
  let c ← IO.ofExcept (catalog p sections table)
  let chapter := (sections.find? (·.sectionId == "yukine")).get!
  let coords := [(5421,675),(424,1105),(5428,874)]
  let route ← IO.ofExcept <| coords.mapM fun (sc,line) => do return Observation.mk (← atLine p sc line) none none none 0
  let (_,seed) ← IO.ofExcept (search p route)
  for e in chapter.edges do
    if e.endingWitness.isNone then continue
    let cert ← IO.ofExcept (directEdge p c chapter e.fromId e.to seed)
    IO.ofExcept (validateEnding p c e cert)
    if e.to == "yukine_0610" then
      let swapped := {c with nodes := c.nodes.insert e.to {c.nodes[e.to]! with presentation := some "bg010"}}
      if (validateEnding p swapped e cert).isOk then
        throw (IO.userError "shared narration at 0444:33 accepted the wrong full presentation")

def kappeiMenuPath (p : Program) : R Path := do
  let before ← [(1418,498),(7600,272),(7600,785),(7600,1130)].mapM fun (sc,l) => do
    return Observation.mk (← atLine p sc l) none none none 0
  let stage ← atLine p 7600 1380
  let after ← atLine p 425 326
  for site in [(423,756),(6423,1073)] do
    let menu ← atLine p site.1 site.2
    if let .ok (_,path) := search p (before ++ [⟨menu,some (.choose 1),none,none,0⟩,
        ⟨stage,none,none,none,0⟩,⟨after,none,none,none,0⟩]) then return path
  throw "no school run meeting Fuko and reaching Kappei after the juice choice"

set_option compiler.extract_closed false in
def kappeiSkippedTest (sections : Array Guide.Section) (table : Guide.Menus) : IO Unit := do
  let p := program
  let c ← IO.ofExcept (catalog p sections table)
  let ch := (sections.find? (·.sectionId == "kappei")).get!
  let goals ← IO.ofExcept <| [(7600,272),(7600,785),(7600,1130),(7600,1380),(425,326),(7600,7857)].mapM
    fun (sc,l) => do return Observation.mk (← atLine p sc l) none none none 0
  let (_,path) ← IO.ofExcept (search p goals)
  let done ← IO.ofExcept (toNaturalTitle p path {})
  let db ← IO.ofExcept (({} : Corpus).add p (tags p #[ch] c) done)
  let lookup := db.atSite
  for (parent,arm,dst) in [("kappei_0020","kappei_0030","kappei_0170"),
      ("kappei_0210","kappei_0230","kappei_0250")] do
    discard <| IO.ofExcept (precedingChoiceSearched p c c.nodes[arm]! true (lookup))
    discard <| IO.ofExcept (edgeFromTrace p c ch db parent arm)
    discard <| IO.ofExcept (edgeFromTrace p c ch db arm dst)
    if !(db.edgeHits ch.sectionId parent dst).isEmpty then throw (IO.userError s!"{parent} bypassed its historical branch")
    IO.println s!"{parent} → {arm} → {dst}: checked on the skipped-menu run"
  let explicit ← IO.ofExcept (kappeiMenuPath p)
  let db ← IO.ofExcept (db.add p (tags p #[ch] c) explicit)
  let lookup := db.atSite
  for id in ["kappei_0040","kappei_0030"] do
    let evidence ← IO.ofExcept (precedingChoiceSearched p c c.nodes[id]! false (lookup))
    IO.println s!"{id}: explicit choice on {evidence.steps} checked steps"

def schoolCorpus (p : Program) (c : Catalog) (idx : Tags) (title : Path) (initial : Corpus) : R Corpus := do
  let second ← yoshinoRepeat p c title
  let mut db ← initial.add p idx second
  for story in ← schoolVariants p title do db ← db.add p idx story
  return db

set_option compiler.extract_closed false in
def savedSchoolTest (sections : Array Guide.Section) (table : Guide.Menus)
    (entered : Path) : IO Unit := do
  let p := program
  let c ← IO.ofExcept (catalog p sections table)
  let title ← IO.ofExcept (returnToTitle p entered)
  let pos ← IO.ofExcept (atLine p 6800 10735)
  let tags := tags p sections c
  let dialog ← IO.ofExcept (atLine p 6514 721)
  let mut common := none
  for overwrite in [false,true] do
    let school ← IO.ofExcept (playEntry p title 0 (schoolInputs ++
      [(6502,725,[.choose 1]),(6514,721,[.answer overwrite])]))
    let mut pre := title
    let mut answered := false
    for a in (expand school.moves).drop (expand title.moves).length do
      if pre.state.cursor == some dialog then
        unless a == .answer overwrite && pre.state.regs.read ⟨.f,601⟩ == 0 &&
            pre.state.regs.read ⟨.g,56⟩ == 1 && common.all (· == pre.moves) do
          throw (IO.userError "school save dialog does not fork the same play history")
        common := some pre.moves
        answered := true
        break
      let some t := pre.step p a | throw (IO.userError "illegal school prefix")
      pre := t
    unless answered do throw (IO.userError "school save dialog was skipped")
    let story ← IO.ofExcept (playEntry p school 1 graduationInputs)
    let db ← IO.ofExcept (({} : Corpus).add p tags story)
    let id := if overwrite then "after_story_0580" else "after_story_0570"
    let wrong := if overwrite then "after_story_0570" else "after_story_0580"
    let lookup := db.atSite
    unless school.state.regs.read ⟨.g,56⟩ == (if overwrite then 0 else 1) do
      throw (IO.userError s!"wrong archive after overwrite={overwrite}")
    let evidence ← IO.ofExcept (precedingChoiceSearched p c c.nodes[id]! false (lookup))
    let steps := evidence.steps
    let some guardPath := (lookup pos).back? | throw (IO.userError "missing Sanae test")
    let some next := guardPath.step p .advance | throw (IO.userError "invalid Sanae test")
    let cert := Certificate.mk .steamDefault (expand guardPath.moves) [.advance] next.state
    let (options,_) ← IO.ofExcept (historyAnchors p c c.nodes[id]!)
    let (others,_) ← IO.ofExcept (historyAnchors p c c.nodes[wrong]!)
    let g := (c.goals[id]!)[0]!
    unless steps > 0 && (options.any fun o => savedVisit p options o g cert) &&
        !(others.any fun o => savedVisit p others o g cert) do
      throw (IO.userError "the other school choice matched the loaded run")
    IO.println s!"{id}: overwrite={overwrite}, G56={school.state.regs.read ⟨.g,56⟩}, {steps} steps"
  let db ← IO.ofExcept (schoolCorpus p c tags title {})
  IO.println "Yoshino refusal: verified both G35 values and the early scene return"
  let lookup := db.atSite
  let mut failed := #[]
  for ch in sections do
    for n in ch.nodes do
      if usesSchoolSave c n then
        match precedingChoiceSearched p c n false (lookup) with
        | .ok evidence => IO.println s!"{n.id}: saved choice, {evidence.steps} steps"
        | .error why => failed := failed.push n.id; IO.println s!"{n.id}: {why}"
  unless failed.isEmpty do throw (IO.userError s!"missing school evidence: {failed}")
  for ch in sections.filter (·.sectionId == "after-story") do
    for n in ch.nodes do
      if n.choiceRef.isNone then continue
      let (opts,gs) ← IO.ofExcept (historyAnchors p c n)
      let verifies := fun g (cert : Certificate) => opts.any fun o =>
        if usesSchoolSave c n then savedVisit p opts o g cert true
        else choiceProof p opts o g cert true (excludedOptions c n)
      let mut skipped := false
      for g in gs do
        for seed in lookup g.cursor do
          let some next := seed.step p .advance | continue
          if verifies g ⟨seed.state.names,expand seed.moves,[.advance],next.state⟩ then
            skipped := true
            break
        if skipped then break
      -- The saved-school fixtures vary the earlier school inputs. A current-run
      -- bypass can instead depend on a choice after entering After Story.
      if !skipped && n.includesSkipped == some true && !usesSchoolSave c n then
        let some start := title.step p (.enter 1) | throw (IO.userError "After Story entry unavailable")
        for g in gs do
          let graph := buildGraph p #[g]
          let ret := graph.returnDistances
          let accept := fun (path : Path) (_ : Nat) => Id.run do
            let moves := expand path.moves
            let some last := moves.getLast? | return false
            return verifies g ⟨path.state.names,moves.dropLast,[last],path.state⟩
          let sites := Std.HashSet.ofList ((opts ++ (excludedOptions c n).flatten).toList.map (·.cursor))
          if findPrepared p graph ret #[g] (prepare graph ret #[g]) #[start] 500000 accept sites false
              matches .found .. then skipped := true; break
      unless skipped == (n.includesSkipped == some true) do
        throw (IO.userError s!"{n.id}: declared skip disagrees with the school corpus")
      if skipped then IO.println s!"{n.id}: verified skipped menu"
  let chapters := sections.filter (·.sectionId == "after-story")
  let missing := missingObserved p c chapters db
  unless missing.isEmpty do throw (IO.userError s!"missing school successors: {missing.map (·.id)}")
  let chapter := (chapters.find? (·.sectionId == "after-story")).get!
  for (src,dst) in [("after_story_0610","after_story_0640"),("after_story_1750","after_story_1770"),
      ("after_story_1810","after_story_1850"), ("after_story_1250","after_story_1260")] do
    discard <| IO.ofExcept (edgeFromTrace p c chapter db src dst)
    let cut := {chapter with edges := chapter.edges.filter fun e => !(e.fromId == src && e.to == dst)}
    unless (missingObserved p c #[cut] db).any (fun f => f.id == src ++ " → " ++ dst) do
      throw (IO.userError s!"missing repeat-run successor {src} → {dst} went undetected")

def successorCorpus (p : Program) (index : Tags) (initial : Corpus) (unlock : Path) : R Corpus := do
  let mut corpus := initial
  for path in ← successorPaths p unlock do corpus ← corpus.add p index path
  return corpus

set_option compiler.extract_closed false in
def successorTest (sections : Array Guide.Section) (table : Guide.Menus)
    (unlock : Path) : IO Unit := do
  let p := program
  let c ← IO.ofExcept (catalog p sections table)
  let chapters := sections.filter fun ch => ["public/apr-18","public/apr-19","public/apr-20","public/apr-21","public/apr-22",
    "tomoyo","kotomi"].contains ch.sectionId
  let index := tags p chapters c
  let baseline ← IO.ofExcept (({} : Corpus).add p index unlock)
  let db ← IO.ofExcept (successorCorpus p index baseline unlock)
  for (src,dst) in [("tomoyo_0260","tomoyo_0270"),("tomoyo_0270","tomoyo_0280"),
      ("tomoyo_0270","tomoyo_0290"),("tomoyo_0280","tomoyo_0300"),("tomoyo_0290","tomoyo_0330"),
      ("kotomi_0220","kotomi_0230"),("kotomi_0220","kotomi_0240"),("kotomi_0070","kotomi_0170"),
      ("kotomi_0210","kotomi_0250"),("apr21_0090","apr21_0190"),("apr21_0230","apr21_0270"),("apr21_0460","apr21_0620"),
      ("apr18_0790","apr18_0810"),("apr19_0130","apr19_0370"),("apr19_0140","apr19_0370")] do
    let ch := (chapters.find? (·.sectionId == c.sectionsByNode[src]!)).get!
    let (cert,_) ← IO.ofExcept ((edgeFromTrace p c ch db src dst).mapError (fun why => s!"{src} → {dst}: {why}"))
    if src == "kotomi_0220" then
      let publicChapter := (chapters.find? (·.sectionId == "public/apr-21")).get!
      let wrong := if dst == "kotomi_0230" then "apr21_0250" else "apr21_0260"
      if checkMapped p (sectionIndex c publicChapter) "apr21_0240" wrong cert then
        throw (IO.userError "Kotomi's shared menu was also accepted in the public chapter")
    IO.println s!"{src} → {dst}: {cert.history.length+cert.actions.length} steps"
  let lookup := db.atSite
  for id in ["tomoyo_0280","tomoyo_0290"] do
    discard <| IO.ofExcept (precedingChoiceSearched p c c.nodes[id]! false (lookup))
  discard <| IO.ofExcept (precedingChoiceSearched p c c.nodes["kotomi_0210"]! true (lookup))
  let publicChapter := (chapters.find? (·.sectionId == "public/apr-21")).get!
  let parent := c.nodes["apr21_0420"]!
  discard <| IO.ofExcept (conditionEvidenceSearched p c publicChapter parent parent.conditionRef.get! {} (lookup))
  let differences := missingObserved p c chapters db
  for f in differences do IO.println s!"{f.kind}: {f.id}"
  unless differences.isEmpty do throw (IO.userError "unexpected direct successors in route replay")
  let removed := chapters.map fun ch => {ch with edges := ch.edges.filter fun e =>
    !(e.fromId == "apr21_0460" && e.to == "apr21_0620")}
  unless (missingObserved p c removed db).map (·.id) == #["apr21_0460 → apr21_0620"] do
    throw (IO.userError "deleting the Yoshino bypass did not reproduce the missing successor")

private def coachHistoryTest (p : Program) (c : Catalog) (idx : Tags) : IO Unit := do
  let (refused,skipped) ← IO.ofExcept (coachHistories p)
  let card := c.nodes["nagisa_1500"]!
  let (options,guards) ← IO.ofExcept (historyAnchors p c card)
  let pos ← IO.ofExcept (atLine p 6430 959)
  for order in [[refused,skipped],[skipped,refused]] do
    let mut db : Corpus := {}
    for path in order do db ← IO.ofExcept (db.add p idx path)
    unless (db.atSite pos).size == 2 do throw (IO.userError "lost one of the two converged histories")
    for skip in [true,false] do
      let found := (db.atSite pos).any fun path => (path.step p .advance).any fun next =>
        let cert := Certificate.mk .steamDefault (expand path.moves) [.advance] next.state
        guards.any fun g => options.any fun o => choiceProof p options o g cert skip
      unless found do throw (IO.userError s!"Yukimura pool lacks evidence for skipped={skip}")
      discard <| IO.ofExcept (precedingChoiceSearched p c card skip (db.atSite))

set_option compiler.extract_closed false in
def basketballTest (sections : Array Guide.Section) (table : Guide.Menus) : IO Unit := do
  let p := program
  let c ← IO.ofExcept (catalog p sections table)
  let chapters := sections.filter fun ch => ch.sectionId == "nagisa"
  let idx := tags p chapters c
  let mut db : Corpus := {}
  coachHistoryTest p c idx
  let paths ← IO.ofExcept (basketballPaths p)
  for path in paths do
    db ← IO.ofExcept (db.add p idx path)
  for ch in chapters do
    for e in ch.edges do
      let cert ← IO.ofExcept ((findEdge p c ch db e).mapError (fun why => s!"{e.id}: {why}"))
      discard <| IO.ofExcept (validateEnding p c e cert)
  let missing := missingObserved p c chapters db
  for f in missing do IO.println s!"{f.kind}: {f.id}"
  unless missing.isEmpty do throw (IO.userError "unexpected successor in basketball replay")
  let cut := chapters.map fun ch => {ch with edges := ch.edges.filter fun e =>
    !(e.fromId == "nagisa_0320" && e.to == "nagisa_0300")}
  unless (missingObserved p c cut db).map (·.id) == #["nagisa_0320 → nagisa_0300"] do
    throw (IO.userError "old building repeat edge went undetected")
  IO.println s!"Checked {chapters.foldl (fun n ch => n + ch.edges.size) 0} basketball and Nagisa edges."

end Clannad.Verify
