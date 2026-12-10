import Clannad.Hidden
import Clannad.Verify.Persistent
import Clannad.Verify.Task

namespace Clannad.Verify
open Generated Solver Lean

private structure BranchVisit where
  prefixMoves : List Action
  action : Action
  arity : Nat

/-- Consume only the suffix actually recorded after this reachable prefix. -/
private def savedArm (p : Program) (root : Path) (moves : Moves) (stop : ArmStop)
    (marker : Option Cursor) (throughStop : Bool) : Option (Arm × List BranchVisit) := Id.run do
  let mut arm : Arm := ⟨root,[],none⟩
  let mut visits := []
  let mut decisions := []
  for (a,n) in moves do
    let mut left := n
    while left > 0 do
      let reached := stop.matches arm.path.state
      if reached && !throughStop then return some (arm,visits)
      let some pos := arm.path.state.cursor | return none
      if a == .advance then
        let boundary := if reached then 1 else stop.room pos left
        let skip := min boundary (p.narrationRoom pos)
        if skip > 0 then
          arm := arm.afterNarrations pos skip marker
          if reached then return some (arm,visits)
          left := left-skip
          continue
      let some ins := p.fetch pos | return none
      let arity := match ins.op with
        | .menu _ opts => opts.size
        | .dialog _ | .skillInput _ => 2
        | _ => 0
      if a == .interrupt || (a matches .enter _) then return none
      if arity > 0 then
        visits := ⟨decisions,a,arity⟩ :: visits
        decisions := a :: decisions
      let some path := arm.path.step p a | return none
      let choices := match a with | .choose i => (pos,i)::arm.decisions | _ => arm.decisions
      let suffix := if marker == some pos then some [pos] else arm.suffix.map (pos :: ·)
      arm := ⟨path,choices,suffix⟩
      left := left-1
      if reached then return some (arm,visits)
  if !throughStop && stop.matches arm.path.state then return some (arm,visits)
  return none

def savedArms (p : Program) (corpus : Corpus) (root : Path) (stop : ArmStop)
    (marker : Option Cursor) (exhaustive := true) (throughStop := false) : R (Array Arm) := do
  let mut arms := #[]
  let mut unique : Std.HashSet (List Action) := {}
  let mut branches : Std.HashMap (List Action) (Std.HashSet Action × Nat) := {}
  for trace in corpus.traces do
    let some suffix := trace.afterPrefix root | continue
    let some (arm,visits) := savedArm p root suffix stop marker throughStop | continue
    let key := visits.map (·.action)
    if unique.contains key then continue
    unique := unique.insert key
    arms := arms.push arm
    for visit in visits do
      let (seen,_) := branches[visit.prefixMoves]?.getD ({},0)
      branches := branches.insert visit.prefixMoves (seen.insert visit.action,visit.arity)
  if arms.isEmpty then
    throw "saved corpus is missing a completed arm from the shared checkpoint (no arm)"
  if exhaustive then
    let missing := branches.toList.filter fun (_,seen,arity) => seen.size != arity
    unless missing.isEmpty do
      let detail := missing.map (fun (_,seen,arity) => s!"{seen.size}/{arity}")
      throw s!"saved corpus is missing a completed arm from the shared checkpoint (options seen/arity: {String.intercalate ", " detail})"
  return arms

/-- Keep a real checker error next to the report row that swallowed it. A
candidate group note is explicitly labelled with its root position and is never
treated as this row's own error. -/
def hiddenMenuMessage (seen : Bool) (lastError : Option String)
    (groupNote : Option String := none) : String :=
  let message := if seen then "checked the downstream branches from a shared legal prefix"
    else appendLastError "no checked downstream comparison for this menu arm" lastError
  match groupNote with
  | some note => s!"{message} ({note})"
  | none => message

/-- Ordinary hidden menus read the arm-group error for their exact root
`(scene,line)`. The 6428 checkpoint is gated by the strategy inventory, so it
prefers that real failure reason when present. -/
def hiddenMenuLastError (groupErrors : Std.HashMap (Nat × Nat) (Option String))
    (strategyError : Option String) (scene line : Nat) : Option String :=
  let exact := groupErrors[(scene,line)]?.getD none
  if scene == 6428 then
    match strategyError with | some error => some error | none => exact
  else exact

/-- A nested menu cannot prove which same-scene group owns it. Report the
same-scene root positions instead of assigning one group's error to this row. -/
def hiddenMenuGroupNote (groupErrors : Std.HashMap (Nat × Nat) (Option String))
    (scene : Nat) : Option String :=
  let failures := groupErrors.toList.filterMap fun ((rootScene,line),error) =>
    if rootScene == scene then error.map fun message => (line,message) else none
  match failures with
  | [] => none
  | [(line,message)] => some s!"candidate group at {scene}:{line}: {message}"
  | entries => some <| "candidate groups " ++ String.intercalate ", "
      (entries.map fun (line,message) => s!"{scene}:{line}: {message}")

/-- A real ERROR outcome is a stronger, later failure than the last arm-replay
error, so the 6428 hidden menus must point at it first. -/
def strategyFailure (results : Array Finding) (fallback : Option String) : Option String :=
  match results.find? (·.status == "ERROR") with
  | some row => some row.message
  | none => fallback

/-- Keep a real checker error next to the report row that swallowed it. -/
def strategyGate (results : Array Finding) (empty : Bool) (lastError : Option String := none) :
    Array Finding × Bool :=
  let results := if results.isEmpty then
    let message := "no checked strategy fork with the required inventory"
    #[false,true].map fun i => finding "hiddenOutcome"
      (s!"6429/light/{!empty && i}/meeting/{i}" ++ (if empty then "/empty" else ""))
      "EVIDENCE_GAP" (appendLastError message lastError) none
    else results
  (results,results.all (·.status == "PASS"))

/-- Replay the current playthrough and compare the guide's event and incoming
branch with the actual durable flag write, inventory debit and subsequent meeting. -/
def lightOutcome (p : Program) (c : Catalog) (book : Array Guide.Section) (path : Path)
    (sc : Nat) (spent : Bool) (met := spent) : R Nat := do
  let (flagLine,orbLine,meetingLine,arm,id) := if sc == 6429 then
    (413,414,543,"p53_box_6_3","p53_box_7_1") else (321,322,463,"p53_box_8_0","p53_box_9_0")
  let flag ← atLine p sc flagLine
  let orb ← atLine p sc orbLine
  let meeting ← atLine p sc meetingLine
  let some chapter := book.find? (·.sectionId == "nagisa/51") | throw "missing Nagisa chapter"
  unless chapter.edges.any (fun e => e.fromId == arm && e.to == id) do
    throw s!"missing declared light outcome {arm} → {id}"
  let some card := c.nodes[id]? | throw s!"missing light event {id}"
  let sites := (c.goals[id]?.getD #[]).map (mappedSite c card)
  unless sites.size == 1 && sites[0]!.site.cursor == orb do
    throw s!"{id} does not identify the inventory write at {sc}:{orbLine}"
  let some branch := c.nodes[arm]? | throw s!"missing light condition outcome {arm}"
  let guards := (c.goals[arm]?.getD #[]).map (mappedSite c branch)
  let mut s : State := {names := path.state.names}
  let mut mem := ({} : Choices)
  let mut events := (#[] : Array Nat)
  let watched := #[flag,orb,meeting] ++ guards.map (·.site.cursor)
  let mut steps := 0
  for (a,count) in path.moves.reverse do
    steps := steps+count
    let mut left := count
    while left > 0 do
      if a == .advance then
        if let some pos := s.cursor then
          let room := min left (p.narrationRoom pos)
          if room > 0 then
            let n := watched.foldl (fun n pc => PackedReplay.before pos pc n) room
            if n > 0 then
              s := s.afterNarrations pos n
              left := left-n
              continue
      let some t := transition p s a | throw "illegal action in hidden outcome witness"
      if a matches .enter _ then events := #[]
      if guards.any (fun g => g.matches s a mem) then events := events.push 0
      if s.cursor == some flag then
        unless s.regs.read ⟨.g,32⟩ == 0 && t.regs.read ⟨.g,32⟩ == 1 do throw "missing persistent spend flag"
        events := events.push 1
      if s.cursor == some orb then
        unless sites[0]!.matches s a mem && s.regs.read ⟨.g,0⟩ > 0 &&
            t.regs.read ⟨.g,0⟩ == s.regs.read ⟨.g,0⟩ - 1 do throw s!"{id}: missing orb debit"
        events := events.push 2
      if s.cursor == some meeting then
        unless s.regs.read ⟨.f,29⟩ == 0 && t.regs.read ⟨.f,29⟩ == 1 do throw "missing meeting event"
        events := events.push 3
      mem := recordChoice p mem s a
      s := t
      left := left-1
  unless s == path.state && events == ((if spent then #[0,1,2] else #[]) ++ (if met then #[3] else #[])) do
    throw s!"{id}: wrong downstream events on the replay"
  return steps

def outcomeFinding (p : Program) (c : Catalog) (book : Array Guide.Section) (path : Path)
    (sc : Nat) (spent : Bool) (met := spent) : Finding :=
  let key := s!"{sc}/light/{spent}/meeting/{met}"
  match lightOutcome p c book path sc spent met with
  | .ok steps => finding "hiddenOutcome" key "PASS"
      "verified the event card against both inventory writes and the meeting" (some steps)
  | .error msg => finding "hiddenOutcome" key "ERROR" msg none

/-- The physical debit, flag and meeting must all occur in the current
playthrough. An existing G32 from a previous entry cannot qualify a guide error. -/
def spendSequence (p : Program) : R (List Observation) := do
  let changed := fun sc line reg (before : Expr) => do
    let pos ← atLine p sc line
    let some (.set k value) := (p.fetch pos).map Instr.op | throw "missing source write"
    unless k == reg do throw "wrong register at light outcome"
    let expected := if k == ⟨.g,0⟩ then Expr.bin .sub (.read k) (.lit 1) else .lit 1
    return Observation.mk pos (some .advance) none (some (.bin .and before (.bin .eq value expected),true)) 0
  let once := fun k => Expr.bin .eq (.read k) (.lit 0)
  return [← changed 6729 321 ⟨.g,32⟩ (once ⟨.g,32⟩),
    ← changed 6729 322 ⟨.g,0⟩ (.bin .gt (.read ⟨.g,0⟩) (.lit 0)),
    ← changed 6729 463 ⟨.f,29⟩ (once ⟨.f,29⟩)]

private def inCurrentRun (p : Program) (goals : List Observation) (path : Path) : Bool :=
  let moves := expand path.moves
  let run := moves.reverse.takeWhile (fun a => !(a matches .enter _))
  checkCertificate p goals ⟨path.state.names,moves.take (moves.length-run.length),run.reverse,path.state⟩

def secondLightFinding (p : Program) (c : Catalog) (book : Array Guide.Section) (db : Corpus) : Finding := Id.run do
  let gap := fun msg => finding "hiddenOutcome" "6729/light/true/meeting/true" "EVIDENCE_GAP" msg none
  let .ok goals := spendSequence p | return gap "missing source mapping for the second debit and meeting"
  for (path,_hit) in db.atSiteHits goals.getLast!.cursor do
    let some next := path.step p .advance | continue
    if inCurrentRun p goals next then return outcomeFinding p c book next 6729 true true
  return gap "no checked second light debit and meeting in the current run"

def watchLight (p : Program) (idx : Tags) : Tags := Id.run do
  let .ok goals := spendSequence p | return idx
  let pos := goals.getLast!.cursor
  return idx.withSites (idx.sites.insert pos (idx.sites[pos]?.getD #[]))

def strategyInventories (p : Program) : Array (Bool × Observation) := Id.run do
  let .ok pos := atLine p 6428 4542 | return #[]
  return #[false,true].map fun empty =>
    let guard := Expr.bin .and (.bin .eq (.read ⟨.g,2⟩) (.lit 1))
      (.bin .and (.bin .eq (.read ⟨.g,32⟩) (.lit 0))
        (.bin (if empty then .eq else .gt) (.read ⟨.g,0⟩) (.lit 0)))
    (empty,⟨pos,some (.choose 0),none,some (guard,true),0⟩)

private def savedLightArms (p : Program) (db : Corpus) (root : Path) : R (Array Path) := do
  let joinPoint ← atLine p 6429 569
  let arms ← savedArms p db root (.cursors [joinPoint]) none false true
  [0,1].toArray.mapM fun i => do
    let some arm := arms.find? (fun a => a.decisions.getLast?.map Prod.snd == some i &&
      (checkLightArm root a.path i).isOk) | throw "missing strategy arm in saved corpus"
    return arm.path

/-- Persist every newly replayed arm when this pass owns corpus discovery. -/
private def addArms (p : Program) (idx : Tags) (db : Corpus) (discover : Bool)
    (arms : Array Path) : IO Corpus := do
  unless discover do return db
  let mut db := db
  for arm in arms do db ← IO.ofExcept (db.add p idx arm)
  return db

structure Downstream where
  groups : Std.HashSet (Nat × Nat) := {}
  seen : Std.HashSet (Cursor × Nat) := {}
  strategies : Std.HashMap Bool (Array Finding) := {}
  second : Option Finding := none
  partners : Std.HashMap String (Array Nat) := {}
  deriving Inhabited

def downstream (p : Program) (graph : Graph) (c : Catalog) (book : Array Guide.Section)
    (menuPages : Array Guide.Page) (idx : Tags) (initial : Corpus) (discoverArms : Bool)
    (needMenus needLights : Bool) (previous : Downstream := {}) : IO (Corpus × Downstream × Array Finding) := do
  let mut db := initial
  let mut cache := previous
  let hidden := if needMenus then menuPages.flatMap (·.hiddenMenus) else #[]
  let requiresScene := fun sc => hidden.any fun m => (sceneId m.scene).toOption == some sc
  let mut rows := #[]
  let mut groupErrors : Std.HashMap (Nat × Nat) (Option String) := {}
  let replayArms : ArmReplay := if discoverArms then fun start stop marker => walkArms p start stop marker else fun root stop marker =>
    savedArms p initial root stop marker
  let mut groups : Array ((Nat × Nat) × (Path → R (Array Arm))) := #[
    ((7500,1243),fun root => misaeArmsAt p root replayArms),((555,283),fun root => bookArmsAt p root replayArms)]
  for join in localJoins do
    groups := groups.push (join.position,fun path => do
      let next ← atLine p join.nextMenu.1 join.nextMenu.2
      let arms ← replayArms path (.cursors [next]) none
      localAgreement p graph c join arms
      return arms)
  for ((sc,line),check) in groups do
    if cache.groups.contains (sc,line) || !requiresScene sc then continue
    let pos ← IO.ofExcept (atLine p sc line)
    let paths := db.atSite pos
    if paths.isEmpty then groupErrors := groupErrors.insert (sc,line) (some "no reachable checkpoint candidates")
    let mut lastError : Option String := none
    let mut checked := false
    for path in paths do
      match check path with
      | .error err => lastError := some err
      | .ok arms =>
        db ← addArms p idx db discoverArms (arms.map (·.path))
        -- The complete same-root arm group supports every menu in it, including
        -- an arm which is not itself a displayed guide option.
        for arm in arms do
          for opt in arm.decisions do
            cache := {cache with seen := cache.seen.insert opt}
        cache := {cache with groups := cache.groups.insert (sc,line)}
        checked := true
        break
    unless checked do
      groupErrors := groupErrors.insert (sc,line) (some (lastError.getD "no reachable checkpoint candidates"))
  let strategy ← IO.ofExcept (atLine p 6428 4542)
  let mut checkedStrategy := true
  let mut strategyErrors : Std.HashMap Bool (Option String) := {}
  for empty in [true,false] do
    unless needLights || requiresScene 6428 do break
    if let some previous := cache.strategies[empty]? then
      rows := rows ++ previous
      continue
    let mut results := #[]
    let mut strategyError : Option String := none
    let mut candidates := 0
    for path in db.atSite strategy do
      let regs := path.state.regs
      unless regs.read ⟨.g,2⟩ == 1 && regs.read ⟨.g,32⟩ == 0 &&
          (regs.read ⟨.g,0⟩ == 0) == empty do continue
      candidates := candidates + 1
      match (if discoverArms then lightArmsAt p path
        else savedLightArms p initial path) with
      | .error err => strategyError := some err
      | .ok arms =>
        db ← addArms p idx db discoverArms arms
        for (i,arm) in arms.toList.enum do
          let f := outcomeFinding p c book arm 6429 (!empty && i == 1) (i == 1)
          results := results.push {f with id := f.id ++ (if empty then "/empty" else "")}
        break
    let localError := if candidates == 0 then some "no reachable checkpoint prefix carries this inventory"
      else strategyError
    let (groupRows,checked) := strategyGate results empty localError
    let failure := strategyFailure results localError
    strategyErrors := strategyErrors.insert empty failure
    if checked then
      cache := {cache with strategies := cache.strategies.insert empty results}
    else checkedStrategy := false
    rows := rows ++ groupRows
  if checkedStrategy && requiresScene 6428 then
    -- Both inventory groups share this checkpoint. A fully checked pair is
    -- enough to gate its hidden menus; no trace provenance is retained.
    cache := {cache with seen := (cache.seen.insert (strategy,0)).insert (strategy,1)}
  if needLights then
    let second := match cache.second with
      | some row => row
      | none => secondLightFinding p c book db
    rows := rows.push second
    if second.status == "PASS" then cache := {cache with second := some second}
  let strategyError := match strategyErrors[true]?.getD none with
    | some error => some error
    | none => strategyErrors[false]?.getD none
  let menus := gameMenus p
  for page in menuPages do
    unless needMenus do break
    for m in page.hiddenMenus do
      let sc ← IO.ofExcept (sceneId m.scene)
      let pos ← IO.ofExcept (atLine p sc m.menuLine)
      for opt in m.choices do
        let key := s!"{m.scriptMenuId}/{opt.index}"
        let seen := cache.seen.contains (pos,opt.index)
        let lastError := hiddenMenuLastError groupErrors strategyError sc m.menuLine
        let groupNote := if lastError.isNone && sc != 6428 then hiddenMenuGroupNote groupErrors sc else none
        rows := rows.push (finding "hiddenMenu" key
          (if seen then "PASS" else "EVIDENCE_GAP") (hiddenMenuMessage seen lastError groupNote) none)
    for m in page.menus do
      for v in m.variants.getD #[] do
        let sc ← IO.ofExcept (sceneId m.scene)
        let key := m.scriptMenuId ++ "/" ++ v.id
        let mut proved := cache.partners[key]?.getD #[]
        if proved.isEmpty then
          if let #[site] := menus.filter (fun x => x.cursor.scene == sc && exactOptions x.choices v.choices) then
            for path in db.atSite site.cursor do
              let .ok arms := partnerArmsAt p site v path replayArms | continue
              db ← addArms p idx db discoverArms (arms.map (·.path))
              for arm in arms do proved := proved.push arm.decisions.head!.2
              cache := {cache with partners := cache.partners.insert key proved}
              break
        for opt in v.choices do
          let key := s!"{v.id}/{opt.index}"
          rows := rows.push (if proved.contains opt.index then
            finding "partner" key "PASS"
              "checked the final shot and route dispatch" none
          else finding "partner" key "EVIDENCE_GAP"
            "no checked dispatch from this roster" none)
  return (db,cache,rows)

/-- The checked witness for one physical menu option: the exact interval that
the corpus recorded executing that option, extracted and replayed. Merely
booking a trace number, or a checkpoint at the menu that never chose this
option, is not evidence. Read mode therefore keeps unexecuted options as gaps. -/
def menuChoiceWitness? (p : Program) (db : Corpus) (menu : Cursor) (index : Nat) :
    Option Certificate := do
  let hit ← db.choiceHits[(menu,index)]?
  let cert ← (extract db p hit).toOption
  guard (cert.actions == [.choose index])
  let option : Observation := ⟨menu,some (.choose index),none,none,0⟩
  guard (checkCertificate p [option] cert)
  return cert

/-- The first return after a recorded menu option must pop exactly the caller
that was on the stack when the menu was presented. Only ordinary automatic
advances may occur in between: a retry-menu presentation, another player choice
or an interrupt cannot stand in for this option's own exit. This is a witness
for one recorded reachable run, not a claim about every eligible entry. -/
private def firstCallerReturn (p : Program) (depth : Nat) (caller : Cursor)
    (tail : List Cursor) (start : State) (steps : Nat) :
    List Action → Option (Cursor × Cursor × Nat)
  | [] => none
  | a :: rest =>
    if a != .advance then none else
    match start.cursor with
    | none => none
    | some site =>
      match transition p start a with
      | none => none
      | some next =>
        if next.stack.length < depth then
          match p.fetch site with
          | some ins =>
            if ins.op == .ret && next.cursor == some caller && next.stack == tail then
              some (site,caller,steps+1)
            else none
          | none => none
        else firstCallerReturn p depth caller tail next (steps+1) rest

/-- Replay the recorded continuation of one menu option until it returns to the
caller. The returned cursor pair is the return instruction and the caller. -/
def menuExitWitness? (p : Program) (db : Corpus) (menu : Cursor) (index : Nat) :
    Option (Cursor × Cursor × Nat) := do
  let cert ← menuChoiceWitness? p db menu index
  let some caller := cert.target.stack.head? | none
  let hit ← db.choiceHits[(menu,index)]?
  let trace ← db.traces[hit.trace]?
  let total := trace.moves.foldl (fun n (_,count) => n+count) 0
  guard (hit.stop ≤ total)
  firstCallerReturn p cert.target.stack.length caller cert.target.stack.tail
    cert.target 0 (trace.slice hit.stop total)

/-- The page 49 continue option exits the Fuuko prank menu. The manuscript and
both localized guides say the menu is left; the script's option 4 branch runs
through automatic narration to the subroutine return. The page and source
position bind the obligation even if the menu id is renamed or removed, and the
expected outcome lives here as well as in the menu data so deleting the field
cannot remove the claim. -/
private def page49MenuCursor (p : Program) (page : Guide.Page) : Except String Cursor := do
  let menus := page.menus ++ page.referencedMenus
  let some menu := menus.find? fun m => m.scene == "seen1006.ss" && m.menuLine == 52
    | throw "missing page 49 menu at seen1006.ss:52"
  unless menu.scriptMenuId == "1006:52" do
    throw s!"page 49 menu at seen1006.ss:52 is named {menu.scriptMenuId}, expected 1006:52"
  let some choice := menu.choices.find? (·.index == 4)
    | throw "missing declared menu option 4"
  let some outcome := choice.outcome
    | throw "missing declared outcome; expected exit to the caller"
  unless outcome.kind == "exit" do
    throw s!"declared outcome {outcome.kind} does not match the expected exit"
  atLine p (← sceneId menu.scene) menu.menuLine

def menuOutcomeFindings (p : Program) (pages : Array Guide.Page) (db : Corpus) :
    Array Finding :=
  match pages.find? (·.page == 49) with
  | none => #[]
  | some page =>
    match page49MenuCursor p page with
    | .error message => #[finding "menuOutcome" "1006:52/4" "ERROR" message none]
    | .ok cursor =>
      match menuExitWitness? p db cursor 4 with
      | some (site,caller,steps) =>
        let line := (p.fetch site).map (·.line) |>.getD 0
        #[finding "menuOutcome" "1006:52/4" "PASS"
          s!"recorded automatic run exits from seen{site.scene}:{line} to the caller at seen{caller.scene} pc {caller.pc}"
          (some steps)]
      | none => #[finding "menuOutcome" "1006:52/4" "EVIDENCE_GAP"
          "no recorded automatic return to the caller after this option" none]

/-- Strategy inventories, physical menu options, and the second light outcome.
The 6428/6429/6729 checkpoints live with the downstream checks that share them. -/
def menuTasks (p : Program) (c : Catalog) (book : Array Guide.Section)
    (menus : Array GameMenu) (scope : VerifyOptions) : Array Task := Id.run do
  let mut work := #[]
  for (empty,o) in strategyInventories p do
    unless (scope.includes .menus && menus.any (·.cursor == o.cursor)) || scope.lights do break
    work := work.push {
      key := ("strategyInventory",toString empty)
      plans := [[o]]
      covered := fun db => (db.atSite o.cursor).any (fun path => o.matches path.state (.choose 0))
      accepts := fun cert => checkCertificate p [o] cert
      extend := true
      titleStateOnly := true }
  for m in menus do
    unless scope.includes .menus do break
    for i in [:m.choices.size] do
      let o : Observation := ⟨m.cursor,some (.choose i),none,none,0⟩
      work := work.push {
        key := ("menuOption",s!"{scriptKey m.cursor.scene m.line}/{i}")
        plans := [[o]]
        covered := fun db => (menuChoiceWitness? p db m.cursor i).isSome
        accepts := fun cert => checkCertificate p [o] cert
        extend := true
        titleStateOnly := true }
  if scope.lights then
    if let .ok goals := spendSequence p then
      work := work.push {
        key := ("hiddenOutcome","6729/light/true/meeting/true")
        plans := [goals]
        covered := fun db => (secondLightFinding p c book db).status != "EVIDENCE_GAP"
        accepts := fun cert => checkCertificate p goals cert
        titleStateOnly := true }
  return work

def menuFindings (p : Program) (menus : Array GameMenu) (corpus : Corpus) : Array Finding := Id.run do
  let mut rows := #[]
  for m in menus do
    for i in [:m.choices.size] do
      let id := s!"{scriptKey m.cursor.scene m.line}/{i}"
      rows := rows.push (match menuChoiceWitness? p corpus m.cursor i with
        | some _ => finding "menuOption" id "PASS"
          "replayed the physical option from a reachable prefix" none
        | none => finding "menuOption" id "EVIDENCE_GAP"
          "mapped physical option has no legal replay in this corpus" none)
  return rows

end Clannad.Verify
