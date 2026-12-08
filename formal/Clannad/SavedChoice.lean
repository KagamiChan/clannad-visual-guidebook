import Clannad.CardReplay
import Clannad.ChoiceEffect

namespace Clannad.Verify
open Solver

/-- Track the action offset of the latest referenced selection through the
same school save and load as the ordinary card history. -/
private structure SchoolHistory (α : Type) where
  memory : Choices := {}
  offset : Nat := 0
  current : Option α := none
  saved : Option α := none
  loaded : Option α := none
  deriving Inhabited

private def SchoolHistory.record (p : Program) (options : Array Observation)
    (capture : State → SchoolHistory α → α) (s : State) (h : SchoolHistory α) (a : Action) : SchoolHistory α :=
  let next := {h with offset := h.offset+1, memory := recordChoice p h.memory s a}
  match a,s.cursor with
  | .enter _,_ => {next with current := none,loaded := none}
  | .choose _,some _ =>
    if options.any (fun o => ({o with action := none} : Observation).matches s a) then
      {next with current := some (capture s h)}
    else next
  | .advance,some pos =>
    if schoolTransfer p pos true then {next with saved := h.current}
    else if schoolTransfer p pos false then {next with loaded := h.saved}
    else next
  | _,_ => next

private structure Control where
  offset : Nat
  pos : Option Cursor
  action : Action

/-- Keep a fork checkpoint only while it is current, saved or loaded.
Counterfactual replay needs just the original offsets before that checkpoint. -/
private structure SchoolSelection where
  state : State
  before : SchoolHistory Nat

private def SchoolSelection.capture (s : State) (h : SchoolHistory SchoolSelection) : SchoolSelection :=
  let index := fun (o : Option SchoolSelection) => o.map (·.before.offset)
  ⟨s,⟨h.memory,h.offset,index h.current,index h.saved,index h.loaded⟩⟩

private structure SchoolTrace where
  history : SchoolHistory SchoolSelection := {}
  controls : List Control := []

private def schoolTrace (p : Program) (options : Array Observation) (cert : Certificate) :=
  PackedReplay.scan p (fun s (t : SchoolTrace) a =>
    let h := t.history
    let next := h.record p options SchoolSelection.capture s a
    let controls := if a == .advance then t.controls else ⟨h.offset,s.cursor,a⟩ :: t.controls
    {history := next,controls : SchoolTrace})
    (fun t n => {t with history.offset := t.history.offset+n}) {names := cert.names} {} cert.history

structure RunInputs where
  entry : Option Action := none
  tape : InputTape := {}
  interrupt : Option Cursor := none
  deriving Inhabited

private def controlsAfter (selection : Nat) (controls : List Control) : Option (Array RunInputs) := do
  let mut runs := #[]
  let mut run : RunInputs := {}
  for input in (controls.takeWhile (·.offset > selection)).reverse do
    match input.action with
    | .enter _ => runs := runs.push run; run := {entry := some input.action}
    | .choose _ | .answer _ =>
      let pos ← input.pos
      run := {run with tape := run.tape.insert pos ((run.tape[pos]?.getD #[]).push input.action)}
    | .interrupt => run := {run with interrupt := input.pos}
    | .advance => pure ()
  return runs.push run

private structure SchoolPath where
  path : Path
  history : SchoolHistory Nat

private def SchoolPath.step (p : Program) (options : Array Observation) (s : SchoolPath) (a : Action) :
    Option SchoolPath := do
  return ⟨← s.path.step p a,s.history.record p options (fun _ h => h.offset) s.path.state a⟩

/-- Replay identical external controls by menu position and visit number in
each run. Keep the counterfactual's own save provenance as it executes. -/
private def follow (p : Program) (options : Array Observation) (start : SchoolPath)
    (runs : Array RunInputs) (dest : Cursor) : Option SchoolPath := do
  let mut cur := start
  for i in [:runs.size] do
    let run := runs[i]!
    if let some a := run.entry then cur ← cur.step p options a
    let mut counts : VisitCounts := {}
    let mut fuel := 100000
    while fuel > 0 do
      let some pos := cur.path.state.cursor | break
      if i+1 == runs.size && pos == dest then return cur
      if run.interrupt == some pos then
        cur ← cur.step p options .interrupt
      else
        let room := min fuel (p.narrationRoom pos)
        let room := if i+1 == runs.size then PackedReplay.before pos dest room else room
        let n := run.interrupt.elim room (fun site => PackedReplay.before pos site room)
        if n > 0 then
          cur := {path := cur.path.afterNarrations pos n,history := {cur.history with offset := cur.history.offset+n}}
          fuel := fuel-n
          continue
        let (a,cs) ← inputAt p run.tape counts pos
        cur ← cur.step p options a
        counts := cs
      fuel := fuel-1
    guard cur.path.state.cursor.isNone
  none

def archiveMatches (options : Array Observation) (choice : Observation) (skipped : Bool)
    (mem : Choices) : Bool := mem.loaded.any fun visits =>
  match lastVisit options visits with
  | none => skipped
  | some (state,i) => !skipped && choice.matches state (.choose i)

def savedVisit (p : Program) (options : Array Observation) (choice current : Observation)
    (cert : Certificate) (skipped := false) : Bool :=
  cert.actions == [.advance] && current.branch.isSome && checkCertificate p [current] cert &&
    (withHistory p {names := cert.names} {} cert.history).any fun (s,m) =>
      archiveMatches options choice skipped m && current.matches s .advance &&
      transition p s .advance == some cert.target

theorem savedVisit_sound (ok : savedVisit p options choice current cert skipped = true) :
    Reachable p {names := cert.names} cert.target ∧ ∃ s m,
      Recorded p {names := cert.names} {} s m ∧ archiveMatches options choice skipped m = true ∧
      current.matches s .advance = true ∧ transition p s .advance = some cert.target := by
  simp only [savedVisit,Bool.and_eq_true] at ok
  obtain ⟨_,_,_,legal,last,_⟩ := checkCertificate_sound ok.1.2
  refine ⟨legal.trans last,?_⟩
  cases hist : withHistory p {names := cert.names} {} cert.history with
  | none => simp [hist] at ok
  | some pair =>
    obtain ⟨s,m⟩ := pair
    have checked := ok.2
    simp only [hist,Option.any_some,Bool.and_eq_true,beq_iff_eq] at checked
    exact ⟨s,m,withHistory_sound hist,checked.1.1,checked.1.2,checked.2⟩

private def savedVisitAt (p : Program) (options : Array Observation) (choice current : Observation)
    (cert : Certificate) (skipped : Bool) (s : State) (m : Choices) : Bool :=
  archiveMatches options choice skipped m && current.matches s .advance &&
    transition p s .advance == some cert.target

private def savedVisitOnce (p : Program) (options : Array Observation) (choice current : Observation)
    (cert : Certificate) (skipped : Bool) :=
  cert.actions == [.advance] && current.branch.isSome && validProfile p cert.names &&
    (withHistory p {names := cert.names} {} cert.history).any fun (s,m) =>
      savedVisitAt p options choice current cert skipped s m

@[csimp] theorem savedVisit_eq_once : @savedVisit = savedVisitOnce := by
  funext p opts choice current cert skipped
  by_cases actions : cert.actions = [.advance]
  · cases hist : withHistory p {names := cert.names} {} cert.history with
    | none => simp [savedVisit,savedVisitOnce,hist]
    | some pair =>
      obtain ⟨s,m⟩ := pair
      cases step : transition p s .advance <;> cases hit : current.matches s .advance <;>
        simp [savedVisit,savedVisitOnce,savedVisitAt,actions,hist,checkCertificate,withHistory_replay hist,
          Epoch.permits,checkWitness,replay,replayVisits,observe,hit,step]
      rename_i t
      by_cases eq : t = cert.target
      · simp [eq]
      · simp [eq,beq_eq_false_iff_ne.mpr eq]
  · simp [savedVisit,savedVisitOnce,beq_eq_false_iff_ne.mpr actions]

/-- The counterfactual starts at the exact same school menu. Both guards
must be reached legally, with choices from that fork still in the loaded save. -/
def savedCounterpart (p : Program) (options : Array Observation) (chosen g : Observation)
    (cert : Certificate) (required : Option Nat := none) : Option Certificate := do
  guard (cert.actions == [.advance] && validProfile p cert.names)
  let some (.choose index) := chosen.action | none
  let some (expr,want) := g.branch | none
  let (s,t) ← schoolTrace p options cert
  guard (savedVisitAt p options chosen g cert false s t.history.memory)
  let selection ← t.history.loaded
  let k := selection.before.offset
  let start : SchoolPath :=
    ⟨⟨selection.state,(cert.history.take k).foldl (fun m a => push m a) []⟩,selection.before⟩
  let actual ← start.step p options (.choose index)
  let policy ← controlsAfter k t.controls
  let repeated ← follow p options actual policy g.cursor
  guard (expand repeated.path.moves == cert.history)
  let some (.menu _ choices) := (p.fetch chosen.cursor).map Instr.op | none
  for j in [:choices.size] do
    if j == index || !required.all (· == j) then continue
    let some alternative := start.step p options (.choose j) | continue
    let some reached := follow p options alternative policy g.cursor | continue
    let opposite := {g with branch := some (expr,!want)}
    unless reached.history.loaded == some k && archiveMatches options {chosen with action := some (.choose j)}
        false reached.history.memory && opposite.matches reached.path.state .advance do continue
    let some target := transition p reached.path.state .advance | continue
    return ⟨cert.names,expand reached.path.moves,[.advance],target⟩
  none

end Clannad.Verify
