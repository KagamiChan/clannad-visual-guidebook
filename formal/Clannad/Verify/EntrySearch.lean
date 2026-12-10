import Clannad.Solver

namespace Clannad.Solver

/-- Contexts pair an instruction vertex with its actual return addresses.
The depth bound limits discovery when the script contains recursive calls. -/
structure CallGraph where
  keys : Array (Nat × List Nat)
  succ : Array (List Nat)
  ids : Std.HashMap (Nat × List Nat) Nat
  postorder : Array Nat
  entries : Array Nat
  deriving Inhabited

def callGraph (p : Program) (g : Graph) : CallGraph := Id.run do
  let starts := p.entries.map fun e => (g.vertex ⟨e.scene,0⟩, ([] : List Nat))
  let mut keys := starts
  let mut ids := Std.HashMap.ofList (starts.toList.enum.map fun (i,k) => (k,i))
  let mut succ := #[]
  let mut i := 0
  while i < keys.size do
    let (id,stack) := keys[i]!
    let mut edges := []
    if let some n := g.nodes[id]? then
      let next := match n.ins.op with
        | .test .. => [(n.next,stack),(n.dest,stack)]
        | .go .. | .jump .. => [(n.dest,stack)]
        | .call .. => if stack.length < 32 then [(n.dest,n.next::stack)] else []
        | .ret => stack.head?.toList.map (·,stack.tail)
        | .returnmenu => []
        | _ => [(n.next,stack)]
      for key in next do
        if let some j := ids[key]? then edges := j::edges
        else
          edges := keys.size::edges
          ids := ids.insert key keys.size
          keys := keys.push key
    succ := succ.push edges.reverse
    i := i+1
  let entries := Array.range starts.size
  let mut todo := entries.toList.map (·,false)
  let mut seen := Array.mkArray keys.size false
  let mut order := #[]
  while !todo.isEmpty do
    let (k,done_) := todo.head!
    todo := todo.tail!
    if done_ then order := order.push k
    else if !seen[k]! then
      seen := seen.set! k true
      todo := (succ[k]!.map (·,false)) ++ (k,true)::todo
  return ⟨keys,succ,ids,order,entries⟩

private structure Phase where
  reprs : Array Nat
  live : Array Nat
  distance : Array Nat
  deriving Inhabited

/-- Backward data and control dependence for one required observation.
A nonzero representative denotes a forward continuation to a goal. -/
private def phase (g : Graph) (cg : CallGraph) (goal : Observation) (later : Option Phase)
    (history : Std.HashSet Cursor) : Phase := Id.run do
  let mut reps := Array.mkArray cg.keys.size 0
  let mut live := Array.mkArray cg.keys.size 0
  let mut distance := Array.mkArray cg.keys.size cg.keys.size
  -- The second backward sweep admits a continuation across a retry edge.
  for _ in [:2] do
    for i in cg.postorder do
      let some n := g.nodes[cg.keys[i]!.1]? | continue
      let edges := cg.succ[i]!
      let first := edges.head?.map (reps[·]!) |>.getD 0
      let mut label := first
      let mut mask := edges.foldl (fun bits j => bits ||| live[j]!) 0
      let hit := n.pos == goal.cursor && later.all (fun next => edges.any (next.reprs[·]! != 0))
      if hit then
        label := i+1
        if let some next := later then
          mask := edges.foldl (fun bits j => bits ||| next.live[j]!) mask
      if let .test e _ := n.ins.op then
        if edges.any (fun j => reps[j]! != first) then
          label := i+1
          mask := mask ||| reads e
      if label == 0 then continue
      if let some slot := n.ins.op.destination then
        if mask &&& bit slot != 0 then
          label := i+1
          mask := mask ^^^ bit slot
          if let .set _ e := n.ins.op then mask := mask ||| reads e
      if hit then
        for (e,_) in goal.scope.toList ++ goal.branch.toList do mask := mask ||| reads e
      if history.contains n.pos then label := i+1
      let d := edges.foldl (fun d j => min d (distance[j]!+1)) cg.keys.size
      distance := distance.set! i (if hit then 0 else d)
      reps := reps.set! i label
      live := live.set! i mask
  return ⟨reps,live,distance⟩

/-- Find a legal single-entry continuation through an ordered declaration.
Each candidate is submitted to the original certificate checker. -/
def searchEntry (p : Program) (g : Graph) (cg : CallGraph) (goals : List Observation)
    (titles checkpoints : Array Path) (history : Std.HashSet Cursor) (skip : Bool)
    (accept : Path → Nat → Bool) (budget := 250000) : Option Path := Id.run do
  if goals.isEmpty then return none
  let mut layers := []
  for goal in goals.reverse do layers := phase g cg goal layers.head? history :: layers
  let phases := layers.toArray
  let goals := goals.toArray
  let mut starts := []
  let mut initial : Std.HashSet (Nat × List (Nat × Int)) := {}
  for title in titles do
    for j in [:cg.entries.size] do
      let i := cg.entries[j]!
      if phases[0]!.reprs[i]! == 0 then continue
      let some start := title.step p (.enter j) | continue
      let path := FastPath.ofPath start
      let key := (i,path.state.regs.project phases[0]!.live[i]!)
      if initial.contains key then continue
      initial := initial.insert key
      starts := (i,path,0,0,([] : List (Cursor × Nat)))::starts
  let mut ranked := #[]
  let mut distinct : Std.HashSet (Nat × List (Nat × Int)) := {}
  for start in checkpoints do
    let some pos := start.state.cursor | continue
    let id := g.vertex pos
    let some i := cg.ids[(id,start.state.stack.map g.vertex)]? | continue
    if phases[0]!.reprs[i]! != i+1 then continue
    let path := FastPath.ofPath start
    let key := (i,path.state.regs.project phases[0]!.live[i]!)
    if distinct.contains key then continue
    distinct := distinct.insert key
    ranked := ranked.push (phases[0]!.distance[i]!,i,path)
  let sorted := ranked.qsort fun a b => a.1 < b.1
  let mut pending := (sorted.toList.map fun (_,i,path) => (i,path,0,0,[])) ++ starts.reverse
  let mut seen : Std.HashSet (Nat × Nat × List (Nat × Int) × List (Cursor × Nat)) := {}
  let mut fuel := budget
  while !pending.isEmpty && fuel > 0 do
    let (i,path,stage,cut,visits) := pending.head!
    pending := pending.tail!
    let sl := phases[stage]!
    if sl.reprs[i]! == 0 then continue
    let some (path,id) := path.skipCues g | continue
    if cg.keys[i]!.1 != id then continue
    fuel := fuel-1
    let n := g.nodes[id]!
    let goal := goals[stage]!
    let relevant := sl.reprs[i]! == i+1
    let track := history.contains n.pos
    if skip && track then continue
    let actions := match n.ins.op with
      | .menu _ opts => if relevant then (List.range opts.size).map Action.choose else [.choose 0]
      | .dialog _ => if relevant then [.answer false,.answer true] else [.answer false]
      | _ => [.advance]
    if actions.length > 1 || (n.ins.op matches .test ..) then
      let key := (i,stage,path.state.regs.project sl.live[i]!,visits)
      if seen.contains key then continue
      seen := seen.insert key
    let edges := cg.succ[i]!
    for a in actions.reverse do
      let hit := path.state.matches goal a
      let some state := path.state.execute p n.pos n.ins.op a | continue
      let next : FastPath := ⟨state,push path.moves a⟩
      let cut := if hit && stage == 0 then path.moves.foldl (fun k x => k+x.2) 0 else cut
      if hit && stage+1 == goals.size then
        if accept next.toPath cut then return some next.toPath
        continue
      let branch := match n.ins.op with
        | .test e _ => if path.state.regs.eval e != 0 then 0 else 1
        | _ => 0
      let some j := edges[branch]? | continue
      let visits := match a with
        | .choose k => if track then (n.pos,k)::visits.filter (·.1 != n.pos) else visits
        | _ => visits
      pending := (j,next,if hit then stage+1 else stage,cut,visits)::pending
  return none

end Clannad.Solver
