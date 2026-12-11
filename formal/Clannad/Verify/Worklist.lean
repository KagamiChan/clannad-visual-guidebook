import Clannad.Verify.EntrySearch
import Clannad.Verify.Explore
import Clannad.Verify.Graph
import Clannad.Verify.History
import Clannad.Verify.Menus
import Clannad.Verify.Persistent
import Clannad.Verify.Task

namespace Clannad.Verify
open Generated Solver Lean

/-- Assemble the domain tasks in one stable order: menu inventory, persistent
outcomes, then each chapter's graph, jump and history work. -/
def workItems (p : Program) (book : Array Guide.Section) (c : Catalog)
    (outcomes : Array PersistentClaim) (menus : Array GameMenu) (scope : VerifyOptions) : Array Task := Id.run do
  let mut work : Array Task := #[]
  work := work ++ menuTasks p c book menus scope
  work := work ++ persistentTasks p c book outcomes scope
  for ch in book do
    if !scope.sectionMatches ch.sectionId then continue
    let histories := chapterHistorySites c ch
    let localHistory := !ch.nodes.any (usesSchoolSave c)
    work := work ++ graphTasks p c ch histories localHistory scope
    for n in ch.nodes do
      work := work ++ jumpTasks p c ch n histories localHistory scope
      work := work ++ historyTasks p c ch n scope
  return work

private structure ReplayMemo where
  checkedHits : Array Hit
  hit : Option Hit
  diag : SearchDiag

/-- Saved search evidence is reachable only through the exact index supplied by
the task. There is no unindexed pairing over every visit in the corpus. -/
private def storedProof (p : Program) (db : Corpus) (task : Task) (hits : Array Hit) :
    Option Hit × SearchDiag := Id.run do
  let mut diag : SearchDiag := { checker := some task.key.1 }
  let mut tried := 0
  for hit in hits do
    tried := tried+1
    match extract db p hit with
    | .error err =>
      -- A replay/extract failure is a real sample, but not a checker rejection.
      diag := {diag with sampleRejection := some err, sampleSource := some "replay/extract", checker := none}
    | .ok cert =>
      if task.accepts cert then return (some hit,{diag with indexedHitsTried := tried})
      diag := {diag with checkerRejections := diag.checkerRejections+1}
  return (none,{diag with indexedHitsTried := tried})

/-- Success depends only on the prefix through its first witness. A miss
depends on the whole list. Validate the tapes too, since the same trace number
can refer to different evidence (or start referring to a tape after growth). -/
private def ReplayMemo.matches (m : ReplayMemo) (hits : Array Hit) (sameTrace : Array Bool) : Bool :=
  m.checkedHits.size <= hits.size &&
    (m.hit.isSome || m.checkedHits.size == hits.size) &&
    (Array.range m.checkedHits.size).all fun i =>
      let old := m.checkedHits[i]!
      let hit := hits[i]!
      old.start == hit.start && old.stop == hit.stop && old.trace == hit.trace &&
        sameTrace[hit.trace]?.getD false

private abbrev ReplayResult := Proved × Std.HashMap (String × String) SearchDiag

private def replayShard (p : Program) (tasks : Array Task) (db : Corpus)
    (prior : Option (Array (Option ReplayMemo))) (sameTrace : Array Bool) :
    ReplayResult × Array (Option ReplayMemo) := Id.run do
  let mut proved : Proved := {}
  let mut diags : Std.HashMap (String × String) SearchDiag := {}
  let mut memos := #[]
  for (task,i) in tasks.zipWithIndex do
    unless ["edge","jump","choiceRef","includesSkipped","persistentOutcome"].contains task.key.1 &&
        !proved.contains task.key do
      if prior.isSome then memos := memos.push none
      continue
    let hits := task.indexed.map (· db) |>.getD #[]
    let cached := (prior.bind fun ms => ms[i]?.join).filter (·.matches hits sameTrace)
    let (hit,diag) := match cached with
      | some m => (m.hit,m.diag)
      | none => storedProof p db task hits
    if prior.isSome then
      let memo := match cached with
        | some m => m
        | none => ⟨hits.extract 0 diag.indexedHitsTried,hit,diag⟩
      memos := memos.push (some memo)
    diags := diags.alter task.reportKey fun n => some ((n.getD {}).merge diag)
    if let some hit := hit then proved := proved.insert task.key hit
  return ((proved,diags),memos)

private def runProofReplay (p : Program) (tasks : Array Task) (db : Corpus)
    (previous : Option (Array (Array (Option ReplayMemo)))) (sameTrace : Array Bool) :
    IO (ReplayResult × Array (Array (Option ReplayMemo))) := do
  let mut jobs := #[]
  for base in [:tasks.size:16] do
    let shard := tasks.extract base (base+16)
    let memos := previous.map fun ms => ms[base/16]?.getD #[]
    jobs := jobs.push (← IO.asTask (IO.lazyPure fun _ => replayShard p shard db memos sameTrace))
  let mut proved : Proved := {}
  let mut diags : Std.HashMap (String × String) SearchDiag := {}
  let mut memos := #[]
  for job in jobs do
    let ((part,counts), shardMemos) ← IO.wait job >>= IO.ofExcept
    if previous.isSome then memos := memos.push shardMemos
    for (key,steps) in part do
      unless proved.contains key do proved := proved.insert key steps
    for (key,diag) in counts do
      diags := diags.alter key fun n => some ((n.getD {}).merge diag)
  return ((proved,diags),memos)

/-- Uncached proof replay for an independently loaded corpus or diagnostic. -/
def replayProofsDetailed (p : Program) (tasks : Array Task) (db : Corpus) : IO ReplayResult := do
  return (← runProofReplay p tasks db none #[]).1

/-- Create a replay pass for successive snapshots of one verification. Capture
the immutable program and ordered task declarations, including their checker
closures; a different program or task list needs a new pass. -/
def newProofReplay (p : Program) (tasks : Array Task) : IO (Corpus → IO ReplayResult) := do
  let previous ← IO.mkRef ((#[], #[]) : Array Trace × Array (Array (Option ReplayMemo)))
  return fun db => do
    let (traces,memos) ← previous.get
    let common := min traces.size db.traces.size
    let sameTrace := (Array.range common).map fun i => traces[i]! == db.traces[i]!
    let (result,memos) ← runProofReplay p tasks db (some memos) sameTrace
    previous.set (db.traces,memos)
    return result

def replayProofs (p : Program) (tasks : Array Task) (db : Corpus) : IO Proved :=
  return (← replayProofsDetailed p tasks db).1

structure Discovery where
  db : Corpus
  proved : Proved := {}
  diags : Std.HashMap (String × String) SearchDiag := {}
  /-- Unproved derived tasks removed before dispatch because their parent
  condition already passed. Some might also have retired on their own. -/
  withdrawn : Nat := 0
  deriving Inhabited

private structure PreparedPlan where
  goals : Array Observation
  slices : Array Slice

private structure Pending where
  task : Task
  plans : Option (Array PreparedPlan) := none
  /-- A plan was dropped because a goal cursor was absent from the graph. -/
  goalMissing : Bool := false
  goalMissingReason : Option String := none
  /-- Roots retired by state: titleStateOnly tasks, or any task whose plans never
  reached the checker for this title. -/
  searchedStates : Std.HashSet State := {}
  /-- Exact history-sensitive prefixes retired after a rejected exploration. -/
  searchedPrefixes : Std.HashSet (NameMode × Moves) := {}

/-- Whether this task has already cached the root, so it can be skipped. -/
private def Pending.cached (entry : Pending) (title : Path) : Bool :=
  entry.searchedStates.contains title.state ||
    (!entry.task.titleStateOnly &&
      entry.searchedPrefixes.contains (title.state.names,title.moves))

/-- One plan's ordered starts and the search report over them. -/
private structure PlanSearch where
  roots : Array Path
  firstTitle : Nat
  report : SearchReport
  deriving Inhabited

/-- Cache only roots this task actually searched. In every plan the title must
either be fully explored or have had the complete budget by itself (root 0). A
root that merely hit a shared budget is left eligible: a retry alone with the
full budget may still succeed. When no plan reached the checker, the title state
is a sound key even for history-sensitive tasks; otherwise history tasks retire
only the exact prefix that was rejected. -/
private def Pending.cacheSearched (entry : Pending) (count : Nat)
    (plans : Array PlanSearch) : Pending := Id.run do
  let mut entry := entry
  for j in [:count] do
    let qualified := plans.all fun p =>
      let i := p.firstTitle + j
      i < p.report.exhausted || (i == 0 && p.report.budgetRoot == some 0)
    if qualified then
      let inspected := plans.any fun p =>
        let i := p.firstTitle + j
        p.report.rejected[i]!
      let first := plans[0]!
      let title := first.roots[first.firstTitle+j]!
      if entry.task.titleStateOnly || !inspected then
        entry := {entry with searchedStates := entry.searchedStates.insert title.state}
      else
        entry := {entry with searchedPrefixes :=
          entry.searchedPrefixes.insert (title.state.names,title.moves)}
  return entry

/-- The final report's condition check for one parent node on the current corpus.
This reuses the report's lookup and single-node choice evidence, and only
resolves the explicit children of this parent. -/
private def conditionPasses (p : Program) (c : Catalog) (ch : Guide.Section) (n : Guide.Node)
    (db : Corpus) (proved : Proved) : Bool := Id.run do
  let some ref := n.conditionRef | return false
  let lookup := historyLookup db
  let choices := childChoiceEvidence p c ch n lookup proved
  return (conditionEvidence p c ch n ref choices lookup).isOk

/-- Withdraw every derived witness/choice task once its parent condition already
verifies on this snapshot. A parent is evaluated once, however many siblings it
owns. The count is only the unproved tasks removed before dispatch; tasks that
would also have retired on their own are not distinguished or claimed as savings. -/
private def retireSatisfied (p : Program) (c : Catalog) (book : Array Guide.Section)
    (db : Corpus) (proved : Proved) (pending : Array Pending) : Array Pending × Nat := Id.run do
  let mut parents : Std.HashSet String := {}
  for entry in pending do
    if proved.contains entry.task.key then continue
    if let some parent := entry.task.parentCondition then parents := parents.insert parent
  if parents.isEmpty then return (pending,0)
  let mut satisfied : Std.HashSet String := {}
  for ch in book do
    for n in ch.nodes do
      if !parents.contains n.id || satisfied.contains n.id then continue
      if conditionPasses p c ch n db proved then satisfied := satisfied.insert n.id
  let mut kept := #[]
  let mut withdrawn := 0
  for entry in pending do
    if entry.task.parentCondition.any satisfied.contains then
      if !proved.contains entry.task.key then withdrawn := withdrawn + 1
    else kept := kept.push entry
  return (kept,withdrawn)

private def solvePending (p : Program) (graph : Graph) (ret : Array Nat)
    (entry : Pending) (points : Std.HashMap Cursor (Array Checkpoint)) (titles : Array Path) :
    Pending × Option (Path × Nat × Nat) × SearchDiag := Id.run do
  let checker := some entry.task.key.1
  let mut diag : SearchDiag := {
    missingGoal := entry.goalMissing
    missingGoalReason := entry.goalMissingReason
    checker }
  let (plans,missingReason) : Array PreparedPlan × Option String := match entry.plans with
    | some saved => (saved,none)
    | none => Id.run do
      let mut prepared : Array PreparedPlan := #[]
      let mut missing : Option String := none
      for plan in entry.task.plans do
        let goals := plan.toArray
        let (slices,reason) := prepareChecked graph ret goals
        if slices.isEmpty then
          if missing.isNone then missing := some (reason.getD "prepared search goal is missing from the graph")
        else prepared := prepared.push ⟨goals,slices⟩
      return (prepared,missing)
  let mut entry := {entry with plans := some plans}
  if !entry.task.plans.isEmpty then
    match missingReason with
    | some reason =>
      entry := {entry with goalMissing := true, goalMissingReason := some reason}
      diag := {diag with missingGoal := true, missingGoalReason := some reason}
    | none => pure ()
  let search := fun (plan : PreparedPlan) (starts : Array Path) =>
    let accept := fun (path : Path) (cut : Nat) =>
      let tape := Trace.ofPath path
      let stop := tape.moves.foldl (fun n r => n+r.2) 0
      entry.task.accepts ⟨tape.names,tape.slice 0 cut,tape.slice cut stop,path.state⟩
    searchSlices p graph ret plan.goals plan.slices starts 192 accept entry.task.historySites
  let found := fun (path : Path) (cut : Nat) =>
    some (path,cut,path.moves.foldl (fun n x => n+x.2) 0)
  -- Remove roots already retired by this task. State-only roots are already
  -- first-per-state in round order; history-sensitive tasks keep every prefix.
  let eligible := if entry.task.titleStateOnly then
    titles.filter fun title => !entry.searchedStates.contains title.state
  else titles.filter fun title =>
    !entry.searchedStates.contains title.state &&
      !entry.searchedPrefixes.contains (title.state.names,title.moves)
  if plans.isEmpty then return (entry,none,diag)
  if points.isEmpty && eligible.isEmpty then return (entry,none,diag)
  -- One budget per plan spans the ordered eligible roots. With checkpoints the
  -- plan starts are seeded before those titles; otherwise the titles themselves
  -- are the starts from the beginning.
  let mut planSearches : Array PlanSearch := #[]
  for plan in plans do
    let starts := if points.isEmpty then eligible else
      predecessorSeeds graph ret plan.slices[0]! plan.goals[0]! points eligible (·.path)
    let firstTitle := if points.isEmpty then 0 else starts.size - eligible.size
    let report := search plan starts
    planSearches := planSearches.push ⟨starts,firstTitle,report⟩
    diag := diag.merge (SearchDiag.ofReport report starts.size 0 (checker := checker))
    match report.result with
    | .found path cut => return (entry,found path cut,diag)
    | .limit .. => pure ()
    | .exhausted => pure ()
  entry := entry.cacheSearched eligible.size planSearches
  return (entry,none,diag)

/-- One bounded production search for diagnosis. It uses the same plans, budget
and, checker as the worklist but never writes a trace or changes discovery. -/
def diagnoseTask (p : Program) (graph : Graph) (task : Task) (db : Corpus) :
    SearchDiag × Option (Path × Nat × Nat) := Id.run do
  let ret := graph.returnDistances
  let mut points : Std.HashMap Cursor (Array Checkpoint) := {}
  for (pos,point) in db.newPoints do
    points := points.insert pos ((points[pos]?.getD #[]).push point)
  let (_,found,diag) := solvePending p graph ret {task := task} points db.titles
  return (diag,found)


/-- The frontier reads only the starting machine state. Run its full bound
once per state, then join every returned suffix to the actual witness prefix. -/
private structure TitleRoots where
  queue : Array Path := #[]
  head : Nat := 0
  seen : Std.HashSet (NameMode × Moves) := {}
  suffixes : Std.HashMap State (Array Path × Bool) := {}
  limited : Bool := false

private def TitleRoots.advance (roots : TitleRoots) (p : Program) (starts : Array Path)
    (budget : Nat) : TitleRoots × Array Path := Id.run do
  let mut r := roots
  for path in starts do
    let key := (path.state.names,path.moves)
    unless r.seen.contains key do
      r := {r with seen := r.seen.insert key, queue := r.queue.push path}
  let mut titles := #[]
  let stop := min r.queue.size (r.head + budget)
  for i in [r.head:stop] do
    let root := r.queue[i]!
    let cached := r.suffixes[root.state]?
    let (suffixes,limited) := match cached with
      | some result => result
      | none => titlePrefixes p #[{state := root.state}] budget
    if cached.isNone then r := {r with suffixes := r.suffixes.insert root.state (suffixes,limited)}
    for suffix in suffixes do
      let moves := suffix.moves.reverse.foldl (fun ms (a,n) => push ms a n) root.moves
      titles := titles.push {suffix with moves}
    r := {r with limited := r.limited || limited}
  if stop == r.queue.size then r := {r with queue := #[], head := 0}
  else r := {r with head := stop}
  return (r,titles)

/-- Each round reads one snapshot. Unresolved plans keep their slices and
receive only the checkpoints and title states admitted since their last round. -/
def discover (p : Program) (graph : Graph) (tasks : Array Task) (idx : Tags) (initial : Corpus)
    (proved : Proved := {}) (c : Catalog := {}) (book : Array Guide.Section := #[])
    (diags : Std.HashMap (String × String) SearchDiag := {}) : IO Discovery := do
  let ret := graph.returnDistances
  let mut d : Discovery := ⟨initial,proved,diags,0⟩
  let mut pending := tasks.map fun t => ({task := t} : Pending)
  let mut pointOffset := 0
  let mut titleOffset := 0
  let mut frontier : TitleRoots := {}
  let mut checkedSize : Option Nat := none
  let mut round := 0
  let mut dispatched := 0
  let mut advanceNanos := 0
  let mut solveNanos := 0
  while !pending.isEmpty do
    round := round+1
    let db := d.db
    if checkedSize != some db.traces.size || round % 100 == 0 then
      let timing := if round > 1 then
        s!", steady advance {advanceNanos/1000000} ms, steady solve {solveNanos/1000000} ms" else ""
      IO.println s!"Worklist round {round}: {pending.size} tasks, {db.traces.size} replays, {dispatched} task dispatches{timing}."
      (← IO.getStdout).flush
    let mut points : Std.HashMap Cursor (Array Checkpoint) := {}
    let mut newRoots := #[]
    for i in [pointOffset:db.newPoints.size] do
      let (pos,point) := db.newPoints[i]!
      points := points.insert pos ((points[pos]?.getD #[]).push point)
      newRoots := newRoots.push point.path
    let titles := db.titles.extract titleOffset db.titles.size
    pointOffset := db.newPoints.size
    titleOffset := db.titles.size
    let advanceStart ← IO.monoNanosNow
    let (nextFrontier,evolved) := frontier.advance p (titles ++ newRoots) 192
    let advanceEnd ← IO.monoNanosNow
    if round > 1 then advanceNanos := advanceNanos + (advanceEnd-advanceStart)
    frontier := nextFrontier
    let roots := titles ++ evolved
    if !(roots.isEmpty && points.isEmpty && (frontier.head < frontier.queue.size)) then
      let changed := checkedSize != some db.traces.size
      checkedSize := some db.traces.size
      -- A condition parent verified by the final report makes every remaining
      -- witness/choice search under it redundant. Evaluate each parent once per
      -- snapshot and keep the count of tasks that were not already retired.
      if changed then
        let (next,withdrawn) := retireSatisfied p c book db d.proved pending
        pending := next
        if withdrawn > 0 then d := {d with withdrawn := d.withdrawn + withdrawn}
      -- State-only tasks see the same first-per-state roots in round order.
      let stateRoots := Id.run do
        let mut seen : Std.HashSet State := {}
        let mut out := #[]
        for title in roots do
          if seen.contains title.state then continue
          seen := seen.insert title.state
          out := out.push title
        return out
      let solveStart ← IO.monoNanosNow
      let mut workers := #[]
      let mut retry := #[]
      for entry in pending do
        if d.proved.contains entry.task.key then continue
        -- History-sensitive tasks still receive every real prefix; only the
        -- state-only tasks share one deduplicated ordered root list per round.
        let starts := if entry.task.titleStateOnly then stateRoots else roots
        if !changed && points.isEmpty && starts.all entry.cached then
          retry := retry.push entry
          if frontier.limited then
            let key := entry.task.reportKey
            let base := d.diags[key]?.getD {}
            let diag := {base with titleFrontierLimited := true}
            d := {d with diags := d.diags.insert key diag}
          continue
        workers := workers.push (← IO.asTask (IO.lazyPure fun _ =>
          if changed && entry.task.covered db then none else some (solvePending p graph ret entry points starts)))
      let mut added := false
      for worker in workers do
        let some (entry,found,diag) ← IO.wait worker >>= IO.ofExcept | continue
        let key := entry.task.reportKey
        let merged := (d.diags[key]?.getD {}).merge diag
        let merged := if frontier.limited then {merged with titleFrontierLimited := true} else merged
        d := {d with diags := d.diags.insert key merged}
        if let some (path,cut,stop) := found then
          unless d.proved.contains entry.task.key do
            let trace := d.db.traces.size
            let db ← IO.ofExcept (d.db.add p idx (if entry.task.extend then continueFork p path else path))
            d := {d with db,proved := d.proved.insert entry.task.key ⟨cut,stop,trace⟩}
            added := true
        else retry := retry.push entry
      let solveEnd ← IO.monoNanosNow
      if round > 1 then solveNanos := solveNanos + (solveEnd-solveStart)
      dispatched := dispatched + workers.size
      unless added || (frontier.head < frontier.queue.size) do break
      pending := retry
  IO.println s!"Worklist finished after {round} rounds with {d.db.traces.size} replays, {d.withdrawn} unproved derived tasks withdrawn before dispatch after their condition passed, steady advance {advanceNanos/1000000} ms, steady solve {solveNanos/1000000} ms."
  (← IO.getStdout).flush
  return d


inductive EntryPass where
  | title | checkpoint | inventory | transfer | neighbors | finish
  deriving BEq

/-- Share title preconditions across open declarations. Search guard inventories
first so a school save can use an entry unlocked by one of those searches. -/
private def entryInventories (p : Program) (graph : Graph) (cg : CallGraph)
    (tasks : Array Task) (idx : Tags) (db : Corpus) : IO Corpus := do
  let mut saves := #[]
  let mut guards := #[]
  for task in tasks do
    for goal in task.plans.flatten do
      let predicates := goal.branch.toList ++ goal.scope.toList
      if predicates.isEmpty then continue
      let some point := db.pool[goal.cursor]?.bind (·[0]?) | continue
      let some entry := point.path.moves.findSome? (fun (a,_) => match a with
        | .enter j => some j | _ => none) | continue
      unless saves.contains (entry,goal) do saves := saves.push (entry,goal)
      for pred in predicates do
        unless guards.contains (entry,pred) do guards := guards.push (entry,pred)
  let profiles := Thunk.mk fun _ => certifiedInputRuns p
  let integrate := fun (base : Corpus) (workers : Array (_root_.Task (Except IO.Error (Option Path)))) => do
    let mut result := base
    for worker in workers do
      if let some title ← IO.wait worker >>= IO.ofExcept then
        let tape := Trace.ofPath title
        unless result.traces.contains tape do
          result ← IO.ofExcept (result.indexTrace p idx tape (some title.state))
    pure result
  let guardJobs ← guards.mapM fun (entry,pred) =>
    IO.asTask (IO.lazyPure fun _ => guardedEntry p graph db entry pred profiles)
  let guarded ← integrate db guardJobs
  let saveJobs ← saves.mapM fun (entry,goal) =>
    IO.asTask (IO.lazyPure fun _ => savedEntry p graph cg guarded entry goal)
  integrate guarded saveJobs

/-- Search open declarations on a shared snapshot and admit their checked
continuations in declaration order, independently of worker scheduling. -/
def discoverEntries (p : Program) (graph : Graph) (cg : CallGraph) (tasks : Array Task)
    (idx : Tags) (db : Corpus) (missing : Std.HashSet (String × String)) (pass : EntryPass) :
    IO Corpus := do
  let pending := tasks.filter fun t => missing.contains t.reportKey && !t.covered db
  if pass == .neighbors then
    let sites := pending.toList.flatMap fun t => t.plans.flatten.map (·.cursor)
    return ← neighboringInputs p idx graph db sites
  let db ← if pass == .inventory then entryInventories p graph cg pending idx db else pure db
  let points := if pass == .title then #[] else db.newPoints.map (·.2.path)
  let workers ← pending.mapM fun task => IO.asTask (IO.lazyPure fun _ => Id.run do
    let plans := task.plans.mergeSort (fun x y => x.length ≥ y.length)
    let accept := fun (path : Path) (cut : Nat) =>
      let actions := expand path.moves
      task.accepts ⟨path.state.names,actions.take cut,actions.drop cut,path.state⟩
    if pass == .transfer || pass == .finish then
      let path := transferPlans p graph db plans accept
      if path.isSome || pass == .transfer then return path
    -- Reserve the widest search for declarations that also resisted input transfer.
    let sites := if pass == .inventory || pass == .finish then {} else task.historySites
    let budget := if pass == .finish then 5000000 else if pass == .inventory then 500000 else 100000
    for plan in plans do
      if let some path := searchEntry p graph cg plan db.titles points sites
          (task.key.1 == "includesSkipped") accept budget then return some path
    return none)
  let mut result := db
  for (task,worker) in pending.zip workers do
    if let some path ← IO.wait worker >>= IO.ofExcept then
      unless result.traces.size > db.traces.size && task.covered result do
        result ← IO.ofExcept (result.add p idx (continueFork p path))
  return result

def query (ids : List String) (sections : Array Guide.Section) (table : Guide.Menus) : IO Unit := do
  let c ← IO.ofExcept (catalog program sections table)
  let some src := ids.head? | throw (IO.userError "missing starting card")
  let dst := ids.getLast!
  let plans ← IO.ofExcept (objectives c ids)
  let base := tags program sections c
  let idx := base.withSites <| base.sites.map fun _ xs => xs.map fun t =>
    if t.card.id == src && !t.destinations.contains dst then {t with destinations := t.destinations.push dst}
    else t
  let corpus ← initialCorpus idx
  let key := ("query",String.intercalate " → " ids)
  let sites := (ids.flatMap fun id => (sitesFor c id).toList.flatMap fun s =>
    ((s.prior.getD #[] ++ s.excludedChoices.flatten).map (·.cursor)).toList)
  let accepts := checkEndpoints program c src dst
  let existing := fun (db : Corpus) => (db.edgeHits c.sectionsByNode[src]! src dst ++
      (db.jumps[(src,dst)]?.getD #[])).findSome? fun hit => do
    let cert ← (extract db program hit).toOption
    guard (accepts cert)
    return hit.stop
  let task : Task := {
    key := key
    plans := plans
    covered := fun _ => false
    accepts := accepts
    historySites := Std.HashSet.ofList sites }
  let showResult := fun (steps : Nat) => IO.println s!"{key.2}: {steps} checked steps from the title"
  if let some steps := existing corpus then return ← showResult steps
  let graph := idx.graph program
  let fast ← discover program graph #[task] idx corpus
  if let some hit := fast.proved[key]? then return ← showResult hit.stop
  let expanded ← expandInputs program idx graph corpus (inputRuns program idx corpus.traces) (fun db => (existing db).isSome)
  if let some steps := existing expanded then return ← showResult steps
  let finalSearch ← discover program graph #[task] idx expanded
  if let some hit := finalSearch.proved[key]? then return ← showResult hit.stop
  let cg := callGraph program graph
  let mut db := finalSearch.db
  for pass in [EntryPass.title,.checkpoint,.inventory,.finish] do
    db ← discoverEntries program graph cg #[task] idx db (.ofList [key]) pass
    if let some steps := existing db then return ← showResult steps
  throw (IO.userError "no checked witness within the search budget")

/-- A mixed round can spend its shared budget on checkpoint roots before any
title. Such a title must stay eligible: in every plan the title root must be
exhausted or have had the complete budget by itself. A title whose checker was
never reached can be cached by state even for a history task; otherwise history
tasks retire only the exact rejected prefix. -/
def checkTitleBudgetCache : IO Unit := do
  let rootAt (n : Nat) : Path := {state := {cursor := some ⟨n,0⟩}}
  let withMoves (n : Nat) (m : Moves) : Path := {state := {cursor := some ⟨n,0⟩}, moves := m}
  let entry (stateOnly : Bool) : Pending :=
    { task :=
        ({
          key := ("test","budgetCache")
          plans := ([] : List (List Observation))
          covered := fun _ => false
          accepts := fun _ => false
          titleStateOnly := stateOnly } : Task) }
  unless (entry true).task.reportKey == ("test","budgetCache") do
    throw (IO.userError "a task without a parent changed its default report key")
  let report (result : Result) (exhausted size : Nat) (budget : Option Nat := none)
      (rejected := Array.mkArray size false) : SearchReport :=
    { result, exhausted, rejected, budgetRoot := budget }
  let c0 := rootAt 90
  let c1 := rootAt 91
  let t0 := rootAt 1
  let t1 := rootAt 2
  -- Checkpoints precede both titles and the shared budget cuts off at t0.
  let first : PlanSearch :=
    { roots := #[c0,c1,t0,t1], firstTitle := 2, report := report (.limit 193 0) 2 4 (some 2) }
  let second : PlanSearch :=
    { roots := #[c0,t0,t1], firstTitle := 1, report := report (.limit 193 0) 1 3 (some 1) }
  let mixed := (entry true).cacheSearched 2 #[first,second]
  unless !mixed.cached t0 && !mixed.cached t1 do
    throw (IO.userError "mixed-round cutoff retired a title that never had its own budget")
  -- Two plans with different title offsets: one exhausts the title, the other
  -- gives it the complete budget alone. Both qualify.
  let exhaustedAt2 : PlanSearch :=
    { roots := #[c0,c1,t0], firstTitle := 2, report := report .exhausted 3 3 }
  let alone : PlanSearch :=
    { roots := #[t0], firstTitle := 0, report := report (.limit 193 0) 0 1 (some 0) }
  let qualified := (entry true).cacheSearched 1 #[exhaustedAt2,alone]
  unless qualified.cached t0 do
    throw (IO.userError "a fully searched title across offset plans was not cached")
  -- A plan that neither exhausted the title nor gave it the full budget must
  -- keep it eligible, even if another plan did qualify it.
  let cutoffAt2 : PlanSearch :=
    { roots := #[c1,t1,t0], firstTitle := 2, report := report (.limit 193 0) 2 3 (some 2) }
  let mixedOffsets := (entry true).cacheSearched 1 #[cutoffAt2,alone]
  unless !mixedOffsets.cached t0 do
    throw (IO.userError "a plan that only gave a shared budget retired the title")
  -- Fully explored roots are safe to retire.
  let complete : PlanSearch :=
    { roots := #[t0,t1], firstTitle := 0, report := report .exhausted 2 2 }
  let done := (entry true).cacheSearched 2 #[complete]
  unless done.cached t0 && done.cached t1 do
    throw (IO.userError "exhausted title was not cached")
  -- A history task retires only the exact rejected prefix, not its state.
  let h0 := withMoves 5 [(.enter 0,1)]
  let h0' := withMoves 5 [(.enter 0,1),(.advance,2)]
  let fresh := withMoves 5 [(.enter 0,2)]
  let rejected : SearchReport := { report .exhausted 1 1 with rejected := #[true] }
  let history := (entry false).cacheSearched 1 #[{ roots := #[h0], firstTitle := 0, report := rejected }]
  unless history.cached h0 && !history.cached h0' && !history.cached fresh do
    throw (IO.userError "history caching lost a real prefix or retired an unsearched one")
  -- A history task whose plans never reached the checker may retire the state.
  let t0Same := withMoves 1 [(.enter 0,9)]
  let plain := (entry false).cacheSearched 1 #[exhaustedAt2,alone]
  unless plain.cached t0 && plain.cached t0Same && !plain.cached fresh do
    throw (IO.userError "never-reached checker did not retire the searched state")
  -- A root active at the cutoff had the whole budget only when it was first.
  let standaloneState := (entry true).cacheSearched 1 #[alone]
  let standaloneHistory := (entry false).cacheSearched 1 #[alone]
  unless standaloneState.cached t0 && standaloneHistory.cached t0 do
    throw (IO.userError "a full standalone budget was not cached")
  let inspected : PlanSearch :=
    { roots := #[t0], firstTitle := 0,
      report := report (.limit 193 0) 0 1 (some 0) #[true] }
  let inspectedHistory := (entry false).cacheSearched 1 #[inspected]
  unless inspectedHistory.cached t0 do
    throw (IO.userError "a fully budgeted inspected history root was not retired")

/-- Only the final parent condition may withdraw derived siblings. One mapped
side is not enough; both sides withdraw the v=0 and opposite-polarity searches
as well. -/
private def conditionWitnessRetirementTest : IO Unit := do
  let a : Slot := ⟨.f,1⟩
  let b : Slot := ⟨.f,2⟩
  let writer := fun id slot => Scene.mk id #[] (.flat #[⟨1,.set slot (.lit 1)⟩,⟨2,.ret⟩])
  let dest := Scene.mk 30 #[] (.flat #[⟨1,.test (.read a) 1⟩,⟨2,.returnmenu⟩])
  let inverse := Scene.mk 31 #[] (.flat #[
    ⟨1,.test (.bin .eq (.read a) (.lit 0)) 1⟩,⟨2,.returnmenu⟩])
  let first := Scene.mk 1 #[] (.flat #[⟨1,.call 10 0⟩,⟨2,.call 20 0⟩,⟨3,.jump 30 0⟩])
  let onlyA := Scene.mk 2 #[] (.flat #[⟨1,.call 10 0⟩,⟨2,.jump 30 0⟩])
  let onlyB := Scene.mk 3 #[] (.flat #[⟨1,.call 20 0⟩,⟨2,.jump 30 0⟩])
  let empty := Scene.mk 4 #[] (.flat #[⟨1,.jump 30 0⟩])
  let p := Program.mk [first,onlyA,onlyB,writer 10 a,writer 20 b,dest,inverse,empty]
    #[⟨1,1,.lit 1⟩,⟨2,2,.lit 1⟩,⟨3,3,.lit 1⟩,⟨4,4,.lit 1⟩] ⟨.g,0⟩ #[] #[]
  let node := fun id kind (point : Guide.ScriptPoint) =>
    ({id,kind,scriptPoints := some #[point],jumps := #[],routeBadges := #[]} : Guide.Node)
  let writerNode := fun id scene => node id "option" {scene := scene,line := 1}
  let parent := {node "conjunct" "condition" {scene := "seen30.ss",line := 1,conjunct := some 0,stage := some 1}
    with
    scriptPoints := some #[
      {scene := "seen30.ss",line := 1,conjunct := some 0,stage := some 1},
      {scene := "seen31.ss",line := 1,stage := some 1}],
    conditionRef := some ⟨"test","A"⟩}
  let ch : Guide.Section := {
    sectionId := "test",route := ""
    subgraphs := #[],nodes := #[writerNode "A" "seen10.ss",writerNode "B" "seen20.ss",parent],edges := #[]}
  let c ← IO.ofExcept (catalog p #[ch] {})
  let pending := (workItems p #[ch] c #[] #[] {only := some .history}).filter
    (·.key.1 == "conditionWitness") |>.map fun t => ({task := t} : Pending)
  unless pending.size == 4 do
    throw (IO.userError "condition witness tasks lost their parent condition")
  unless pending.all (fun e => e.task.reportKey == ("conditionRef","conjunct")) do
    throw (IO.userError "condition witness tasks did not map to their parent condition report row")
  let corpusOf := fun (entries : List Nat) => do
    let mut db : Corpus := {}
    for i in entries do
      let some start := ({} : Path).step p (.enter i)
        | throw (IO.userError "unreachable condition witness fixture")
      db ← IO.ofExcept (db.add p (tags p #[ch] c) (continueFork p start))
    return db
  let oneSided ← corpusOf [0,1]
  let (kept,_) := retireSatisfied p c #[ch] oneSided {} pending
  unless kept.size == pending.size do
    throw (IO.userError "one side of a condition witness withdrew its siblings")
  let full ← corpusOf [0,1,3]
  let (kept,withdrawn) := retireSatisfied p c #[ch] full {} pending
  unless kept.isEmpty && withdrawn == pending.size do
    throw (IO.userError "a complete condition witness did not withdraw every sibling")

/-- Production-built `conditionChoice` siblings: `workItems` derives them from a
parent whose children carry no explicit choice, and the final parent check
resolves each arm through `precedingChoice`. -/
private def conditionChoiceRetirementTest : IO Unit := do
  let slot : Slot := ⟨.f,0⟩
  let code := Code.flat #[
    ⟨10,.menu slot #[⟨1,some 1⟩,⟨2,some 2⟩]⟩,
    ⟨20,.test (.bin .eq (.read slot) (.lit 0)) 2⟩,
    ⟨30,.returnmenu⟩]
  let p : Program := ⟨[Scene.mk 40 #[] code],#[⟨1,40,.lit 1⟩],⟨.g,0⟩,#[],#[]⟩
  let menuSite : Cursor := ⟨40,0⟩
  let guardSite : Cursor := ⟨40,1⟩
  let guard : Expr := .bin .eq (.read slot) (.lit 0)
  let ref := fun (id : String) => (⟨"test",id⟩ : Guide.Ref)
  let bare : String → String → Guide.Node := fun id kind =>
    ({id,kind,jumps := #[],routeBadges := #[]} : Guide.Node)
  let parent : Guide.Node := {(bare "parent" "condition") with conditionRef := some (ref "menuA")}
  let child := bare "child" "option"
  let nodes : Std.HashMap String Guide.Node :=
    ({} : Std.HashMap String Guide.Node).insert "parent" parent
      |>.insert "child" child
      |>.insert "menuA" (bare "menuA" "selection")
      |>.insert "opt1" (bare "opt1" "option") |>.insert "opt2" (bare "opt2" "option")
  let sections : Std.HashMap String String :=
    ({} : Std.HashMap String String).insert "parent" "test"
      |>.insert "child" "test" |>.insert "menuA" "test"
      |>.insert "opt1" "test" |>.insert "opt2" "test"
  let siteAt := fun (cursor : Cursor) => (⟨cursor,none,none,none,0⟩ : Observation)
  let goals : Std.HashMap String (Array Observation) :=
    ({} : Std.HashMap String (Array Observation)).insert "menuA" #[siteAt menuSite]
      |>.insert "opt1" #[⟨menuSite,some (.choose 0),none,none,0⟩]
      |>.insert "opt2" #[⟨menuSite,some (.choose 1),none,none,0⟩]
      |>.insert "parent" #[siteAt guardSite]
      |>.insert "child" #[⟨guardSite,none,some (guard,true),none,0⟩]
  let ch : Guide.Section := {
    sectionId := "test",route := ""
    subgraphs := #[],nodes := #[parent,child],
    edges := #[⟨"e1","parent","child",none⟩]}
  let c : Catalog := {
    chapters := ({} : Std.HashMap String Guide.Section).insert "test" ch
    nodes,sectionsByNode := sections,goals
    menuPairs := #[("menuA","opt1"),("menuA","opt2")] }
  let pending := (workItems p #[ch] c #[] #[] {only := some .history}).map
    fun t => ({task := t} : Pending)
  unless pending.size == 2 && pending.all (fun e =>
      e.task.key.1.startsWith "conditionChoice/parent/") do
    throw (IO.userError "workItems did not derive the conditionChoice sibling group")
  unless pending.all (fun e => e.task.reportKey == ("conditionRef","parent")) do
    throw (IO.userError "condition choice tasks did not map to their parent condition report row")
  let mut db : Corpus := {}
  for i in [0,1] do
    let some entered := ({} : Path).step p (.enter 0)
      | throw (IO.userError "unreachable condition choice fixture")
    let some chosen := entered.step p (.choose i)
      | throw (IO.userError "unreachable condition choice arm")
    let some ended := chosen.step p .advance
      | throw (IO.userError "unreachable condition choice guard")
    db ← IO.ofExcept (db.add p (tags p #[ch] c) ended)
  let (kept,withdrawn) := retireSatisfied p c #[ch] db {} pending
  unless kept.isEmpty && withdrawn == pending.size do
    throw (IO.userError "a complete condition choice did not withdraw its sibling group")

/-- Explicit condition children withdraw only when every required child already
has choice evidence. -/
private def conditionExplicitChoiceTest : IO Unit := do
  let code := Code.flat #[
    ⟨10,.menu ⟨.f,0⟩ #[⟨1,some 1⟩,⟨2,some 2⟩]⟩,
    ⟨11,.returnmenu⟩]
  let p : Program := ⟨[Scene.mk 40 #[] code],#[⟨1,40,.lit 1⟩],⟨.g,0⟩,#[],#[]⟩
  let ref := fun (id : String) => (⟨"test",id⟩ : Guide.Ref)
  let bare : String → String → Guide.Node := fun id kind =>
    ({id,kind,jumps := #[],routeBadges := #[]} : Guide.Node)
  let parent : Guide.Node := {(bare "parent" "condition") with conditionRef := some (ref "menuA")}
  let option : String → String → Guide.Node := fun id opt =>
    {(bare id "option") with choiceRef := some (ref opt)}
  let c1 := option "c1" "opt1"
  let c2 := option "c2" "opt2"
  let nodes : Std.HashMap String Guide.Node :=
    ({} : Std.HashMap String Guide.Node).insert "parent" parent
      |>.insert "c1" c1 |>.insert "c2" c2
      |>.insert "menuA" (bare "menuA" "selection")
      |>.insert "opt1" (bare "opt1" "option") |>.insert "opt2" (bare "opt2" "option")
  let sections : Std.HashMap String String :=
    ({} : Std.HashMap String String).insert "parent" "test"
      |>.insert "c1" "test" |>.insert "c2" "test"
      |>.insert "menuA" "test" |>.insert "opt1" "test" |>.insert "opt2" "test"
  let menuSite : Cursor := ⟨40,0⟩
  let guardSite : Cursor := ⟨40,1⟩
  let siteAt := fun (cursor : Cursor) => (⟨cursor,none,none,none,0⟩ : Observation)
  let branch := fun (cursor : Cursor) =>
    (⟨cursor,none,some (.lit 1,true),none,0⟩ : Observation)
  let goals : Std.HashMap String (Array Observation) :=
    ({} : Std.HashMap String (Array Observation)).insert "menuA" #[siteAt menuSite]
      |>.insert "opt1" #[⟨menuSite,some (.choose 0),none,none,0⟩]
      |>.insert "opt2" #[⟨menuSite,some (.choose 1),none,none,0⟩]
      |>.insert "parent" #[siteAt guardSite]
      |>.insert "c1" #[branch guardSite] |>.insert "c2" #[branch guardSite]
  let ch : Guide.Section := {
    sectionId := "test",route := ""
    subgraphs := #[],nodes := #[parent,c1,c2],
    edges := #[⟨"e1","parent","c1",none⟩,⟨"e2","parent","c2",none⟩]}
  let c : Catalog := {
    chapters := ({} : Std.HashMap String Guide.Section).insert "test" ch
    nodes,sectionsByNode := sections,goals
    menuPairs := #[("menuA","opt1"),("menuA","opt2")] }
  let task := fun (child opt) => ({
    key := ("conditionChoice/parent/" ++ opt,child)
    reportKey := ("conditionRef","parent")
    plans := ([] : List (List Observation))
    covered := fun _ => false
    accepts := fun _ => false } : Task)
  let pending := #[({task := task "c1" "opt1"} : Pending),
    ({task := task "c2" "opt2"} : Pending)]
  let both : Proved := ({} : Proved).insert ("choiceRef","c1") ⟨0,5,0⟩
    |>.insert ("choiceRef","c2") ⟨0,7,0⟩
  let (kept,withdrawn) := retireSatisfied p c #[ch] {} both pending
  unless kept.isEmpty && withdrawn == 2 do
    throw (IO.userError "a complete condition choice did not withdraw its siblings")
  let onlyFirst : Proved := ({} : Proved).insert ("choiceRef","c1") ⟨0,5,0⟩
  let (kept,withdrawn) := retireSatisfied p c #[ch] {} onlyFirst pending
  unless kept.size == 2 && withdrawn == 0 do
    throw (IO.userError "a condition choice without child evidence withdrew its siblings")

/-- Condition-parent retirement regressions: one-sided witnesses, complete
witnesses, complete explicit children and missing child evidence. -/
def conditionRetirementTest : IO Unit := do
  conditionWitnessRetirementTest
  conditionChoiceRetirementTest
  conditionExplicitChoiceTest


end Clannad.Verify