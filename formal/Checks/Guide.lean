import Clannad.Verify.Worklist
import Checks.AprilHistory
import Checks.Corpus

namespace Clannad.Verify
open Generated Solver Lean

set_option compiler.extract_closed false in
def testHidden (sections : Array Guide.Section) (table : Guide.Menus) (db : Corpus) : IO Unit := do
  let c ← IO.ofExcept (catalog program sections table)
  let idx := watchLight program (tags program sections c)
  let (_,_,items) ← downstream program (idx.graph program) c sections table idx db false true true
  for item in items do
    unless item.status == "PASS" do throw (IO.userError s!"{item.id}: {item.message}")
  for (sc,id) in [(6429,"nagisa_1330"),(6729,"nagisa_1360")] do
    let changed := {c with goals := c.goals.erase id}
    let missing := sections.map fun ch => {ch with edges := ch.edges.filter (·.to != id)}
    let check := fun catalog book => do
      let (_,_,rows) ← downstream program (idx.graph program) catalog book table idx db false false true
      return rows.any (fun r => r.id == s!"{sc}/light/true/meeting/true" && r.status == "ERROR")
    unless (← check changed sections) && (← check c missing) do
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

def affectionTest (p : Program) (c : Catalog) (db : Corpus) : R Unit := do
  let some root := (db.atSite (← atLine p 4505 184))[0]? | throw "missing confession checkpoint"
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

private def lunchDefUseTest (p : Program) (c : Catalog) (db : Corpus) : R Nat := do
  let ch := c.chapters["sunohara"]!
  let parent := c.nodes["sunohara_0180"]!
  let card := c.nodes["sunohara_0190"]!
  let (opts,guards) ← historyAnchors p c card
  let g := guards[0]!
  let writer ← atLine p 6421 238
  let paths := db.atSite g.cursor
  let lookup := db.atSite
  let evidence ← precedingChoice p c card false (lookup)
  let steps := evidence.steps
  discard <| conditionEvidence p c ch parent parent.conditionRef.get!
    (({} : Std.HashMap String (R Evidence)).insert card.id (.ok evidence)) (lookup)
  let other := {opts[0]! with action := some (.choose 1)}
  let wrong ← atLine p 6421 379
  if (defUseWitness p opts opts[0]! g wrong paths #[]).isSome ||
      (defUseWitness p opts other g writer paths #[]).isSome then
    throw "unrelated write or opposite lunch option accepted"
  let some origin := paths.findSome? (fun path => do
    let (_,mem) ← withHistoryMoves p {names := path.state.names} {} path.moves
    let (origin,i) ← lastVisit opts mem.current
    guard (i == 0)
    return origin) | throw "missing physical lunch menu"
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
def referenceTests (sections : Array Guide.Section) (table : Guide.Menus) (db : Corpus) : IO Unit := do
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
  IO.println s!"page 39 lunch choice and condition: {← IO.ofExcept (lunchDefUseTest p c db)} checked actions"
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
  IO.ofExcept (affectionTest p c db)
  let lookup := db.atSite
  for id in ["apr25_0030","apr26_0040","fuuko_0060","fuuko_1430","apr24_0650"] do
    let n := c.nodes[id]!
    for skipped in [false,true] do
      match precedingChoice p c n skipped lookup with
      | .ok evidence => IO.println s!"{id} skipped={skipped}: {evidence.steps} checked actions"
      | .error msg => throw (IO.userError s!"{id} skipped={skipped}: {msg}")
  for id in ["apr19_0400","apr19_0410"] do
    let evidence ← IO.ofExcept (precedingChoice p c c.nodes[id]! false lookup)
    IO.println s!"{id}: {evidence.steps} checked actions through the lunch gate"
  let n := c.nodes["tomoyo_0900"]!
  let some ref := n.conditionRef | throw (IO.userError "missing Misae clear reference")
  let chapter := (sections.find? (·.sectionId == "tomoyo")).get!
  discard <| IO.ofExcept (conditionEvidence p c chapter n ref {} lookup)
  if (conditionEvidence p c chapter n {ref with nodeId := "misae_0150"} {} lookup).isOk then
    throw (IO.userError "Misae bad ending accepted as the source of the clear flag")
  let opposite := c.nodes["apr25_0040"]!
  if (precedingChoice p c opposite true lookup).isOk then
    throw (IO.userError "the confession branch accepted a skipped menu")

set_option compiler.extract_closed false in
def endingCardTests (sections : Array Guide.Section) (table : Guide.Menus) (db : Corpus) : IO Unit := do
  let p := program
  let c ← IO.ofExcept (catalog p sections table)
  let chapter := (sections.find? (·.sectionId == "yukine")).get!
  for e in chapter.edges do
    if e.endingWitness.isNone then continue
    let (cert,_) ← IO.ofExcept (edgeFromTrace p c chapter db e.fromId e.to)
    IO.ofExcept (validateEnding p c e cert)
    if e.to == "yukine_0610" then
      let swapped := {c with nodes := c.nodes.insert e.to {c.nodes[e.to]! with presentation := some "bg010"}}
      if (validateEnding p swapped e cert).isOk then
        throw (IO.userError "shared narration at 0444:33 accepted the wrong full presentation")

set_option compiler.extract_closed false in
def kappeiSkippedTest (sections : Array Guide.Section) (table : Guide.Menus) (db : Corpus) : IO Unit := do
  let p := program
  let c ← IO.ofExcept (catalog p sections table)
  let ch := (sections.find? (·.sectionId == "kappei")).get!
  let lookup := db.atSite
  for (parent,arm,dst) in [("kappei_0020","kappei_0030","kappei_0170"),
      ("kappei_0210","kappei_0230","kappei_0250")] do
    discard <| IO.ofExcept (precedingChoice p c c.nodes[arm]! true (lookup))
    discard <| IO.ofExcept (edgeFromTrace p c ch db parent arm)
    discard <| IO.ofExcept (edgeFromTrace p c ch db arm dst)
    if !(db.edgeHits ch.sectionId parent dst).isEmpty then throw (IO.userError s!"{parent} bypassed its historical branch")
    IO.println s!"{parent} → {arm} → {dst}: checked on the skipped-menu run"
  for id in ["kappei_0040","kappei_0030"] do
    let evidence ← IO.ofExcept (precedingChoice p c c.nodes[id]! false (lookup))
    IO.println s!"{id}: explicit choice on {evidence.steps} checked steps"

/-- A saved refusal never opens the CD conversation. The Ushio clear changes
whether the game enters the scene before returning early. -/
private def yoshinoRepeatTest (p : Program) (c : Catalog) (db : Corpus) (idx : Tags) : IO Unit := do
  let guardPC ← IO.ofExcept (atLine p 6800 10748)
  let inner ← IO.ofExcept (atLine p 7100 1623)
  let menu ← IO.ofExcept (atLine p 7100 1658)
  let (opts,gs) ← IO.ofExcept (historyAnchors p c c.nodes["after_story_0660"]!)
  let (others,yes) ← IO.ofExcept (historyAnchors p c c.nodes["after_story_0650"]!)
  let some g := gs.find? (·.cursor == guardPC) | throw (IO.userError "missing Yoshino refusal guard")
  let some other := yes.find? (·.cursor == guardPC) | throw (IO.userError "missing Yoshino help guard")
  let matchesRefusal := fun clear (path : Path) => Id.run do
    let s := path.state
    unless s.regs.read ⟨.g,55⟩ == 0 && (s.regs.read ⟨.g,35⟩ != 0) == clear do return false
    let some next := path.step p .advance | return false
    let cert := Certificate.mk s.names (expand path.moves) [.advance] next.state
    return opts.any (fun o => savedVisit p opts o g cert) &&
      !(others.any fun o => savedVisit p others o other cert) &&
      (testAt p g).any (fun e => (e.eval s.regs == 0) == clear)
  let some first := (db.atSite guardPC).find? (matchesRefusal false)
    | throw (IO.userError "missing initial Yoshino refusal")
  let graph := idx.graph p
  let stopAt : Observation := ⟨guardPC,none,none,none,0⟩
  -- Complete and re-enter the same saved game using observed After Story inputs.
  let cleared := db.titles.filter (fun t => t.state.regs.read ⟨.g,35⟩ != 0)
  let donors := (inputRuns p idx (cleared.map Trace.ofPath)).runs.filter fun r =>
    r.start.path.moves.head?.any (·.1 == .enter 1)
  let some repeatRun := donors.findSome? (fun donor => do
    let (finish,_,_) := scanInputs p graph idx {donor with start := {path := first}} {} false
    guard (finish.path.state.regs.read ⟨.g,35⟩ != 0)
    let entered ← finish.path.step p (.enter 1)
    let (root,_,_) := scanInputs p graph idx {donor with start := {path := entered}} {} false false stopAt
    guard (root.path.state.cursor == some guardPC && matchesRefusal true root.path)
    return root.path) | throw (IO.userError "missing repeat Yoshino refusal after the Ushio clear")
  for (clear,root) in [(false,first),(true,repeatRun)] do
    let stop := continueFork p root
    let some suffix := (Trace.ofPath stop).afterPrefix root | throw (IO.userError "lost guard prefix")
    let visited := fun pc => PackedReplay.track p (fun pos _ => PackedReplay.before pos pc)
      (fun s seen _ => seen || s.cursor == some pc) root.state false (expand suffix.reverse)
    unless (visited inner).any (fun (_,seen) => seen == clear) &&
        (visited menu).any (fun (_,seen) => !seen) do
      throw (IO.userError "Yoshino refusal entered the wrong scene or opened the CD conversation")

set_option compiler.extract_closed false in
def savedSchoolTest (sections : Array Guide.Section) (table : Guide.Menus)
    (db : Corpus) : IO Unit := do
  let p := program
  let c ← IO.ofExcept (catalog p sections table)
  let idx := tags p sections c
  let pos ← IO.ofExcept (atLine p 6800 10735)
  let dialog ← IO.ofExcept (atLine p 6514 721)
  let some root := (db.atSite dialog).find? (fun path =>
    path.state.regs.read ⟨.f,601⟩ == 0 && path.state.regs.read ⟨.g,56⟩ == 1)
    | throw (IO.userError "missing school save dialog with a different archive")
  for overwrite in [false,true] do
    let some answer := root.step p (.answer overwrite) | throw (IO.userError "illegal school dialog answer")
    let school := continueFork p answer
    let some entered := school.step p (.enter 1) | throw (IO.userError "After Story entry unavailable")
    let (cert,path) ← IO.ofExcept (search p [⟨pos,some .advance,none,none,0⟩] entered)
    let id := if overwrite then "after_story_0580" else "after_story_0570"
    let wrong := if overwrite then "after_story_0570" else "after_story_0580"
    unless school.state.regs.read ⟨.g,56⟩ == (if overwrite then 0 else 1) do
      throw (IO.userError s!"wrong archive after overwrite={overwrite}")
    let sample ← IO.ofExcept (({} : Corpus).add p idx path)
    let evidence ← IO.ofExcept (precedingChoice p c c.nodes[id]! false sample.atSite)
    let steps := evidence.steps
    let (options,_) ← IO.ofExcept (historyAnchors p c c.nodes[id]!)
    let (others,_) ← IO.ofExcept (historyAnchors p c c.nodes[wrong]!)
    let g := (c.goals[id]!)[0]!
    unless steps > 0 && (options.any fun o => savedVisit p options o g cert) &&
        !(others.any fun o => savedVisit p others o g cert) do
      throw (IO.userError "the other school choice matched the loaded run")
    IO.println s!"{id}: overwrite={overwrite}, G56={school.state.regs.read ⟨.g,56⟩}, {steps} steps"
  let lookup := db.atSite
  let mut failed := #[]
  for ch in sections do
    for n in ch.nodes do
      if usesSchoolSave c n then
        match precedingChoice p c n false (lookup) with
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
      unless skipped == (n.includesSkipped == some true) do
        throw (IO.userError s!"{n.id}: declared skip disagrees with the school corpus")
      if skipped then IO.println s!"{n.id}: verified skipped menu"
  let chapters := sections.filter (·.sectionId == "after-story")
  let missing := missingObserved p c chapters db
  unless missing.isEmpty do throw (IO.userError s!"missing school successors: {missing.map (·.id)}")
  let chapter := (chapters.find? (·.sectionId == "after-story")).get!
  for (src,dst) in [("after_story_0610","after_story_0621"),("after_story_0621","after_story_0623"),
      ("after_story_0623","after_story_0640"),("after_story_1750","after_story_1751"),
      ("after_story_1751","after_story_1753"),("after_story_1753","after_story_1770"),
      ("after_story_1810","after_story_1811"),("after_story_1811","after_story_1813"),
      ("after_story_1813","after_story_1831"),("after_story_1831","after_story_1833"),
      ("after_story_1833","after_story_1850"),("after_story_1250","after_story_1260")] do
    discard <| IO.ofExcept (edgeFromTrace p c chapter db src dst)
    let cut := {chapter with edges := chapter.edges.filter fun e => !(e.fromId == src && e.to == dst)}
    unless (missingObserved p c #[cut] db).any (fun f => f.id == src ++ " → " ++ dst) do
      throw (IO.userError s!"missing repeat-run successor {src} → {dst} went undetected")

  yoshinoRepeatTest p c db idx

set_option compiler.extract_closed false in
def successorTest (sections : Array Guide.Section) (table : Guide.Menus)
    (db : Corpus) : IO Unit := do
  let p := program
  let c ← IO.ofExcept (catalog p sections table)
  let chapters := sections.filter fun ch => ["public/apr-18","public/apr-19","public/apr-20","public/apr-21","public/apr-22",
    "tomoyo","kotomi"].contains ch.sectionId
  for (src,dst) in [("tomoyo_0260","tomoyo_0270"),("tomoyo_0270","tomoyo_0280"),
      ("tomoyo_0270","tomoyo_0290"),("tomoyo_0280","tomoyo_0300"),("tomoyo_0290","tomoyo_0330"),
      ("kotomi_0220","kotomi_0230"),("kotomi_0220","kotomi_0240"),("kotomi_0070","kotomi_0170"),
      ("kotomi_0210","kotomi_0250"),("apr21_0090","apr21_0190"),("apr21_0230","apr21_0270"),
      ("apr21_0460","apr21_0521"),("apr21_0521","apr21_0523"),("apr21_0523","apr21_0620"),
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
    discard <| IO.ofExcept (precedingChoice p c c.nodes[id]! false (lookup))
  discard <| IO.ofExcept (precedingChoice p c c.nodes["kotomi_0210"]! true (lookup))
  let publicChapter := (chapters.find? (·.sectionId == "public/apr-21")).get!
  let parent := c.nodes["apr21_0420"]!
  discard <| IO.ofExcept (conditionEvidence p c publicChapter parent parent.conditionRef.get! {} (lookup))
  let differences := missingObserved p c chapters db
  for f in differences do IO.println s!"{f.kind}: {f.id}"
  unless differences.isEmpty do throw (IO.userError "unexpected direct successors in route replay")
  let removed := chapters.map fun ch => {ch with edges := ch.edges.filter fun e =>
    !(e.fromId == "apr21_0523" && e.to == "apr21_0620")}
  unless (missingObserved p c removed db).map (·.id) == #["apr21_0523 → apr21_0620"] do
    throw (IO.userError "deleting the Yoshino bypass did not reproduce the missing successor")

/-- Count physical visits in the last run of a checked prefix. -/
private def visits (p : Program) (path : Path) (pos : Cursor) : Option Nat := do
  let (target,count) ← PackedReplay.track p (fun pc _ => PackedReplay.before pc pos)
    (fun s n a => if a matches .enter _ then 0 else if s.cursor == some pos then n+1 else n)
    {names := path.state.names} 0 (expand path.moves)
  guard (target == path.state)
  return count

private def formations : List (Nat × Nat × Nat × Int × Int × Int) :=
  [(6428,760,0,1,0,0),(6428,666,1,1,0,0),(6428,702,1,1,1,0),
   (6430,2150,1,0,0,1),(6430,3681,1,1,1,0)]

/-- The extra observation sites index the finished production replays for VM
formation assertions. Only the declarations are supplied to discovery. -/
def guideRegressionCorpus (sections : Array Guide.Section) (table : Guide.Menus)
    (corpus : Option System.FilePath := none) : IO Corpus := do
  let c ← IO.ofExcept (catalog program sections table)
  let idx := watchLight program (tags program sections c)
  let mut sites := idx.sites
  for (sc,line,_) in formations do
    sites := sites.insertIfNew (← IO.ofExcept (atLine program sc line)) #[]
  let read := Corpus.read program (idx.withSites sites)
  if let some file := corpus then return ← read file
  IO.FS.withTempDir fun dir => do
    let file := dir / "guide-corpus.json"
    discard <| verifyBook sections table {saveCorpus := some file}
    read file

private def basketballFormationTest (p : Program) (db : Corpus) : IO Unit := do
  let area ← IO.ofExcept (atLine p 6428 769)
  let room ← IO.ofExcept (atLine p 6428 2899)
  unless (db.atSite area).any (fun path => visits p path area == some 3 &&
      visits p path room == some 2) do
    throw (IO.userError "third old-building visit did not return to the area menu")
  let recruit ← IO.ofExcept (atLine p 6428 578)
  for (sc,line,times,nagisa,akio,yoshino) in formations do
    let pos ← IO.ofExcept (atLine p sc line)
    unless (db.atSite pos).any (fun path =>
        let regs := path.state.regs
        regs.read ⟨.f,829⟩ == nagisa && regs.read ⟨.f,828⟩ == akio &&
          regs.read ⟨.f,831⟩ == yoshino && visits p path recruit == some times) do
      throw (IO.userError s!"wrong basketball formation at {sc}:{line}")
  unless db.titles.any (fun t => t.state.regs.read ⟨.g,15⟩ == 1 &&
      t.state.regs.read ⟨.g,0⟩ > 0) do throw (IO.userError "missing reachable Yukimura award")

private def coachHistoryTest (p : Program) (c : Catalog) (idx : Tags) (pool : Corpus) : IO Unit := do
  let card := c.nodes["nagisa_1500"]!
  let (options,guards) ← IO.ofExcept (historyAnchors p c card)
  let pos ← IO.ofExcept (atLine p 6430 959)
  let executes := fun (path : Path) skip => (path.step p .advance).any fun next =>
    guards.any fun g => options.any fun o => choiceProof p options o g
      ⟨path.state.names,expand path.moves,[.advance],next.state⟩ skip
  -- Vary only the invitation and refusal in an observed run. Both forks
  -- retain the donor's other inputs and must converge at the same VM state.
  let invite ← IO.ofExcept (atLine p 6426 1191)
  let refuse ← IO.ofExcept (atLine p 6426 1216)
  let graph := idx.graph p
  let stopAt : Observation := ⟨pos,none,none,none,0⟩
  let runs := (inputRuns p idx pool.traces).runs
  let some (refused,skipped) := runs.findSome? (fun run => do
    guard (run.tape.contains invite)
    let branch := fun i =>
      let tape := (run.tape.insert invite #[.choose i]).insert refuse #[.choose 1]
      (scanInputs p graph idx {run with tape} {} false false stopAt).1.path
    let a := branch 0
    guard (a.state.cursor == some pos && executes a false)
    let b := branch 1
    guard (b.state == a.state && executes b true)
    return (← a.step p .advance, ← b.step p .advance))
    | throw (IO.userError "missing converged refusal and skipped histories")
  for order in [[refused,skipped],[skipped,refused]] do
    let mut db : Corpus := {}
    for path in order do db ← IO.ofExcept (db.add p idx path)
    unless (db.atSite pos).size == 2 do throw (IO.userError "lost one of the two converged histories")
    for skip in [true,false] do
      let found := (db.atSite pos).any fun path => (path.step p .advance).any fun next =>
        let cert := Certificate.mk .steamDefault (expand path.moves) [.advance] next.state
        guards.any fun g => options.any fun o => choiceProof p options o g cert skip
      unless found do throw (IO.userError s!"Yukimura pool lacks evidence for skipped={skip}")
      discard <| IO.ofExcept (precedingChoice p c card skip (db.atSite))

set_option compiler.extract_closed false in
def basketballTest (sections : Array Guide.Section) (table : Guide.Menus) (db : Corpus) : IO Unit := do
  let p := program
  let c ← IO.ofExcept (catalog p sections table)
  let chapters := sections.filter fun ch => ch.sectionId == "nagisa"
  let idx := tags p chapters c
  basketballFormationTest p db
  coachHistoryTest p c idx db
  for ch in chapters do
    for e in ch.edges do
      let (cert,_) ← IO.ofExcept ((edgeFromTrace p c ch db e.fromId e.to).mapError (fun why => s!"{e.id}: {why}"))
      discard <| IO.ofExcept (validateEnding p c e cert)
  let missing := missingObserved p c chapters db
  for f in missing do IO.println s!"{f.kind}: {f.id}"
  unless missing.isEmpty do throw (IO.userError "unexpected successor in basketball replay")
  let cut := chapters.map fun ch => {ch with edges := ch.edges.filter fun e =>
    !(e.fromId == "nagisa_0320" && e.to == "nagisa_0300")}
  unless (missingObserved p c cut db).map (·.id) == #["nagisa_0320 → nagisa_0300"] do
    throw (IO.userError "old building repeat edge went undetected")
  IO.println s!"Checked {chapters.foldl (fun n ch => n + ch.edges.size) 0} basketball and Nagisa edges."

private def directEdge (p : Program) (c : Catalog) (chapter : Guide.Section) (src dst : String) : R Certificate := do
  let candidates ← objectives c [src,dst]
  let idx := sectionIndex c chapter
  let sources := c.goals[src]?.getD #[]
  let targets := c.goals[dst]?.getD #[]
  unless sources.any (fun a => targets.any fun b => directCoverage c chapter a b) do
    throw s!"incomplete intermediate card coverage in {chapter.sectionId}"
  for goals in candidates do
    if let .ok (cert,_) := search p goals then
      if acceptsEdge p c chapter src dst idx cert then return cert
  throw s!"no direct successor witness for {src} → {dst}"

private def missingMenuEdges (c : Catalog) (book : Array Guide.Section) : Array (String × String) :=
  let edges := Std.HashSet.ofList <| book.toList.flatMap fun chapter =>
    chapter.edges.toList.map fun e => (e.fromId,e.to)
  c.menuPairs.filter (!edges.contains ·)

/-- The April 15 counter is not a guide outcome. Check its three source
writes on legal runs without adding any seed to verification. -/
private def rapUnlockTest (p : Program) (c : Catalog) : IO Unit := do
  let gate ← IO.ofExcept (atLine p 414 720)
  let menu ← IO.ofExcept (atLine p 414 722)
  -- The player has already reached the morning scene but can still leave before the unlock.
  let early ← IO.ofExcept (atLine p 415 311)
  let morning ← IO.ofExcept (atLine p 415 375)
  let count := fun (s : State) => s.regs.read ⟨.g,20⟩
  let step := fun (s : State) (a : Action) => match transition p s a with
    | some next => pure next
    | none => throw (IO.userError s!"rap replay: illegal {repr a} at {repr s.cursor}")
  let through := fun (start : State) (stop : Cursor) => do
    let mut s := start
    let mut writes : Array (Nat × Nat × Int × Int) := #[]
    for _ in [:2000] do
      if s.cursor == some stop then return (s,writes)
      let some pos := s.cursor | throw (IO.userError "rap replay returned to title early")
      let some ins := p.fetch pos | throw (IO.userError "rap replay missed an instruction")
      let a := match ins.op with
        | .menu .. => .choose (if pos == menu then 1 else 0)
        | .dialog _ => .answer false
        | _ => .advance
      let next ← step s a
      if count s != count next then writes := writes.push (pos.scene,ins.line,count s,count next)
      s := next
    throw (IO.userError s!"rap replay did not reach {repr stop}")
  let gateFrom := fun (title : State) (unlocked : Bool) => do
    let (s,writes) ← through (← step title (.enter 0)) gate
    let acceptsBranch := fun id => (c.goals[id]?.getD #[]).any (fun o => o.matches s .advance)
    unless writes.isEmpty && (count s > 0) == unlocked &&
        acceptsBranch "apr14_0060" == unlocked && acceptsBranch "apr14_0070" == !unlocked do
      throw (IO.userError "April 14 guide branches disagree with the rap unlock")
    let next ← step s .advance
    unless (next.cursor == some menu) == unlocked do
      throw (IO.userError "April 14 rap menu was reached on the wrong branch")
    return next
  let (interrupted,writes) ← through (← gateFrom {} false) early
  unless writes.isEmpty do throw (IO.userError "rap counter changed before April 15")
  let restart ← step interrupted .interrupt
  let (first,writes) ← through (← gateFrom restart false) morning
  unless writes == #[(415,314,0,1)] do throw (IO.userError "April 15 did not unlock the rap")
  let mut title ← step first .interrupt
  for n in [1:8] do
    let (last,writes) ← through (← gateFrom title true) morning
    let expected : Array (Nat × Nat × Int × Int) := #[(415,367,Int.ofNat n,Int.ofNat (n+1))]
    let expected := if n == 7 then expected.push (415,370,8,1) else expected
    unless writes == expected do throw (IO.userError s!"rap counter replay failed for version {n}")
    title ← step last .interrupt
    unless count title == (if n == 7 then 1 else Int.ofNat (n+1)) do
      throw (IO.userError "rap counter did not persist at the title")
  let _ ← gateFrom title true
  IO.println "Checked the April 14 rap unlock, early restart and all seven versions."

set_option compiler.extract_closed false in
def historyTest (sections : Array Guide.Section) (table : Guide.Menus) : IO Unit := do
  let p := program
  let c ← IO.ofExcept (catalog p sections table)
  rapUnlockTest p c
  let opts ← IO.ofExcept (objectives c ["apr14_0030","apr14_0100"])
  let first := opts.head!
  let db ← initialCorpus (tags p sections c)
  let some start := db.titles.find? (fun path => path.state.regs.read ⟨.g,20⟩ == 1)
    | throw (IO.userError "missing repeat title for the April choices")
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
  let chapter ← IO.ofExcept <| (sections.find? (·.sectionId == "public/apr-14")).elim (.error "missing section") pure
  let cards := sectionCards c chapter
  if checkDirect p cards first[0]! first[1]! cert then
    throw (IO.userError "intervening condition accepted as a direct successor")
  for (src,dst) in [("apr14_0010","apr14_0020"),("apr14_0020","apr14_0030"),
      ("apr14_0050","apr14_0070")] do
    discard <| IO.ofExcept (directEdge p c chapter src dst)
  for (src,dst) in [("apr14_0010","apr14_0030"),("apr14_0030","apr14_0070")] do
    if (directEdge p c chapter src dst).isOk then throw (IO.userError s!"skipped parent between {src} and {dst}")
  let unbound := {chapter with nodes := chapter.nodes.map fun n =>
    if ["apr14_0050","apr14_0070"].contains n.id then {n with scriptPoints := none} else n}
  let incomplete ← IO.ofExcept (catalog p (sections.map fun ch =>
    if ch.sectionId == chapter.sectionId then unbound else ch) table)
  if (directEdge p incomplete unbound "apr14_0030" "apr14_0110").isOk then
    throw (IO.userError "unbound intermediate cards permitted a fictitious direct edge")
  let removed := sections.map fun ch => {ch with edges := ch.edges.filter fun e =>
    !(e.fromId == "apr14_0020" && e.to == "apr14_0030")}
  unless missingMenuEdges c sections == #[] &&
      missingMenuEdges c removed == #[("apr14_0020","apr14_0030")] do
    throw (IO.userError "missing menu successor was not detected")
  let deleted := sections.map fun ch => {ch with edges := ch.edges.filter fun e =>
    !(e.fromId == "apr14_0020" && e.to == "apr14_0040")}
  let truncated := {table with bindings := table.bindings.map fun m =>
    if m.scriptMenuId == "0414:697" then {m with choices := m.choices.filter (·.index != 1)} else m}
  if (catalog p deleted truncated).isOk then
    throw (IO.userError "removing both the game option mapping and its guide edge passed")
  IO.println s!"Rap path: {cert.history.length} setup steps, {cert.actions.length} in one run."

end Clannad.Verify
