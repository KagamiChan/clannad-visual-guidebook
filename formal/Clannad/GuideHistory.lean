import Clannad.Verify
import Clannad.SavedChoice
import Clannad.ReadFlow

namespace Clannad.Verify
open Solver

def checkRefSection (c : Catalog) (ref : Guide.Ref) : R Unit := do
  unless c.sectionsByNode[ref.nodeId]? == some ref.sectionId do
    throw s!"{ref.sectionId}/{ref.nodeId}: unknown reference in this section"

def liveOptions (p : Program) (c : Catalog) (ref : Guide.Ref) : R (Array (Cursor × Nat)) := do
  checkRefSection c ref
  let mut out := #[]
  for o in c.goals[ref.nodeId]?.getD #[] do
    let some (.choose i) := o.action | continue
    let some (.menu _ opts) := (p.fetch o.cursor).map Instr.op | continue
    if opts[i]?.isSome then out := out.push (o.cursor,i)
  if out.isEmpty then throw s!"{ref.nodeId}: missing physical option identity"
  return out

/-- Find the actual menu state in the legal prefix and record every external input
between that occurrence and the current branch. Re-entering clears both. -/
def forkSetup (p : Program) (menu : Cursor) (cert : Certificate) : Option (Path × InputTape) := do
  let mut path : Path := {state := {names := cert.names}}
  let mut start := none
  let mut tape : InputTape := {}
  for a in cert.history do
    let s := path.state
    if a matches .enter _ then start := none
    if s.cursor == some menu && (a matches .choose _) then
      start := some path
      tape := {}
    else if start.isSome && ((a matches .choose _) || (a matches .answer _)) then
      let pos ← s.cursor
      tape := tape.insert pos ((tape[pos]?.getD #[]).push a)
    path ← path.step p a
  return (← start,tape)

def choiceProof (p : Program) (choices : Array Observation) (chosen current : Observation)
    (cert : Certificate) (skipped : Bool) (excluded : Array (Array Observation) := #[]) : Bool := Id.run do
  let some (.choose index) := chosen.action | return false
  let menu := chosen.cursor
  unless cert.actions.length == 1 && current.branch.isSome && checkCertificate p [current] cert do return false
  let some (_,mem) := withHistory p {names := cert.names} {} cert.history | return false
  unless allowsHistory excluded mem do return false
  if skipped then return (lastVisit choices mem.current).isNone
  let some (prior,i) := lastVisit choices mem.current | return false
  unless chosen.matches prior (.choose i) && checkPrior p menu (some index) current cert do return false
  let some (s,tape) := forkSetup p menu cert | return false
  unless s.state == prior do return false
  let some (.menu _ opts) := (p.fetch menu).map Instr.op | return false
  return (Array.range opts.size).any fun other =>
    checkFork p menu index other current s.state tape 100000

def historyAnchors (p : Program) (c : Catalog) (n : Guide.Node) :
    R (Array Observation × Array Observation) := do
  let some ref := n.choiceRef | throw "missing choice reference"
  discard (liveOptions p c ref)
  let options := (referencedOptions c n).getD #[]
  if options.isEmpty then throw "current card and referenced option have different physical identities"
  let guards := (c.goals[n.id]?.getD #[]).filter (·.branch.isSome)
  if guards.isEmpty then throw "missing current script test and branch"
  return (options,guards)

private def forkWitness (p : Program) (choices : Array Observation) (o : Observation) (i other : Nat)
    (g : Observation) (origin : Path) (tape : InputTape) (excluded : Array (Array Observation)) : Option Nat := do
  let menu := o.cursor
  guard (o.matches origin.state (.choose i))
  guard (checkFork p menu i other g origin.state tape 100000)
  let mut path ← origin.step p (.choose i)
  let mut counts : VisitCounts := {}
  for _ in [:100000] do
    let pos ← path.state.cursor
    if pos == g.cursor then
      let target ← path.step p .advance
      let cert := Certificate.mk path.state.names (expand path.moves) [.advance] target.state
      guard (checkPrior p menu (some i) g cert)
      let (_,mem) ← withHistory p {names := cert.names} {} cert.history
      guard (allowsHistory excluded mem && lastVisit choices mem.current == some (origin.state,i))
      return cert.history.length+1
    let (a,next) ← inputAt p tape counts pos
    path ← path.step p a
    counts := next
  none

def priorWaypoints (p : Program) (menu current : Cursor) (skip : Bool) : R (List Observation) := do
  let mut coords : List (Nat × Nat) := match menu.scene with
    | 6424 => if [1426,1516].contains current.scene then [(1418,498),(6421,379)] else [(6421,379)]
    | 1003 => [(1418,498)]
    | 4417 => if current.scene == 4419 then [(4415,382)] else []
    | _ => []
  if skip then
    if menu.scene == 6424 then coords := coords ++ [(6424,645)]
    if menu.scene == 1003 then coords := coords ++ [(1003,65)]
  coords.mapM fun (sc,line) => do return ⟨← atLine p sc line,none,none,none,0⟩

def precedingChoice (p : Program) (c : Catalog) (n : Guide.Node) (skipped : Bool)
    (atGuard : Cursor → Array Path) (atMenu : Cursor → Array Path) (searchMore := true) : R Nat := do
  let (opts,guards) ← historyAnchors p c n
  let excluded := excludedOptions c n
  if usesSchoolSave c n then
    for chosen in opts do
      for g in guards do
        for path in atGuard g.cursor do
          unless (if skipped then g else {g with branch := none}).matches path.state .advance do continue
          let some next := path.step p .advance | continue
          let cert := Certificate.mk path.state.names (expand path.moves) [.advance] next.state
          if skipped then
            if savedVisit p opts chosen g cert true then return cert.history.length+1
          else
            if (savedCounterpart p opts chosen g cert).isSome then return cert.history.length+1
            let some (.choose want) := chosen.action | continue
            let some (cond,taken) := g.branch | continue
            let some (.menu _ menu) := (p.fetch chosen.cursor).map Instr.op | continue
            for j in [:menu.size] do
              if j == want then continue
              let other := {chosen with action := some (.choose j)}
              let opposite := {g with branch := some (cond,!taken)}
              if let some target := savedCounterpart p opts other opposite cert (some want) then
                return target.history.length+1
    throw "no verified choice evidence from the school run restored by After Story"
  for chosen in opts do
    let menu := chosen.cursor
    let some (.choose i) := chosen.action | continue
    for g in guards do
      for path in atGuard g.cursor do
        unless g.matches path.state .advance do continue
        let some next := path.step p .advance | continue
        let cert := Certificate.mk path.state.names (expand path.moves) [.advance] next.state
        if choiceProof p opts chosen g cert skipped excluded then return cert.history.length+1
      -- A reachable opposite arm can supply a continuation missing on the
      -- tested path. Both interventions must still pass the same fork checker.
      if !skipped then
        let some (expr,taken) := g.branch | continue
        let opposite := {g with branch := some (expr,!taken)}
        let some (.menu _ options) := (p.fetch menu).map Instr.op | continue
        for path in atGuard g.cursor do
          unless opposite.matches path.state .advance do continue
          let some (origin,tape) := forkSetup p menu ⟨path.state.names,expand path.moves,[],path.state⟩ | continue
          for j in [:options.size] do
            if i == j then continue
            if let some steps := forkWitness p opts chosen i j g origin tape excluded then return steps
      if !searchMore then continue
      let attempts := if skipped then #[({} : Path)] else (atMenu menu).push {}
      for seed in attempts do
        let lead ← if seed.moves.isEmpty then priorWaypoints p menu g.cursor skipped else pure []
        let goals := lead ++ (if skipped then [g] else [chosen,g])
        if let .ok (_,path) := search p goals seed (if lead.isEmpty then 5000 else 500000) then
          let moves := expand path.moves
          let cert := Certificate.mk path.state.names moves.dropLast [.advance] path.state
          if choiceProof p opts chosen g cert skipped excluded then return moves.length
      if !skipped then
        let some (expr,taken) := g.branch | continue
        let some (.menu _ options) := (p.fetch menu).map Instr.op | continue
        let alt := {g with branch := some (expr,!taken)}
        for j in [:options.size] do
          if i == j then continue
          for seed in attempts do
            let lead ← if seed.moves.isEmpty then priorWaypoints p menu g.cursor false else pure []
            let goals := lead ++ [{chosen with action := some (.choose j)},alt]
            if let .ok (_,path) := search p goals seed (if lead.isEmpty then 5000 else 500000) then
              let moves := expand path.moves
              let cert := Certificate.mk path.state.names moves.dropLast [.advance] path.state
              if let some (origin,tape) := forkSetup p menu cert then
                if let some steps := forkWitness p opts chosen i j g origin tape excluded then return steps
  throw (if skipped then "no current-run witness skipping the referenced menu" else
    "no current-run choice witness with a different guard outcome under the same subsequent inputs")

def testAt (p : Program) (o : Observation) : Option Expr := do
  let i ← p.fetch o.cursor
  match i.op with
  | .test e _ => return e
  | _ => none

def destination : Op → Option Slot
  | .set r _ | .menu r _ | .dialog r | .skillInput r | .nameCheck r .. => some r
  | _ => none

def uniqueWrite (p : Program) (k : Slot) (site : Cursor) :=
  p.mode != k && p.sceneList.all fun sc =>
    (List.range (ReadFlow.limit sc.stream)).all fun pc => (sc.stream.fetch pc).all fun i =>
      destination i.op != some k || (sc.id == site.scene && pc == site.pc && i.op == .set k (.lit 1))

def sensitiveGuard (e : Expr) (slot : Slot) (o : Observation) (value : Int) : Option Observation := do
  let lo := ReadFlow.specialize slot 0 e
  let hi := ReadFlow.specialize slot 1 e
  guard (lo != hi)
  let sensitive := Expr.bin .ne (.bin .ne lo (.lit 0)) (.bin .ne hi (.lit 0))
  let active := requireGuard o.scope (sensitive,true)
  return {o with scope := requireGuard active (.bin .eq (.read slot) (.lit value),true)}

/-- An event can leave a persistent clear flag or a flag local to this playthrough.
The referenced card must identify the unique assignment of one to that flag. -/
def eventWriters (p : Program) (c : Catalog) (ref : Guide.Ref) : Array (Observation × Slot) := Id.run do
  let some n := c.nodes[ref.nodeId]? | return #[]
  if n.choiceRef.isSome || n.unlessChoice.isSome then return #[]
  return (c.goals[ref.nodeId]?.getD #[]).filterMap fun writer => do
    let .set slot (.lit 1) := (← p.fetch writer.cursor).op | none
    guard ((slot.bank == .f || (slot.bank == .g && n.kind == "quit")) && uniqueWrite p slot writer.cursor)
    return (writer,slot)

/-- Local flags reset on entry. Their positive witness has to contain the
writer after the last title entry. Persistent events may span playthroughs. -/
def checkEventRun (p : Program) (slot : Slot) (goals : List Observation) (cert : Certificate) : Bool :=
  let moves := cert.history ++ cert.actions
  if slot.bank == .g then
    checkCertificate p goals {cert with history := [],actions := moves} .acrossRuns
  else
    let suffix := moves.reverse.takeWhile (fun a => !(a matches .enter _))
    checkCertificate p goals {cert with history := moves.take (moves.length-suffix.length),actions := suffix.reverse}

def eventCondition (p : Program) (c : Catalog) (parent : Guide.Node) (writers : Array (Observation × Slot))
    (pool : Cursor → Array Path) (searchMore := true) : R Nat := do
  let some sites := c.conditionTests[parent.id]? | throw "missing current script guard"
  for (writer,k) in writers do
    for (o,e) in sites do
      let mut steps := 0
      let mut proved := 0
      for value in [0,1] do
        let some g := sensitiveGuard e k o value | continue
        let accept := fun path => Id.run do
          let moves := expand (Path.moves path)
          let cert := Certificate.mk path.state.names [] moves path.state
          let goals := if value == 1 then [writer,g] else [g]
          return checkEventRun p k goals cert
        let mut witnessed := false
        for path in pool o.cursor do
          if g.matches path.state .advance then
            if let some endPath := path.step p .advance then
              if accept endPath then
                steps := max steps (expand endPath.moves).length
                witnessed := true
                break
        if !witnessed && searchMore then
          let seed ← if value == 0 || k.bank != .g then pure {} else gain p {} k.index
          let lead := if k.bank == .g && o.cursor.scene == 2511 then
            (if k.index == 13 then [(7500,786)] else []) ++ [(2421,1120),(2422,447),(2422,1835),(424,160),(2428,252),(2510,583)] else []
          let via ← lead.mapM fun (sc,line) => do return Observation.mk (← atLine p sc line) none none none 0
          if let .ok (_,path) := search p (via ++ (if k.bank == .f && value == 1 then [writer,g] else [g])) seed then
            if accept path then
              steps := max steps (expand path.moves).length
              witnessed := true
        if witnessed then proved := proved+1
      if proved == 2 then return steps
  throw "no verified event writer controlling both outcomes of this guard"

def conditionEvidence (p : Program) (c : Catalog) (ch : Guide.Section) (n : Guide.Node) (ref : Guide.Ref)
    (choices : Std.HashMap String (R Nat)) (lookup : Cursor → Array Path) (searchMore := true) : R Nat := do
  checkRefSection c ref
  let children := (ch.edges.filter (·.fromId == n.id)).filterMap (fun e => c.nodes[e.to]?)
  let parents := c.goals[n.id]?.getD #[]
  let sameTest := fun (child : Guide.Node) => (c.goals[child.id]?.getD #[]).any fun g =>
    g.branch.isSome && parents.any (fun o => o.cursor == g.cursor && o.scope == g.scope && o.stage == g.stage)
  if parents.isEmpty then throw "missing current condition anchor"
  let mut steps := 0
  let mut explicit := false
  for child in children do
    let some opt := child.choiceRef | continue
    explicit := true
    discard (liveOptions p c opt)
    unless ref.sectionId == opt.sectionId &&
        (ref.nodeId == opt.nodeId || c.menuPairs.contains (ref.nodeId,opt.nodeId)) do
      throw s!"{ref.nodeId}: condition target differs from the referenced menu"
    unless sameTest child do throw "parent and child lack a common current script test"
    let some evidence := choices[child.id]? | throw "missing choice evidence"
    steps := max steps (← evidence)
  if explicit then return steps
  let writers := eventWriters p c ref
  if !writers.isEmpty || c.nodes[ref.nodeId]?.any (·.kind == "quit") then
    return ← eventCondition p c n writers lookup searchMore
  let refs := if (liveOptions p c ref).isOk then #[ref] else
    (c.menuPairs.filter (·.1 == ref.nodeId)).map fun (_,id) => Guide.Ref.mk ref.sectionId id
  for child in children do
    if sameTest child then
      for opt in refs do
        let arm := {child with choiceRef := some opt}
        if let .ok count := precedingChoice p c arm false lookup lookup searchMore then return count
  throw "no verified dependency between the current test and its referenced event"

end Clannad.Verify
