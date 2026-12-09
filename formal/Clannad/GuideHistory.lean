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

/-- A checked conclusion and the corpus traces that own the paths it used.
`none` means a witness synthesized by the search rather than a saved trace. -/
structure Evidence where
  steps : Nat
  traces : List Nat := []
  deriving Inhabited

def Evidence.merge (a b : Evidence) : Evidence :=
  ⟨max a.steps b.steps,a.traces ++ b.traces⟩

private def owned (path : Path × Option Nat) : Path := path.1

private def ownerOf (path : Path × Option Nat) : List Nat := path.2.toList

private def withOwner (evidence : Option Evidence) (owner : List Nat) : Option Evidence :=
  evidence.map fun e => {e with traces := owner ++ e.traces}

/-- Remove the last chronological action from a newest-first path. -/
private def beforeLastMove : Moves → Moves
  | [] => []
  | (_,0)::rest => beforeLastMove rest
  | (_,1)::rest => rest
  | (a,n+2)::rest => (a,n+1)::rest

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
    (g : Observation) (origin : Path) (tape : InputTape) (excluded : Array (Array Observation))
    (originTrace : Option Nat := none) : Option Evidence := do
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
      return ⟨moveCount path.moves+1,originTrace.toList⟩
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
    (writer : Cursor) (pool : Array (Path × Option Nat)) (excluded : Array (Array Observation)) :
    Option Evidence := do
  let .choose arm ← chosen.action | none
  let .menu _ arms := (← p.fetch chosen.cursor).op | none
  let .set slot (.lit 1) := (← p.fetch writer).op | none
  guard (slot.bank == .f && arm < arms.size && arms.size > 1)
  let (e,taken) ← g.branch
  let positive ← sensitiveGuard e slot g 1
  let negative ← sensitiveGuard e slot {g with branch := some (e,!taken)} 0
  let skipped ← pool.findSome? (fun entry : Path × Option Nat => do
    let path := entry.1
    guard (negative.matches path.state .advance)
    let mem ← guardHistory p negative path
    guard (latestArm chosen.cursor mem == none && allowsHistory excluded mem && (lastVisit opts mem.current).isNone)
    return (⟨moveCount path.moves+1,entry.2.toList⟩ : Evidence))
  guard (uniqueWrite p slot writer)
  let selected ← pool.findSome? (fun entry : Path × Option Nat => do
    let path := entry.1
    guard (positive.matches path.state .advance)
    let prior ← chosenWrite p opts chosen positive writer slot arm path excluded
    guard ((Array.range arms.size).all (fun j => j == arm || ArmExclusion.excludes p chosen.cursor writer prior j))
    return (⟨moveCount path.moves+1,entry.2.toList⟩ : Evidence))
  return skipped.merge selected

/-- Discover writers from the mapped predicate and menu scene. Each complete
pair is checked against both original action histories. -/
private def defUseEvidence (p : Program) (opts : Array Observation) (chosen g : Observation)
    (pool : Array (Path × Option Nat)) (excluded : Array (Array Observation)) : Option Evidence := Id.run do
  let some (e,taken) := g.branch | return none
  let flip := {g with branch := some (e,!taken)}
  unless pool.any (fun entry => flip.matches entry.1.state .advance) &&
      pool.any (fun entry => g.matches entry.1.state .advance) do return none
  let some scene := p.findScene? chosen.cursor.scene | return none
  let slots := reads e
  for pc in [chosen.cursor.pc+1:ReadFlow.limit scene.stream] do
    let some ⟨_,.set slot (.lit 1)⟩ := scene.stream.fetch pc | continue
    unless slot.bank == .f && (slots &&& bit slot) != 0 do continue
    if let some evidence := defUseWitness p opts chosen g ⟨scene.id,pc⟩ pool excluded then
      return some evidence
  return none

def precedingChoice (p : Program) (c : Catalog) (n : Guide.Node) (skipped : Bool)
    (atGuard : Cursor → Array (Path × Option Nat)) (atMenu : Cursor → Array (Path × Option Nat))
    (searchMore := true) : R Evidence := do
  let (opts,guards) ← historyAnchors p c n
  let excluded := excludedOptions c n
  if usesSchoolSave c n then
    for chosen in opts do
      for g in guards do
        for entry in atGuard g.cursor do
          let path := entry.1
          unless (if skipped then g else {g with branch := none}).matches path.state .advance do continue
          let some next := path.step p .advance | continue
          let cert := Certificate.mk path.state.names (expand path.moves) [.advance] next.state
          if skipped then
            if savedVisit p opts chosen g cert true then
              return ⟨cert.history.length+1,entry.2.toList⟩
          else
            if (savedCounterpart p opts chosen g cert).isSome then
              return ⟨cert.history.length+1,entry.2.toList⟩
            let some (.choose want) := chosen.action | continue
            let some (cond,taken) := g.branch | continue
            let some (.menu _ menu) := (p.fetch chosen.cursor).map Instr.op | continue
            for j in [:menu.size] do
              if j == want then continue
              let other := {chosen with action := some (.choose j)}
              let opposite := {g with branch := some (cond,!taken)}
              if let some target := savedCounterpart p opts other opposite cert (some want) then
                return ⟨target.history.length+1,entry.2.toList⟩
    throw "no verified choice evidence from the school run restored by After Story"
  for chosen in opts do
    let menu := chosen.cursor
    let some (.choose i) := chosen.action | continue
    for g in guards do
      for entry in atGuard g.cursor do
        let path := entry.1
        unless g.matches path.state .advance do continue
        let some next := path.step p .advance | continue
        if checkChoiceHistory p opts chosen g path.state.names .advance next.state skipped excluded
            (replayChoiceMoves p path.state.names path.moves skipped) then
          return ⟨moveCount path.moves+1,entry.2.toList⟩
      -- A reachable opposite arm can supply a continuation missing on the
      -- tested path. Both interventions must still pass the same fork checker.
      if !skipped then
        let some (expr,taken) := g.branch | continue
        let opposite := {g with branch := some (expr,!taken)}
        let some (.menu _ options) := (p.fetch menu).map Instr.op | continue
        for entry in atGuard g.cursor do
          let path := entry.1
          unless opposite.matches path.state .advance do continue
          let some (_,fork) := PackedReplay.scanMoves p (ForkHistory.record menu) ForkHistory.advance
            {names := path.state.names} {} path.moves | continue
          let some (origin,_) := fork.origin | continue
          for j in [:options.size] do
            if i == j then continue
            if let some evidence := forkWitness p opts chosen i j g origin fork.tape excluded entry.2 then
              return evidence
      if !skipped then
        if let some evidence := defUseEvidence p opts chosen g (atGuard g.cursor) excluded then
          return evidence
      if !searchMore then continue
      let attempts := if skipped then #[(({} : Path),none)] else (atMenu menu).push (({} : Path),none)
      for seed in attempts do
        let lead ← if seed.1.moves.isEmpty then priorWaypoints p menu g.cursor skipped else pure []
        let goals := lead ++ (if skipped then [g] else [chosen,g])
        if let .ok (_,path) := search p goals seed.1 (if lead.isEmpty then 5000 else 500000) then
          let history := beforeLastMove path.moves
          if checkChoiceHistory p opts chosen g path.state.names .advance path.state skipped excluded
              (replayChoiceMoves p path.state.names history skipped) then
            return ⟨moveCount path.moves,seed.2.toList⟩
      if !skipped then
        let some (expr,taken) := g.branch | continue
        let some (.menu _ options) := (p.fetch menu).map Instr.op | continue
        let alt := {g with branch := some (expr,!taken)}
        for j in [:options.size] do
          if i == j then continue
          for seed in attempts do
            let lead ← if seed.1.moves.isEmpty then priorWaypoints p menu g.cursor false else pure []
            let goals := lead ++ [{chosen with action := some (.choose j)},alt]
            if let .ok (_,path) := search p goals seed.1 (if lead.isEmpty then 5000 else 500000) then
              let some (_,fork) := PackedReplay.scanMoves p (ForkHistory.record menu) ForkHistory.advance
                {names := path.state.names} {} (beforeLastMove path.moves) | continue
              if let some (origin,_) := fork.origin then
                if let some evidence := forkWitness p opts chosen i j g origin fork.tape excluded seed.2 then
                  return evidence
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

private def eventSideEvidence (p : Program) (writer : EventWriter) (value : Int)
    (g : Observation) (pool : Array (Path × Option Nat)) (searchMore : Bool) : Option Evidence := Id.run do
  let k := writer.slot
  let goals := if value == 1 then [writer.site,g] else [g]
  let accept := fun (path : Path) (owner : Option Nat) => Id.run do
    let moves := expand path.moves
    if writer.check p (value == 1) g ⟨path.state.names,[],moves,path.state⟩ then
      return some ⟨moves.length,owner.toList⟩
    return none
  for entry in pool do
    let path := entry.1
    if g.matches path.state .advance then
      if let some evidence := (path.step p .advance).bind fun next => accept next entry.2 then
        return some evidence
  if searchMore then
    let .ok seed := (if value == 0 || k.bank != .g then pure {} else gain p {} k.index) | return none
    let lead := if k.bank == .g && g.cursor.scene == 2511 then
      (if k.index == 13 then [(7500,786)] else []) ++ [(2421,1120),(2422,447),(2422,1835),(424,160),(2428,252),(2510,583)] else []
    let .ok via := lead.mapM (fun (sc,line) => do return Observation.mk (← atLine p sc line) none none none 0) | return none
    if let .ok (_,path) := search p (via ++ (if k.bank == .f then goals else [g])) seed then
      return accept path none
  return none

def eventCondition (p : Program) (c : Catalog) (parent : Guide.Node) (writers : Array EventWriter)
    (pool : Cursor → Array (Path × Option Nat)) (searchMore := true) : R Evidence := do
  let some sites := c.conditionTests[parent.id]? | throw "missing current script guard"
  for writer in writers do
    let k := writer.slot
    for (o,e) in sites do
      for searchNow in (if searchMore then [false,true] else [false]) do
        for positive in [true,false] do
          let some on := eventGuard e k o 1 positive | continue
          let some off := eventGuard e k o 0 (!positive) | continue
          let some a := eventSideEvidence p writer 1 on (pool o.cursor) searchNow | continue
          let some b := eventSideEvidence p writer 0 off (pool o.cursor) searchNow | continue
          return a.merge b
  throw "no verified event writer with opposite outcomes of the mapped predicate"

def conditionEvidence (p : Program) (c : Catalog) (ch : Guide.Section) (n : Guide.Node)
    (ref : Guide.Ref) (choices : Std.HashMap String (R Evidence))
    (lookup : Cursor → Array (Path × Option Nat)) (searchMore := true) : R Evidence := do
  checkRefSection c ref
  let children := (ch.edges.filter (·.fromId == n.id)).filterMap (fun e => c.nodes[e.to]?)
  let parents := c.goals[n.id]?.getD #[]
  let sameTest := fun (child : Guide.Node) => (c.goals[child.id]?.getD #[]).any fun g =>
    g.branch.isSome && parents.any (fun o => o.cursor == g.cursor && o.scope == g.scope && o.stage == g.stage)
  if parents.isEmpty then throw "missing current condition anchor"
  let mut best : Evidence := ⟨0,[]⟩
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
    return ← eventCondition p c n writers lookup searchMore
  let refs := conditionMenuRefs p c ref
  for child in children do
    if sameTest child then
      for opt in refs do
        let arm := {child with choiceRef := some opt}
        if let .ok evidence := precedingChoice p c arm false lookup lookup searchMore then
          return evidence
  throw "no verified dependency between the current test and its referenced event"

end Clannad.Verify
