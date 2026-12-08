import Clannad.Certificate
import Std

namespace Clannad.Solver
open Clannad

deriving instance Hashable for Reg, Slot, Cursor, NameMode, Action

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

def buildGraph (p : Program) (anchors : Array Observation) : Graph := Id.run do
  let keep := Std.HashSet.ofList (anchors.toList.map (·.cursor))
  let mut pcs : Std.HashMap Nat (Array Nat) := {}
  let mut nodes : Array Node := #[]
  for sc in p.scenes do
    let mut ids := #[]
    let code := sc.code
    for pc in [:code.size] do
      let pos := Cursor.mk sc.id pc
      let ins := code[pc]!
      if pureCue ins.op && !keep.contains pos then ids := ids.push none
      else
        ids := ids.push (some nodes.size)
        nodes := nodes.push ⟨pos,ins,0,0⟩
    let mut point := none
    let mut map := Array.mkArray code.size 0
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

def bit (r : Slot) : Nat := 1 <<< (4*r.index + match r.bank with
  | .f => 0 | .g => 1 | .a => 2 | .address => 3)

def reads : Expr → Nat
  | .lit _ => 0
  | .read r => bit r
  | .bin _ x y => reads x ||| reads y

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
  let mut changed := true
  while changed do
    changed := false
    let mut retMask := callerMask
    for j in [:size] do
      let i := size-1-j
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
          if rep != size then retMask := retMask ||| mask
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
        changed := true
        reps := reps.set! i rep
        live := live.set! i mask
      relevant := relevant.set! i (rep == i)
    if retMask != callerMask then changed := true; callerMask := retMask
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

private def skipCues (g : Graph) (path : Path) : Option (Path × Nat) := do
  let pos ← path.state.cursor
  let id := g.vertex pos
  let n ← g.nodes[id]?
  guard (n.pos.scene == pos.scene && n.pos.pc ≥ pos.pc)
  return (⟨{path.state with cursor := some n.pos},push path.moves .advance (n.pos.pc-pos.pc)⟩,id)

private structure Key where
  pos : Nat
  stack : List Cursor
  values : List (Nat × Int)
  stage : Nat
  deriving BEq, Hashable, Inhabited

private def project (regs : Store) (mask : Nat) : List (Nat × Int) :=
  (regs.filterMap fun (r,v) =>
    let code := 4*r.index + (match r.bank with | .f => 0 | .g => 1 | .a => 2 | .address => 3)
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

/-- Search one playthrough from a concrete checkpoint. An exhausted slice is never
used as a negative proof. Each reported certificate starts back at the fresh title. -/
def findPath (p : Program) (g : Graph) (start : Path) (goals : Array Observation)
    (budget : Nat := 500000) : Result := Id.run do
  if goals.isEmpty then return .found start 0
  let ret := distances g g.returns
  let mut slices := #[]
  let mut after := 0
  for k in [:goals.size] do
    let i := g.vertex goals[goals.size-1-k]!.cursor
    if i ≥ g.nodes.size then return .exhausted
    let goal := goals[goals.size-1-k]!
    let needed := (goal.branch.map (fun (e,_) => reads e)).getD 0 |||
      (goal.scope.map (fun (e,_) => reads e)).getD 0
    let sl := slice g ret i (after ||| needed)
    if k+1 < goals.size then
      let prev := g.vertex goals[goals.size-2-k]!.cursor
      after := sl.live[prev]!
    slices := slices.push sl
  slices := slices.reverse
  let mut pending : List (Path × Nat × Nat) := [(start,0,0)]
  let mut seen : Std.HashSet Key := {}
  let mut expanded := 0
  let mut furthest := 0
  while !pending.isEmpty do
    let (path,stage,cut) := pending.head!
    pending := pending.tail!
    furthest := max furthest stage
    if stage == goals.size then return .found path cut
    if path.state.cursor.isNone then
      if path.moves == start.moves then
        for i in [:p.entries.size] do
          if let some next := path.step p (.enter i) then pending := (next,stage,cut)::pending
      continue
    let some (path,id) := skipCues g path | continue
    let sl := slices[stage]!
    if closer g sl ret id path.state.stack ≥ g.nodes.size+1 then continue
    let n := g.nodes[id]!
    let goal := goals[stage]!
    let atGoal := n.pos == goal.cursor
    let actions := match n.ins.op with
      | .menu _ choices =>
        if sl.considers[id]! || atGoal then (List.range choices.size).map Action.choose else [.choose 0]
      | .dialog _ | .skillInput _ => if sl.considers[id]! then [.answer false,.answer true] else [.answer false]
      | _ => [.advance]
    if actions.length > 1 || n.ins.op matches .go _ then
      let key := Key.mk id path.state.stack (project path.state.regs sl.live[id]!) stage
      if seen.contains key then continue
      seen := seen.insert key
      expanded := expanded+1
      if expanded > budget then return .limit expanded furthest
    let mut children := []
    for a in actions do
      if let some next := path.step p a then
        let hit := goal.matches path.state a
        let rank := if hit then 0 else ((next.state.cursor.map (fun c =>
          closer g sl ret (min (g.vertex c) g.nodes.size) next.state.stack)).getD (g.nodes.size+1))+1
        let cut' := if hit && stage == 0 then path.moves.foldl (fun n x => n+x.2) 0 else cut
        children := (rank,(next,(if hit then stage+1 else stage),cut'))::children
    pending := (children.reverse.mergeSort (·.1 ≤ ·.1)).map (·.2) ++ pending
  return .exhausted

end Clannad.Solver
