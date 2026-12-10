import Clannad.Generated.Unlock
import Clannad.Generated.EndingSegments
import Clannad.Verify.Menus
import Clannad.Verify.EntrySearch

namespace Clannad.Verify
open Generated Solver Lean

/-- Report only additive exploration work; this does not decide any search. -/
private def exploreStats (label : String) (before after : Corpus) : IO Unit := do
  let mut old : Std.HashSet TraceFeature := {}
  for features in before.features do
    for feature in features do old := old.insert feature
  let mut fresh : Std.HashSet TraceFeature := {}
  for features in after.features.extract before.features.size after.features.size do
    for feature in features do
      unless old.contains feature do fresh := fresh.insert feature
  IO.println s!"{label}: {after.traces.size - before.traces.size} new traces, {fresh.size} new covered features."
  (← IO.getStdout).flush

private def segmentMoves (moves : Moves) (seg : Segment.Certified program) : Moves :=
  seg.parts.foldl (fun ms part => match part with
    | .enter i => push ms (.enter i)
    | .scene _ steps => steps.foldl (fun acc step => match step with
      | .act a => push acc a
      | .narration n => push acc .advance n) ms) moves

private def segmentTapes : Array Trace :=
  let unlock := Generated.Unlock.segments.foldl segmentMoves []
  let paths := unlock :: (EndingSegments.epilogue :: EndingSegments.endings).map (segmentMoves [])
  paths.toArray.map fun ms => Trace.mk .steamDefault ms.reverse.toArray

/-- Replay the certified segments from the fresh title, including the composed
unlock run. Open every legal title entry for subsequent input exploration. -/
def initialCorpus (idx : Tags) : IO Corpus := do
  let mut db ← Corpus.indexTapes program idx segmentTapes 0
  let mut opened : Std.HashSet Nat := {}
  let titles := db.titles
  for title in titles do
    for i in [:program.entries.size] do
      if opened.contains i then continue
      if let some start := title.step program (.enter i) then
        opened := opened.insert i
        db ← IO.ofExcept (db.add program idx (continueFork program start))
  return db

/-- Prefix state for trying another external input while keeping the decisions
    already recorded at subsequent menus. Full traces still go through Corpus.add. -/
structure InputPrefix where
  path : Path
  played : InputTape := {}
  memory : Choices := {}
  previous : Std.HashMap String String := {}
  deriving Inhabited

structure InputRun where
  start : InputPrefix
  tape : InputTape
  saved : Option Store := none
  loaded : Bool := false
  deriving Inhabited

abbrev InputCoverage := Std.HashSet TraceFeature

def scanInputs (p : Program) (graph : Graph) (idx : Tags) (run : InputRun)
    (coverage : InputCoverage) (forks : Bool) (firstUnrecorded := false) (stopBefore : Option Observation := none) :
    InputPrefix × InputCoverage × Array InputRun := Id.run do
  let mut current := FastPath.ofPath run.start.path
  let mut played := run.start.played
  let mut memory := run.start.memory
  let mut previous := run.start.previous
  let mut seen := coverage
  let mut choices := #[]
  let mut loops : Std.HashMap Cursor (List (State × Action)) := {}
  for _ in [:30000] do
    let some (path,id) := current.skipCues graph | break
    let n := graph.nodes[id]!
    current := path
    if stopBefore.any (fun o => path.state.matches o (o.action.getD .advance)) then break
    let state := Thunk.mk fun _ => path.state.toState
    let input := match n.ins.op with
      | .menu _ options => (List.range options.size).map Action.choose
      | .dialog _ => [.answer true,.answer false]
      | _ => []
    let mut action := Action.advance
    if !input.isEmpty then
      let used := played[n.pos]?.getD #[]
      let sequence := run.tape[n.pos]?.getD #[]
      let recorded := sequence[used.size]?
      let visited := loops[n.pos]?.getD []
      let some a := recorded.orElse (fun _ =>
        input.find? (fun a => !(visited.contains (state.get,a)))) | break
      action := a
      if forks || (firstUnrecorded && recorded.isNone && choices.isEmpty) then
        for alt in input do
          if alt == a then continue
          let changed := (used.push alt) ++ sequence.extract (used.size+1) sequence.size
          choices := choices.push {start := ⟨⟨state.get,path.moves⟩,played,memory,previous⟩, tape := run.tape.insert n.pos changed}
      loops := loops.insert n.pos ((state.get,a)::visited)
      played := played.insert n.pos (used.push a)
    let feature := traceFeatureAt n.ins.op path.state.regs.eval action
    if let some f := feature then seen := seen.insert (.branch n.pos f)
    let mut mapped := false
    if let some cards := idx.ordered[n.pos]? then
      for tag in cards do
        unless tag.card.matches state.get action memory do continue
        mapped := true
        let src := previous[tag.sectionId]?.getD ""
        seen := seen.insert (.successor src tag.card.id)
        previous := previous.insert tag.sectionId tag.card.id
    let some next := path.state.execute p n.pos n.ins.op action | break
    if let .set slot _ := n.ins.op then
      if !mapped && slot.bank == .g && path.state.regs.read slot != next.regs.read slot then
        seen := seen.insert (.unmappedWrite n.pos slot (path.state.regs.read slot) (next.regs.read slot))
    -- Only menu selections store the entire state. School transfers inspect the cursor.
    let historyState := if action matches .choose _ then state.get else {cursor := some n.pos}
    memory := idx.record p memory historyState action
    current := ⟨next,push path.moves action⟩
  return (⟨current.toPath,played,memory,previous⟩,seen,choices)

/-- The source save ends with a consecutive block of school-to-title copies. -/
private def saveSlots (p : Program) (endPos : Cursor) : List (Slot × Slot) := Id.run do
  let mut pairs := []
  for offset in [:endPos.pc+1] do
    let some (.set dst (.read src)) := (p.fetch {endPos with pc := endPos.pc-offset}).map Instr.op | break
    unless dst.bank == .g && src.bank == .f do break
    pairs := (src,dst) :: pairs
  return pairs

private def savedValues (p : Program) (endPos : Cursor) (regs : Store) : Store :=
  (saveSlots p endPos).map fun (_,dst) => (dst,regs.read dst)

/-- Preserve the reachable prefix and saved menu history at each entry. Blank
title replays are additional candidates. Deduplicate only identical histories and inputs. -/
structure Profiles where
  runs : Array InputRun := #[]
  seen : Std.HashSet (NameMode × Moves × List (Cursor × Action) × Option Store × Bool) := {}
  deriving Inhabited

def inputRuns (p : Program) (idx : Tags) (traces : Array Trace)
    (previous : Profiles := {}) : Profiles := Id.run do
  let mut runs := previous.runs
  let mut unique := previous.seen
  for trace in traces do
    let mut path : Path := {state := {names := trace.names}}
    let mut mem : Choices := {}
    let mut starts : Array InputPrefix := #[]
    let mut tape : InputTape := {}
    let mut key := []
    let mut saved := none
    let mut loaded := false
    let size := trace.moves.foldl (fun n r => n+r.2) 0
    let mut i := 0
    for (a,count) in trace.moves do
      let mut remaining := count
      while remaining > 0 do
        let room := if a == .advance then (path.state.cursor.map (p.narrationRoom ·)).getD 0 else 0
        let n := min remaining room
        let next : Path ← if n > 0 then pure ⟨path.state.afterNarrations path.state.cursor.get! n,push path.moves a n⟩
          else
            let some next := path.step p a | break
            pure next
        mem := idx.record p mem path.state a
        if a matches .enter _ then
          starts := #[⟨next,{},mem,{}⟩]
          if !path.moves.isEmpty then
            if let some blank := ({state := {names := trace.names}} : Path).step p a then starts := starts.push ⟨blank,{},{},{}⟩
          tape := {}
          key := []
          saved := none
          loaded := false
        if let some pos := path.state.cursor then
          if a == .advance then
            if schoolTransfer p pos true then saved := some (savedValues p pos next.state.regs)
            if schoolTransfer p pos false then loaded := true
        if (a matches .choose _ | .answer _) then
          if let some pc := path.state.cursor then
            tape := tape.insert pc ((tape[pc]?.getD #[]).push a)
            key := (pc,a)::key
        path := next
        let steps := max 1 n
        remaining := remaining-steps
        i := i+steps
        if path.state.cursor.isNone || i == size then
          for start in starts do
            unless unique.contains (trace.names,start.path.moves,key,saved,loaded) do
              unique := unique.insert (trace.names,start.path.moves,key,saved,loaded)
              runs := runs.push ⟨start,tape,saved,loaded⟩
          starts := #[]
  return ⟨runs,unique⟩

/-- Equal title inventories can restore different choices from the school save. -/
def savedProfileTest : IO Unit := do
  let pick := Op.menu ⟨.f,0⟩ #[⟨1,some 1⟩,⟨2,some 2⟩]
  let save := Scene.mk 6514 #[] (.flat #[⟨1,pick⟩,⟨738,.set ⟨.g,63⟩ (.read ⟨.f,833⟩)⟩,⟨739,.returnmenu⟩])
  let load_ := Scene.mk 6800 #[] (.flat #[⟨21,.set ⟨.f,833⟩ (.read ⟨.g,63⟩)⟩,⟨22,.returnmenu⟩])
  let p := Program.mk [save,load_] #[⟨1,6514,.lit 1⟩,⟨2,6800,.lit 1⟩] ⟨.g,0⟩ #[] #[]
  let mut db : Corpus := {}
  for i in [0,1] do
    let actions := [.enter 0,.choose i,.advance,.advance,.enter 1,.advance,.advance]
    let some last := actions.foldlM (fun path a => path.step p a) ({} : Path)
      | throw (IO.userError "invalid save fixture")
    db ← IO.ofExcept (db.add p {} last)
  let graph := buildGraph p #[]
  let mut restored := #[]
  let idx : Tags := {historySites := Std.HashSet.ofList [⟨6514,0⟩]}
  for run in (inputRuns p idx db.traces).runs do
    if run.start.path.state.cursor != some ⟨6800,0⟩ then continue
    let (stop,_,_) := scanInputs p graph {} run {} false
    if let some ((_,i)::_) := stop.memory.loaded then restored := restored.push i
  unless restored.contains 0 && restored.contains 1 do
    throw (IO.userError "profile extraction conflated two saved school histories")

/-- Process one queued profile. The outer loop below only pops the next head and
tail-calls itself, so no per-entry closure drives the growing queue. -/
private def expandEntry (p : Program) (idx : Tags) (graph : Graph) (done_ : Corpus → Bool)
    (entry : InputRun × InputPrefix) (coverage : InputCoverage) (db : Corpus) :
    IO (InputCoverage × Corpus × Array (InputRun × InputPrefix) × Bool) := do
  let (run,start) := entry
  let (_,_,forks) := scanInputs p graph idx run coverage true
  let trials ← forks.mapM fun fork => IO.asTask (IO.lazyPure fun _ => scanInputs p graph idx fork {} false true)
  let mut coverage := coverage
  let mut db := db
  let mut added : Array (InputRun × InputPrefix) := #[]
  let mut stopped := false
  for (fork,trial) in forks.zip trials do
    if stopped then break
    -- Changing an input can expose a decision absent from the original run.
    -- Try its legal arms before discarding an otherwise familiar continuation.
    let (stop,features,unrecorded) ← IO.wait trial >>= IO.ofExcept
    let (productive,next) := features.fold (fun (productive,acc) feature =>
      if acc.contains feature then (productive,acc) else (true,acc.insert feature)) (false,coverage)
    let candidates := if productive then #[fork] else unrecorded
    for candidate in candidates do
      if stopped then break
      let (endPath,seen,_) := if productive then (stop,next,#[]) else
        scanInputs p graph idx candidate coverage false
      if seen.size > coverage.size then
        db ← IO.ofExcept (db.add p idx endPath.path)
        if done_ db then stopped := true
        else
          let tape := endPath.played.fold (fun tape pos used =>
            let prior := tape[pos]?.getD #[]
            tape.insert pos (used ++ prior.extract used.size prior.size)) candidate.tape
          added := added.push ({start := start,tape},start)
          coverage := seen
  return (coverage,db,added,stopped)

@[noinline] private def expandStep (p : Program) (idx : Tags) (graph : Graph) (done_ : Corpus → Bool)
    (head : Nat) (queue : Array (InputRun × InputPrefix)) (coverage : InputCoverage) (db : Corpus) :
    IO (Array (InputRun × InputPrefix) × InputCoverage × Corpus × Bool) := do
  let (coverage,db,added,stopped) ← expandEntry p idx graph done_ queue[head]! coverage db
  if stopped then
    IO.println s!"Input exploration: {head+1} profiles, {db.traces.size} checked replays."
    (← IO.getStdout).flush
    return (queue,coverage,db,true)
  let queue := queue ++ added
  if (head+1) % 100 == 0 then
    IO.println s!"Input exploration: {head+1}/{queue.size} profiles"
    (← IO.getStdout).flush
  return (queue,coverage,db,false)

@[noinline] private def expandFinish (head : Nat) (db : Corpus) : IO Unit := do
  IO.println s!"Input exploration: {head} profiles, {db.traces.size} checked replays."
  (← IO.getStdout).flush

private partial def expandQueue (p : Program) (idx : Tags) (graph : Graph) (done_ : Corpus → Bool)
    (head : Nat) (queue : Array (InputRun × InputPrefix)) (coverage : InputCoverage)
    (db : Corpus) : IO Corpus := do
  if head < queue.size then
    let (queue,coverage,db,stopped) ← expandStep p idx graph done_ head queue coverage db
    if stopped then return db
    else expandQueue p idx graph done_ (head+1) queue coverage db
  else
    expandFinish head db
    return db

private def expandRuns (p : Program) (idx : Tags) (graph : Graph)
    (initial : Corpus) (runs : Array InputRun) (done_ : Corpus → Bool) : IO Corpus := do
  let mut queue := runs.map fun run => (run,run.start)
  let mut coverage : InputCoverage := initial.features.foldl (fun fs tape => tape.fold (·.insert ·) fs) {}
  let mut db := initial
  let mut stopped := false
  for run in runs do
    if stopped then break
    let (stop,next,_) := scanInputs p graph idx run coverage false
    if next.size > coverage.size then
      db ← IO.ofExcept (db.add p idx stop.path)
      if done_ db then stopped := true else coverage := next
  if stopped then return db
  expandQueue p idx graph done_ 0 queue coverage db

/-- Expand downstream decisions on existing legal input profiles. A changed
    guard or successor can expose another useful fork on the same continuation. -/
def expandInputs (p : Program) (idx : Tags) (graph : Graph) (initial : Corpus) (profiles : Profiles)
    (done_ : Corpus → Bool := fun _ => false) : IO Corpus := do
  let runs := profiles.runs.qsort (fun a b => a.start.path.moves.length < b.start.path.moves.length)
  return ← expandRuns p idx graph initial runs done_

/-- Replay a donor entry's external choices from a different reachable title.
The title history includes its original save and every promotion. -/
private def titleHistory (p : Program) (title : Path) : Option Choices := do
  let (_,mem) ← withHistoryMoves p {names := title.state.names} {} title.moves
  return mem

private def fromTitle (p : Program) (title : Path) (mem : Choices) (donor : InputRun) :
    Option InputRun := do
  let (.enter i,_) :: _ := donor.start.path.moves | none
  let start ← title.step p (.enter i)
  return {donor with start := ⟨start,{},recordChoice p mem title.state (.enter i),{}⟩}

/-- Retain the observed entry that actually reached each requested checkpoint.
A trace may contain several entries with different input tapes. -/
private def planInputs [BEq α] [Hashable α] (p : Program) (idx : Tags) (db : Corpus)
    (sites : List Cursor) (keyOf : Nat → InputRun → α) : Array InputRun := Id.run do
  let mut donors := #[]
  let mut known : Std.HashSet α := {}
  let mut cache : Std.HashMap Nat (Array InputRun) := {}
  for site in sites.eraseDups do
    let mut traces : Std.HashSet Nat := {}
    for point in db.pool[site]?.getD #[] do
      if traces.contains point.hit.trace then continue
      traces := traces.insert point.hit.trace
      let runs := match cache[point.hit.trace]? with
        | some runs => runs
        | none => (inputRuns p idx #[db.traces[point.hit.trace]!]).runs
      cache := cache.insert point.hit.trace runs
      let mut best := none
      let mut offset := 0
      for run in runs do
        let n := run.start.path.moves.foldl (fun k x => k+x.2) 0
        if offset < n && n ≤ point.hit.start then
          best := some run
          offset := n
      let some run := best | continue
      let (.enter j,_) :: _ := run.start.path.moves | continue
      let key := keyOf j run
      if known.contains key then continue
      known := known.insert key
      donors := donors.push run
  return donors

/-- Fork the observed inputs that reached outstanding declarations. Only the
original donors are expanded, each with its own reachable title history. -/
def neighboringInputs (p : Program) (idx : Tags) (g : Graph) (db : Corpus)
    (sites : List Cursor) : IO Corpus := do
  let runs := planInputs p idx db sites fun _ run =>
    (run.start.path.state.names,run.start.path.moves,run.tape.toList)
  let runs := runs.qsort (fun a b => a.start.path.moves.length < b.start.path.moves.length)
  let mut coverage := db.features.foldl (fun fs tape => tape.fold (·.insert ·) fs) ({} : InputCoverage)
  let mut result := db
  for run in runs do
    let (next,added,_,_) ← expandEntry p idx g (fun _ => false) (run,run.start) coverage result
    coverage := next
    result := added
  return result

/-- Reuse external inputs from a run visiting a mapped site. A different
reachable title can change the guards along the run or enable a repeat award. -/
def transferPlans (p : Program) (g : Graph) (db : Corpus)
    (plans : List (List Observation)) (accept : Path → Nat → Bool) : Option Path := Id.run do
  let donors := planInputs p {} db (plans.flatten.map (·.cursor)) fun entry run => (entry,run.tape.toList)
  for donor in donors do
    for title in db.titles do
      let some initial := fromTitle p title {} donor | continue
      for plan in plans do
        let mut run := initial
        let mut cut := none
        let mut complete := true
        for goal in plan do
          let (stop,_,_) := scanInputs p g {} run {} false false (some goal)
          let a := goal.action.getD .advance
          unless goal.matches stop.path.state a do
            complete := false
            break
          let some path := stop.path.step p a | complete := false; break
          if cut.isNone then cut := some (stop.path.moves.foldl (fun k x => k+x.2) 0)
          let played := if a matches .choose _ | .answer _ then
            stop.played.insert goal.cursor ((stop.played[goal.cursor]?.getD #[]).push a)
            else stop.played
          run := {run with start := {stop with path,played}}
        if complete && cut.any (accept run.start.path) then return some run.start.path
  return none

private def titleBefore (p : Program) (run : InputRun) : Option Path := do
  let (.enter _,1) :: moves := run.start.path.moves | none
  return ⟨← replay p {names := run.start.path.state.names} (expand moves),moves⟩

private def readsOnlyTitle : Expr → Bool
  | .lit _ => true
  | .read r => r.bank == .g
  | .bin _ a b => readsOnlyTitle a && readsOnlyTitle b

/-- Follow legal instructions until an interrupt or natural title return. -/
private def firstTitle (p : Program) (start : Path) : Option Path := Id.run do
  let mut path := start
  for _ in [:30000] do
    let some pos := path.state.cursor | return some path
    if let some title := path.step p .interrupt then return some title
    let count := p.narrationRoom pos
    if count > 0 then path := path.afterNarrations pos count
    else
      let some ins := p.fetch pos | return none
      let action := match ins.op with
        | .menu .. => .choose 0
        | .dialog .. => .answer true
        | _ => .advance
      let some next := path.step p action | return none
      path := next
  return none

/-- Only persistent writes can change the inventory returned by a legal
interrupt. Inspect the new run's suffix; its title prefix was already replayed. -/
private def returnedTitles (p : Program) (start stop : Path) : Array Path := Id.run do
  let some suffix := (Trace.ofPath stop).afterPrefix start | return #[]
  let mut path := start
  let mut dirty := false
  let mut titles := #[]
  for (a,count) in suffix do
    let mut left := count
    while left > 0 do
      let some pos := path.state.cursor | break
      if dirty then
        if let some t := path.step p .interrupt then
          titles := titles.push t
          dirty := false
      let n := if a == .advance then min left (p.narrationRoom pos) else 0
      if n > 0 then
        path := path.afterNarrations pos n
        left := left-n
      else
        let some next := path.step p a | return titles
        if let some (.set r _) := (p.fetch pos).map Instr.op then
          if r.bank == .g && path.state.regs.read r != next.state.regs.read r then dirty := true
        path := next
        left := left-1
  if path.state.cursor.isNone then titles := titles.push path
  return titles

def certifiedInputRuns (p : Program) : Array InputRun :=
  (inputRuns p {} segmentTapes).runs

/-- Replay observed inputs from alternate title inventories. Prefer inventories
satisfying rare promotion conjuncts while retaining the requested predicate. -/
def guardedEntry (p : Program) (graph : Graph) (db : Corpus) (entry : Nat)
    (goal : Expr × Bool) (profiles : Thunk (Array InputRun)) : Option Path := Id.run do
  unless readsOnlyTitle goal.1 do return none
  let eligible := fun (t : Path) => (goal.1.eval t.state.regs != 0) == goal.2
  let opens := fun (t : Path) => (t.step p (.enter entry)).isSome
  if db.titles.any (fun t => eligible t && opens t) then return none
  let some rule := p.promotions.find? fun rule =>
    (p.entries[entry]!).guard.eval (Store.write [] p.mode rule.mode) != 0 | return none
  let terms := conjuncts rule.guard
  let score := fun (t : Path) => terms.map (fun e => e.eval t.state.regs != 0)
  let mut todo := #[]
  for title in db.titles do
    if eligible title && !todo.any (fun t => score t == score title) then todo := todo.push title
  let weight := terms.map fun term =>
    (db.titles.size + 1) / (1 + (todo.filter (fun t => term.eval t.state.regs != 0)).size)
  let rank := fun (t : Path) => ((score t).zip weight).foldl (fun n (ok,w) => if ok then n+w else n) 0
  let mut seen : Std.HashSet (List Bool) := {}
  for k in [:256] do
    if todo.isEmpty then break
    if k > 0 then todo := todo.qsort fun a b => rank a > rank b
    let title := todo[0]!
    todo := todo.extract 1 todo.size
    seen := seen.insert (score title)
    for donor in profiles.get do
      let some run := fromTitle p title {} donor | continue
      let (stop,_,_) := scanInputs p graph {} run {} false
      for next in returnedTitles p run.start.path stop.path do
        unless eligible next do continue
        if opens next then return some next
        unless seen.contains (score next) || todo.any (fun t => score t == score next) do
          todo := todo.push next
  return none

/-- Try the consumer's tests on the school locals immediately before archiving
them. The original consumer still checks the save, load and full history. -/
def savedEntry (p : Program) (graph : Graph) (cg : CallGraph) (db : Corpus)
    (entry : Nat) (goal : Observation) : Option Path := Id.run do
  let conditions := goal.branch.toList ++ goal.scope.toList
  let slots := (conditions.flatMap (fun (e,_) => readSlots e)).eraseDups
  if slots.isEmpty then return none
  let some start := p.entries[entry]? | return none
  unless graph.nodes.any (fun n => n.pos.scene == start.scene && schoolTransfer p n.pos false) do return none
  let titles := db.titles.filter fun t => (t.step p (.enter entry)).isSome
  for node in graph.nodes do
    unless schoolTransfer p node.pos true do continue
    let pairs := saveSlots p node.pos
    unless slots.all (fun k => (pairs.lookup k).isSome) do continue
    let ready := fun (t : Path) =>
      let locals := pairs.map fun (src,dst) => (src,t.state.regs.read dst)
      conditions.all fun (e,b) => (e.eval locals != 0) == b
    if titles.any ready then continue
    let save := {goal with cursor := node.pos, action := some .advance}
    let accept := fun (path : Path) (_ : Nat) =>
      (firstTitle p path).any fun t => ready t && (t.step p (.enter entry)).isSome
    let some path := searchEntry p graph cg [save] titles #[] {} false accept 5000000 | continue
    return firstTitle p path
  return none

private def titlePredicates (g : Graph) : Array Expr := Id.run do
  let mut predicates := #[]
  for node in g.nodes do
    let .test e _ := node.ins.op | continue
    for pred in (conjuncts e).flatMap disjuncts do
      if readsOnlyTitle pred && !predicates.contains pred then predicates := predicates.push pred
  return predicates

/-- An increment can move two inventories on the same side of a test to
different outcomes on the next entry. Keep counter values up through the
largest tested literal and one class above it. -/
private def titleCounters (tests : Array Expr) : Array (Slot × Int) := Id.run do
  let mut upper : Std.HashMap Slot Int := {}
  for e in tests do
    let .bin _ (.read k) (.lit n) := e | continue
    if n > 1 then upper := upper.insert k (max (upper[k]?.getD n) n)
  return upper.toList.toArray

/-- Reuse input profiles at observed guarded menus, then compose actual save
producers and consumers. Choose the longest observed consumer tape to retain
downstream decisions while the ordinary fork worklist explores its alternatives. -/
private def crossEntryInputs (p : Program) (idx : Tags) (graph : Graph) (initial : Corpus)
    (profiles : Array InputRun) (atMenus : Array Observation) : IO Corpus := do
  let mut db := initial
  let titleHistories := initial.titles.filterMap fun title =>
    (titleHistory p title).map fun mem => (title,mem)
  for goal in atMenus do
    let action := goal.action.getD .advance
    if (db.atSite goal.cursor).any (fun path => goal.matches path.state action) then continue
    let mut found := false
    for (title,mem) in titleHistories do
      unless goal.scope.all (fun (e,b) => (e.eval title.state.regs != 0) == b) do continue
      for donor in profiles do
        unless donor.tape.contains goal.cursor do continue
        let some run := fromTitle p title mem donor | continue
        let (stop,_,_) := scanInputs p graph idx run {} false false (some goal)
        unless goal.matches stop.path.state action do continue
        let some next := stop.path.step p action | continue
        db ← IO.ofExcept (db.add p idx next)
        found := true
        break
      if found then break
  let mut loads : Std.HashMap Cursor InputRun := {}
  for run in profiles do
    let some pos := run.start.path.state.cursor | continue
    if run.loaded && (loads[pos]?).all (fun prev => prev.tape.size < run.tape.size) then
      loads := loads.insert pos run
  let predicates := titlePredicates graph
  let counters := titleCounters predicates
  for (_,consumer) in loads do
    let some base := titleBefore p consumer | continue
    let some mem := titleHistory p base | continue
    let mut archives : Std.HashSet Store := {}
    let mut starts := #[]
    for donor in profiles do
      let some archive := donor.saved | continue
      if archives.contains archive then continue
      let some run := fromTitle p base mem donor | continue
      let (endSchool,_,_) := scanInputs p graph idx run {} false
      unless endSchool.path.state.cursor.isNone && archive.all (fun (r,v) => endSchool.path.state.regs.read r == v) do continue
      let some schoolMem := titleHistory p endSchool.path | continue
      let some story := fromTitle p endSchool.path schoolMem consumer | continue
      archives := archives.insert archive
      starts := starts.push story
    -- Replay on newly witnessed outcomes of source tests over persistent registers. A
    -- fresh predicate outcome after another award can enable the next ending.
    let mut consumed : Std.HashSet (List Int × Nat × Bool) := {}
    let mut first := true
    repeat
      let mut fresh := #[]
      for title in db.titles do
        let (.enter i,_) :: _ := consumer.start.path.moves | continue
        unless (title.step p (.enter i)).isSome do continue
        let counts := counters.toList.map fun (k,upper) => min (upper+1) (title.state.regs.read k)
        let mut novel := false
        for i in [:predicates.size] do
          let feature := (counts,i,predicates[i]!.eval title.state.regs != 0)
          unless consumed.contains feature do
            novel := true
            consumed := consumed.insert feature
        unless novel do continue
        let some mem := titleHistory p title | continue
        if let some run := fromTitle p title mem consumer then fresh := fresh.push run
      if first then fresh := starts ++ fresh
      first := false
      if fresh.isEmpty then break
      db ← expandRuns p idx graph db fresh (fun _ => false)
  exploreStats "Cross-entry inputs" initial db
  return db

/-- Forward intraprocedural reachability is used only to rank search seeds.
Calls may return and retries are left to concrete execution. -/
private def localGuards (p : Program) (target : Cursor) : Array (Cursor × Expr × Bool) := Id.run do
  let some sc := p.findScene? target.scene | return #[]
  let code := sc.code
  let mut reaches := (Array.mkArray (target.pc+1) false).set! target.pc true
  let mut guards := #[]
  for offset in [:target.pc] do
    let pc := target.pc-1-offset
    let falls := reaches[pc+1]!
    let possible := match code[pc]!.op with
      | .go dst => pc < dst && reaches[dst]?.getD false
      | .test _ dst => falls || (pc < dst && reaches[dst]?.getD false)
      | .jump .. | .ret | .returnmenu => false
      | _ => falls
    if let .test e dst := code[pc]!.op then
      let other := pc < dst && reaches[dst]?.getD false
      if falls != other then guards := guards.push (⟨sc.id,pc⟩,e,falls)
    reaches := reaches.set! pc possible
  return guards

/-- Keep the continuation which actually reached a guarding test, and try it
after a different history at a shared input. Prefer a prefix which already has
the needed guard value and agrees on the remaining story registers. -/
private def bridgeGuard (p : Program) (graph : Graph) (db : Corpus) (donor : Path)
    (e : Expr) (polarity : Bool) (goal : Observation) : Option Path := Id.run do
  let mut tape : InputTape := {}
  let mut decisions := []
  let mut state : State := {names := donor.state.names}
  for (a,count) in donor.moves.reverse do
    let mut remaining := count
    while remaining > 0 do
      if a matches .enter _ then
        tape := {}
        decisions := []
      if (a matches .choose _ | .answer _) then
        let some pos := state.cursor | return none
        decisions := (pos,state,tape)::decisions
        tape := tape.insert pos ((tape[pos]?.getD #[]).push a)
      -- Only a run of advances inside narration can skip its leaf. Every other
      -- input, including an advance over a write or test, executes once.
      let room := if a == .advance then (state.cursor.map (p.narrationRoom ·)).getD 0 else 0
      let n := min remaining room
      if n > 0 then
        state := state.afterNarrations state.cursor.get! n
        remaining := remaining-n
        continue
      let some next := transition p state a | return none
      state := next
      remaining := remaining-1
  for (pos,s,played) in decisions do
    if (e.eval s.regs != 0) == polarity then continue
    let sLookup := s.regs.foldl (fun m (k,v) => m.insertIfNew k v) ({} : Std.HashMap Slot Int)
    let mut best := none
    let mut distance := 0
    for point in db.pool[pos]?.getD #[] do
      let t := point.path.state
      unless t.stack == s.stack && (e.eval t.regs != 0) == polarity do continue
      -- First-wins lookup matches `Store.read`; count every original row so
      -- repeated slots, zeros and ties keep the old distance exactly.
      let tLookup := t.regs.foldl (fun m (k,v) => m.insertIfNew k v) ({} : Std.HashMap Slot Int)
      let missing := s.regs.foldl (fun n (k,v) => if tLookup.getD k 0 != v then n+1 else n) 0
      let extra := t.regs.foldl (fun n (k,_) => if sLookup.getD k 0 == 0 then n+1 else n) 0
      let different := missing + extra
      if best.isNone || different < distance then
        best := some point
        distance := different
    let some point := best | continue
    let run : InputRun := {start := ⟨point.path,played,point.memory,{}⟩, tape}
    let (stop,_,_) := scanInputs p graph {} run {} false false (some goal)
    if goal.matches stop.path.state (.choose 0) then return some stop.path
  return none

/-- Two adjacent menus can share one compressed run of the same choice. Every
actual input step keeps its own cursor, tape and played prefix. -/
def bridgeRunTest : IO Unit := do
  let choices : Array Choice := #[⟨0,some 0⟩,⟨1,some 1⟩]
  let code := Code.flat #[
    ⟨10,.menu ⟨.f,0⟩ choices⟩,
    ⟨11,.menu ⟨.f,1⟩ choices⟩,
    ⟨12,.menu ⟨.f,2⟩ choices⟩,
    ⟨13,.returnmenu⟩]
  let p : Program := ⟨[Scene.mk 1 #[] code],#[⟨1,1,.lit 1⟩],⟨.g,0⟩,#[],#[]⟩
  let some entered := ({} : Path).step p (.enter 0) | throw (IO.userError "missing bridge entry")
  let some alt := entered.step p (.choose 0) | throw (IO.userError "missing alternate history")
  let some donor := (entered.step p (.choose 1)).bind (·.step p (.choose 1))
    | throw (IO.userError "missing repeated decision donor")
  let point : Checkpoint := ⟨alt,{},⟨0,0,0⟩,[]⟩
  let db : Corpus := {pool := ({} : Std.HashMap Cursor (Array Checkpoint)).insert ⟨1,1⟩ #[point]}
  let goal : Observation := ⟨⟨1,2⟩,some (.choose 0),none,none,0⟩
  let some path := bridgeGuard p (buildGraph p #[]) db donor (.read ⟨.f,0⟩) false goal
    | throw (IO.userError "bridge lost the second decision in one input run")
  unless path.state.cursor == some ⟨1,2⟩ do
    throw (IO.userError "bridge did not replay the alternate second decision")

/-- Search unseen physical menus from covered tests in the same scene. Each
accepted splice executes the real inputs again from its own reachable prefix. -/
def bridgeMenus (p : Program) (graph : Graph) (idx : Tags) (initial : Corpus) : IO Corpus := do
  let mut db := initial
  for m in gameMenus p do
    if db.choiceHits.contains (m.cursor,0) then continue
    let goal : Observation := ⟨m.cursor,some (.choose 0),none,none,0⟩
    let mut found := false
    for (pos,e,polarity) in localGuards p m.cursor do
      for donor in db.atSite pos do
        if (e.eval donor.state.regs != 0) == polarity then continue
        let some path := bridgeGuard p graph db donor e polarity goal | continue
        for i in [:m.choices.size] do
          let some next := path.step p (.choose i) | continue
          db ← IO.ofExcept (db.add p idx (continueFork p next))
        found := true
        break
      if found then break
  exploreStats "Bridge menus" initial db
  return db

/-- Expand all physical arms for which the corpus already has a reachable
menu state. Each new continuation can expose further menus in any chapter. -/
private def forkMenus (p : Program) (idx : Tags) (initial : Corpus) : IO Corpus := do
  let menus := gameMenus p
  let mut db := initial
  repeat
    let old := db.choiceHits.size
    for menu in menus do
      let some points := db.pool[menu.cursor]? | continue
      let some point := points[0]? | continue
      for i in [:menu.choices.size] do
        if db.choiceHits.contains (menu.cursor,i) then continue
        let some next := point.path.step p (.choose i) | continue
        db ← IO.ofExcept (db.add p idx (continueFork p next))
    if old == db.choiceHits.size then break
  exploreStats "Fork menus" initial db
  return db

/-- Explore input variations on the legally replayed starting corpus. -/
def inputCorpus (p : Program) (index : Tags) (graph : Graph) (initial : Corpus) : IO Corpus := do
  let profiles := inputRuns p index initial.traces
  let explored ← expandInputs p index graph initial profiles
  let profiles := inputRuns p index (explored.traces.extract initial.traces.size explored.traces.size) profiles
  let composed ← crossEntryInputs p index graph explored profiles.runs ((strategyInventories p).map (·.2))
  forkMenus p index (← bridgeMenus p graph index composed)

end Clannad.Verify
