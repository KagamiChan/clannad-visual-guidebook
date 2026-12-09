import Clannad.SearchState
import Std

namespace Clannad.Solver
open Clannad

deriving instance Hashable for NameMode, Action

structure Node where
  pos : Cursor
  ins : Instr
  next : Nat
  dest : Nat
  deriving Inhabited

/-- The extra vertex is the end of the source stream, never an implicit return. -/
structure Graph where
  nodes : Array Node
  pcs : Std.HashMap Nat (Array Nat)
  pred : Array (List Nat)
  returns : Array Nat
  deriving Inhabited

def Graph.vertex (g : Graph) (c : Cursor) := ((g.pcs[c.scene]?).bind (·[c.pc]?)).getD g.nodes.size

private def pureCue : Op → Bool
  | .event _ | .nar _ => true
  | _ => false

private def graphRows (scene : Nat) (keep : Std.HashSet Nat) (nodes : Array Node)
    (ids : Array (Option Nat)) : Code → Array Node × Array (Option Nat)
  | .branch _ left right =>
    let (nodes,ids) := graphRows scene keep nodes ids left
    graphRows scene keep nodes ids right
  | .flat rows => Id.run do
    let mut nodes := nodes
    let mut ids := ids
    for ins in rows do
      let pc := ids.size
      if pureCue ins.op && !keep.contains pc then ids := ids.push none
      else
        ids := ids.push (some nodes.size)
        nodes := nodes.push ⟨⟨scene,pc⟩,ins,0,0⟩
    return (nodes,ids)
  | block@(.narration count ..) => Id.run do
    let mut nodes := nodes
    let mut ids := ids
    for i in [:count] do
      let pc := ids.size
      if keep.contains pc then
        ids := ids.push (some nodes.size)
        nodes := nodes.push ⟨⟨scene,pc⟩,(block.fetch i).get!,0,0⟩
      else ids := ids.push none
    return (nodes,ids)

def buildGraph (p : Program) (anchors : Array Observation) : Graph := Id.run do
  let mut keep : Std.HashMap Nat (Std.HashSet Nat) := {}
  for o in anchors do
    keep := keep.alter o.cursor.scene fun pcs => some ((pcs.getD {}).insert o.cursor.pc)
  let mut pcs : Std.HashMap Nat (Array Nat) := {}
  let mut nodes : Array Node := #[]
  for sc in p.sceneList do
    let (next,ids) := graphRows sc.id (keep[sc.id]?.getD {}) nodes #[] sc.stream
    nodes := next
    let mut point := none
    let mut map := Array.mkArray ids.size 0
    for j in [:ids.size] do
      let pc := ids.size-1-j
      point := ids[pc]!.orElse (fun _ => point)
      -- Zero encodes EOF until all scenes have been numbered.
      map := map.set! pc (point.map (·+1) |>.getD 0)
    pcs := pcs.insert sc.id map
  let sink := nodes.size
  pcs := pcs.map (fun _ rows => rows.map (fun n => if n == 0 then sink else n-1))
  let vertex := fun id pc => ((pcs[id]?).bind (·[pc]?)).getD sink
  let mut pred := Array.mkArray (sink+1) []
  let mut returns := #[]
  for i in [:nodes.size] do
    let n := nodes[i]!
    let next := vertex n.pos.scene (n.pos.pc+1)
    let dest := match n.ins.op with
      | .call id pc | .jump id pc => vertex id pc
      | .go pc | .test _ pc => vertex n.pos.scene pc
      | _ => sink
    let edges := match n.ins.op with
      | .call .. | .test .. => [next,dest]
      | .go _ | .jump .. => [dest]
      | .ret | .returnmenu => []
      | _ => [next]
    for e in edges do
      if e < sink then pred := pred.modify e (i :: ·)
    if n.ins.op == .ret then returns := returns.push i
    nodes := nodes.set! i {n with next,dest}
  return ⟨nodes,pcs,pred,returns⟩

private def distances (g : Graph) (seeds : Array Nat) : Array Nat := Id.run do
  let inf := g.nodes.size+1
  let mut dist := Array.mkArray inf inf
  let mut q := #[]
  for i in seeds do
    if i < g.nodes.size then dist := dist.set! i 0; q := q.push i
  let mut head := 0
  while head < q.size do
    let i := q[head]!
    head := head+1
    for prev in g.pred[i]! do
      if dist[prev]! == inf then
        dist := dist.set! prev (dist[i]!+1)
        q := q.push prev
  return dist

def bit (r : Slot) : Nat := 1 <<< slotCode r

def reads : Expr → Nat
  | .lit _ => 0
  | .read r => bit r
  | .bin _ x y => reads x ||| reads y

/-- The registers a predicate reads, in source order and with duplicates. -/
def readSlots : Expr → List Slot
  | .lit _ => []
  | .read r => [r]
  | .bin _ x y => readSlots x ++ readSlots y

structure Slice where
  distance : Array Nat
  live : Array Nat
  considers : Array Bool
  deriving Inhabited

/-- Backwards liveness and control dependence. Transparent instructions inherit their
successor's representative. Branches with identical continuations need no guard.
Returns propagate the liveness of callers, including nested calls. -/
def slice (g : Graph) (ret : Array Nat) (target : Nat) (after : Nat := 0) : Slice := Id.run do
  let size := g.nodes.size
  let inf := size+1
  let dist := distances g #[target]
  let mut reps := (Array.range (size+2))
  let mut live := Array.mkArray (size+2) 0
  let mut relevant := Array.mkArray size false
  let mut callerMask := 0
  let mut queue := (Array.range size).reverse
  let mut queued := Array.mkArray size true
  let mut head := 0
  while head < queue.size do
    let i := queue[head]!
    head := head+1
    queued := queued.set! i false
    let n := g.nodes[i]!
    let a := min n.next size
    let b := min n.dest size
    let mut rep := reps[a]!
    let mut mask := live[a]!
    if i == target then
      rep := i
      mask := after
    else if dist[i]! == inf && ret[i]! == inf then
      rep := size
      mask := 0
    else
      match n.ins.op with
      | .ret => rep := inf; mask := callerMask
      | .returnmenu => rep := size; mask := 0
      | .jump .. | .go _ => rep := reps[b]!; mask := live[b]!
      | .test e _ =>
        if reps[a]! != reps[b]! then
          rep := i
          mask := mask ||| live[b]! ||| reads e
      | .call .. =>
        if rep != size && (callerMask ||| mask) != callerMask then
          callerMask := callerMask ||| mask
          for k in g.returns do
            unless queued[k]! do
              queued := queued.set! k true
              queue := queue.push k
        if reps[b]! != inf then
          rep := i
          mask := mask ||| live[b]!
      | .set r e =>
        let key := bit r
        if mask &&& key != 0 then
          rep := i
          mask := (mask ^^^ key) ||| reads e
      | .menu r _ | .nameCheck r .. | .dialog r | .skillInput r =>
        let key := bit r
        if mask &&& key != 0 then
          rep := i
          mask := mask ^^^ key
      | _ => pure ()
    if rep != reps[i]! || mask != live[i]! then
      reps := reps.set! i rep
      live := live.set! i mask
      for prev in g.pred[i]! do
        unless queued[prev]! do
          queued := queued.set! prev true
          queue := queue.push prev
    relevant := relevant.set! i (rep == i)
  return ⟨dist,live,relevant⟩

/-- Run lengths are storage only. The checker replays the original actions. -/
abbrev Moves := List (Action × Nat)

def push (moves : Moves) (a : Action) (n := 1) : Moves :=
  if n == 0 then moves else match moves with
  | (last,k) :: tail => if last == a then (a,k+n)::tail else (a,n)::moves
  | [] => [(a,n)]

def expand (moves : Moves) : List Action :=
  moves.foldl (fun acc (a,n) => List.replicate n a ++ acc) []

structure Path where
  state : State := {}
  moves : Moves := []
  deriving Inhabited

def Path.step (p : Program) (path : Path) (a : Action) : Option Path := do
  return ⟨← transition p path.state a, push path.moves a⟩

def Path.afterNarrations (path : Path) (pos : Cursor) (n : Nat) : Path :=
  ⟨path.state.afterNarrations pos n,push path.moves .advance n⟩

private def nextCue (g : Graph) (pos : Cursor) : Option (Cursor × Nat × Nat) := do
  let id := g.vertex pos
  let n ← g.nodes[id]?
  guard (n.pos.scene == pos.scene && n.pos.pc ≥ pos.pc)
  return (n.pos,n.pos.pc-pos.pc,id)

structure FastPath where
  state : FastState
  moves : Moves
  deriving Inhabited

def FastPath.ofPath (path : Path) : FastPath := ⟨FastState.ofState path.state,path.moves⟩

def FastPath.toPath (path : FastPath) : Path := ⟨path.state.toState,path.moves⟩

def FastPath.skipCues (path : FastPath) (g : Graph) : Option (FastPath × Nat) := do
  let (pos,count,id) ← nextCue g (← path.state.cursor)
  return (⟨{path.state with cursor := some pos},push path.moves .advance count⟩,id)

private structure Key where
  pos : Nat
  stack : List Cursor
  values : List (Nat × Int)
  stage : Nat
  root : Nat
  visits : List (Cursor × Nat)
  deriving BEq, Hashable, Inhabited

private def project (regs : Store) (mask : Nat) : List (Nat × Int) :=
  (regs.filterMap fun (r,v) =>
    let code := slotCode r
    if mask.testBit code then some (code,v) else none).mergeSort (·.1 ≤ ·.1)

private def closer (g : Graph) (sl : Slice) (ret : Array Nat) (id : Nat) (stack : List Cursor) : Nat := Id.run do
  let inf := g.nodes.size+1
  let mut best := sl.distance[id]!
  let mut back := ret[id]!
  for frame in stack do
    if back ≥ inf then break
    let i := min (g.vertex frame) g.nodes.size
    best := min best (back + sl.distance[i]!)
    back := back + ret[i]!
  return best

inductive Result where
  | found (path : Path) (historyLength : Nat)
  | exhausted
  | limit (expanded stage : Nat)
  deriving Inhabited

/-- Outcome of one bounded search over ordered initial roots. Roots are explored
depth-first in order, so before a limit every root below the active one has been
fully explored. `budgetRoot` is the root that consumed the complete budget. -/
structure SearchReport where
  result : Result
  /-- Number of initial ordered roots fully explored before a limit. -/
  exhausted : Nat
  /-- Per-root flag: this root reached a checker that rejected its candidate. -/
  rejected : Array Bool
  /-- The root active when the complete budget was reached, for a `limit`. -/
  budgetRoot : Option Nat := none
  /-- The expansion budget (`expanded > budget`) stopped this search. -/
  hitExpandedLimit : Bool := false
  /-- The hidden pop budget (`popped > (budget+1)*64`) stopped this search. -/
  hitPoppedLimit : Bool := false
  /-- No slice could be prepared because a goal cursor is absent from the graph. -/
  missingGoal : Bool := false
  /-- Number of goal cursors in this plan, the denominator for `furthest`. -/
  goalCount : Nat := 0
  /-- Deepest goal stage reached by any popped candidate. -/
  furthest : Nat := 0
  /-- Number of expanded search states. -/
  expanded : Nat := 0
  /-- Checker calls that actually returned false (a root can call it repeatedly). -/
  checkerRejections : Nat := 0
  deriving Inhabited

/-- Observed failure boundary for one report row. Fields are pure diagnostics;
they never feed the solver's admission decision. `maxStage` is
`(deepest goal stage, that plan's goal count)`. `sampleRejection` is only the
real checker text when a checker returns one; a Bool-only checker contributes
its name and the count of actual rejection calls instead. -/
structure SearchDiag where
  hitExpandedLimit : Bool := false
  hitPoppedLimit : Bool := false
  missingGoal : Bool := false
  missingGoalReason : Option String := none
  rootsTried : Nat := 0
  maxStage : Nat × Nat := (0,0)
  expandedStates : Nat := 0
  indexedHitsTried : Nat := 0
  checkerRejections : Nat := 0
  sampleRejection : Option String := none
  /-- Where `sampleRejection` came from: `replay/extract` or a checker. -/
  sampleSource : Option String := none
  /-- The task checker kind that rejected the sample candidates. -/
  checker : Option String := none
  /-- The title frontier itself hit its replay budget before this task retried. -/
  titleFrontierLimited : Bool := false
  deriving Inhabited

def SearchDiag.ofReport (report : SearchReport) (roots indexed : Nat)
    (sampleRejection : Option String := none) (checker : Option String := none) : SearchDiag :=
  let tried := match report.result with
    | .exhausted => report.exhausted
    | .found .. | .limit .. => min roots (report.exhausted+1)
  { hitExpandedLimit := report.hitExpandedLimit
    hitPoppedLimit := report.hitPoppedLimit
    missingGoal := report.missingGoal
    rootsTried := if report.missingGoal then 0 else tried
    maxStage := (report.furthest,report.goalCount)
    expandedStates := report.expanded
    indexedHitsTried := indexed
    checkerRejections := report.checkerRejections
    sampleRejection, checker }

def SearchDiag.merge (a b : SearchDiag) : SearchDiag :=
  -- Keep the denominator and depth from one observed plan, never mix them.
  let maxStage :=
    if a.maxStage.1 > b.maxStage.1 then a.maxStage
    else if b.maxStage.1 > a.maxStage.1 then b.maxStage
    else if a.maxStage.2 >= b.maxStage.2 then a.maxStage
    else b.maxStage
  -- A sample, its source and the checker that produced it always travel together.
  let (sampleRejection,sampleSource,checker) :=
    if a.sampleRejection.isSome then (a.sampleRejection,a.sampleSource,a.checker)
    else if b.sampleRejection.isSome then (b.sampleRejection,b.sampleSource,b.checker)
    else if a.checker.isSome then (none,none,a.checker)
    else (none,none,b.checker)
  { hitExpandedLimit := a.hitExpandedLimit || b.hitExpandedLimit
    hitPoppedLimit := a.hitPoppedLimit || b.hitPoppedLimit
    missingGoal := a.missingGoal || b.missingGoal
    missingGoalReason := match a.missingGoalReason with | some _ => a.missingGoalReason | none => b.missingGoalReason
    rootsTried := a.rootsTried+b.rootsTried
    maxStage
    expandedStates := a.expandedStates+b.expandedStates
    indexedHitsTried := a.indexedHitsTried+b.indexedHitsTried
    checkerRejections := a.checkerRejections+b.checkerRejections
    sampleRejection, sampleSource, checker
    titleFrontierLimited := a.titleFrontierLimited || b.titleFrontierLimited }

def Graph.returnDistances (g : Graph) := distances g g.returns

/-- The live inputs of each later goal flow backwards into the preceding slice.
Prepare once for all legal prefixes considered for the same obligation. A goal
cursor outside the graph is reported explicitly instead of looking exhausted. -/
def prepareChecked (g : Graph) (ret : Array Nat) (goals : Array Observation) :
    Array Slice × Option String := Id.run do
  let mut slices := #[]
  let mut after := 0
  for k in [:goals.size] do
    let goal := goals[goals.size-1-k]!
    let i := g.vertex goal.cursor
    if i ≥ g.nodes.size then
      return (#[], some s!"missing goal cursor {goal.cursor.scene}:{goal.cursor.pc}")
    let needed := (goal.branch.map (fun (e,_) => reads e)).getD 0 |||
      (goal.scope.map (fun (e,_) => reads e)).getD 0
    let sl := slice g ret i (after ||| needed)
    if k+1 < goals.size then
      let prev := g.vertex goals[goals.size-2-k]!.cursor
      after := sl.live[prev]!
    slices := slices.push sl
  return (slices.reverse,none)

def prepare (g : Graph) (ret : Array Nat) (goals : Array Observation) : Array Slice :=
  (prepareChecked g ret goals).1
/-- Search prioritizes reachable prefixes closest to the first goal. A rejected
candidate does not finish the search. Only the caller's checker admits evidence.
All initial roots share one budget; roots are consumed in order. -/
def searchSlices (p : Program) (g : Graph) (ret : Array Nat) (goals : Array Observation)
    (slices : Array Slice) (starts : Array Path) (budget : Nat)
    (accept : Path → Nat → Bool := fun _ _ => true)
    (historySites : Std.HashSet Cursor := {}) : SearchReport := Id.run do
  -- A rejection can depend on the full witness prefix, even at identical states.
  let mut rejected := Array.mkArray starts.size false
  if slices.size != goals.size then
    return { result := .exhausted, exhausted := 0, rejected, missingGoal := true, goalCount := goals.size }
  let mut pending := []
  for i in [:starts.size] do
    let root := starts.size - 1 - i
    pending := (FastPath.ofPath starts[root]!,0,0,true,root,([] : List (Cursor × Nat))) :: pending
  let mut seen : Std.HashSet Key := {}
  let mut expanded := 0
  let mut popped := 0
  let mut rejections := 0
  let mut furthest := 0
  while !pending.isEmpty do
    let (path,stage,cut,initial,root,visits) := pending.head!
    popped := popped + 1
    if popped > (budget+1)*64 then
      return { result := .limit expanded furthest, exhausted := root, rejected, budgetRoot := some root, hitPoppedLimit := true, goalCount := goals.size, furthest := furthest, expanded := expanded, checkerRejections := rejections }
    pending := pending.tail!
    furthest := max furthest stage
    if stage == goals.size then
      let path := path.toPath
      if accept path cut then
        return { result := .found path cut, exhausted := root, rejected, goalCount := goals.size, furthest := furthest, expanded := expanded, checkerRejections := rejections }
      rejections := rejections+1
      rejected := rejected.set! root true
      continue
    if path.state.cursor.isNone then
      if initial then
        for i in [:p.entries.size] do
          let id := g.vertex ⟨p.entries[i]!.scene,0⟩
          if slices[stage]!.distance[id]! > g.nodes.size then continue
          if let some state := path.state.enter p i then
            let next : FastPath := ⟨state,push path.moves (.enter i)⟩
            pending := (next,stage,cut,false,root,visits)::pending
      continue
    let some (path,id) := path.skipCues g | continue
    let sl := slices[stage]!
    if closer g sl ret id path.state.stack ≥ g.nodes.size+1 then continue
    let n := g.nodes[id]!
    let goal := goals[stage]!
    let atGoal := n.pos == goal.cursor
    let actions := match n.ins.op with
      | .menu _ choices =>
        if sl.considers[id]! || atGoal || historySites.contains n.pos then (List.range choices.size).map Action.choose else [.choose 0]
      | .dialog _ | .skillInput _ => if sl.considers[id]! then [.answer false,.answer true] else [.answer false]
      | _ => [.advance]
    if actions.length > 1 || n.ins.op matches .go _ then
      let key := Key.mk id path.state.stack (path.state.regs.project sl.live[id]!) stage root visits
      if seen.contains key then continue
      seen := seen.insert key
      expanded := expanded+1
      if expanded > budget then
        return { result := .limit expanded furthest, exhausted := root, rejected, budgetRoot := some root, hitExpandedLimit := true, goalCount := goals.size, furthest := furthest, expanded := expanded, checkerRejections := rejections }
    let child := fun (path : FastPath) a => do
      let hit := path.state.matches goal a
      let state ← path.state.execute p n.pos n.ins.op a
      let next : FastPath := ⟨state,push path.moves a⟩
      let rank := if hit then 0 else ((state.cursor.map (fun c =>
        closer g sl ret (min (g.vertex c) g.nodes.size) state.stack)).getD (g.nodes.size+1))+1
      let cut' := if hit && stage == 0 then path.moves.foldl (fun n x => n+x.2) 0 else cut
      let visits' := match a with
        | .choose i => if historySites.contains n.pos then
            (n.pos,i) :: visits.filter (·.1 != n.pos) else visits
        | _ => visits
      return (rank,(next,(if hit then stage+1 else stage),cut',false,root,visits'))
    match actions with
    | [a] =>
      -- A straight-line step can consume the register table. A closure over
      -- the parent path would retain it and force a copy on each write.
      if let some (_,next) := child path a then pending := next::pending
    | _ =>
      let children := actions.filterMap (child path)
      pending := (children.mergeSort (·.1 ≤ ·.1)).map (·.2) ++ pending
  return { result := .exhausted, exhausted := starts.size, rejected, goalCount := goals.size, furthest := furthest, expanded := expanded, checkerRejections := rejections }

/-- Explore reachable titles, retaining a legal action sequence for each.
The bound counts popped queue entries. A nonempty tail records a budget cut. -/
def titlePrefixes (p : Program) (starts : Array Path) (budget : Nat) : Array Path × Bool := Id.run do
  let mut roots : Std.HashSet (NameMode × Moves) := {}
  let mut queue : Array (Nat × Path) := #[]
  for path in starts do
    let key := (path.state.names,path.moves)
    if roots.contains key then continue
    roots := roots.insert key
    queue := queue.push (queue.size,path)
  let initial := queue.size
  let mut seen : Std.HashSet (Nat × Option Cursor × List Cursor × Store × Bool × NameMode) := {}
  let mut titles := #[]
  let mut head := 0
  while head < queue.size && head < budget do
    let (root,path) := queue[head]!
    head := head+1
    let s := path.state
    let key := (root,s.cursor,s.stack,s.regs,s.syscomEnabled,s.names)
    if seen.contains key then continue
    seen := seen.insert key
    if s.cursor.isNone && head > initial then titles := titles.push path
    if let some pos := s.cursor then
      let room := p.narrationRoom pos
      if room > 0 then
        if let some back := path.step p .interrupt then queue := queue.push (root,back)
        queue := queue.push (root,path.afterNarrations pos room)
        continue
    let actions := match s.cursor with
      | none => (List.range p.entries.size).map Action.enter
      | some pos => match (p.fetch pos).map Instr.op with
        | some (.menu _ opts) => .interrupt :: (List.range opts.size).map Action.choose
        | some (.nar _) => [.interrupt,.advance]
        | some (.dialog _) | some (.skillInput _) => [.answer false,.answer true]
        | _ => [.advance]
    for a in actions do
      if let some next := path.step p a then queue := queue.push (root,next)
  return (titles,head < queue.size)

def findPrepared (p : Program) (g : Graph) (ret : Array Nat) (goals : Array Observation)
    (slices : Array Slice) (starts : Array Path) (budget : Nat)
    (accept : Path → Nat → Bool := fun _ _ => true) (historySites : Std.HashSet Cursor := {})
    (evolveTitles := true) : Result := Id.run do
  let result := (searchSlices p g ret goals slices starts budget accept historySites).result
  if !evolveTitles || (result matches .found ..) then return result
  let (evolved,cut) := titlePrefixes p starts budget
  let unfinished := match result with
    | .exhausted => if cut then Result.limit budget 0 else result
    | _ => result
  if evolved.isEmpty then return unfinished
  match (searchSlices p g ret goals slices evolved budget accept historySites).result with
  | .exhausted => return unfinished
  | other => return other

def findPath (p : Program) (g : Graph) (start : Path) (goals : Array Observation)
    (budget : Nat := 500000) : Result :=
  let ret := g.returnDistances
  (searchSlices p g ret goals (prepare g ret goals) #[start] budget).result

/-- A guard reached with the wrong registers needs a predecessor checkpoint.
Prefer nearby input sites that control the target slice. Distinct concrete
prefixes survive ranking even when their registers have converged. -/
def predecessorSeeds {α : Type} (g : Graph) (ret : Array Nat) (sl : Slice) (goal : Observation)
    (pool : Std.HashMap Cursor (Array α)) (titles : Array Path) (pathOf : α → Path) : Array Path := Id.run do
  let mut ranked := #[]
  let mut later := #[]
  let mut exact := #[]
  for point in pool[goal.cursor]?.getD #[] do
    let path := pathOf point
    if goal.matches path.state (goal.action.getD .advance) then exact := exact.push path
    else later := later.push path
  for (pos,points) in pool do
    let i := g.vertex pos
    if pos == goal.cursor || i ≥ g.nodes.size || !sl.considers[i]! then continue
    unless g.nodes[i]!.ins.op matches .menu .. | .dialog _ | .skillInput _ do continue
    -- Stack and live values distinguish ways this input can affect the guard.
    -- Revisit converged prefixes afterwards, since the checker can inspect history.
    let mut variants : Std.HashSet (List Cursor × List (Nat × Int)) := {}
    for point in points do
      let path := pathOf point
      let distance := closer g sl ret i path.state.stack
      if distance > g.nodes.size then continue
      let key := (path.state.stack,project path.state.regs sl.live[i]!)
      if variants.contains key then later := later.push path
      else
        variants := variants.insert key
        ranked := ranked.push (distance,i,path)
  let sorted := ranked.qsort fun a b => a.1 < b.1 || (a.1 == b.1 && a.2.1 < b.2.1)
  return exact ++ sorted.map (·.2.2) ++ later ++ titles

/-- Follow a fork with ordinary default inputs to expose subsequent decisions.
A cycle or a budget cut yields only the legal prefix already executed. -/
def continueFork (p : Program) (start : Path) (fuel := 30000) : Path := Id.run do
  let mut path := start
  let mut menus : Std.HashMap Cursor (List State) := {}
  let mut remaining := fuel
  while remaining > 0 do
    let some pos := path.state.cursor | break
    let n := min remaining (p.narrationRoom pos)
    if n > 0 then
      path := path.afterNarrations pos n
      remaining := remaining-n
      continue
    let some ins := p.fetch pos | break
    let action := match ins.op with
      | .menu .. => Action.choose 0
      | .dialog _ | .skillInput _ => .answer true
      | _ => .advance
    if action matches .choose _ then
      let seen := menus[pos]?.getD []
      if seen.contains path.state then break
      menus := menus.insert pos (path.state :: seen)
    let some next := execute p path.state pos ins.op action | break
    path := ⟨next,push path.moves action⟩
    remaining := remaining-1
  return path

end Clannad.Solver
