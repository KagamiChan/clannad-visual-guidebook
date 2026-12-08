import Clannad.CardReplay
import Clannad.ChoiceEffect

namespace Clannad.Verify
open Solver

/-- Index of the referenced selection in the school run that was actually
saved and restored. An accepted overwrite can also save a run without it. -/
def loadedIndex (p : Program) (menus : Array Observation) (names : NameMode)
    (history : List Action) : Option Nat := do
  let mut state : State := {names}
  let mut current := none
  let mut saved := none
  let mut loaded := none
  let mut i := 0
  for a in history do
    if a matches .enter _ then
      current := none
      loaded := none
    if let some pos := state.cursor then
      if a matches .choose _ then
        if menus.any (fun o => ({o with action := none} : Observation).matches state a) then
          current := some i
      if a == .advance then
        if schoolTransfer p pos true then saved := current
        if schoolTransfer p pos false then loaded := saved
    state ← transition p state a
    i := i+1
  loaded

structure RunInputs where
  entry : Option Action := none
  tape : InputTape := {}
  interrupt : Option Cursor := none
  deriving Inhabited

private def controls (p : Program) (state : State) (actions : List Action) :
    Option (Array RunInputs) := do
  let mut runs := #[]
  let mut run : RunInputs := {}
  let mut s := state
  for a in actions do
    match a with
    | .enter _ => runs := runs.push run; run := {entry := some a}
    | .choose _ | .answer _ =>
      let pos ← s.cursor
      run := {run with tape := run.tape.insert pos ((run.tape[pos]?.getD #[]).push a)}
    | .interrupt => run := {run with interrupt := s.cursor}
    | .advance => pure ()
    s ← transition p s a
  return runs.push run

/-- Replay identical external controls by menu position and visit number in
each run, including later save dialogs and the actual title entry commands. -/
private def follow (p : Program) (start : Path) (runs : Array RunInputs) (dest : Cursor) :
    Option Path := do
  let mut path := start
  for i in [:runs.size] do
    let run := runs[i]!
    if let some a := run.entry then path ← path.step p a
    let mut counts : VisitCounts := {}
    for _ in [:100000] do
      let some pos := path.state.cursor | break
      if i+1 == runs.size && pos == dest then return path
      if run.interrupt == some pos then
        path ← path.step p .interrupt
      else
        let (a,cs) ← inputAt p run.tape counts pos
        path ← path.step p a
        counts := cs
    guard path.state.cursor.isNone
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

/-- The counterfactual starts at the exact same school menu. Both guards
must be reached legally, with choices from that fork still in the loaded save. -/
def savedCounterpart (p : Program) (options : Array Observation) (chosen g : Observation)
    (cert : Certificate) (required : Option Nat := none) : Option Certificate := do
  guard (savedVisit p options chosen g cert)
  let some (.choose index) := chosen.action | none
  let some (expr,want) := g.branch | none
  let k ← loadedIndex p options cert.names cert.history
  let pre := cert.history.take k
  let state ← replay p {names := cert.names} pre
  let start : Path := ⟨state,pre.foldl (fun m a => push m a) []⟩
  let actual ← start.step p (.choose index)
  let policy ← controls p actual.state (cert.history.drop (k+1))
  let repeatPath ← follow p actual policy g.cursor
  guard (expand repeatPath.moves == cert.history)
  let some (.menu _ choices) := (p.fetch chosen.cursor).map Instr.op | none
  for j in [:choices.size] do
    if j == index || !required.all (· == j) then continue
    let some alternative := start.step p (.choose j) | continue
    let some reached := follow p alternative policy g.cursor | continue
    let some target := reached.step p .advance | continue
    let opposite := {g with branch := some (expr,!want)}
    let alt := Certificate.mk cert.names (expand reached.moves) [.advance] target.state
    if savedVisit p options {chosen with action := some (.choose j)} opposite alt &&
        loadedIndex p options cert.names alt.history == some k then return alt
  none

end Clannad.Verify
