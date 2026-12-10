import Clannad.TrackedHistory
import Clannad.Persistent
import Clannad.SavedChoice
import Clannad.ArmExclusion

namespace Clannad.Verify
open Solver

def checkRefSection (c : Catalog) (ref : Guide.Ref) : R Unit := do
  unless c.sectionsByNode[ref.nodeId]? == some ref.sectionId do
    throw s!"{ref.sectionId}/{ref.nodeId}: unknown reference in this section"

/-- The validated-certificate boundary shared by custom history checkers: a
valid name profile, a complete legal replay from the fresh title, an endpoint
that equals the declared target, and the choice memory at that endpoint. The
state after the certificate's history alone is exposed as the cut. -/
structure CheckedRun where
  start : State
  finish : State
  memory : Choices

def checkRun (p : Program) (cert : Certificate) : Option CheckedRun :=
  if validProfile p cert.names then
    match withHistory p {names := cert.names} {} cert.history with
    | none => none
    | some (start,historyMemory) =>
      match withHistory p start historyMemory cert.actions with
      | none => none
      | some (finish,memory) =>
        if finish == cert.target then some ⟨start,finish,memory⟩ else none
  else none

theorem recorded_reachable {p : Program} {s m t last} (h : Recorded p s m t last) :
    Reachable p s t := by
  induction h with
  | nil => exact .refl _
  | cons step _ ih => exact .cons (.act _ step) ih

theorem checkRun_sound {p : Program} {cert : Certificate} {run : CheckedRun}
    (h : checkRun p cert = some run) :
    validProfile p cert.names = true ∧
      Reachable p {names := cert.names} run.start ∧
      Reachable p run.start run.finish ∧ run.finish = cert.target := by
  unfold checkRun at h
  cases profile : validProfile p cert.names with
  | false => simp [profile] at h
  | true =>
    simp only [profile,if_true] at h
    cases hist : withHistory p {names := cert.names} {} cert.history with
    | none => simp [hist] at h
    | some pair =>
      obtain ⟨start,historyMemory⟩ := pair
      simp only [hist] at h
      cases act : withHistory p start historyMemory cert.actions with
      | none => simp [act] at h
      | some pair =>
        obtain ⟨finish,memory⟩ := pair
        simp only [act] at h
        cases endpoint : finish == cert.target with
        | false => simp [endpoint] at h
        | true =>
          simp only [endpoint,if_true,Option.some.injEq] at h
          cases h
          exact ⟨by simp [profile],recorded_reachable (withHistory_sound hist),
            recorded_reachable (withHistory_sound act),beq_iff_eq.mp endpoint⟩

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

private def readChoiceHistory (p : Program) (names : NameMode) (moves : List Action)
    (opts : Array Observation) (excluded : Array (Array Observation)) (skipped : Bool)
    (g : Observation) (a : Action) (target : State) (menu : Cursor) : Option (GuardHistory × ForkHistory) := do
  let (s,[before]) ← GuardHistory.run p g {names} [GuardHistory.project opts excluded {} none] moves | none
  -- This certificate designates its last action as the guard. An older guard
  -- retained in the prefix cannot satisfy that separate endpoint obligation.
  guard (g.matches s a)
  let (t,[h]) ← GuardHistory.run p g s [before] [a] | none
  guard (t == target)
  if skipped then return (h,{})
  let (_,fork) ← PackedReplay.scan p (ForkHistory.record menu) ForkHistory.advance {names} {} moves
  return (h,fork)

private def checkChoiceHistory (p : Program) (choices : Array Observation) (chosen current : Observation)
    (names : NameMode) (moves : List Action) (a : Action) (target : State) (skipped : Bool)
    (excluded : Array (Array Observation))
    (onlyOther : Array (Cursor × Nat) := #[]) : Bool := Id.run do
  let some (.choose index) := chosen.action | return false
  let menu := chosen.cursor
  -- The named arm is bound to one physical menu, not merely to an option index.
  let named := onlyOther.find? fun (namedMenu,_) => namedMenu == menu
  if !onlyOther.isEmpty && named.isNone then return false
  unless current.branch.isSome && validProfile p names && Epoch.sameRun.permits [a] do return false
  let some (h,fork) := readChoiceHistory p names moves choices excluded skipped current a target menu
    | return false
  let some visit := checkChoiceGuardHistory h chosen skipped | return false
  if skipped then return visit.latest.isNone
  let some (prior,_) := visit.latest | return false
  let some (origin,arm) := fork.origin | return false
  unless arm == index && origin.state == prior do return false
  let some (.menu _ opts) := (p.fetch menu).map Instr.op | return false
  let alternatives := match named with
    | some (_,other) => [other]
    | none => (Array.range opts.size).toList
  return alternatives.any fun other =>
    other != index && checkFork p menu index other current origin.state fork.tape 100000

def choiceProof (p : Program) (choices : Array Observation) (chosen current : Observation)
    (cert : Certificate) (skipped : Bool) (excluded : Array (Array Observation) := #[])
    (onlyOther : Array (Cursor × Nat) := #[]) : Bool :=
  match cert.actions with
  | [a] => checkChoiceHistory p choices chosen current cert.names cert.history a cert.target
      skipped excluded onlyOther
  | _ => false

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
    (g : Observation) (origin : Path) (tape : InputTape) (excluded : Array (Array Observation))
    (endpoint : Option State) : Option Evidence := do
  let menu := o.cursor
  guard (o.matches origin.state (.choose i))
  guard (checkFork p menu i other g origin.state tape 100000)
  let mut path ← origin.step p (.choose i)
  let mut counts : VisitCounts := {}
  for _ in [:100000] do
    let pos ← path.state.cursor
    if pos == g.cursor then
      if let some recorded := endpoint then guard (path.state == recorded)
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

/-- Literal-one source writes of a register, in program order. The school copy
load is not a source write: it copies the archived value back into `.f`. -/
private def literalOneSites (p : Program) (slot : Slot) : Array Cursor :=
  ((p.sceneTable.sourceIndex.writers[slot]?).map (·.sites)).getD #[] |>.filter fun pos =>
    (p.fetch pos).any fun ins => ins.op == .set slot (.lit 1)

/-- A unique literal-one source write. The restore site is excluded because it
does not write a literal. -/
def uniqueSourceWrite (p : Program) (slot : Slot) : Option Cursor :=
  let sites := literalOneSites p slot
  if sites.size == 1 then sites[0]? else none

/-- The exact declared school save and After Story restore for one `.f` slot.
Both directions and both slots come from `schoolTransferPair`, not from a shape
test, so a moved line cannot silently become a new edge. -/
def schoolTransferOf (p : Program) (slot : Slot) : Option (Cursor × Cursor) := Id.run do
  let mut saves := #[]
  let mut loads := #[]
  for sc in p.sceneList do
    if sc.id == 6514 || sc.id == 6800 then
      for pc in [:sc.code.size] do
        let pos : Cursor := ⟨sc.id,pc⟩
        if let some (school,archive) := schoolTransferPair p pos (sc.id == 6514) then
          if school == slot then
            if sc.id == 6514 then saves := saves.push (pos,archive)
            else loads := loads.push (pos,archive)
  if saves.size == 1 && loads.size == 1 && saves[0]!.2 == loads[0]!.2 then
    return some (saves[0]!.1,loads[0]!.1)
  return none

/-- A school source write, its save and its restore. Every writer of the event
register must be the source or its restore, and the archive register may only
have the declared save. An unexpected extra write is not a chain. -/
def schoolChainOf (p : Program) (slot : Slot) : Option (Cursor × Cursor × Cursor) := do
  let source ← uniqueSourceWrite p slot
  let (save,load) ← schoolTransferOf p slot
  let sites := ((p.sceneTable.sourceIndex.writers[slot]?).map (·.sites)).getD #[]
  guard (sites.size == 2 && sites.contains source && sites.contains load)
  let some ins := p.fetch save | none
  let .set archive (.read _) := ins.op | none
  let archiveSites := ((p.sceneTable.sourceIndex.writers[archive]?).map (·.sites)).getD #[]
  guard (archiveSites.size == 1 && archiveSites[0]? == some save)
  return (source,save,load)

/-- A bounded deterministic run has either reached the writer, legally stopped
at a title, or remains unknown (stuck/illegal step or exhausted fuel). Only the
first two are proofs; an unknown result must not count as an exclusion. -/
private inductive RunEnd where
  | hit | halt | unknown
  deriving DecidableEq

private def runKnown (p : Program) (tape : InputTape) (site : Cursor) :
    Nat → VisitCounts → State → RunEnd
  | 0,_,_ => .unknown
  | n+1,counts,s =>
    match s.cursor with
    | none => .halt
    | some pos =>
      if pos == site then .hit else
        match inputAt p tape counts pos with
        | none => .unknown
        | some (a,next) =>
          match transition p s a with
          | none => .unknown
          | some t => runKnown p tape site n next t

/-- The selected menu arm is the only arm that reaches this write. The tape is
taken from the actual run so every later input is held fixed. Other arms are
accepted only by the existing symbolic exclusion or by a run that legally stops
at the title; unknown outcomes are rejected. -/
private def optionExclusive (p : Program) (menu : Cursor) (index : Nat)
    (writer : Cursor) (cert : Certificate) : Bool := Id.run do
  let moves := (cert.history ++ cert.actions).toArray
  let mut s : State := {names := cert.names}
  let mut startIdx : Option Nat := none
  for idx in [:moves.size] do
    let a := moves[idx]!
    if s.cursor == some menu && a == .choose index then startIdx := some idx
    let some t := transition p s a | return false
    s := t
  let some idx := startIdx | return false
  let some before ← replay p {names := cert.names} (moves.extract 0 idx).toList | return false
  let suffix := (moves.extract idx moves.size).toList
  let mut tape : InputTape := {}
  let mut ts := before
  for a in suffix do
    if let some pos := ts.cursor then
      match (p.fetch pos).map Instr.op with
      | some (.menu _ _) | some (.dialog _) =>
        tape := tape.insert pos ((tape[pos]?.getD #[]).push a)
      | _ => pure ()
    let some t := transition p ts a | return false
    ts := t
  -- The selected arm must positively reach the write. Every other arm must be
  -- excluded symbolically or end at a title; fuel exhaustion and a stuck step
  -- are unknown and reject the claim.
  let chosen := (transition p before (.choose index)).map (runKnown p tape writer 100000 {}) |>.getD .unknown
  unless chosen == .hit do return false
  let some (.menu _ opts) := (p.fetch menu).map Instr.op | return false
  return (Array.range opts.size).all fun j =>
    j == index || ArmExclusion.excludes p menu writer before j ||
      ((transition p before (.choose j)).map (runKnown p tape writer 100000 {})).getD .unknown == .halt

/-- A referenced ending is complete only when the run reaches one of its
`returnmenu` sites in the same interval. A write alone cannot establish the
history used by a later guard. -/
private def completedEnding (p : Program) (c : Catalog) (ref : Guide.Ref)
    (start : Observation) (cert : Certificate) : Bool := Id.run do
  let some sites := c.goals[ref.nodeId]? | return false
  let returns := sites.filter fun o =>
    o.cursor.scene == start.cursor.scene && start.cursor.pc < o.cursor.pc &&
      (p.fetch o.cursor).any (·.op == .returnmenu)
  -- A required completion must name a real later quit site and actually reach it.
  if returns.isEmpty then return false
  let moves := (cert.history ++ cert.actions).toArray
  let mut s : State := {names := cert.names}
  let mut seen := false
  for a in moves do
    if seen && (a matches .enter _ | .interrupt) then return false
    if seen && returns.any (fun o => o.matches s a) then return true
    if start.matches s a then seen := true
    let some t := transition p s a | return false
    s := t
  return false

private def chosenWrite (p : Program) (opts : Array Observation) (chosen g : Observation)
    (writer : Cursor) (slot : Slot) (arm : Nat) (path : Path)
    (excluded : Array (Array Observation)) : Option (State × InputTape) := do
  guard (validProfile p path.state.names)
  let target ← transition p path.state .advance
  let (h,fork) ← readChoiceHistory p path.state.names (expand path.moves) opts excluded false
    g .advance target chosen.cursor
  let visit ← checkChoiceGuardHistory h chosen false
  let (prior,actual) ← visit.latest
  guard (actual == arm)
  let (origin,lastArm) ← fork.origin
  guard (lastArm == arm && origin.state == prior)
  let history := expand origin.moves
  let write : Observation := ⟨writer,some .advance,none,some (.bin .eq (.read slot) (.lit 0),true),0⟩
  guard (checkCertificate p [chosen,write,g] ⟨path.state.names,history,
    (expand path.moves).drop history.length ++ [.advance],target⟩)
  return (prior,fork.tape)

/-- On the selected run, the declared literal-one write is the only write to the
tested register between the recorded arm and the final scope-matched guard. A
later menu visit or chapter entry resets the local selection. -/
private def onPathOnlyWriter (p : Program) (slot : Slot) (writer menu guard : Cursor)
    (arm : Nat) (path : Path) : Bool := Id.run do
  let mut s : State := {names := path.state.names}
  let mut selected := false
  let mut sawWriter := false
  let mut valid := true
  for a in expand path.moves do
    if a matches .enter _ | .interrupt then
      selected := false
      sawWriter := false
    if s.cursor == some menu && a == .choose arm then
      selected := true
      sawWriter := false
      valid := true
    if selected && valid then
      if let some pos := s.cursor then
        if (p.fetch pos).any (fun ins => ins.op.destination == some slot) then
          if pos == writer && (p.fetch pos).any (fun ins => ins.op == .set slot (.lit 1)) then
            sawWriter := true
          else valid := false
    let some t := transition p s a | return false
    s := t
  return valid && selected && sawWriter && s == path.state && s.cursor == some guard

private inductive OtherArmEnd where
  | clean | guardHit | unknown
  deriving DecidableEq

/-- A compact structural cut: the scope is currently false, and no reachable
scene from the current scene plus the live return stack can write any slot the
scope reads. The scene closure includes every literal jump/call target, so a
return to a stack scene is already covered. -/
def scopeClosed (p : Program) (s : State) (guard : Observation) : Bool := Id.run do
  let some (e,taken) := guard.scope | return false
  if (e.eval s.regs != 0) == taken then return false
  let slots := readSlots e
  if slots.isEmpty then return false
  let mut pending : Array Nat := #[]
  if let some pos := s.cursor then pending := pending.push pos.scene
  for pos in s.stack do pending := pending.push pos.scene
  let mut visited : Std.HashSet Nat := {}
  let mut head := 0
  while head < pending.size do
    let sceneId := pending[head]!
    head := head + 1
    if visited.contains sceneId then continue
    visited := visited.insert sceneId
    let some scene := p.findScene? sceneId | continue
    for pc in [:ReadFlow.limit scene.stream] do
      let some ins := scene.stream.fetch pc | continue
      if let some slot := ins.op.destination then
        if slots.contains slot then return false
      match ins.op with
      | .jump target _ | .call target _ =>
        unless visited.contains target do pending := pending.push target
      | _ => pure ()
  return true

/-- Follow the other arm under the fixed, recorded subsequent inputs. A missing
recorded input is accepted only with the structural scope cut above; fuel
exhaustion or a stuck transition is unknown and rejects the claim. -/
private def otherArmRun (p : Program) (tape : InputTape) (guard : Observation) :
    Nat → VisitCounts → State → OtherArmEnd
  | 0,_,_ => .unknown
  | n+1,counts,s =>
    match s.cursor with
    | none => .clean
    | some pos =>
      if guard.matches s .advance then .guardHit else
        match (p.fetch pos).map Instr.op with
        | some (.menu _ _) | some (.dialog _) =>
          let occurrence := counts[pos]?.getD 0
          match (tape[pos]?.getD #[])[occurrence]? with
          | some a =>
            match transition p s a with
            | none => .unknown
            | some t => otherArmRun p tape guard n (counts.insert pos (occurrence+1)) t
          | none =>
            if scopeClosed p s guard then .clean else .unknown
        | _ =>
          match transition p s .advance with
          | none => .unknown
          | some t => otherArmRun p tape guard n counts t
termination_by n _ _ => n

/-- No other menu arm may reach the declared guarded outcome under the fixed
recorded subsequent inputs before the run positively ends at a title. Unknown
or too-expensive runs block the claim. -/
private def otherArmReachesPositive (p : Program) (menu : Cursor) (arm : Nat)
    (guard : Observation) (start : State) (tape : InputTape) : Bool := Id.run do
  let some (.menu _ options) := (p.fetch menu).map Instr.op | return true
  for j in [:options.size] do
    if j == arm then continue
    let some s := transition p start (.choose j) | return true
    match otherArmRun p tape guard 100000 {} s with
    | .clean => pure ()
    | .guardHit => return true
    | .unknown => return true
  return false

/-- A skipped menu supplies the opposite guard outcome when a sibling arm
leaves the route entirely. The chosen arm must actually turn on the flag, and
every other physical arm must be excluded from that writer by control flow. -/
private def defUseWitnessWith (p : Program) (opts : Array Observation) (chosen g : Observation)
    (writer : Cursor) (pool : Array Path) (excluded : Array (Array Observation))
    (localWrite : Bool) : Option Evidence := do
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
  unless localWrite do guard (uniqueWrite p slot writer)
  let selected ← pool.findSome? (fun path => do
    guard (positive.matches path.state .advance)
    let (prior,tape) ← chosenWrite p opts chosen positive writer slot arm path excluded
    if localWrite then
      guard (onPathOnlyWriter p slot writer chosen.cursor g.cursor arm path)
      guard (!otherArmReachesPositive p chosen.cursor arm g prior tape)
    guard ((Array.range arms.size).all (fun j => j == arm || ArmExclusion.excludes p chosen.cursor writer prior j))
    return (⟨moveCount path.moves+1⟩ : Evidence))
  return skipped.merge selected

/-- The existing global-writer form. -/
def defUseWitness (p : Program) (opts : Array Observation) (chosen g : Observation)
    (writer : Cursor) (pool : Array Path) (excluded : Array (Array Observation)) :
    Option Evidence :=
  defUseWitnessWith p opts chosen g writer pool excluded false

/-- The narrow on-path form: the selected arm owns the only write to the tested
register before the guard. Other arms must still be excluded from reaching the
writer. Global writer uniqueness is not required. -/
def scopedDefUseWitness (p : Program) (opts : Array Observation) (chosen g : Observation)
    (writer : Cursor) (pool : Array Path) (excluded : Array (Array Observation)) :
    Option Evidence :=
  defUseWitnessWith p opts chosen g writer pool excluded true


/-- Discover writers from the mapped predicate and menu scene. Each complete
pair is checked against both original action histories. -/
private def defUseEvidenceWith (p : Program) (opts : Array Observation) (chosen g : Observation)
    (pool : Array Path) (excluded : Array (Array Observation)) (localWrite : Bool) :
    Option Evidence := Id.run do
  let some (e,taken) := g.branch | return none
  let flip := {g with branch := some (e,!taken)}
  unless pool.any (fun path => flip.matches path.state .advance) &&
      pool.any (fun path => g.matches path.state .advance) do return none
  let some scene := p.findScene? chosen.cursor.scene | return none
  let slots := reads e
  for pc in [chosen.cursor.pc+1:ReadFlow.limit scene.stream] do
    let some ⟨_,.set slot (.lit 1)⟩ := scene.stream.fetch pc | continue
    unless slot.bank == .f && (slots &&& bit slot) != 0 do continue
    if let some evidence := defUseWitnessWith p opts chosen g ⟨scene.id,pc⟩ pool excluded localWrite then
      return some evidence
  return none

private def defUseEvidence (p : Program) (opts : Array Observation) (chosen g : Observation)
    (pool : Array Path) (excluded : Array (Array Observation)) : Option Evidence :=
  defUseEvidenceWith p opts chosen g pool excluded false

/-- The same writer discovery, accepting the narrow on-path ownership proof when
the register has several global writers. -/
private def scopedDefUseEvidence (p : Program) (opts : Array Observation) (chosen g : Observation)
    (pool : Array Path) (excluded : Array (Array Observation)) : Option Evidence :=
  defUseEvidenceWith p opts chosen g pool excluded true

def precedingChoice (p : Program) (c : Catalog) (n : Guide.Node) (skipped : Bool)
    (atGuard : Cursor → Array Path) (onlyOther : Array (Cursor × Nat) := #[]) : R Evidence := do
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
          -- The school save supplies the referenced choice, but an excluded
          -- current-run option still disqualifies the claim.
          let some (_,mem) := withHistory p {names := cert.names} {} cert.history | continue
          unless allowsHistory excluded mem do continue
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
    if !onlyOther.isEmpty && !onlyOther.any (fun (namedMenu,_) => menu == namedMenu) then continue
    let some (.choose i) := chosen.action | continue
    for g in guards do
      for path in atGuard g.cursor do
        unless g.matches path.state .advance do continue
        let some next := path.step p .advance | continue
        if checkChoiceHistory p opts chosen g path.state.names (expand path.moves) .advance next.state
            skipped excluded onlyOther then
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
            if let some (_,other) := onlyOther.find? (fun (namedMenu,_) => namedMenu == menu) then
              if j != other then continue
            if let some evidence := forkWitness p opts chosen i j g origin fork.tape excluded none then
              return evidence
      -- Generic def-use is not a named sibling fork. It may only clear an
      -- unrelated contract; a declared pair must use the actual named arm.
      if !skipped && onlyOther.isEmpty then
        if let some evidence := defUseEvidence p opts chosen g (atGuard g.cursor) excluded then
          return evidence
        -- Several global writers can still be one on-path writer. The scoped
        -- proof stays separate from the global uniqueWrite contract.
        if let some evidence := scopedDefUseEvidence p opts chosen g (atGuard g.cursor) excluded then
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
  /-- A physical menu option that must select this write. -/
  choice : Option (Cursor × Nat) := none
  /-- Observations that must occur before the write, e.g. the selecting option. -/
  prior : List Observation := []
  /-- School save and restore sites for an `.f` event kept across playthroughs. -/
  transfer : Option (Cursor × Cursor) := none
  /-- Observations between the write and the guard, e.g. the save and restore. -/
  via : List Observation := []
  /-- Extra evidence when the referenced ending follows a separately displayed award. -/
  completed : Observation → Certificate → Bool := fun _ _ => true

/-- A `.f` event survives a playthrough only through the declared school copy.
The same run must write the source, save it, restore it and then reach the guard;
a title entry between the write and the save, or after the restore, breaks the
claim. The last save before the restore is the one the load actually consumes. -/
private def transferRun (p : Program) (w : EventWriter) (save load : Cursor)
    (cert : Certificate) : Bool := Id.run do
  let moves := (cert.history ++ cert.actions).toArray
  if moves.size == 0 then return false
  let guardIdx := moves.size - 1
  let mut s : State := {names := cert.names}
  let mut writeIdx : Option Nat := none
  let mut saveIdx : Option Nat := none
  let mut loadIdx : Option Nat := none
  for idx in [:moves.size] do
    let a := moves[idx]!
    if w.site.matches s a then writeIdx := some idx
    if s.cursor == some save then saveIdx := some idx
    if s.cursor == some load then loadIdx := some idx
    let some t := transition p s a | return false
    s := t
  let some wi := writeIdx | return false
  let some si := saveIdx | return false
  let some li := loadIdx | return false
  unless wi < si && si < li && li ≤ guardIdx do return false
  -- Reject any write that is not the source, the declared save or the restore.
  let some saveIns := p.fetch save | return false
  let .set archive (.read _) := saveIns.op | return false
  let mut checkState := {names := cert.names}
  for idx in [:moves.size] do
    let a := moves[idx]!
    if let some pos := checkState.cursor then
      if let some (.set slot _) := (p.fetch pos).map Instr.op then
        if (slot == w.slot && pos != w.site.cursor && pos != load) ||
            (slot == archive && pos != save) then return false
    let some t := transition p checkState a | return false
    checkState := t
  let noTitle := fun lo hi => (List.range (hi-lo)).all fun k =>
    !(moves[lo+k]! matches .enter _ | .interrupt)
  unless noTitle wi si && noTitle li guardIdx do return false
  let some before ← replay p {names := cert.names} (moves.extract 0 li).toList | return false
  let mut st := before
  for k in [li:guardIdx] do
    let a := moves[k]!
    if let some pos := st.cursor then
      if (p.fetch pos).any fun ins => ins.op == .set w.slot (.lit 1) then return false
    let some t := transition p st a | return false
    st := t
  return true

/-- The clear flag can be written before the light and the title return. Require
the checked award and its direct ending edge on one run before the later guard.
The whole certificate is replayed: a legal suffix after the guard must end on
`cert.target`, not merely pass the guard halfway through. -/
def completedAward (p : Program) (c : Catalog) (ch : Guide.Section)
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
  let mut done := false
  for i in [:moves.size] do
    let a := moves[i]!
    window := window.set! (i % keep) (s,mem)
    let some t := transition p s a | return false
    if complete && g.matches s a then done := true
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
  return done && s == cert.target

/-- A historical event must identify a unique writer. For a separate ending
card, the declared first-clear award and its outgoing edge supply that link. -/
def eventWriters (p : Program) (c : Catalog) (ref : Guide.Ref) : Array EventWriter := Id.run do
  let some n := c.nodes[ref.nodeId]? | return #[]
  if n.choiceRef.isSome || n.unlessChoice.isSome then return #[]
  -- Write-only persistent points are real historical writers but never graph
  -- observations. Appending them lets an ending write such as 6803:433 be
  -- checked together with the card's own later quit site.
  let writeOnly := writeOnlySites p c ref.nodeId
  let sites := c.goals[ref.nodeId]?.getD #[] ++ writeOnly
  let mut writers := sites.filterMap fun writer => do
    let .set slot (.lit 1) := (← p.fetch writer.cursor).op | none
    if slot.bank == .f then
      if let some (source,save,load) := schoolChainOf p slot then
        guard (source == writer.cursor)
        let archived : Observation := ⟨save,some .advance,none,
          some (.bin .eq (.read slot) (.lit 1),true),0⟩
        let restored : Observation := ⟨load,some .advance,none,none,0⟩
        let result : EventWriter :=
          { site := writer, slot := slot, transfer := some (save, load), via := [archived, restored] }
        return result
      guard ((slot.bank == .f) && uniqueWrite p slot writer.cursor)
      return {site := writer, slot := slot : EventWriter}
    guard ((slot.bank == .g && n.kind == "quit") && uniqueWrite p slot writer.cursor)
    -- An ending write establishes history only after the card's own quit site.
    -- A write-only persistent point requires completion even when the quit site
    -- mapping is missing, so the claim fails closed; ordinary points keep the
    -- legacy semantics when the card has no later quit site.
    let complete := sites.any fun o =>
      o.cursor.scene == writer.cursor.scene && writer.cursor.pc < o.cursor.pc &&
        (p.fetch o.cursor).any (·.op == .returnmenu)
    let mandatory := writeOnly.any (·.cursor == writer.cursor)
    if mandatory || complete then
      let result : EventWriter :=
        { site := writer, slot := slot,
          completed := fun _ cert => completedEnding p c ref writer cert }
      return result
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
      let result : EventWriter :=
        { site := ⟨w,some .advance,none,none,0⟩, slot := slot, completed := completedAward p c ch b n.id }
      writers := writers.push result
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
    (cert : Certificate) : Bool := Id.run do
  let goals := if positive then w.prior ++ [w.site] ++ w.via ++ [guardSite] else [guardSite]
  let across := w.slot.bank == .g || w.transfer.isSome
  let ok := if across then
      checkCertificate p goals {cert with history := [], actions := cert.history ++ cert.actions} .acrossRuns
    else checkEventRun p w.slot goals cert
  unless ok do return false
  unless positive do return true
  unless w.completed guardSite cert do return false
  if let some (menu,index) := w.choice then
    unless optionExclusive p menu index w.site.cursor cert do return false
  if let some (save,load) := w.transfer then
    unless transferRun p w save load cert do return false
  return true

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

/-- A referenced physical option names the write that sets the tested flag. The
writer is unique, the selected arm is the only arm that reaches it, and the
guard is reached afterwards in the same run. -/
def menuOptionWriters (p : Program) (c : Catalog) (parent : Guide.Node)
    (ref : Guide.Ref) : Array EventWriter := Id.run do
  let some tests := c.conditionTests[parent.id]? | return #[]
  let .ok options := liveOptions p c ref | return #[]
  let mut writers : Array EventWriter := #[]
  for (_o,e) in tests do
    for slot in readSlots e do
      let some writer := uniqueSourceWrite p slot | continue
      for (menu,index) in options do
        unless menu.scene == writer.scene && menu.pc < writer.pc do continue
        let straight := (List.range (writer.pc-menu.pc-1)).all fun k =>
          let pc := menu.pc+1+k
          (p.fetch ⟨menu.scene,pc⟩).any fun ins => match ins.op with
            | .menu _ _ | .dialog _ => false
            | .jump _ _ | .call _ _ => false
            | .ret | .returnmenu => false
            | _ => true
        unless straight do continue
        let choice : Observation := ⟨menu,some (.choose index),none,none,0⟩
        let site : Observation := ⟨writer,some .advance,none,
          some (.bin .ne (.read slot) (.lit 1),true),0⟩
        let result : EventWriter :=
          { site := site, slot := slot, choice := some (menu, index), prior := [choice] }
        writers := writers.push result
  return writers

/-- An intervening step stays within a play and leaves every read slot untouched. -/
def carryClean (p : Program) (slots : List Slot) (s : State) (a : Action) (t : State) : Bool :=
  s.cursor.isSome && t.cursor.isSome && !(a matches .enter _ | .interrupt) &&
    !(s.cursor.bind p.fetch).any (fun ins => ins.op.destination.any slots.contains)

/-- Exact action sequence between the earlier test and the later observation. -/
inductive CleanSteps (p : Program) (slots : List Slot) : State → List Action → State → Prop where
  | nil : CleanSteps p slots s [] s
  | cons : transition p s a = some t → carryClean p slots s a t = true →
      CleanSteps p slots t rest u → CleanSteps p slots s (a :: rest) u

/-- The reference is an executed advance in the prefix preceding the guard. -/
inductive Carried (p : Program) (slots : List Slot) (r : Observation) :
    State → List Action → State → Prop where
  | hit : r.matches s .advance = true → transition p s .advance = some t →
      CleanSteps p slots t rest u → Carried p slots r s (.advance :: rest) u
  | later : transition p s a = some t → Carried p slots r t rest u →
      Carried p slots r s (a :: rest) u

private def carryScan (p : Program) (slots : List Slot) (r : Observation) (endState : State)
    (s : State) (seen : Bool) : List Action → Bool
  | [] => seen && s == endState
  | a :: rest => match transition p s a with
    | none => false
    | some t => carryScan p slots r endState t
        ((a == .advance && r.matches s a) || (seen && carryClean p slots s a t)) rest

private theorem carryScan_sound {p slots r u s seen acts}
    (ok : carryScan p slots r u s seen acts = true) :
    Carried p slots r s acts u ∨ (seen = true ∧ CleanSteps p slots s acts u) := by
  induction acts generalizing s seen with
  | nil =>
    obtain ⟨hs,rfl⟩ := (by simpa [carryScan] using ok : seen = true ∧ s = u)
    exact .inr ⟨hs,.nil⟩
  | cons a rest ih =>
    cases step : transition p s a with
    | none => simp [carryScan,step] at ok
    | some t =>
      rcases ih (by simpa only [carryScan,step] using ok) with carried | ⟨active,clean⟩
      · exact .inl (.later step carried)
      · simp only [Bool.or_eq_true,Bool.and_eq_true,beq_iff_eq] at active
        rcases active with ⟨rfl,hit⟩ | ⟨old,safe⟩
        · exact .inl (.hit hit step clean)
        · exact .inr ⟨old,.cons step safe clean⟩

private def carryPrefix (p : Program) (slots : List Slot) (r g : Observation)
    (names : NameMode) (moves : List Action) (endState : State) : Bool :=
  carryScan p slots r endState {names} false moves &&
    g.matches endState .advance && (transition p endState .advance).isSome

/-- A referenced historical observation carries the same predicate value to a
later guard. The run must really visit the referenced branch, the guard must
match the same polarity, and no read register may be written in between. A bare
same-value state at the guard is not evidence. -/
private def carryWitness (p : Program) (slots : List Slot) (refObs guardObs : Observation)
    (path : Path) : Option Evidence := Id.run do
  unless validProfile p path.state.names do return none
  let moves := expand path.moves
  unless carryPrefix p slots refObs guardObs path.state.names moves path.state do return none
  return some ⟨moves.length+1⟩

private def carryEvidence? (p : Program) (c : Catalog) (n : Guide.Node) (ref : Guide.Ref)
    (lookup : Cursor → Array Path) : Option Evidence := do
  let some tests := c.conditionTests[n.id]? | none
  let some refSites := c.goals[ref.nodeId]? | none
  for (g0,e) in tests do
    let slots := readSlots e
    for r in refSites do
      let some (e',taken) := r.branch | continue
      unless e' == e do continue
      unless (p.fetch r.cursor).any (fun ins => match ins.op with
          | .test t _ => t == e' | _ => false) do continue
      let g : Observation := {g0 with branch := some (e,taken)}
      for path in lookup g.cursor do
        if let some ev := carryWitness p slots r g path then return ev
  none

/-- The guard observations whose referenced historical predicate is the same
physical test and branch. Used to seed the same-run carry search. -/
def carryGuards (p : Program) (c : Catalog) (n : Guide.Node) (ref : Guide.Ref) :
    Array Observation := Id.run do
  let mut out := #[]
  let some tests := c.conditionTests[n.id]? | return out
  let some refSites := c.goals[ref.nodeId]? | return out
  for (g0,e) in tests do
    for r in refSites do
      let some (e',taken) := r.branch | continue
      unless e' == e do continue
      unless (p.fetch r.cursor).any (fun ins => match ins.op with
          | .test t _ => t == e' | _ => false) do continue
      out := out.push {g0 with branch := some (e,taken)}
  return out

def carryEvidence (p : Program) (c : Catalog) (n : Guide.Node) (ref : Guide.Ref)
    (lookup : Cursor → Array Path) : R Evidence :=
  match carryEvidence? p c n ref lookup with
  | some ev => .ok ev
  | none => .error "no same-run observation of the referenced predicate before this guard"

private structure SiblingInfo where
  parent : Guide.Node
  sibling : Guide.Node
  /-- The guide observation site that carries the declared branch. It can differ
  from `target`, the physical test line named by an explicit predicate. -/
  site : Cursor
  /-- The physical test instruction the predicate resolves to. -/
  target : Cursor
  test : Expr
  scope : Option (Expr × Bool)
  menu : Cursor
  index : Nat
  other : Nat
  /-- The card's declared branch polarity, read from its live child mapping.
  A `not-triggered` badge does not imply false. -/
  taken : Bool

/-- Resolve the physical test a card's own script point observes. A predicate
point names the tested line; a plain point observes the instruction itself. -/
private def scriptTargetOf (p : Program) (n : Guide.Node) (goal : Observation) :
    Option Cursor := do
  let some pt := (n.scriptPoints.getD #[]).findSome? (fun pt => do
      let sc ← (sceneId pt.scene).toOption
      let cur ← (atLine p sc pt.line).toOption
      guard (cur == goal.cursor)
      return pt) | none
  match pt.predicate with
  | none => some goal.cursor
  | some pred => do
    let sc ← (sceneId pred.scene).toOption
    (atLine p sc pred.line).toOption

/-- Whether an expression occurs anywhere in a test term. A declared conjunct or
disjunct can be nested inside another disjunct, so top-level splitting is not
enough to identify the parent's selected term. -/
private def exprContains (needle : Expr) : Expr → Bool
  | e@(.lit _) => e == needle
  | e@(.read _) => e == needle
  | e@(.bin _ a b) =>
    e == needle || exprContains needle a || exprContains needle b

/-- Every physical menu option a card's `choiceRef` cites. One logical option
can have several legitimate physical menu variants. -/
private def declaredArms (c : Catalog) (n : Guide.Node) : Array (Cursor × Nat) := Id.run do
  let mut out := #[]
  for o in (referencedOptions c n).getD #[] do
    if let some (.choose index) := o.action then
      unless out.contains (o.cursor,index) do out := out.push (o.cursor,index)
  return out

/-- The first physical menu option a card's `choiceRef` cites. -/
private def declaredArm (c : Catalog) (n : Guide.Node) : Option (Cursor × Nat) :=
  (declaredArms c n)[0]?

/-- Physical pairs shared by both declared options: the same menu, different
option indices. A menu present for only one side is not a declared pair. -/
private def siblingPairsOf (c : Catalog) (child sibling : Guide.Node) :
    Array (Cursor × Nat × Nat) := Id.run do
  let mut out := #[]
  for (menu,index) in declaredArms c child do
    for (otherMenu,other) in declaredArms c sibling do
      if otherMenu == menu && other != index && !out.contains (menu,index,other) then
        out := out.push (menu,index,other)
  return out

/-- One structurally declared sibling arm under the same condition parent: the
sibling card and the different option of the same physical menu it cites. This
is deliberately independent of the shared test, scope and polarity so an invalid
declaration cannot quietly fall back to an unrelated choice search. -/
private structure SiblingArm where
  parent : Guide.Node
  sibling : Guide.Node
  menu : Cursor
  index : Nat
  other : Nat
  deriving Inhabited

private def siblingArms (p : Program) (c : Catalog) (ch : Guide.Section) (n : Guide.Node) :
    Array SiblingArm := Id.run do
  let mut out := #[]
  if n.choiceRef.isNone then return out
  let some parent := (ch.edges.filter (·.to == n.id)).findSome? (fun e =>
      (c.nodes[e.fromId]?).filter (·.kind == "condition")) | return out
  unless !(declaredArms c n).isEmpty do return out
  let some tests := c.conditionTests[parent.id]? | return out
  let some ownGoal := (c.goals[n.id]?.getD #[]).find? (·.branch.isSome) | return out
  let some (ownExpr,_) := ownGoal.branch | return out
  let some ownTarget := scriptTargetOf p n ownGoal | return out
  -- A shared declaration must name a test the parent itself carries at the same
  -- physical cursor. Different tests on the same menu are independent claims,
  -- not one binary sibling pair.
  unless tests.any (fun (site,e) => site.cursor == ownGoal.cursor && e == ownExpr) do
    return out
  for e in ch.edges.filter (·.fromId == parent.id) do
    let some sibling := c.nodes[e.to]? | continue
    if sibling.id == n.id || sibling.choiceRef.isNone then continue
    let some siblingGoal := (c.goals[sibling.id]?.getD #[]).find? (·.branch.isSome) | continue
    let some (siblingExpr,_) := siblingGoal.branch | continue
    let some siblingTarget := scriptTargetOf p sibling siblingGoal | continue
    unless siblingExpr == ownExpr &&
        tests.any (fun (site,e) => site.cursor == siblingGoal.cursor && e == siblingExpr) do
      continue
    -- Alternate scene variants may observe one physical test at different
    -- guide cursors. A same-cursor observation and a shared resolved test are
    -- both valid declarations; a different test is unrelated.
    unless siblingGoal.cursor == ownGoal.cursor || siblingTarget == ownTarget do continue
    for (menu,index,other) in siblingPairsOf c n sibling do
      out := out.push {parent,sibling,menu,index,other}
  return out

/-- Whether the card is structurally one arm of a same-menu sibling pair under a
condition parent. A declared pair must be proved by named sibling evidence even
when its own declaration is inconsistent. -/
def siblingDeclared (p : Program) (c : Catalog) (ch : Guide.Section) (n : Guide.Node) : Bool :=
  !(siblingArms p c ch n).isEmpty

/-- Validate one declared sibling arm. The shared test, scope and opposite
polarity must all agree; equal expressions at different lines are not the same. -/
private def siblingInfoFrom (p : Program) (c : Catalog)
    (n : Guide.Node) (arm : SiblingArm) : Option SiblingInfo := do
  let parent := arm.parent
  let some tests := c.conditionTests[parent.id]? | none
  -- Match the test entry to the live child observation instead of assuming a
  -- single site. Each child's own script point supplies the polarity anchor.
  let some childGoal := (c.goals[n.id]?.getD #[]).find? (·.branch.isSome) | none
  let some (childExpr,childTaken) := childGoal.branch | none
  let some k := tests.findIdx? (fun (site,e) => e == childExpr && site.cursor == childGoal.cursor)
    | none
  let (site,e) := tests[k]!
  -- `conditionTests` only records points with a term, so its index cannot be
  -- reused for `scriptPoints`. Bind the parent point by its physical cursor.
  let some pt := (parent.scriptPoints.getD #[]).findSome? (fun pt => do
      let sc ← (sceneId pt.scene).toOption
      let cur ← (atLine p sc pt.line).toOption
      guard (cur == site.cursor)
      return pt) | none
  let targetOpt : Option Cursor := match pt.predicate with
    | none => some site.cursor
    | some pred =>
      (sceneId pred.scene).toOption.bind fun scene => (atLine p scene pred.line).toOption
  let some target := targetOpt | none
  let some (.test full _) := (p.fetch target).map Instr.op | none
  guard (exprContains e full)
  -- The current child's own declaration must resolve to that exact source line
  -- and scope as well; equal expressions at different lines are not the same.
  let some childTarget := scriptTargetOf p n childGoal | none
  guard (childTarget == target && childGoal.scope == site.scope)
  let opts := (referencedOptions c n).getD #[]
  -- The arm must name a real option of this card, not merely the first
  -- declared variant. An unpaired menu can legitimately appear earlier.
  unless opts.any (fun o =>
      match o.action with
      | some (.choose index) => o.cursor == arm.menu && index == arm.index
      | _ => false) do none
  -- Both declared sibling mappings must name the same physical test and scope
  -- with opposite polarity. One plausible arm alone is not enough.
  let sibling := arm.sibling
  let some siblingGoal := (c.goals[sibling.id]?.getD #[]).find? (·.branch.isSome) | none
  let some (siblingExpr,siblingTaken) := siblingGoal.branch | none
  let some siblingTarget := scriptTargetOf p sibling siblingGoal | none
  guard (siblingTarget == target && siblingExpr == e &&
    siblingGoal.scope == site.scope && siblingTaken != childTaken)
  let result : SiblingInfo := {
    parent := parent
    sibling := arm.sibling
    site := site.cursor
    target := target
    test := e
    scope := site.scope
    menu := arm.menu
    index := arm.index
    other := arm.other
    taken := childTaken }
  return result

/-- Two sibling cards are the two arms of one physical test. The parent carries
the shared test and scope; the children cite different options of one menu, and
both child declarations must resolve to that same source line and scope. A
three-option menu may supply several same-menu sibling candidates; accept the
first one whose declaration is actually consistent. -/
private def siblingInfo (p : Program) (c : Catalog) (ch : Guide.Section) (n : Guide.Node) :
    Option SiblingInfo :=
  (siblingArms p c ch n).findSome? fun arm => siblingInfoFrom p c n arm

/-- The named sibling arm for every physical menu where both declared options
map. The generic choice search may use only those exact pairs; neither an
unnamed third option nor a same-index option on an unpaired menu can substitute. -/
def siblingOther? (p : Program) (c : Catalog) (ch : Guide.Section)
    (n : Guide.Node) : Array (Cursor × Nat) :=
  match siblingInfo p c ch n with
  | none => #[]
  | some info => (siblingPairsOf c n info.sibling).map fun (menu,_,other) => (menu,other)

/-- A structurally declared sibling pair whose shared test, scope or polarity is
inconsistent. The report must show this as a declaration error, not as an
unrelated card whose evidence may come from any other menu option. -/
def siblingDeclarationError? (p : Program) (c : Catalog) (ch : Guide.Section)
    (n : Guide.Node) : Option String :=
  -- Saved school choices carry their own cross-run checker; the current-run
  -- named fork is not the intended evidence for that family.
  if usesSchoolSave c n then none
  else
  let arms := siblingArms p c ch n
  if arms.isEmpty || (siblingInfo p c ch n).isSome then none
  else
    let arm := arms[0]!
    let options := String.intercalate ", " <| arms.toList.map fun a =>
      s!"{a.sibling.id} option {a.other}"
    some s!"{n.id}: declared sibling arm for menu seen{arm.menu.scene}.ss pc {arm.menu.pc} option {arm.index} under {arm.parent.id} has no shared physical test, scope and opposite branch polarity ({options})"

/-- An explicit predicate can place the guide observation at a different scene
variant than the physical test. Both sites are valid places to read the branch. -/
private def siblingSites (info : SiblingInfo) : List Cursor :=
  if info.target == info.site then [info.site] else [info.site,info.target]

/-- The sibling's guards, using the child's declared polarity. -/
def siblingAnchors (p : Program) (c : Catalog) (ch : Guide.Section) (n : Guide.Node) :
    Option (Array Observation × Array Observation) := do
  let info ← siblingInfo p c ch n
  let opts := (referencedOptions c n).getD #[]
  let guards := (siblingSites info).toArray.map fun site =>
    ⟨site,none,some (info.test,info.taken),info.scope,0⟩
  return (opts,guards)

/-- The shared physical test, declared polarity and option indices for a sibling
card. Exposed for diagnostics and dedicated regression tests. -/
def siblingDebug (p : Program) (c : Catalog) (ch : Guide.Section) (n : Guide.Node) :
    Option (Cursor × Bool × Nat × Nat) := do
  let info ← siblingInfo p c ch n
  return (info.target, info.taken, info.index, info.other)

def siblingChoiceEvidence? (p : Program) (c : Catalog) (ch : Guide.Section)
    (n : Guide.Node) (lookup : Cursor → Array Path) : Option Evidence := do
  let info ← siblingInfo p c ch n
  let opts := (referencedOptions c n).getD #[]
  for (menu,index,other) in siblingPairsOf c n info.sibling do
    let some o := opts.findSome? (fun o => do
        let some (.choose i) := o.action | none
        guard (o.cursor == menu && i == index)
        return o) | continue
    for site in siblingSites info do
      for path in lookup site do
        guard (validProfile p path.state.names)
        let some endState := replay p {names := path.state.names} (expand path.moves) | none
        guard (endState == path.state)
        let some (_,fork) := PackedReplay.scanMoves p (ForkHistory.record menu) ForkHistory.advance
          {names := path.state.names} {} path.moves | continue
        let some (origin,arm) := fork.origin | continue
        unless arm == index do continue
        let g : Observation := ⟨site,none,some (info.test,info.taken),info.scope,0⟩
        if let some evidence := forkWitness p opts o index other g origin fork.tape
            (excludedOptions c n) (some path.state) then
          return evidence
  none

def siblingSkipEvidence? (p : Program) (c : Catalog) (ch : Guide.Section)
    (n : Guide.Node) (lookup : Cursor → Array Path) : Option Evidence := do
  let info ← siblingInfo p c ch n
  let opts := (referencedOptions c n).getD #[]
  for site in siblingSites info do
    for path in lookup site do
      guard (validProfile p path.state.names)
      let some endState := replay p {names := path.state.names} (expand path.moves) | none
      guard (endState == path.state)
      let some mem := (withHistoryMoves p {names := path.state.names} {} path.moves).map Prod.snd | none
      if (lastVisit opts mem.current).isSome then continue
      unless allowsHistory (excludedOptions c n) mem do continue
      let g : Observation := ⟨site,none,some (info.test,info.taken),info.scope,0⟩
      if g.matches path.state .advance then
        return ⟨moveCount path.moves+1⟩
  none

/-- A checked sibling fork. The proof field is exactly the existing fork
checker, so the new conclusion cannot be weaker than `checkFork_sound`. -/
private structure SiblingFork (p : Program) (cert : Certificate) where
  menu : Cursor
  index : Nat
  other : Nat
  guard : Observation
  start : State
  tape : InputTape
  checked : CheckedRun
  checkedRun : checkRun p cert = some checked
  ok : checkFork p menu index other guard start tape 100000 = true

/-- Rebuild the fork origin and subsequent inputs for one physical menu arm. -/
private def siblingForkPath (p : Program) (cert : Certificate) (moves : Array Action)
    (menu : Cursor) (index : Nat) : Option (State × InputTape) := Id.run do
  let mut s : State := {names := cert.names}
  let mut startIdx : Option Nat := none
  let mut beforeAtIdx : Option State := none
  for idx in [:moves.size] do
    let a := moves[idx]!
    if s.cursor == some menu && a == .choose index then
      startIdx := some idx
      beforeAtIdx := some s
    let some t := transition p s a | return none
    s := t
  let some idx := startIdx | return none
  let some recorded := beforeAtIdx | return none
  let some before := replay p {names := cert.names} (moves.extract 0 idx).toList | return none
  unless before == recorded do return none
  let suffix := (moves.extract idx moves.size).toList
  let mut tape : InputTape := {}
  let mut ts := before
  for a in suffix do
    if let some pos := ts.cursor then
      match (p.fetch pos).map Instr.op with
      | some (.menu _ _) | some (.dialog _) =>
        tape := tape.insert pos ((tape[pos]?.getD #[]).push a)
      | _ => pure ()
    let some t := transition p ts a | return none
    ts := t
  unless ts == cert.target do return none
  return (before,tape)

/-- The sibling fork found in one certificate: the menu, the two arm indices,
the shared guard with its declared polarity, and the origin state and tape. -/
private def siblingForkCore (p : Program) (c : Catalog) (ch : Guide.Section) (n : Guide.Node)
    (cert : Certificate) (checked : CheckedRun) (hrun : checkRun p cert = some checked) :
    Option (SiblingFork p cert) := Id.run do
  let some info := siblingInfo p c ch n | return none
  let moves := (cert.history ++ cert.actions).toArray
  unless 0 < moves.size do return none
  let some (guardState,mem) :=
    withHistory p {names := cert.names} {} (moves.extract 0 (moves.size-1)).toList
    | return none
  unless allowsHistory (excludedOptions c n) mem do return none
  let opts := (referencedOptions c n).getD #[]
  for (menu,index,other) in siblingPairsOf c n info.sibling do
    let some (before,tape) := siblingForkPath p cert moves menu index | continue
    unless lastVisit opts mem.current == some (before,index) do continue
    for site in siblingSites info do
      let some leftEnd := (transition p before (.choose index)).bind
        (runInputs p tape site 100000 {}) | continue
      unless leftEnd == guardState do continue
      let g : Observation := ⟨site,none,some (info.test,info.taken),info.scope,0⟩
      if h : checkFork p menu index other g before tape 100000 then
        return some {menu := menu, index := index, other := other, guard := g, start := before, tape := tape, checked := checked, checkedRun := hrun, ok := h}
  return none

private def siblingFork (p : Program) (c : Catalog) (ch : Guide.Section) (n : Guide.Node)
    (cert : Certificate) : Option (SiblingFork p cert) :=
  match hrun : checkRun p cert with
  | none => none
  | some checked => siblingForkCore p c ch n cert checked hrun

/-- Certificate form of the sibling guard: the selected option and the other
option must yield opposite outcomes at the shared physical test under one tape.
The guard uses the child's own declared branch. -/
def siblingChoiceCheck (p : Program) (c : Catalog) (ch : Guide.Section) (n : Guide.Node)
    (cert : Certificate) : Bool :=
  (siblingFork p c ch n cert).isSome

theorem siblingChoiceCheck_sound {p : Program} {c : Catalog} {ch : Guide.Section}
    {n : Guide.Node} {cert : Certificate} (h : siblingChoiceCheck p c ch n cert = true) :
    ∃ f : SiblingFork p cert, siblingFork p c ch n cert = some f ∧
      checkRun p cert = some f.checked ∧
      validProfile p cert.names = true ∧
      Reachable p {names := cert.names} f.checked.start ∧
      Reachable p f.checked.start cert.target ∧
      checkFork p f.menu f.index f.other f.guard f.start f.tape 100000 = true := by
  unfold siblingChoiceCheck at h
  cases hf : siblingFork p c ch n cert with
  | none => simp [hf] at h
  | some f =>
    obtain ⟨profile,toStart,toFinish,target⟩ := checkRun_sound f.checkedRun
    exact ⟨f,rfl,f.checkedRun,profile,toStart,target ▸ toFinish,f.ok⟩

/-- Certificate form of a genuinely skipped sibling: the referenced option was
not selected in the current run and the shared test was still reached. -/
def siblingSkipCheck (p : Program) (c : Catalog) (ch : Guide.Section) (n : Guide.Node)
    (cert : Certificate) : Bool := Id.run do
  let some _run := checkRun p cert | return false
  let some info := siblingInfo p c ch n | return false
  let opts := (referencedOptions c n).getD #[]
  let allMoves := cert.history ++ cert.actions
  let some last := allMoves.getLast? | return false
  unless last == .advance do return false
  let some (guardState,mem) := withHistory p {names := cert.names} {} allMoves.dropLast
    | return false
  let some next := transition p guardState .advance | return false
  unless next == cert.target do return false
  if (lastVisit opts mem.current).isSome then return false
  unless allowsHistory (excludedOptions c n) mem do return false
  return (siblingSites info).any fun site =>
    (⟨site,none,some (info.test,info.taken),info.scope,0⟩ : Observation).matches guardState .advance

theorem siblingSkipCheck_sound {p : Program} {c : Catalog} {ch : Guide.Section}
    {n : Guide.Node} {cert : Certificate} (h : siblingSkipCheck p c ch n cert = true) :
    ∃ run, checkRun p cert = some run ∧ validProfile p cert.names = true ∧
      Reachable p {names := cert.names} run.start ∧ Reachable p run.start cert.target := by
  unfold siblingSkipCheck at h
  cases hc : checkRun p cert with
  | none => simp [hc,Id.run] at h
  | some run =>
    obtain ⟨profile,toStart,toFinish,target⟩ := checkRun_sound hc
    exact ⟨run,rfl,profile,toStart,target ▸ toFinish⟩

def siblingChoiceCovered (p : Program) (c : Catalog) (ch : Guide.Section) (n : Guide.Node)
    (lookup : Cursor → Array Path) : Bool :=
  (siblingChoiceEvidence? p c ch n lookup).isSome

def siblingSkipCovered (p : Program) (c : Catalog) (ch : Guide.Section) (n : Guide.Node)
    (lookup : Cursor → Array Path) : Bool :=
  (siblingSkipEvidence? p c ch n lookup).isSome

/-- Certificate form of a historical carry: the referenced branch occurs before
the final guard action in the same run, no read register is written and no title
entry intervenes. The final guard action itself is not the historical
reference. -/
def carryCheck (p : Program) (c : Catalog) (n : Guide.Node) (ref : Guide.Ref)
    (cert : Certificate) : Bool :=
  let moves := cert.history ++ cert.actions
  (checkRun p cert).isSome && moves.getLast? == some .advance &&
    (replay p {names := cert.names} moves.dropLast).any fun u =>
      (c.conditionTests[n.id]?.getD #[]).toList.any fun (g,e) =>
        (c.goals[ref.nodeId]?.getD #[]).toList.any fun r =>
          [false,true].any fun taken =>
            r.branch == some (e,taken) && testAt p r == some e &&
            carryPrefix p (readSlots e) r {g with branch := some (e,taken)}
              cert.names moves.dropLast u

private theorem anyOption {x : Option α} {f : α → Bool} :
    x.any f = true ↔ ∃ a, x = some a ∧ f a = true := by
  cases x <;> simp

theorem carryCheck_sound {p : Program} {c : Catalog} {n : Guide.Node} {ref : Guide.Ref}
    {cert : Certificate} (h : carryCheck p c n ref cert = true) :
    ∃ run, checkRun p cert = some run ∧ validProfile p cert.names = true ∧
      Reachable p {names := cert.names} run.start ∧ Reachable p run.start cert.target ∧
      (cert.history ++ cert.actions).getLast? = some .advance ∧
      ∃ u g e r taken, (g,e) ∈ (c.conditionTests[n.id]?.getD #[]).toList ∧
        r ∈ (c.goals[ref.nodeId]?.getD #[]).toList ∧ r.branch = some (e,taken) ∧
        testAt p r = some e ∧
        Carried p (readSlots e) r {names := cert.names} (cert.history ++ cert.actions).dropLast u ∧
        ({g with branch := some (e,taken)} : Observation).matches u .advance = true ∧
        (transition p u .advance).isSome := by
  simp only [carryCheck,Bool.and_eq_true,Option.isSome_iff_exists,beq_iff_eq,
    anyOption,List.any_eq_true,carryPrefix] at h
  obtain ⟨⟨⟨run,hr⟩,last⟩,u,_,⟨g,e⟩,hg,r,href,taken,_,⟨branch,op⟩,⟨scan,hit⟩,next⟩ := h
  obtain ⟨profile,toStart,toFinish,target⟩ := checkRun_sound hr
  exact ⟨run,hr,profile,toStart,target ▸ toFinish,last,u,g,e,r,taken,hg,href,branch,op,
    (carryScan_sound scan).resolve_right (by simp),hit,Option.isSome_iff_exists.mpr next⟩

def carryCovered (p : Program) (c : Catalog) (n : Guide.Node) (ref : Guide.Ref)
    (lookup : Cursor → Array Path) : Bool :=
  (carryEvidence? p c n ref lookup).isSome

def conditionEvidence (p : Program) (c : Catalog) (ch : Guide.Section) (n : Guide.Node)
    (ref : Guide.Ref) (choices : Std.HashMap String (R Evidence))
    (lookup : Cursor → Array Path) : R Evidence := do
  checkRefSection c ref
  let children := (ch.edges.filter (·.fromId == n.id)).filterMap (fun e => c.nodes[e.to]?)
  let parents := c.goals[n.id]?.getD #[]
  let sameTest := fun (child : Guide.Node) => (c.goals[child.id]?.getD #[]).any fun g =>
    g.branch.isSome && parents.any (fun o => o.cursor == g.cursor && o.scope == g.scope && o.stage == g.stage)
  if parents.isEmpty then throw "missing current condition anchor"
  -- A parent claim cannot borrow a third option when one of its declared
  -- sibling children has an inconsistent shared test, scope or polarity.
  for child in children do
    if child.choiceRef.isSome then
      if let some message := siblingDeclarationError? p c ch child then
        throw s!"{n.id}: {message}"
  let mut best : Evidence := ⟨0⟩
  let mut explicit := false
  for child in children do
    let some opt := child.choiceRef | continue
    explicit := true
    discard (liveOptions p c opt)
    unless ref.sectionId == opt.sectionId &&
        (ref.nodeId == opt.nodeId || c.menuPairs.contains (ref.nodeId,opt.nodeId)) do
      throw s!"{ref.nodeId}: condition target differs from the referenced menu"
    let evidence : R Evidence :=
      if sameTest child then
        match choices[child.id]? with
        | some evidence => evidence
        | none => .error "missing choice evidence"
      else
        match siblingChoiceEvidence? p c ch child lookup with
        | some evidence => .ok evidence
        | none => .error "parent and child lack a common current script test"
    best := best.merge (← evidence)
  if explicit then return best
  let writers := eventWriters p c ref
  if !writers.isEmpty || c.nodes[ref.nodeId]?.any (·.kind == "quit") then
    return ← eventCondition p c n writers lookup
  let optionWriters := menuOptionWriters p c n ref
  if !optionWriters.isEmpty then
    if let .ok evidence := eventCondition p c n optionWriters lookup then return evidence
  if let some evidence := carryEvidence? p c n ref lookup then return evidence
  let refs := conditionMenuRefs p c ref
  for child in children do
    if sameTest child then
      for opt in refs do
        let arm := {child with choiceRef := some opt}
        if let .ok evidence := precedingChoice p c arm false lookup then
          return evidence
  throw "no verified dependency between the current test and its referenced event"

end Clannad.Verify
