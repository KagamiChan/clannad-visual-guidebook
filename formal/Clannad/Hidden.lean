import Clannad.Verify
import Clannad.ReadFlow

namespace Clannad.Verify
open Solver

structure Arm where
  path : Path
  decisions : List (Cursor × Nat) := []
  /-- Instructions from the requested ending marker through return to the title. -/
  suffix : Option (List Cursor) := none
  deriving Inhabited

inductive ArmStop where
  | title
  | cursors (sites : List Cursor)
  | scenes (ids : List Nat)

def ArmStop.matches (stop : ArmStop) (s : State) : Bool := match stop with
  | .title => s.cursor.isNone
  | .cursors sites => s.cursor.any sites.contains
  | .scenes ids => s.cursor.any fun pos => ids.contains pos.scene

def ArmStop.room (stop : ArmStop) (pos : Cursor) (count : Nat) : Nat :=
  match stop with
  | .cursors sites => sites.foldl (fun n site =>
      if site.scene == pos.scene && pos.pc < site.pc then min n (site.pc-pos.pc) else n) count
  | _ => count

def Arm.afterNarrations (arm : Arm) (pos : Cursor) (count : Nat) (endingMarker : Option Cursor) : Arm := Id.run do
  let marker := endingMarker.filter fun m =>
    m.scene == pos.scene && pos.pc ≤ m.pc && m.pc < pos.pc+count
  let mut suffix := if marker.isSome then some [] else arm.suffix
  if let some tail := suffix then
    let first := (marker.getD pos).pc
    suffix := some <| (List.range (pos.pc+count-first)).foldl
      (fun xs i => {pos with pc := first+i} :: xs) tail
  return {arm with path := arm.path.afterNarrations pos count,suffix}

/-- Push every child arm for one instruction, in the original order. -/
private def armChildren (p : Program) (endingMarker : Option Cursor) (pos : Cursor) (arm : Arm) :
    List Action → List Arm → R (List Arm)
  | [], pending => .ok pending
  | a :: rest, pending =>
    match arm.path.step p a with
    | none => .error "illegal branch during hidden menu traversal"
    | some path =>
      let history := match a with | .choose i => (pos,i)::arm.decisions | _ => arm.decisions
      let trace := if some pos == endingMarker then some [pos] else arm.suffix.map (pos :: ·)
      armChildren p endingMarker pos arm rest (⟨path,history,trace⟩ :: pending)

/-- Explicit tail-recursive worklist for `walkArms`. Every branch ends in a
direct recursive call, so the generated loop does not grow the native stack. -/
private partial def walkArmsLoop (p : Program) (stop : ArmStop) (endingMarker : Option Cursor)
    (pending : List Arm) (done : Array Arm) (steps : Nat) : R (Array Arm) :=
  match pending with
  | [] => if done.isEmpty then .error "no terminating branch" else .ok done
  | arm :: rest =>
    let s := arm.path.state
    if stop.matches s then
      if checkWitness p ⟨{names := s.names},expand arm.path.moves,s⟩ then
        walkArmsLoop p stop endingMarker rest (done.push arm) steps
      else .error "unreplayable hidden branch"
    else
      match s.cursor with
      | none => .error "unexpected title before the downstream observation"
      | some pos =>
        let count := stop.room pos (p.narrationRoom pos)
        if count > 0 then
          let steps := steps+count
          if steps > 500000 then .error "unfinished branch before the downstream observation"
          else walkArmsLoop p stop endingMarker (arm.afterNarrations pos count endingMarker :: rest) done steps
        else
          match p.fetch pos with
          | none => .error "unexpected EOF in a hidden branch"
          | some ins =>
            -- A menu with no options has no legal continuation. Dropping it
            -- would silently shrink the enumerated arm set instead of failing.
            let actions? : Option (List Action) := match ins.op with
              | .menu _ options =>
                if options.size == 0 then none
                else some ((List.range options.size).map Action.choose)
              | .dialog _ | .skillInput _ => some [.answer true,.answer false]
              | _ => some [.advance]
            match actions? with
            | none => .error "hidden menu has no options"
            | some actions =>
              match armChildren p endingMarker pos arm actions rest with
              | .error e => .error e
              | .ok nextPending =>
                let steps := steps+1
                if steps > 500000 then .error "unfinished branch before the downstream observation"
                else walkArmsLoop p stop endingMarker nextPending done steps

/-- Enumerate every story input until the next declared observation. A cap only
signals a missing termination argument. An unfinished branch is never counted. -/
def walkArms (p : Program) (start : Path) (stop : ArmStop)
    (endingMarker : Option Cursor := none) : R (Array Arm) :=
  walkArmsLoop p stop endingMarker [⟨start,[],none⟩] #[] 0

abbrev ArmReplay := Path → ArmStop → Option Cursor → R (Array Arm)

def misaeArmsAt (p : Program) (root : Path) (arms : ArmReplay := fun start stop marker => walkArms p start stop marker) : R (Array Arm) := do
  let tailStart ← atLine p 7500 4289
  let badReturn ← atLine p 7500 4351
  let success ← atLine p 7500 7985
  let runs ← arms root .title (some tailStart)
  let mut bad := none
  let mut words : Std.HashSet (List Nat) := {}
  for arm in runs do
    let input := (arm.decisions.map Prod.snd).reverse
    unless input.length == 3 && !words.contains input do throw "invalid three-menu sequence"
    words := words.insert input
    let some suffix := arm.suffix | throw "missing Misae ending fork"
    if input == [0,0,0] then
      unless suffix.contains success && arm.path.state.regs.read ⟨.g,13⟩ == 1 do throw "Misae clear lost"
    else
      unless suffix.head? == some badReturn && arm.path.state.regs.read ⟨.g,13⟩ == 0 do
        throw "unexpected Misae ending"
      let ending := (suffix,arm.path.state)
      if bad.any (· != ending) then throw "Misae bad ending trace or title store differs"
      bad := some ending
  unless words.size == 27 do throw "missing three-menu sequence"
  return runs

def bookArmsAt (p : Program) (root : Path) (arms : ArmReplay := fun start stop marker => walkArms p start stop marker) : R (Array Arm) := do
  let retry ← atLine p 555 20
  let some caller := root.state.stack.head? | throw "gamebook has no return continuation"
  let runs ← arms root (.cursors [retry,caller]) none
  for arm in runs do
    match arm.decisions.map Prod.snd with
    | [0] => unless arm.path.state.cursor == some retry && arm.path.state.stack == root.state.stack do throw "retry did not restart the book"
    | [1] => unless arm.path.state.cursor == some caller && arm.path.state.stack == root.state.stack.tail do throw "exit did not return to caller"
    | _ => throw "unexpected gamebook input"
  unless runs.size == 2 do throw "missing gamebook branch"
  -- The pair must be exactly {0,1}: two copies of one arm are not two outcomes.
  let inputs := runs.map fun arm => arm.decisions.map Prod.snd
  unless inputs.any (· == [0]) && inputs.any (· == [1]) do
    throw "gamebook arms did not choose both options 0 and 1"
  return runs

structure HiddenJoin where
  position : Nat × Nat
  nextMenu : Nat × Nat
  via : List (Nat × Nat)

def localJoins : List HiddenJoin := [
  ⟨(424,249),(424,989),[(2421,1120),(423,306),(424,209)]⟩,
  ⟨(425,1663),(426,271),[]⟩, ⟨(425,1758),(426,271),[]⟩,
  ⟨(4418,532),(4418,855),[(4415,382),(4417,907)]⟩,
  ⟨(4418,576),(4418,855),[(4415,382),(4417,907)]⟩]

def localAgreement (p : Program) (graph : Graph) (c : Catalog) (j : HiddenJoin) (arms : Array Arm) : R Unit := do
  -- Comparing a single arm with itself proves nothing; the local claim is that
  -- two different branches agree on every read the continuation can observe.
  unless arms.size >= 2 do throw "local comparison needs at least two arms"
  let some first := arms[0]? | throw "missing local comparison"
  let merged := first.path.state
  let goals := c.goals.toList.flatMap (fun (_,os) => os.toList)
  let mut obs : ReadFlow.Observers := {}
  for o in goals do
    let exprs := (o.branch.toList ++ o.scope.toList).map Prod.fst
    obs := obs.insert o.cursor ((obs[o.cursor]?.getD #[]) ++ exprs.toArray)
  let mut done : List (Slot × Int × Int) := []
  for arm in arms do
    let s := arm.path.state
    unless merged.cursor == s.cursor && merged.stack == s.stack && merged.syscomEnabled == s.syscomEnabled &&
        merged.names == s.names do throw "branches have different continuations at the next observation"
    for k in ((merged.regs ++ s.regs).map Prod.fst).eraseDups do
      let x := merged.regs.read k
      let y := s.regs.read k
      if x != y && !done.contains (k,x,y) then
        unless ReadFlow.check p graph obs k x y (s.cursor.toList ++ s.stack) do
          throw s!"{j.position}: future reads can distinguish {repr k} ({x} / {y})"
        done := (k,x,y)::done

def partnerArmsAt (p : Program) (site : GameMenu) (variant : Guide.Variant) (root : Path) (arms : ArmReplay := fun start stop marker => walkArms p start stop marker) : R (Array Arm) := do
  let runs ← arms root (.scenes [6445,6501]) none
  unless runs.size == 2 do throw s!"{variant.id}: expected two shot outcomes"
  for arm in runs do
    let [(pos,i)] := arm.decisions | throw s!"{variant.id}: unexpected shot sequence"
    -- Only the declared two-arm pair is legal. A larger index would silently
    -- reuse the 6501 route and must not stand in for arm 1.
    unless i == 0 || i == 1 do throw s!"{variant.id}: final shot {i} is outside the declared pair"
    unless pos == site.cursor && arm.path.state.cursor == some ⟨if i == 0 then 6445 else 6501,0⟩ do
      throw s!"{variant.id}: final shot {i} dispatched to a different route"
  -- Both final shots must be present; two copies of one shot prove only one arm.
  let shots := runs.map fun arm => arm.decisions.map Prod.snd
  unless shots.any (· == [0]) && shots.any (· == [1]) do
    throw s!"{variant.id}: arms did not dispatch both final shots 0 and 1"
  return runs

end Clannad.Verify
