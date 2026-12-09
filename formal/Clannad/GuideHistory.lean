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

private def recordForkChoice (p : Program) (menu : Cursor) (s : State)
    (history : Choices × ForkHistory) (a : Action) :=
  (recordChoice p history.1 s a,ForkHistory.record menu s history.2 a)

private def advanceForkChoice (history : Choices × ForkHistory) (n : Nat) :=
  (history.1,history.2.advance n)

private def checkChoiceHistory (p : Program) (choices : Array Observation) (chosen current : Observation)
    (names : NameMode) (a : Action) (target : State) (skipped : Bool) (excluded : Array (Array Observation))
    (readHistory : Cursor → Option (State × Choices × ForkHistory)) : Bool := Id.run do
  let some (.choose index) := chosen.action | return false
  let menu := chosen.cursor
  unless current.branch.isSome && validProfile p names && Epoch.sameRun.permits [a] do return false
  let some (s,mem,fork) := readHistory menu | return false
  unless current.matches s a && transition p s a == some target && allowsHistory excluded mem do return false
  if skipped then return !choices.isEmpty && (lastVisit choices mem.current).isNone
  let some (prior,i) := lastVisit choices mem.current | return false
  let some (origin,arm) := fork.origin | return false
  unless chosen.matches prior (.choose i) && arm == index && origin.state == prior do return false
  let some (.menu _ opts) := (p.fetch menu).map Instr.op | return false
  return (Array.range opts.size).any fun other =>
    checkFork p menu index other current origin.state fork.tape 100000

def choiceProof (p : Program) (choices : Array Observation) (chosen current : Observation)
    (cert : Certificate) (skipped : Bool) (excluded : Array (Array Observation) := #[]) : Bool :=
  match cert.actions with
  | [a] => checkChoiceHistory p choices chosen current cert.names a cert.target skipped excluded fun menu =>
    if skipped then
      (withHistory p {names := cert.names} {} cert.history).map fun (s,m) => (s,m,{})
    else
      PackedReplay.scan p (recordForkChoice p menu) advanceForkChoice {names := cert.names} ({},{}) cert.history
  | _ => false

private def replayChoiceMoves (p : Program) (names : NameMode) (moves : Moves) (skipped : Bool)
    (menu : Cursor) : Option (State × Choices × ForkHistory) :=
  if skipped then (withHistoryMoves p {names} {} moves).map fun (s,m) => (s,m,{})
  else PackedReplay.scanMoves p (recordForkChoice p menu) advanceForkChoice {names} ({},{}) moves

private def moveCount (moves : Moves) := moves.foldl (fun n run => n+run.2) 0

/-- A checked conclusion and the number of steps its witness replayed. -/
structure Evidence where
  steps : Nat
  deriving Inhabited

def Evidence.merge (a b : Evidence) : Evidence :=
  ⟨max a.steps b.steps⟩

/-- Check the last advance against the independently replayed prefix. The
candidate's final transition supplies the target of the one-action certificate. -/
private def guardHistory (p : Program) (g : Observation) (path : Path) : Option Choices := do
  guard (validProfile p path.state.names)
  let target ← transition p path.state .advance
  let (s,mem) ← withHistoryMoves p {names := path.state.names} {} path.moves
  guard (g.matches s .advance && transition p s .advance == some target)
  return mem

private def latestArm (menu : Cursor) (mem : Choices) :=
  (mem.current.find? fun (s,_) => s.cursor == some menu).map Prod.snd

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
    (g : Observation) (origin : Path) (tape : InputTape) (excluded : Array (Array Observation)) :
    Option Evidence := do
  let menu := o.cursor
  guard (o.matches origin.state (.choose i))
  guard (checkFork p menu i other g origin.state tape 100000)
  let mut path ← origin.step p (.choose i)
  let mut counts : VisitCounts := {}
  for _ in [:100000] do
    let pos ← path.state.cursor
    if pos == g.cursor then
      let mem ← guardHistory p g path
      guard (latestArm menu mem == some i && allowsHistory excluded mem &&
        lastVisit choices mem.current == some (origin.state,i))
      return ⟨moveCount path.moves+1⟩
    let (a,next) ← inputAt p tape counts pos
    path ← path.step p a
    counts := next
  none

def uniqueWrite (p : Program) (k : Slot) (site : Cursor) :=
  p.mode != k && (p.sceneTable.sourceIndex.writers[k]?.bind (·.uniqueSetOne)) == some site

def sensitiveGuard (e : Expr) (slot : Slot) (o : Observation) (value : Int) : Option Observation := do
  let lo := ReadFlow.specialize slot 0 e
  let hi := ReadFlow.specialize slot 1 e
  guard (lo != hi)
  let sensitive := Expr.bin .ne (.bin .ne lo (.lit 0)) (.bin .ne hi (.lit 0))
  let active := requireGuard o.scope (sensitive,true)
  return {o with scope := requireGuard active (.bin .eq (.read slot) (.lit value),true)}

private def chosenWrite (p : Program) (opts : Array Observation) (chosen g : Observation)
    (writer : Cursor) (slot : Slot) (arm : Nat) (path : Path)
    (excluded : Array (Array Observation)) : Option State := do
  guard (validProfile p path.state.names)
  let target ← transition p path.state .advance
  let (s,mem,fork) ← replayChoiceMoves p path.state.names path.moves false chosen.cursor
  guard (g.matches s .advance && transition p s .advance == some target)
  let (prior,actual) ← lastVisit opts mem.current
  guard (chosen.matches prior (.choose actual) && actual == arm && allowsHistory excluded mem)
  let (origin,lastArm) ← fork.origin
  guard (lastArm == arm && origin.state == prior)
  let history := expand origin.moves
  let write : Observation := ⟨writer,some .advance,none,some (.bin .eq (.read slot) (.lit 0),true),0⟩
  guard (checkCertificate p [chosen,write,g] ⟨path.state.names,history,
    (expand path.moves).drop history.length ++ [.advance],target⟩)
  return prior

/-- A skipped menu supplies the opposite guard outcome when a sibling arm
leaves the route entirely. The chosen arm must actually turn on the flag, and
every other physical arm must be excluded from that writer by control flow. -/
def defUseWitness (p : Program) (opts : Array Observation) (chosen g : Observation)
    (writer : Cursor) (pool : Array Path) (excluded : Array (Array Observation)) :
    Option Evidence := do
  let .choose arm ← chosen.action | none
  let .menu _ arms := (← p.fetch chosen.cursor).op | none
  let .set slot (.lit 1) := (← p.fetch writer).op | none
  guard (slot.bank == .f && arm < arms.size && arms.size > 1)
  let (e,taken) ← g.branch
  let positive ← sensitiveGuard e slot g 1
  let negative ← sensitiveGuard e slot {g with branch := some (e,!taken)} 0
  let skipped ← pool.findSome? (fun path => do
    guard (negative.matches path.state .advance)
    let mem ← guardHistory p negative path
    guard (latestArm chosen.cursor mem == none && allowsHistory excluded mem && (lastVisit opts mem.current).isNone)
    return (⟨moveCount path.moves+1⟩ : Evidence))
  guard (uniqueWrite p slot writer)
  let selected ← pool.findSome? (fun path => do
    guard (positive.matches path.state .advance)
    let prior ← chosenWrite p opts chosen positive writer slot arm path excluded
    guard ((Array.range arms.size).all (fun j => j == arm || ArmExclusion.excludes p chosen.cursor writer prior j))
    return (⟨moveCount path.moves+1⟩ : Evidence))
  return skipped.merge selected

/-- Discover writers from the mapped predicate and menu scene. Each complete
pair is checked against both original action histories. -/
private def defUseEvidence (p : Program) (opts : Array Observation) (chosen g : Observation)
    (pool : Array Path) (excluded : Array (Array Observation)) : Option Evidence := Id.run do
  let some (e,taken) := g.branch | return none
  let flip := {g with branch := some (e,!taken)}
  unless pool.any (fun path => flip.matches path.state .advance) &&
      pool.any (fun path => g.matches path.state .advance) do return none
  let some scene := p.findScene? chosen.cursor.scene | return none
  let slots := reads e
  for pc in [chosen.cursor.pc+1:ReadFlow.limit scene.stream] do
    let some ⟨_,.set slot (.lit 1)⟩ := scene.stream.fetch pc | continue
    unless slot.bank == .f && (slots &&& bit slot) != 0 do continue
    if let some evidence := defUseWitness p opts chosen g ⟨scene.id,pc⟩ pool excluded then
      return some evidence
  return none

def precedingChoice (p : Program) (c : Catalog) (n : Guide.Node) (skipped : Bool)
    (atGuard : Cursor → Array Path) : R Evidence := do
  let (opts,guards) ← historyAnchors p c n
  let excluded := excludedOptions c n
  let guardCandidates := guards.foldl (fun n g => n + (atGuard g.cursor).size) 0
  let failure := fun (message : String) =>
    if guardCandidates == 0 then s!"{message} (no guard checkpoints seen)"
    else s!"{message} ({guardCandidates} guard checkpoints seen; none accepted by the choice checker)"
  if usesSchoolSave c n then
    for chosen in opts do
      for g in guards do
        for path in atGuard g.cursor do
          unless (if skipped then g else {g with branch := none}).matches path.state .advance do continue
          let some next := path.step p .advance | continue
          let cert := Certificate.mk path.state.names (expand path.moves) [.advance] next.state
          if skipped then
            if savedVisit p opts chosen g cert true then
              return ⟨cert.history.length+1⟩
          else
            if (savedCounterpart p opts chosen g cert).isSome then
              return ⟨cert.history.length+1⟩
            let some (.choose want) := chosen.action | continue
            let some (cond,taken) := g.branch | continue
            let some (.menu _ menu) := (p.fetch chosen.cursor).map Instr.op | continue
            for j in [:menu.size] do
              if j == want then continue
              let other := {chosen with action := some (.choose j)}
              let opposite := {g with branch := some (cond,!taken)}
              if let some target := savedCounterpart p opts other opposite cert (some want) then
                return ⟨target.history.length+1⟩
    throw (failure "no verified choice evidence from the school run restored by After Story")
  for chosen in opts do
    let menu := chosen.cursor
    let some (.choose i) := chosen.action | continue
    for g in guards do
      for path in atGuard g.cursor do
        unless g.matches path.state .advance do continue
        let some next := path.step p .advance | continue
        if checkChoiceHistory p opts chosen g path.state.names .advance next.state skipped excluded
            (replayChoiceMoves p path.state.names path.moves skipped) then
          return ⟨moveCount path.moves+1⟩
      -- A reachable opposite arm can supply a continuation missing on the
      -- tested path. Both interventions must still pass the same fork checker.
      if !skipped then
        let some (expr,taken) := g.branch | continue
        let opposite := {g with branch := some (expr,!taken)}
        let some (.menu _ options) := (p.fetch menu).map Instr.op | continue
        for path in atGuard g.cursor do
          unless opposite.matches path.state .advance do continue
          let some (_,fork) := PackedReplay.scanMoves p (ForkHistory.record menu) ForkHistory.advance
            {names := path.state.names} {} path.moves | continue
          let some (origin,_) := fork.origin | continue
          for j in [:options.size] do
            if i == j then continue
            if let some evidence := forkWitness p opts chosen i j g origin fork.tape excluded then
              return evidence
      if !skipped then
        if let some evidence := defUseEvidence p opts chosen g (atGuard g.cursor) excluded then
          return evidence
  throw (failure (if skipped then "no current-run witness skipping the referenced menu" else
    "no current-run choice witness with a different guard outcome under the same subsequent inputs"))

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
  unless validProfile p cert.names do return false
  let moves := (cert.history ++ cert.actions).toArray
  let idx := sectionIndex c ch
  let returns := (c.goals[ending]?.getD #[]).filter fun o =>
    o.cursor.scene == b.site.cursor.scene && (p.fetch o.cursor).any (·.op == .returnmenu)
  -- Keep the states and choices from the bounded suffix only. The forward scan
  -- already built them, so the edge check never replays the title prefix.
  let keep := max 1 b.span
  let mut s : State := {names := cert.names}
  let mut mem : Choices := {}
  let mut window : Array (State × Choices) := Array.mkArray keep (s,mem)
  let mut advances := 0
  let mut start : Option (Nat × State × Choices) := none
  let mut complete := false
  for i in [:moves.size] do
    let a := moves[i]!
    window := window.set! (i % keep) (s,mem)
    let some t := transition p s a | return false
    if complete && g.matches s a then return true
    if a matches .enter _ | .interrupt then start := none
    if b.site.matches s a && a == .advance then
      let count := min advances (b.span - 1)
      let (guardState,guardMem) := window[((i - count) % keep)]!
      -- The guard window begins count steps earlier, but the edge itself starts
      -- on the write/light step that actually matched the card.
      if checkPersistentSpan p c b guardState guardMem count t then
        start := some (i,s,mem)
    if let some (j,startState,startMem) := start then
      if returns.any (fun o => o.matches s a) then
        let actions := (moves.extract j (i+1)).toList
        complete := complete || edgeTarget p c ch b.card ending idx cert.names startState startMem actions == some t
        start := none
    mem := recordChoice p mem s a
    s := t
    advances := if a == .advance then advances + 1 else 0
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

private def eventSideEvidence (p : Program) (writer : EventWriter) (value : Int)
    (g : Observation) (pool : Array Path) : Option Evidence := Id.run do
  let accept := fun (path : Path) => Id.run do
    let moves := expand path.moves
    if writer.check p (value == 1) g ⟨path.state.names,[],moves,path.state⟩ then
      return some ⟨moves.length⟩
    return none
  for path in pool do
    if g.matches path.state .advance then
      if let some evidence := (path.step p .advance).bind fun next => accept next then
        return some evidence
  return none

def eventCondition (p : Program) (c : Catalog) (parent : Guide.Node) (writers : Array EventWriter)
    (pool : Cursor → Array Path) : R Evidence := do
  let some sites := c.conditionTests[parent.id]? | throw "missing current script guard"
  for writer in writers do
    let k := writer.slot
    for (o,e) in sites do
      for positive in [true,false] do
        let some on := eventGuard e k o 1 positive | continue
        let some off := eventGuard e k o 0 (!positive) | continue
        let some a := eventSideEvidence p writer 1 on (pool o.cursor) | continue
        let some b := eventSideEvidence p writer 0 off (pool o.cursor) | continue
        return a.merge b
  throw "no verified event writer with opposite outcomes of the mapped predicate"

def conditionEvidence (p : Program) (c : Catalog) (ch : Guide.Section) (n : Guide.Node)
    (ref : Guide.Ref) (choices : Std.HashMap String (R Evidence))
    (lookup : Cursor → Array Path) : R Evidence := do
  checkRefSection c ref
  let children := (ch.edges.filter (·.fromId == n.id)).filterMap (fun e => c.nodes[e.to]?)
  let parents := c.goals[n.id]?.getD #[]
  let sameTest := fun (child : Guide.Node) => (c.goals[child.id]?.getD #[]).any fun g =>
    g.branch.isSome && parents.any (fun o => o.cursor == g.cursor && o.scope == g.scope && o.stage == g.stage)
  if parents.isEmpty then throw "missing current condition anchor"
  let mut best : Evidence := ⟨0⟩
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
    best := best.merge (← evidence)
  if explicit then return best
  let writers := eventWriters p c ref
  if !writers.isEmpty || c.nodes[ref.nodeId]?.any (·.kind == "quit") then
    return ← eventCondition p c n writers lookup
  let refs := conditionMenuRefs p c ref
  for child in children do
    if sameTest child then
      for opt in refs do
        let arm := {child with choiceRef := some opt}
        if let .ok evidence := precedingChoice p c arm false lookup then
          return evidence
  throw "no verified dependency between the current test and its referenced event"

end Clannad.Verify
