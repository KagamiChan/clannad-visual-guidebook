import Clannad.Hidden
import Clannad.Locale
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
        | .dialog _ => 2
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

/-- Exact control-flow scan from one option branch. Calls carry a concrete return
stack; jumps follow their target; `ret` restores the saved continuation; menus,
dialogs and title returns stop the automatic path. The depth/fuel caps are
candidate-discovery limits, not an exclusion proof; the corpus continuation
remains the existential evidence. -/
private def scanLoop (p : Program) (pos : Cursor) (start : Nat) : Bool := Id.run do
  let mut fuel := 50000
  let mut pending : List (Nat × Nat × List (Nat × Nat)) := [(pos.scene,start,[])]
  let mut seen : Std.HashSet (Nat × Nat × List (Nat × Nat)) := {}
  while !pending.isEmpty && fuel > 0 do
    fuel := fuel-1
    let (scene,pc,stack) := pending.head!
    pending := pending.tail!
    let key := (scene,pc,stack)
    unless seen.contains key do
      seen := seen.insert key
      if scene == pos.scene && pc == pos.pc then
        return true
      if let some ins := p.fetch ⟨scene,pc⟩ then
        match ins.op with
        | .test _ off =>
          pending := (scene,pc+1,stack)::(scene,off,stack)::pending
        | .go next =>
          pending := (scene,next,stack)::pending
        | .jump id next =>
          pending := (id,next,stack)::pending
        | .call id next =>
          if stack.length < 30 then
            pending := (id,next,(scene,pc+1)::stack)::pending
        | .ret =>
          match stack with
          | [] => pure ()
          | dest :: rest => pending := (dest.1,dest.2,rest)::pending
        | .menu _ _ | .dialog _ | .returnmenu => pure ()
        | _ => pending := (scene,pc+1,stack)::pending
  return false

/-- A structurally located first-decision loop option. The scan is over the VM
control flow, not a page list or a table of known menu ids. -/
structure LoopSite where
  menu : Cursor
  line : Nat
  index : Nat
  entry : Nat
  boundary : Nat
  deriving Inhabited, Repr

def directLoopSites (p : Program) : Array LoopSite := Id.run do
  let mut sites := #[]
  for m in gameMenus p do
    let some boundary := menuDispatchEnd? p m.cursor | continue
    for i in [:m.choices.size] do
      let some entry := menuOptionEntry? p m.cursor i | continue
      if scanLoop p m.cursor entry then
        sites := sites.push ⟨m.cursor,m.line,i,entry,boundary⟩
  return sites

/-- Recorded first boundaries for one physical option, classified once while the
corpus was indexed. A truncated occurrence contributes no row. -/
def optionContinuations (db : Corpus) (menu : Cursor) (index : Nat) : Array MenuOutcome :=
  db.menuOutcomes[(menu,index)]?.getD #[]

private def parseOutcomeKind : String → Option String
  | "retry" => some "retry"
  | "conditional-retry" => some "conditional-retry"
  | "exit" => some "exit"
  | "advance" => some "advance"
  | _ => none

private def countShape (rows : Array MenuOutcome) (shape : MenuOutcomeShape) : Nat :=
  (rows.filter (·.shape == shape)).size

def judgeOutcome (declared : String) (rows : Array MenuOutcome) :
    String × String × Option Nat :=
  match parseOutcomeKind declared with
  | none => ("ERROR",s!"unknown declared outcome kind {declared}",none)
  | some kind =>
    let retries := countShape rows .retry
    let exits := countShape rows .exit
    let advances := countShape rows .advance
    let terminal := exits + advances
    let steps := rows[0]?.map (·.steps)
    let witness := if rows.size == 1 then "single replay witness"
      else s!"{rows.size} replay witnesses (existential coverage, not a universal claim)"
    let basis := s!"{witness}: {retries} retry, {exits} exit, {advances} advance"
    if rows.isEmpty then
      ("EVIDENCE_GAP","no recorded automatic continuation follows this option",none)
    else if kind == "retry" then
      if terminal > 0 then
        ("ERROR",s!"declared retry but {terminal} recorded continuation(s) leave the menu; {basis}",steps)
      else
        ("PASS",s!"declared retry; every recorded continuation returns to the same menu; {basis}",steps)
    else if kind == "conditional-retry" then
      if retries > 0 && terminal > 0 then
        ("PASS",s!"declared conditional-retry; both retry and terminal realizations observed; {basis}",steps)
      else if retries > 0 then
        ("EVIDENCE_GAP",s!"only retry realizations observed; no terminal witness for the conditional outcome; {basis}",steps)
      else if terminal > 0 then
        ("EVIDENCE_GAP",s!"only terminal realizations observed; no retry witness for the conditional outcome; {basis}",steps)
      else
        ("EVIDENCE_GAP",s!"no classified continuation for the conditional outcome; {basis}",steps)
    else if kind == "exit" then
      if retries > 0 then
        ("ERROR",s!"declared exit but {retries} recorded continuation(s) return to the menu; {basis}",steps)
      else if advances > 0 then
        ("ERROR",s!"declared exit but the continuation executes post-menu instructions (advance); {basis}",steps)
      else if exits > 0 then
        ("PASS",s!"declared exit; the continuation returns to the caller without post-menu instructions; {basis}",steps)
      else
        ("EVIDENCE_GAP",s!"no classified exit continuation; {basis}",steps)
    else
      if retries > 0 then
        ("ERROR",s!"declared advance but {retries} recorded continuation(s) return to the menu; {basis}",steps)
      else if exits > 0 && advances == 0 then
        ("ERROR",s!"declared advance but the continuation only performs the menu's terminal return; {basis}",steps)
      else if advances > 0 then
        ("PASS",s!"declared advance; the continuation executes post-menu instructions before returning to the caller; {basis}",steps)
      else
        ("EVIDENCE_GAP",s!"no classified advance continuation; {basis}",steps)

private structure ExpectedOutcome where
  page : Nat
  menuKey : String
  scriptMenuId : String
  serial : String
  textId : String
  index : Option Nat := none
  langs : Std.HashMap String String := {}
  deriving Inhabited

private def expectedKey (page : Nat) (scriptMenuId serial : String) :=
  s!"{page}/{scriptMenuId}/{serial}"

private def expectedFromLocale (locale : Array LocaleOutcome) : Std.HashMap String ExpectedOutcome := Id.run do
  let mut rows : Std.HashMap String ExpectedOutcome := {}
  for row in locale do
    let key := expectedKey row.page row.scriptMenuId row.serial
    let current := rows[key]?.getD
      ⟨row.page,row.menuKey,row.scriptMenuId,row.serial,row.textId,none,{}⟩
    rows := rows.insert key {current with langs := current.langs.insert row.lang row.rendered}
  return rows

private def declarationCursor (p : Program) (menu : Guide.Menu) : Except String Cursor := do
  let scene ← sceneId menu.scene
  let pos ← atLine p scene menu.menuLine
  let some ins := p.fetch pos | throw s!"missing instruction for {menu.id}"
  let some (.menu _ opts) := some ins.op | throw s!"{menu.id}: expected a menu at {menu.scene}:{menu.menuLine}"
  unless menu.scriptMenuId == scriptKey scene menu.menuLine do
    throw s!"{menu.id}: declared menu id {menu.scriptMenuId} does not match {scriptKey scene menu.menuLine}"
  unless opts.size == menu.choices.size do
    throw s!"{menu.id}: declared {menu.choices.size} option(s), script has {opts.size}"
  return pos

private structure DeclaredOption where
  page : Nat
  cursor : Cursor
  menu : Guide.Menu
  choice : Guide.Choice
  deriving Inhabited

private def declaredOptions (p : Program) (pages : Array Guide.Page) : Array DeclaredOption := Id.run do
  let mut rows := #[]
  for page in pages do
    for menu in page.menus ++ page.referencedMenus do
      let .ok cursor := declarationCursor p menu | continue
      for choice in menu.choices do
        rows := rows.push ⟨page.page,cursor,menu,choice⟩
  return rows

private def findDeclared (rows : Array DeclaredOption) (page : Nat)
    (menuKey scriptMenuId serial : String) : Array DeclaredOption :=
  rows.filter fun row =>
    row.page == page && row.choice.serial == some serial &&
      (row.menu.id == menuKey || row.menu.scriptMenuId == scriptMenuId)

private def anyDeclaredIndex (rows : Array DeclaredOption) (scriptMenuId serial : String) : Option Nat :=
  (rows.find? fun row =>
    row.menu.scriptMenuId == scriptMenuId && row.choice.serial == some serial).map (·.choice.index)

private def optionFromDeclared (p : Program) (row : DeclaredOption) : Except String (Cursor × Nat) := do
  let cursor ← declarationCursor p row.menu
  let some (.menu _ opts) := (p.fetch cursor).map Instr.op | throw "missing menu"
  let some opt := opts[row.choice.index]? | throw s!"option {row.choice.index} is out of range"
  match row.choice.serial.bind String.toNat? with
  | some serial => unless opt.serial == some serial do
      throw s!"serial {serial} does not match script option {row.choice.index}"
  | none => throw "missing option serial"
  return (cursor,row.choice.index)

private def localeText (row : ExpectedOutcome) (lang : String) : Option String :=
  row.langs[lang]?

private def localeMissing (allLangs : Std.HashSet String) (row : ExpectedOutcome) : Array String :=
  allLangs.toList.filter (fun lang => (localeText row lang).isNone) |>.toArray

private def localeBlank (allLangs : Std.HashSet String) (row : ExpectedOutcome) : Array String :=
  allLangs.toList.filter (fun lang =>
    match localeText row lang with
    | some text => text.trim.isEmpty
    | none => false) |>.toArray

/-- Bind every loaded language's exact rendered text to the reviewed vocabulary.
Unknown prose is an error rather than a guessed kind. -/
private def localeSemantics (allLangs : Std.HashSet String) (row : ExpectedOutcome)
    (declaredKind : String) : Except String (Array (String × String)) := do
  let mut found := #[]
  for lang in allLangs.toList do
    let some text := localeText row lang | throw s!"missing rendered outcome in {lang}"
    let some kind := Clannad.semanticOutcomeKind? row.serial declaredKind lang text
      | throw s!"unrecognized rendered outcome text in {lang}: {text}"
    found := found.push (lang,kind)
  return found

def menuOutcomeFindings (p : Program) (pages : Array Guide.Page) (db : Corpus)
    (locale : Array LocaleOutcome) (languages : Array String := #[]) : Array Finding := Id.run do
  let mut rows := #[]
  let declared := declaredOptions p pages
  let allLangs :=
    if languages.isEmpty then locale.foldl (fun s row => s.insert row.lang) ({} : Std.HashSet String)
    else languages.foldl (fun s lang => s.insert lang) ({} : Std.HashSet String)
  let scopedPages := pages.map (·.page)
  let expected := Id.run do
    let mut map := expectedFromLocale locale
    for page in pages do
      for menu in page.menus ++ page.referencedMenus do
        for choice in menu.choices do
          let some outcome := choice.outcome | continue
          let some serial := choice.serial | continue
          let key := expectedKey page.page menu.scriptMenuId serial
          if map.contains key then
            map := map.insert key {(map[key]!) with index := some choice.index}
          else
            map := map.insert key ⟨page.page,menu.id,menu.scriptMenuId,serial,
              outcome.textId.getD "",some choice.index,{}⟩
    return map
  let sortKey := fun (r : ExpectedOutcome) =>
    s!"{r.page}/{r.scriptMenuId}/{r.index.getD 0}/{r.serial}"
  let entries := expected.toList.toArray.qsort fun a b => sortKey a.2 < sortKey b.2
  for (_,want) in entries do
    unless scopedPages.contains want.page do continue
    let decls := findDeclared declared want.page want.menuKey want.scriptMenuId want.serial
    let index? := decls[0]?.map (·.choice.index) <|> want.index <|>
        anyDeclaredIndex declared want.scriptMenuId want.serial
    let label := match index? with | some index => toString index | none => want.serial
    let id := s!"p{want.page}/{want.scriptMenuId}/{label}"
    if decls.isEmpty then
      rows := rows.push (finding "menuOutcome" id "ERROR"
        s!"no declaration on outer page {want.page} for {want.scriptMenuId}/{want.serial}" none)
      continue
    let decl := decls[0]!
    let some outcome := decl.choice.outcome | do
      rows := rows.push (finding "menuOutcome" id "ERROR"
        s!"missing outcome field for {want.scriptMenuId}/{want.serial}" none)
      continue
    let some declaredText := outcome.textId | do
      rows := rows.push (finding "menuOutcome" id "ERROR" "missing outcome textId" none)
      continue
    if declaredText != want.textId then
      rows := rows.push (finding "menuOutcome" id "ERROR"
        s!"outcome textId {declaredText} does not match locale binding {want.textId}" none)
      continue
    let missing := localeMissing allLangs want
    unless missing.isEmpty do
      rows := rows.push (finding "menuOutcome" id "ERROR"
        s!"locale outcome binding missing in {String.intercalate ", " missing.toList}" none)
      continue
    let blank := localeBlank allLangs want
    unless blank.isEmpty do
      rows := rows.push (finding "menuOutcome" id "ERROR"
        s!"locale outcome text is blank in {String.intercalate ", " blank.toList}" none)
      continue
    match optionFromDeclared p decl with
    | .error message =>
      rows := rows.push (finding "menuOutcome" id "ERROR" message none)
    | .ok (cursor,index) =>
      let rowsForOption := optionContinuations db cursor index
      let (status,message,steps) := judgeOutcome outcome.kind rowsForOption
      let semanticError := fun text =>
        let text := if status == "ERROR" then s!"{text}; VM: {message}" else text
        finding "menuOutcome" id "ERROR" text none
      if allLangs.isEmpty then
        rows := rows.push (finding "menuOutcome" id status message steps)
      else
        match localeSemantics allLangs want outcome.kind with
        | .error text => rows := rows.push (semanticError text)
        | .ok semantics =>
          let kinds := (semantics.toList.map (·.2)).eraseDups
          let detail := String.intercalate ", " (semantics.toList.map fun (lang,kind) => s!"{lang}={kind}")
          if kinds.length != 1 then
            rows := rows.push (semanticError s!"locale outcome texts disagree: {detail}")
          else if kinds[0]! != outcome.kind then
            rows := rows.push (semanticError
              s!"rendered outcome text means {kinds[0]!} but declaration says {outcome.kind} ({detail})")
          else
            rows := rows.push (finding "menuOutcome" id status message steps)
  return rows.qsort fun a b => a.id < b.id

/-- Map a physical menu option to the guide nodes that display it. -/
private def optionNodes (p : Program) (pages : Array Guide.Page) :
    Std.HashMap (Cursor × Nat) (Array String) := Id.run do
  let mut map := {}
  for page in pages do
    for menu in page.menus ++ page.referencedMenus do
      let .ok cursor := declarationCursor p menu | continue
      for choice in menu.choices do
        match choice.nodeId with
        | some node =>
          map := map.insert (cursor,choice.index)
            ((map[(cursor,choice.index)]?.getD #[]).push node)
        | none => pure ()
  return map

private def nodeMenuParents (p : Program) (pages : Array Guide.Page) : Std.HashMap String Cursor := Id.run do
  let mut map := {}
  for page in pages do
    for menu in page.menus ++ page.referencedMenus do
      let .ok cursor := declarationCursor p menu | continue
      map := map.insert menu.parentId cursor
  return map

private def nodeAttachments (book : Array Guide.Section) : Std.HashMap String String := Id.run do
  let mut map := {}
  for chapter in book do
    for node in chapter.nodes do
      if let some parent := node.attachedTo then
        map := map.insert node.id parent
  return map

private def chapterDirectTargets (book : Array Guide.Section) : Std.HashMap String (Array String) := Id.run do
  let mut map := {}
  for chapter in book do
    for edge in chapter.edges do
      map := map.insert edge.fromId ((map[edge.fromId]?.getD #[]).push edge.to)
    for node in chapter.nodes do
      for jump in node.jumps do
        map := map.insert node.id ((map[node.id]?.getD #[]).push jump.target.nodeId)
  return map

private def chapterNodesAt (book : Array Guide.Section) : Std.HashMap (Nat × Nat) (Array String) := Id.run do
  let mut map := {}
  for chapter in book do
    for node in chapter.nodes do
      for point in (node.scriptPoints.getD #[]) do
        match (sceneId point.scene).toOption with
        | some scene =>
          map := map.insert (scene,point.line) ((map[(scene,point.line)]?.getD #[]).push node.id)
        | none => pure ()
  return map

/-- A chapter retry expression directly on this option or on a source position
from its own recorded automatic retry continuation. The target must resolve to
the same physical menu (including a title badge attached to it). -/
private def retryEvidence? (p : Program) (book : Array Guide.Section) (pages : Array Guide.Page)
    (targets : Std.HashMap String (Array String)) (nodesAt : Std.HashMap (Nat × Nat) (Array String))
    (site : LoopSite) (witness : Option MenuOutcome) : Option String := do
  let parents := nodeMenuParents p pages
  let attached := nodeAttachments book
  let resolves := fun node =>
    parents[node]? == some site.menu ||
      (attached[node]?.bind (fun parent => parents[parent]?) == some site.menu)
  let starts := (optionNodes p pages)[(site.menu,site.index)]?.getD #[]
  let recent := match witness with
    | some row => row.recent.flatMap fun (scene,line) => nodesAt[(scene,line)]?.getD #[]
    | none => #[]
  for node in starts ++ recent do
    for target in targets[node]?.getD #[] do
      if resolves target then
        return s!"{node} → {target}"
  none

private def completeOutcomeInventory (p : Program) (pages : Array Guide.Page) (menu : Cursor) : Bool :=
  pages.any fun page =>
    (page.menus ++ page.referencedMenus).any fun m =>
      match declarationCursor p m with
      | .ok cursor => cursor == menu && m.choices.size > 0 &&
          m.choices.all (fun c => c.outcome.isSome) &&
          m.choices.map (·.index) == (Array.range m.choices.size)
      | .error _ => false

/-- Every candidate first-decision loop must be expressed either by a complete
outcome inventory on its physical menu or by a chapter retry expression directly
from the option/the recorded automatic continuation back to that same menu. The
scan is exact over the VM call stack; it is still candidate discovery and never a
universal guarantee, so a corpus retry witness is required. Full unscoped runs
enumerate every VM loop; scoped runs filter by the explicit page scope. -/
def menuLoopFindings (p : Program) (book : Array Guide.Section) (pages : Array Guide.Page)
    (db : Corpus) (scope : Option (Array Nat) := none) : Array Finding := Id.run do
  let sites := match scope with
    | none => directLoopSites p
    | some _ => Id.run do
      let mut scenes : Std.HashSet Nat := {}
      for page in pages do
        for menu in page.menus ++ page.referencedMenus do
          if let some scene := (sceneId menu.scene).toOption then
            scenes := scenes.insert scene
        for menu in page.hiddenMenus do
          if let some scene := (sceneId menu.scene).toOption then
            scenes := scenes.insert scene
      return (directLoopSites p).filter fun site => scenes.contains site.menu.scene
  let targets := chapterDirectTargets book
  let nodesAt := chapterNodesAt book
  let mut byMenu : Std.HashMap Cursor (Array LoopSite) := {}
  for site in sites do
    byMenu := byMenu.insert site.menu ((byMenu[site.menu]?.getD #[]).push site)
  let entries := byMenu.toList.toArray.qsort fun a b =>
    a.1.scene < b.1.scene || (a.1.scene == b.1.scene && a.1.pc < b.1.pc)
  let mut rows := #[]
  for (menu,options) in entries do
    let line := options[0]!.line
    let id := scriptKey menu.scene line
    let inventory := completeOutcomeInventory p pages menu
    let mut details := #[]
    let mut bad := false
    let mut gap := false
    for site in options do
      let rowsForOption := optionContinuations db site.menu site.index
      let retryWitness := rowsForOption.find? (·.shape == .retry)
      let path := if inventory then none else retryEvidence? p book pages targets nodesAt site retryWitness
      if inventory then
        details := details.push s!"option {site.index}: complete outcome inventory (page-scoped rows carry the outcome evidence)"
      else
        match path with
        | some evidence =>
          if retryWitness.isSome then
            details := details.push s!"option {site.index}: chapter retry edge {evidence} after a recorded retry continuation"
          else
            gap := true
            details := details.push s!"option {site.index}: chapter retry edge {evidence} has no recorded retry continuation"
        | none =>
          if retryWitness.isSome then
            bad := true
            details := details.push s!"option {site.index}: recorded retry has no declared outcome inventory or chapter retry edge"
          else
            gap := true
            details := details.push s!"option {site.index}: candidate has no recorded retry and no declared retry edge"
    let status := if bad then "ERROR" else if gap then "EVIDENCE_GAP" else "PASS"
    let message := s!"candidate first-decision loop options {String.intercalate ", " (options.toList.map (toString ·.index))}; " ++
      String.intercalate "; " details.toList
    rows := rows.push (finding "menuLoop" id status message none)
  return rows.qsort fun a b => a.id < b.id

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
