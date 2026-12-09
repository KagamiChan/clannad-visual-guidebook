import Clannad.Verify.History
import Clannad.Verify.Jumps
import Clannad.Verify.Menus
import Clannad.Generated.Reachability

namespace Clannad.Verify
open Generated Solver Lean

/-- Search tasks use source mappings from the catalog. Missing mappings never
become goals, and every candidate must pass the checker for its claim. -/
structure Task where
  key : String × String
  plans : List (List Observation)
  covered : Corpus → Bool
  accepts : Certificate → Bool
  extend : Bool := false
  historySites : Std.HashSet Cursor := {}
  indexed : Option (Corpus → Array Hit) := none
  /-- An entry clears all pre-title evidence read by this checker. -/
  titleStateOnly : Bool := false
  /-- The parent `conditionRef` node for a derived witness/choice task. -/
  parent : Option String := none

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

private def poolHits (db : Corpus) (cursors : List Cursor) : Array Hit := Id.run do
  let mut hits := #[]
  for cursor in cursors do
    for point in db.pool[cursor]?.getD #[] do hits := hits.push point.hit
  return hits

def workItems (p : Program) (book : Array Guide.Section) (c : Catalog)
    (outcomes : Array PersistentClaim) (menus : Array GameMenu) (scope : VerifyOptions) : Array Task := Id.run do
  let mut work : Array Task := #[]
  for (empty,o) in strategyInventories p do
    unless (scope.includes .menus && menus.any (·.cursor == o.cursor)) ||
        (scope.includes .persistent && scope.sectionId.all (· == "nagisa/51")) do break
    work := work.push ⟨("strategyInventory",toString empty),[[o]],
      fun db => (db.atSite o.cursor).any (fun path => o.matches path.state (.choose 0)),
      (fun cert => checkCertificate p [o] cert),true,{},none,true,none⟩
  for m in menus do
    unless scope.includes .menus do break
    for i in [:m.choices.size] do
      let o : Observation := ⟨m.cursor,some (.choose i),none,none,0⟩
      work := work.push ⟨("menuOption",s!"{scriptKey m.cursor.scene m.line}/{i}"),[[o]],
        fun db => db.seenChoices.contains (m.cursor,i),(fun cert => checkCertificate p [o] cert),true,{},none,true,none⟩
  if scope.includes .persistent && scope.sectionId.all (· == "nagisa/51") then
   if let .ok goals := spendSequence p then
    work := work.push ⟨("hiddenOutcome","6729/light/true/meeting/true"),[goals],
      fun db => (secondLightFinding p c book db).status != "EVIDENCE_GAP",
      (fun cert => checkCertificate p goals cert),false,{},none,true,none⟩
  for claim in outcomes do
    unless scope.includes .persistent do break
    if claim.bindings.isEmpty then continue
    let histories := claim.bindings.toList.flatMap fun b =>
      let n := c.nodes[b.card]!
      ((referencedOptions c n).getD #[] ++ (excludedOptions c n).flatten).toList.map (·.cursor)
    work := work.push ⟨("persistentOutcome",claim.key),claim.bindings.toList.map (·.goals),
      fun db => (persistentEvidence p c db claim).isOk,
      fun cert => claim.bindings.any (fun b => checkPersistent p c b cert),true,Std.HashSet.ofList histories,
      some fun db => (db.mappedWrites[claim.change.cursor]?.toList.map (·.2)).toArray ++
        poolHits db (claim.bindings.toList.map (·.site.cursor)),
      claim.bindings.all (fun b => !(sitesFor c b.card).any (·.fromSave)),none⟩
  for ch in book do
    if !scope.sectionId.all (· == ch.sectionId) then continue
    let standard := sectionIndex c ch
    let localHistory := !ch.nodes.any (usesSchoolSave c)
    let histories := Std.HashSet.ofList <| ch.nodes.toList.flatMap fun n =>
      ((referencedOptions c n).getD #[] ++ (excludedOptions c n).flatten).toList.map (·.cursor)
    for e in ch.edges do
      unless scope.includes .graph do break
      let some sources := c.goals[e.fromId]? | continue
      let some dests := c.goals[e.to]? | continue
      unless sources.any (fun a => dests.any (directCoverage c ch a ·)) do continue
      let isBadge := c.nodes[e.fromId]?.any (·.kind == "title_badge")
      let idx := if isBadge then
        sectionIndex c ch (some (e.fromId,e.to)) else standard
      let .ok plans := objectives c [e.fromId,e.to] | continue
      let check := checkedEndingEdge p c ch e idx
      let hits := fun (db : Corpus) => if isBadge then db.jumps[(e.fromId,e.to)]?.getD #[]
        else db.edgeHits ch.sectionId e.fromId e.to
      let covered := fun db => (hits db).any (checkedTraceEnding p c ch e idx db)
      work := work.push ⟨("edge",ch.sectionId ++ "/" ++ e.id),plans,covered,check,false,histories,some hits,localHistory,none⟩
    for n in ch.nodes do
      for (index,j) in n.jumps.toList.enum do
        unless scope.includes .jumps do break
        let dst := j.target.nodeId
        if !(checkRefSection c j.target).isOk || !(c.nodes[dst]?).any (fun d =>
          j.toAnchor.all d.anchors.contains && j.toPage.all (· == d.page)) then continue
        let key := ("jump",jumpKey n index)
        let covered := fun db => (jumpClaim p c book db ch n j).isOk
        if (j.toAnchor.bind (returnKey (j.toPage.getD 0))).isSome then
          let .ok badge := pairedEntry c n j | continue
          let some main := book.find? (·.sectionId == j.target.sectionId) | continue
          for e in main.edges.filter (·.fromId == dst) do
            if !(missingCards c main).isEmpty then continue
            let ids := [dst,badge.id] ++ (if badge.id == n.id then [] else [n.id]) ++ [e.to]
            let .ok plans := objectives c ids | continue
            work := work.push ⟨key,plans,covered,checksActivity p c main dst badge.id n.id e.to,false,histories,
              some fun db => (db.activities[dst]?.getD #[]).map (·.2),
              !main.nodes.any (usesSchoolSave c) && ![badge.id,n.id].any
                (fun id => (sitesFor c id).any (·.fromSave)),none⟩
        else
          let .ok plans := objectives c [n.id,dst] | continue
          let check := if j.kind == "retry" then acceptsEdge p c ch n.id dst (sectionIndex c ch)
            else checkEndpoints p c n.id dst
          let indexed := if j.kind == "retry" then
            some fun db => db.edgeHits ch.sectionId n.id dst
            else some fun db => db.jumps[(n.id,dst)]?.getD #[]
          let localJump := if j.kind == "retry" then localHistory else
            ![n.id,dst].any (fun id => (sitesFor c id).any (·.fromSave))
          work := work.push ⟨key,plans,covered,check,false,histories,indexed,localJump,none⟩
      unless scope.includes .history do continue
      let mut arms := if n.choiceRef.isSome then #[(n,"choiceRef",(none : Option String))] else #[]
      if let some ref := n.conditionRef then
        if (checkRefSection c ref).isOk then
          let children := (ch.edges.filter (·.fromId == n.id)).filterMap fun e => c.nodes[e.to]?
          let writers := eventWriters p c ref
          if !writers.isEmpty || c.nodes[ref.nodeId]?.any (·.kind == "quit") then
            for writer in writers do
              let slot := writer.slot
              for (site,(o,e)) in (c.conditionTests[n.id]?.getD #[]).toList.enum do
                for positive in [true,false] do
                  let some on := eventGuard e slot o 1 positive | continue
                  let some off := eventGuard e slot o 0 (!positive) | continue
                  for (v,g) in [(1,on),(0,off)] do
                    let check := writer.check p (v == 1) g
                    work := work.push ⟨("conditionWitness",s!"{n.id}/{writer.site.cursor.scene}/{writer.site.cursor.pc}/{site}/{positive}/{v}"),
                      [[g]],fun db => (db.atSite g.cursor).any fun path => g.matches path.state .advance &&
                        (path.step p .advance).any fun t => check ⟨t.state.names,expand path.moves,[.advance],t.state⟩,
                      check,false,{},none,slot.bank != .g,some n.id⟩
          else if !children.any (·.choiceRef.isSome) then
            let refs := conditionMenuRefs p c ref
            for child in children do
              for opt in refs do
                arms := arms.push ({child with choiceRef := some opt},"conditionChoice/" ++ n.id ++ "/" ++ opt.nodeId,some n.id)
      for (arm,kind,parent) in arms do
        let n := arm
        let .ok (opts,guards) := historyAnchors p c n | continue
        for skip in [false,true] do
          if skip && kind != "choiceRef" then continue
          let check := fun (cert : Certificate) => Id.run do
            let all := cert.history ++ cert.actions
            let some a := all.getLast? | return false
            let last := {cert with history := all.dropLast, actions := [a]}
            return guards.any fun g => opts.any fun o =>
              if usesSchoolSave c n then
                if skip then savedVisit p opts o g last true else (savedCounterpart p opts o g last).isSome
              else choiceProof p opts o g last skip (excludedOptions c n)
          let saved := usesSchoolSave c n
          let excluded := excludedOptions c n
          let eligible := fun (mem : Choices) => Id.run do
            if !saved && !allowsHistory excluded mem then return false
            let some visits := (if saved then mem.loaded else some mem.current) | return false
            match lastVisit opts visits with
            | none => return skip
            | some (prior,i) => return !skip && opts.any (fun o => o.matches prior (.choose i))
          let plans := guards.toList.flatMap fun g =>
            [[g]] ++ (if skip || usesSchoolSave c n then [] else opts.toList.map fun o => [o,g])
          work := work.push ⟨(if skip then "includesSkipped" else kind,n.id),plans,
            fun db => guards.any fun g => (db.pool[g.cursor]?.getD #[]).any fun point =>
              g.matches point.path.state .advance && eligible point.memory && (point.path.step p .advance).any fun t =>
                check ⟨t.state.names,expand point.path.moves,[.advance],t.state⟩,check,false,Std.HashSet.ofList ((opts ++ (excludedOptions c n).flatten).toList.map (·.cursor)),
            some fun db => Id.run do
              let mut hits := #[]
              for g in guards do
                for point in db.pool[g.cursor]?.getD #[] do
                  if g.matches point.path.state .advance && eligible point.memory then hits := hits.push point.hit
              return hits,!saved,if skip then none else parent⟩
  return work

/-- Saved search evidence is reachable only through the exact index supplied by
the task. There is no unindexed pairing over every visit in the corpus. -/
private def storedProof (p : Program) (db : Corpus) (task : Task) : Option Hit := Id.run do
  for hit in task.indexed.map (· db) |>.getD #[] do
    if (extract db p hit).toOption.any task.accepts then return some hit
  return none

private def replayShard (p : Program) (tasks : Array Task) (db : Corpus) : Proved := Id.run do
  let mut proved : Proved := {}
  for task in tasks do
    unless ["edge","jump","choiceRef","includesSkipped","persistentOutcome"].contains task.key.1 do continue
    if proved.contains task.key then continue
    if let some hit := storedProof p db task then proved := proved.insert task.key hit
  return proved

def replayProofs (p : Program) (tasks : Array Task) (db : Corpus) : IO Proved := do
  let mut jobs := #[]
  for base in [:tasks.size:16] do
    let shard := tasks.extract base (base+16)
    jobs := jobs.push (← IO.asTask (IO.lazyPure fun _ => replayShard p shard db))
  let mut proved : Proved := {}
  for job in jobs do
    for (key,steps) in (← IO.wait job >>= IO.ofExcept) do
      unless proved.contains key do proved := proved.insert key steps
  return proved

structure Discovery where
  db : Corpus
  proved : Proved := {}
  limits : Std.HashSet (String × String) := {}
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
  return (conditionEvidence p c ch n ref choices lookup false).isOk

/-- Withdraw every derived witness/choice task once its parent condition already
verifies on this snapshot. A parent is evaluated once, however many siblings it
owns. The count is only the unproved tasks removed before dispatch; tasks that
would also have retired on their own are not distinguished or claimed as savings. -/
private def retireSatisfied (p : Program) (c : Catalog) (book : Array Guide.Section)
    (db : Corpus) (proved : Proved) (pending : Array Pending) : Array Pending × Nat := Id.run do
  let mut parents : Std.HashSet String := {}
  for entry in pending do
    if proved.contains entry.task.key then continue
    if let some parent := entry.task.parent then parents := parents.insert parent
  if parents.isEmpty then return (pending,0)
  let mut satisfied : Std.HashSet String := {}
  for ch in book do
    for n in ch.nodes do
      if !parents.contains n.id || satisfied.contains n.id then continue
      if conditionPasses p c ch n db proved then satisfied := satisfied.insert n.id
  let mut kept := #[]
  let mut withdrawn := 0
  for entry in pending do
    if entry.task.parent.any satisfied.contains then
      if !proved.contains entry.task.key then withdrawn := withdrawn + 1
    else kept := kept.push entry
  return (kept,withdrawn)

private def solvePending (p : Program) (graph : Graph) (ret : Array Nat) (entry : Pending)
    (points : Std.HashMap Cursor (Array Checkpoint)) (titles : Array Path) :
    Pending × Option (Path × Nat × Nat) × Bool := Id.run do
  let plans := match entry.plans with
    | some saved => saved
    | none => Id.run do
      let mut prepared := #[]
      for plan in entry.task.plans do
        let goals := plan.toArray
        let slices := prepare graph ret goals
        unless slices.isEmpty do prepared := prepared.push ⟨goals,slices⟩
      return prepared
  let entry := {entry with plans := some plans}
  let search := fun (plan : PreparedPlan) (starts : Array Path) =>
    let accept := fun (path : Path) (cut : Nat) =>
      let tape := Trace.ofPath path
      let stop := tape.moves.foldl (fun n r => n+r.2) 0
      entry.task.accepts ⟨tape.names,tape.slice 0 cut,tape.slice cut stop,path.state⟩
    searchSlices p graph ret plan.goals plan.slices starts 192 accept entry.task.historySites
  let mut limited := false
  let found := fun (path : Path) (cut : Nat) =>
    some (path,cut,path.moves.foldl (fun n x => n+x.2) 0)
  -- Remove roots already retired by this task. State-only roots are already
  -- first-per-state in round order; history-sensitive tasks keep every prefix.
  let eligible := if entry.task.titleStateOnly then
    titles.filter fun title => !entry.searchedStates.contains title.state
  else titles.filter fun title =>
    !entry.searchedStates.contains title.state &&
      !entry.searchedPrefixes.contains (title.state.names,title.moves)
  if !points.isEmpty then
    if plans.isEmpty then return (entry,none,limited)
    let mut planSearches : Array PlanSearch := #[]
    for plan in plans do
      let starts := predecessorSeeds graph ret plan.slices[0]! plan.goals[0]! points eligible (·.path)
      let report := search plan starts
      planSearches := planSearches.push ⟨starts,starts.size - eligible.size,report⟩
      match report.result with
      | .found path cut => return (entry,found path cut,limited)
      | .limit .. => limited := true
      | .exhausted => pure ()
    let cached := entry.cacheSearched eligible.size planSearches
    return (cached,none,limited)
  -- From a single title, the slice search depends on the state until it
  -- actually calls the checker. Only that checker can observe earlier moves.
  let mut entry := entry
  if plans.isEmpty || eligible.isEmpty then return (entry,none,limited)
  -- One budget per plan spans the ordered eligible roots.
  let mut planSearches : Array PlanSearch := #[]
  for plan in plans do
    let report := search plan eligible
    planSearches := planSearches.push ⟨eligible,0,report⟩
    match report.result with
    | .found path cut => return (entry,found path cut,limited)
    | .limit .. => limited := true
    | .exhausted => pure ()
  entry := entry.cacheSearched eligible.size planSearches
  return (entry,none,limited)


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
    (proved : Proved := {}) (c : Catalog := {}) (book : Array Guide.Section := #[]) : IO Discovery := do
  let ret := graph.returnDistances
  let mut d : Discovery := ⟨initial,proved,{},0⟩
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
          if frontier.limited then d := {d with limits := d.limits.insert entry.task.key}
          continue
        workers := workers.push (← IO.asTask (IO.lazyPure fun _ =>
          if changed && entry.task.covered db then none else some (solvePending p graph ret entry points starts)))
      let mut added := false
      for worker in workers do
        let some (entry,found,limited) ← IO.wait worker >>= IO.ofExcept | continue
        if limited || frontier.limited then d := {d with limits := d.limits.insert entry.task.key}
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

/-- Start with the checked action data already distributed with the reachability
certificate. Every prefix is replayed and indexed against this book's mappings. -/
def seedCorpus (p : Program) (idx : Tags) : IO Corpus := do
  let mut jobs := #[]
  for (endpoint,chunks) in Positive.seedBlocks.reverse do
    let trace := jobs.size
    jobs := jobs.push (← IO.asTask do
      let result ← IO.lazyPure fun _ => Id.run do
        let moves := chunks.foldl (fun acc chunk => chunk.foldl (fun ms block =>
          block.actions.foldl (fun xs a => push xs a) ms) acc) []
        let path := continueFork p ⟨endpoint,moves⟩
        return ({} : Corpus).indexTrace p idx (.ofPath path) (some path.state) trace
      IO.ofExcept result)
  let mut db : Corpus := {}
  for job in jobs do db := db.mergeTrace (← IO.wait job >>= IO.ofExcept)
  return db

/-- Prefix state for trying another external input while keeping the decisions
    already recorded at subsequent menus. Full traces still go through Corpus.add. -/
private structure InputPrefix where
  path : Path
  played : InputTape := {}
  memory : Choices := {}
  previous : Std.HashMap String String := {}
  deriving Inhabited

private structure InputRun where
  start : InputPrefix
  tape : InputTape
  saved : Option Store := none
  loaded : Bool := false
  deriving Inhabited

private abbrev InputCoverage := Std.HashSet TraceFeature

private def scanInputs (p : Program) (graph : Graph) (idx : Tags) (run : InputRun)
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
      | .dialog _ | .skillInput _ => [.answer true,.answer false]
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
    let feature := match n.ins.op,action with
      | .test e _,_ => some (guardBitsBy path.state.regs.eval e)
      | _,.choose i => some i
      | _,.answer b => some (if b then 1 else 0)
      | _,_ => none
    if let some f := feature then seen := seen.insert (.branch n.pos f)
    let mut mapped := false
    if let some cards := idx.ordered[n.pos]? then
      for tag in cards do
        unless tag.card.matches state.get action memory do continue
        mapped := true
        if tag.badge then continue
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
private def savedValues (p : Program) (endPos : Cursor) (regs : Store) : Store := Id.run do
  let mut values := []
  for offset in [:endPos.pc+1] do
    let some (.set dst (.read src)) := (p.fetch {endPos with pc := endPos.pc-offset}).map Instr.op | break
    unless dst.bank == .g && src.bank == .f do break
    values := (dst,regs.read dst) :: values
  return values

/-- Preserve the reachable prefix and saved menu history at each entry. Blank
title replays are additional candidates. Deduplicate only identical histories and inputs. -/
private structure Profiles where
  runs : Array InputRun := #[]
  seen : Std.HashSet (NameMode × Moves × List (Cursor × Action) × Option Store × Bool) := {}
  deriving Inhabited

private def inputRuns (p : Program) (idx : Tags) (traces : Array Trace)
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

set_option compiler.extract_closed false in
/-- The same cafeteria and combo inputs reach both outcomes of the real
Koumura clear test. Extract both entries again from their checked histories. -/
private def inventoryProfileTest (sections : Array Guide.Section) (pages : Array Guide.Page) : IO Unit := do
  let p := program
  let catalog ← IO.ofExcept (catalog p sections pages)
  let ch := (sections.find? (·.sectionId == "events/30")).get!
  let idx := tags p #[ch] catalog
  let seed ← seedCorpus p idx
  let some clear := seed.titles.find? (fun path => path.state.regs.read ⟨.g,15⟩ == 1)
    | throw (IO.userError "no reachable G15 title in the seed corpus")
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
  let src := "p30_box_19_0"
  let dests := #["p30_box_20_1","p30_box_20_0"]
  for run in (inputRuns p idx seed.traces).runs do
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

/-- Equal title inventories can restore different choices from the school save. -/
private def savedProfileTest : IO Unit := do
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
private def expandInputs (p : Program) (idx : Tags) (graph : Graph) (initial : Corpus) (profiles : Profiles)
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

private def titleBefore (p : Program) (run : InputRun) : Option Path := do
  let (.enter _,1) :: moves := run.start.path.moves | none
  return ⟨← replay p {names := run.start.path.state.names} (expand moves),moves⟩

private def readsOnlyTitle : Expr → Bool
  | .lit _ => true
  | .read r => r.bank == .g
  | .bin _ a b => readsOnlyTitle a && readsOnlyTitle b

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
private def bridgeRunTest : IO Unit := do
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

def worklistHistoryTest (sections : Array Guide.Section) (pages : Array Guide.Page) : IO Unit := do
  slicedHistoryTest
  savedProfileTest
  bridgeRunTest
  inventoryProfileTest sections pages

/-- Search unseen physical menus from covered tests in the same scene. Each
accepted splice executes the real inputs again from its own reachable prefix. -/
def bridgeMenus (p : Program) (graph : Graph) (idx : Tags) (initial : Corpus) : IO Corpus := do
  let mut db := initial
  for m in gameMenus p do
    if db.seenChoices.contains (m.cursor,0) then continue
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
  return db

/-- Expand all physical arms for which the corpus already has a reachable
menu state. Each new continuation can expose further menus in any chapter. -/
private def forkMenus (p : Program) (idx : Tags) (initial : Corpus) : IO Corpus := do
  let menus := gameMenus p
  let mut db := initial
  repeat
    let old := db.seenChoices.size
    for menu in menus do
      let some points := db.pool[menu.cursor]? | continue
      let some point := points[0]? | continue
      for i in [:menu.choices.size] do
        if db.seenChoices.contains (menu.cursor,i) then continue
        let some next := point.path.step p (.choose i) | continue
        db ← IO.ofExcept (db.add p idx (continueFork p next))
    if old == db.seenChoices.size then break
  return db

/-- All book-level input discovery starts from the distributed reachable seeds. -/
def inputCorpus (p : Program) (index : Tags) (graph : Graph) (initial : Corpus) : IO Corpus := do
  let profiles := inputRuns p index initial.traces
  let explored ← expandInputs p index graph initial profiles
  let profiles := inputRuns p index (explored.traces.extract initial.traces.size explored.traces.size) profiles
  let composed ← crossEntryInputs p index graph explored profiles.runs ((strategyInventories p).map (·.2))
  forkMenus p index (← bridgeMenus p graph index composed)

def query (ids : List String) (sections : Array Guide.Section) (pages : Array Guide.Page) : IO Unit := do
  let c ← IO.ofExcept (catalog program sections pages)
  let some src := ids.head? | throw (IO.userError "missing starting card")
  let dst := ids.getLast!
  let plans ← IO.ofExcept (objectives c ids)
  let base := tags program sections c
  let idx := base.withSites <| base.sites.map fun _ xs => xs.map fun t =>
    if t.card.id == src && !t.destinations.contains dst then {t with destinations := t.destinations.push dst}
    else t
  let corpus ← seedCorpus program idx
  let key := ("query",String.intercalate " → " ids)
  let sites := (ids.flatMap fun id => (sitesFor c id).toList.flatMap fun s =>
    ((s.prior.getD #[] ++ s.excludedChoices.flatten).map (·.cursor)).toList)
  let accepts := checkEndpoints program c src dst
  let existing := fun (db : Corpus) => (db.edgeHits c.sectionsByNode[src]! src dst ++
      (db.jumps[(src,dst)]?.getD #[])).findSome? fun hit => do
    let cert ← (extract db program hit).toOption
    guard (accepts cert)
    return hit.stop
  let task : Task := ⟨key,plans,fun _ => false,accepts,false,Std.HashSet.ofList sites,none,false,none⟩
  let showResult := fun (steps : Nat) => IO.println s!"{key.2}: {steps} checked steps from the title"
  if let some steps := existing corpus then return ← showResult steps
  let graph := idx.graph program
  let fast ← discover program graph #[task] idx corpus
  if let some hit := fast.proved[key]? then return ← showResult hit.stop
  let expanded ← expandInputs program idx graph corpus (inputRuns program idx corpus.traces) (fun db => (existing db).isSome)
  if let some steps := existing expanded then return ← showResult steps
  let finalSearch ← discover program graph #[task] idx expanded
  if let some hit := finalSearch.proved[key]? then return ← showResult hit.stop
  if finalSearch.limits.contains key then throw (IO.userError "no checked witness within the search budget")
  throw (IO.userError "exhausted the prepared search without a checked witness")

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
        ({ key := ("test","budgetCache"), plans := ([] : List (List Observation)),
           covered := fun _ => false, accepts := fun _ => false,
           titleStateOnly := stateOnly } : Task) }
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
    ({id,kind,page := 1,scriptPoints := some #[point],jumps := #[],anchors := #[],routeBadges := #[]} : Guide.Node)
  let writerNode := fun id scene => node id "option" {scene := scene,line := 1}
  let parent := {node "conjunct" "condition" {scene := "seen30.ss",line := 1,conjunct := some 0,stage := some 1}
    with
    scriptPoints := some #[
      {scene := "seen30.ss",line := 1,conjunct := some 0,stage := some 1},
      {scene := "seen31.ss",line := 1,stage := some 1}],
    conditionRef := some ⟨"test","A"⟩}
  let ch : Guide.Section := {
    sectionId := "test",route := "",sourcePages := #[],dateMilestones := #[]
    subgraphs := #[],nodes := #[writerNode "A" "seen10.ss",writerNode "B" "seen20.ss",parent],edges := #[]}
  let c ← IO.ofExcept (catalog p #[ch] #[])
  let pending := (workItems p #[ch] c #[] #[] {only := some .history}).filter
    (·.key.1 == "conditionWitness") |>.map fun t => ({task := t} : Pending)
  unless pending.size == 4 && pending.all (·.task.parent == some "conjunct") do
    throw (IO.userError "condition witness tasks lost their parent condition")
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
    ({id,kind,page := 1,jumps := #[],anchors := #[],routeBadges := #[]} : Guide.Node)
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
    sectionId := "test",route := "",sourcePages := #[],dateMilestones := #[]
    subgraphs := #[],nodes := #[parent,child],
    edges := #[⟨"e1","parent","child","test",none⟩]}
  let c : Catalog := {
    chapters := ({} : Std.HashMap String Guide.Section).insert "test" ch
    nodes,sectionsByNode := sections,goals
    menuPairs := #[("menuA","opt1"),("menuA","opt2")] }
  let pending := (workItems p #[ch] c #[] #[] {only := some .history}).map
    fun t => ({task := t} : Pending)
  unless pending.size == 2 && pending.all (fun e =>
      e.task.parent == some "parent" && e.task.key.1.startsWith "conditionChoice/parent/") do
    throw (IO.userError "workItems did not derive the conditionChoice sibling group")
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
    ({id,kind,page := 1,jumps := #[],anchors := #[],routeBadges := #[]} : Guide.Node)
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
    sectionId := "test",route := "",sourcePages := #[],dateMilestones := #[]
    subgraphs := #[],nodes := #[parent,c1,c2],
    edges := #[⟨"e1","parent","c1","test",none⟩,⟨"e2","parent","c2","test",none⟩]}
  let c : Catalog := {
    chapters := ({} : Std.HashMap String Guide.Section).insert "test" ch
    nodes,sectionsByNode := sections,goals
    menuPairs := #[("menuA","opt1"),("menuA","opt2")] }
  let task := fun (child opt) => ({
    key := ("conditionChoice/parent/" ++ opt,child)
    plans := ([] : List (List Observation))
    covered := fun _ => false
    accepts := fun _ => false
    parent := some "parent" } : Task)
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
