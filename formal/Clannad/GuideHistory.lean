import Clannad.Persistent
import Clannad.SavedChoice
import Clannad.ArmExclusion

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

private structure ForkHistory where
  moves : Moves := []
  origin : Option (Path × Nat) := none
  tape : InputTape := {}

private def ForkHistory.advance (h : ForkHistory) (n : Nat) : ForkHistory :=
  {h with moves := push h.moves .advance n}

private def ForkHistory.record (menu : Cursor) (s : State) (h : ForkHistory) (a : Action) : ForkHistory := Id.run do
  let moves := push h.moves a
  if a matches .enter _ then return {moves}
  if let some pos := s.cursor then
    if let .choose i := a then
      if pos == menu then return {moves,origin := some (⟨s,h.moves⟩,i)}
    if h.origin.isSome && (a matches .choose _ | .answer _) then
      return {h with moves,tape := h.tape.insert pos ((h.tape[pos]?.getD #[]).push a)}
  return {h with moves}

def conditionMenuRefs (p : Program) (c : Catalog) (ref : Guide.Ref) : Array Guide.Ref :=
  if (liveOptions p c ref).isOk then #[ref] else
    (c.menuPairs.filter (·.1 == ref.nodeId)).map fun (_,id) => Guide.Ref.mk ref.sectionId id

/-- Find the actual menu state in the legal prefix and record every external input
between that occurrence and the current branch. Re-entering clears both. -/
def forkSetup (p : Program) (menu : Cursor) (cert : Certificate) : Option (Path × InputTape) := do
  let (_,fork) ← PackedReplay.scan p (ForkHistory.record menu) ForkHistory.advance
    {names := cert.names} {} cert.history
  return ((← fork.origin).1,fork.tape)

def choiceProof (p : Program) (choices : Array Observation) (chosen current : Observation)
    (cert : Certificate) (skipped : Bool) (excluded : Array (Array Observation) := #[]) : Bool := Id.run do
  let some (.choose index) := chosen.action | return false
  let menu := chosen.cursor
  let [a] := cert.actions | return false
  unless current.branch.isSome && validProfile p cert.names && Epoch.sameRun.permits [a] do return false
  let checked := if skipped then
    (withHistory p {names := cert.names} {} cert.history).map fun (s,m) => (s,m,({} : ForkHistory))
  else
    PackedReplay.scan p (fun s (m,h) a => (recordChoice p m s a,ForkHistory.record menu s h a))
      (fun (m,h) n => (m,h.advance n)) {names := cert.names} ({},{}) cert.history
  let some (s,mem,fork) := checked | return false
  unless current.matches s a && transition p s a == some cert.target && allowsHistory excluded mem do return false
  if skipped then return (lastVisit choices mem.current).isNone
  let some (prior,i) := lastVisit choices mem.current | return false
  let some (origin,arm) := fork.origin | return false
  unless chosen.matches prior (.choose i) && arm == index && origin.state == prior do return false
  let some (.menu _ opts) := (p.fetch menu).map Instr.op | return false
  return (Array.range opts.size).any fun other =>
    checkFork p menu index other current origin.state fork.tape 100000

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

private def guardCert (p : Program) (path : Path) : Option Certificate := do
  return ⟨path.state.names,expand path.moves,[.advance],(← path.step p .advance).state⟩

private def chosenWrite (p : Program) (opts : Array Observation) (chosen g : Observation)
    (writer : Cursor) (slot : Slot) (arm : Nat) (cert : Certificate)
    (excluded : Array (Array Observation)) : Option State := do
  guard (checkPrior p chosen.cursor (some arm) g cert)
  let (_,mem) ← withHistory p {names := cert.names} {} cert.history
  let (prior,actual) ← lastVisit opts mem.current
  guard (chosen.matches prior (.choose actual) && actual == arm && allowsHistory excluded mem)
  let (origin,_) ← forkSetup p chosen.cursor cert
  guard (origin.state == prior)
  let history := expand origin.moves
  let write : Observation := ⟨writer,some .advance,none,some (.bin .eq (.read slot) (.lit 0),true),0⟩
  guard (checkCertificate p [chosen,write,g]
    {cert with history, actions := cert.history.drop history.length ++ cert.actions})
  return prior

/-- A skipped menu supplies the opposite guard outcome when a sibling arm
leaves the route entirely. The chosen arm must actually turn on the flag, and
every other physical arm must be excluded from that writer by control flow. -/
def defUseWitness (p : Program) (opts : Array Observation) (chosen g : Observation)
    (writer : Cursor) (pool : Array Path) (excluded : Array (Array Observation)) : Option Nat := do
  let .choose arm ← chosen.action | none
  let .menu _ arms := (← p.fetch chosen.cursor).op | none
  let .set slot (.lit 1) := (← p.fetch writer).op | none
  guard (slot.bank == .f && arm < arms.size && arms.size > 1)
  let (e,taken) ← g.branch
  let positive ← sensitiveGuard e slot g 1
  let negative ← sensitiveGuard e slot {g with branch := some (e,!taken)} 0
  let skipped ← pool.findSome? fun path => do
    guard (negative.matches path.state .advance)
    let cert ← guardCert p path
    guard (checkPrior p chosen.cursor none negative cert && choiceProof p opts chosen negative cert true excluded)
    return cert.history.length+1
  guard (uniqueWrite p slot writer)
  let selected ← pool.findSome? fun path => do
    guard (positive.matches path.state .advance)
    let cert ← guardCert p path
    let prior ← chosenWrite p opts chosen positive writer slot arm cert excluded
    guard ((Array.range arms.size).all (fun j => j == arm || ArmExclusion.excludes p chosen.cursor writer prior j))
    return cert.history.length+1
  return max selected skipped

/-- Discover writers from the mapped predicate and menu scene. Each complete
pair is checked against both original action histories. -/
private def defUseEvidence (p : Program) (opts : Array Observation) (chosen g : Observation)
    (pool : Array Path) (excluded : Array (Array Observation)) : Option Nat := Id.run do
  let some (e,taken) := g.branch | return none
  let flip := {g with branch := some (e,!taken)}
  unless pool.any (fun path => flip.matches path.state .advance) &&
      pool.any (fun path => g.matches path.state .advance) do return none
  let some scene := p.findScene? chosen.cursor.scene | return none
  let slots := reads e
  for pc in [chosen.cursor.pc+1:ReadFlow.limit scene.stream] do
    let some ⟨_,.set slot (.lit 1)⟩ := scene.stream.fetch pc | continue
    unless slot.bank == .f && (slots &&& bit slot) != 0 do continue
    if let some steps := defUseWitness p opts chosen g ⟨scene.id,pc⟩ pool excluded then return some steps
  return none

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
      if !skipped then
        if let some steps := defUseEvidence p opts chosen g (atGuard g.cursor) excluded then return steps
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

structure EventWriter where
  site : Observation
  slot : Slot
  /-- Extra evidence when the referenced ending follows a separately displayed award. -/
  completed : Observation → Certificate → Bool := fun _ _ => true

/-- The clear flag can be written before the light and the title return. Require
the checked award and its direct ending edge on one run before the later guard. -/
private def completedAward (p : Program) (c : Catalog) (ch : Guide.Section)
    (b : PersistentBinding) (ending : String) (g : Observation) (cert : Certificate) : Bool := Id.run do
  let moves := (cert.history ++ cert.actions).toArray
  let idx := sectionIndex c ch
  let returns := (c.goals[ending]?.getD #[]).filter fun o =>
    o.cursor.scene == b.site.cursor.scene && (p.fetch o.cursor).any (·.op == .returnmenu)
  let mut start := none
  let mut complete := false
  let mut s : State := {names := cert.names}
  for i in [:moves.size] do
    let a := moves[i]!
    let some t := transition p s a | return false
    if complete && g.matches s a then return true
    if a matches .enter _ | .interrupt then start := none
    if b.site.matches s a && checkPersistent p c b ⟨cert.names,(moves.extract 0 i).toList,[a],t⟩ then
      start := some i
    if let some j := start then
      if returns.any (fun o => o.matches s a) then
        let interval := Certificate.mk cert.names (moves.extract 0 j).toList (moves.extract j (i+1)).toList t
        complete := complete || acceptsEdge p c ch b.card ending idx interval
        start := none
    s := t
  return false

/-- A historical event must identify a unique writer. For a separate ending
card, the declared first-clear award and its outgoing edge supply that link. -/
def eventWriters (p : Program) (c : Catalog) (ref : Guide.Ref) : Array EventWriter := Id.run do
  let some n := c.nodes[ref.nodeId]? | return #[]
  if n.choiceRef.isSome || n.unlessChoice.isSome then return #[]
  let sites := c.goals[ref.nodeId]?.getD #[]
  let mut writers := sites.filterMap fun writer => do
    let .set slot (.lit 1) := (← p.fetch writer.cursor).op | none
    guard ((slot.bank == .f || (slot.bank == .g && n.kind == "quit")) && uniqueWrite p slot writer.cursor)
    return {site := writer, slot := slot : EventWriter}
  unless n.kind == "quit" do return writers
  let some ch := c.chapters[ref.sectionId]? | return writers
  for award in ch.clearAwards.getD #[] do
    unless ch.edges.any (fun e => e.fromId == award.cardId && e.to == n.id) do continue
    let .ok (w,bs) := clearAwardBindings p c ch award | continue
    let slot := Slot.mk .g award.flag
    unless sites.any (fun o => o.cursor.scene == w.scene && (p.fetch o.cursor).any (·.op == .returnmenu)) &&
        uniqueWrite p slot w do continue
    for b in bs do
      writers := writers.push ⟨⟨w,some .advance,none,none,0⟩,slot,completedAward p c ch b n.id⟩
  return writers

/-- Local flags reset on entry. Their positive witness has to contain the
writer after the last title entry. Persistent events may span playthroughs. -/
def checkEventRun (p : Program) (slot : Slot) (goals : List Observation) (cert : Certificate) : Bool :=
  let moves := cert.history ++ cert.actions
  if slot.bank == .g then
    checkCertificate p goals {cert with history := [],actions := moves} .acrossRuns
  else
    let suffix := moves.reverse.takeWhile (fun a => !(a matches .enter _))
    checkCertificate p goals {cert with history := moves.take (moves.length-suffix.length),actions := suffix.reverse}

def EventWriter.check (w : EventWriter) (p : Program) (positive : Bool) (guardSite : Observation)
    (cert : Certificate) : Bool :=
  checkEventRun p w.slot (if positive then [w.site,guardSite] else [guardSite]) cert &&
    (!positive || w.completed guardSite cert)

/-- Constrain the actual mapped predicate as well as its sensitivity at this
flag value. A pair uses complementary outcomes at the same mapped site. -/
def eventGuard (e : Expr) (slot : Slot) (o : Observation) (value : Int) (taken : Bool) :
    Option Observation := do
  if let .lit n := ReadFlow.specialize slot value e then guard ((n != 0) == taken)
  let g ← sensitiveGuard e slot o value
  return {g with scope := requireGuard g.scope (e,taken)}

private def eventSide (p : Program) (writer : EventWriter) (value : Int)
    (g : Observation) (pool : Array Path) (searchMore : Bool) : Option Nat := Id.run do
  let k := writer.slot
  let goals := if value == 1 then [writer.site,g] else [g]
  let accept := fun (path : Path) => Id.run do
    let moves := expand path.moves
    if writer.check p (value == 1) g ⟨path.state.names,[],moves,path.state⟩ then return some moves.length
    return none
  for path in pool do
    if g.matches path.state .advance then
      if let some steps := (path.step p .advance).bind accept then return some steps
  if searchMore then
    let .ok seed := (if value == 0 || k.bank != .g then pure {} else gain p {} k.index) | return none
    let lead := if k.bank == .g && g.cursor.scene == 2511 then
      (if k.index == 13 then [(7500,786)] else []) ++ [(2421,1120),(2422,447),(2422,1835),(424,160),(2428,252),(2510,583)] else []
    let .ok via := lead.mapM (fun (sc,line) => do return Observation.mk (← atLine p sc line) none none none 0) | return none
    if let .ok (_,path) := search p (via ++ (if k.bank == .f then goals else [g])) seed then
      return accept path
  return none

def eventCondition (p : Program) (c : Catalog) (parent : Guide.Node) (writers : Array EventWriter)
    (pool : Cursor → Array Path) (searchMore := true) : R Nat := do
  let some sites := c.conditionTests[parent.id]? | throw "missing current script guard"
  for writer in writers do
    let k := writer.slot
    for (o,e) in sites do
      for searchNow in (if searchMore then [false,true] else [false]) do
        for positive in [true,false] do
          let some on := eventGuard e k o 1 positive | continue
          let some off := eventGuard e k o 0 (!positive) | continue
          let some a := eventSide p writer 1 on (pool o.cursor) searchNow | continue
          let some b := eventSide p writer 0 off (pool o.cursor) searchNow | continue
          return max a b
  throw "no verified event writer with opposite outcomes of the mapped predicate"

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
  let refs := conditionMenuRefs p c ref
  for child in children do
    if sameTest child then
      for opt in refs do
        let arm := {child with choiceRef := some opt}
        if let .ok count := precedingChoice p c arm false lookup lookup searchMore then return count
  throw "no verified dependency between the current test and its referenced event"

end Clannad.Verify
