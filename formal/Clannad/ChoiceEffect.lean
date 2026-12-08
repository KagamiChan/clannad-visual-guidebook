import Clannad.Prior
import Clannad.Solver

namespace Clannad

/-- External inputs after a fork are held fixed by menu or dialog position and
visit number. The initial menu choice is the only intervention. -/
abbrev InputTape := Std.HashMap Cursor (Array Action)
abbrev VisitCounts := Std.HashMap Cursor Nat

def Solver.Path.afterNarrations (path : Solver.Path) (pos : Cursor) (n : Nat) : Solver.Path :=
  ⟨path.state.afterNarrations pos n,Solver.push path.moves .advance n⟩

def inputAt (p : Program) (tape : InputTape) (counts : VisitCounts) (pos : Cursor) :
    Option (Action × VisitCounts) := do
  let i ← p.fetch pos
  let fallback := match i.op with
    | .menu .. => some (.choose 0)
    | .dialog _ | .skillInput _ => some (.answer true)
    | _ => none
  if let some a := fallback then
    let n := counts[pos]?.getD 0
    return (((tape[pos]?.getD #[])[n]?).getD a,counts.insert pos (n+1))
  return (.advance,counts)

inductive UnderInputs (p : Program) (tape : InputTape) (guardSite : Cursor) :
    VisitCounts → State → State → Prop where
  | stop : s.cursor = some guardSite → UnderInputs p tape guardSite counts s s
  | step : s.cursor = some pos → pos ≠ guardSite → inputAt p tape counts pos = some (a,next) →
      transition p s a = some t → UnderInputs p tape guardSite next t u →
      UnderInputs p tape guardSite counts s u

def runInputs (p : Program) (tape : InputTape) (site : Cursor) : Nat → VisitCounts → State → Option State
  | 0,_,_ => none
  | n+1,counts,s =>
    match s.cursor with
    | none => none
    | some pos =>
      if pos == site then some s else
        match inputAt p tape counts pos with
        | none => none
        | some (a,next) =>
          match transition p s a with
          | none => none
          | some t => runInputs p tape site n next t

private theorem runInputs_span (cur : s.cursor = some pos) (enough : steps ≤ fuel)
    (clear : steps ≤ PackedReplay.before pos site (p.narrationRoom pos)) :
    runInputs p tape site fuel counts s =
      runInputs p tape site (fuel-steps) counts (s.afterNarrations pos steps) := by
  suffices chain : ∀ i ≤ steps, runInputs p tape site fuel counts s =
      runInputs p tape site (fuel-i) counts (s.afterNarrations pos i) from chain _ (Nat.le_refl _)
  intro i hi
  induction i with
  | zero => cases s; simp_all [State.afterNarrations]
  | succ i ih =>
    apply (ih (by omega)).trans
    have inside : i < PackedReplay.before pos site (p.narrationRoom pos) := by omega
    have room := Nat.lt_of_lt_of_le inside PackedReplay.before_le
    have ne := PackedReplay.before_ne inside
    obtain ⟨line,serial,ins⟩ := PackedReplay.fetch p room
    have input : inputAt p tape counts (PackedReplay.offset pos i) = some (.advance,counts) := by
      simp [inputAt,ins]
    rw [show fuel-i = (fuel-(i+1))+1 by omega,runInputs]
    change (match some (PackedReplay.offset pos i) with
      | none => none
      | some c => if c == site then _ else _) = _
    change inputAt p tape counts ⟨pos.scene,pos.pc+i⟩ = _ at input
    simp only [beq_eq_false_iff_ne.mpr ne,Bool.false_eq_true,↓reduceIte,input,PackedReplay.advance p s room]

private def runInputsPacked (p : Program) (tape : InputTape) (site : Cursor)
    (fuel : Nat) (counts : VisitCounts) (s : State) : Option State := do
  let n+1 := fuel | none
  let pos ← s.cursor
  if pos == site then return s
  let steps := min (n+1) (PackedReplay.before pos site (p.narrationRoom pos))
  if 0 < steps then
    -- Re-enter the fuel check even when the jump lands exactly on the site.
    runInputsPacked p tape site (n+1-steps) counts (s.afterNarrations pos steps)
  else
    let (a,next) ← inputAt p tape counts pos
    runInputsPacked p tape site n next (← transition p s a)
termination_by fuel
decreasing_by all_goals omega

@[csimp] theorem runInputs_eq_packed : runInputs = runInputsPacked := by
  funext p tape site fuel counts s
  induction fuel using Nat.strongRecOn generalizing counts s with
  | ind fuel ih =>
    cases fuel with
    | zero => rw [runInputsPacked] <;> simp [runInputs]
    | succ n =>
      rw [runInputsPacked]
      cases cur : s.cursor with
      | none => simp [runInputs,cur]
      | some pos =>
        simp only [cur,Option.some_bind,Option.pure_def]
        by_cases same : pos = site
        · simp [runInputs,cur,same]
        · let steps := min (n+1) (PackedReplay.before pos site (p.narrationRoom pos))
          by_cases h : 0 < steps
          · rw [runInputs_span cur (Nat.min_le_left ..) (Nat.min_le_right ..)]
            simpa [steps,same,h,Option.bind] using ih (n+1-steps) (by omega) counts (s.afterNarrations pos steps)
          · rw [runInputs]
            cases input : inputAt p tape counts pos with
            | none => simp_all [steps,Option.bind]
            | some pair =>
              obtain ⟨a,next⟩ := pair
              cases st : transition p s a <;> simp_all [steps,Option.bind]

theorem runInputs_sound {p tape site n counts s u} (h : runInputs p tape site n counts s = some u) :
    UnderInputs p tape site counts s u := by
  induction n generalizing counts s with
  | zero => contradiction
  | succ n ih =>
    cases cur : s.cursor with
    | none => simp [runInputs,cur] at h
    | some pos =>
      by_cases same : pos = site
      · subst pos
        simp [runInputs,cur] at h
        exact h ▸ UnderInputs.stop cur
      · cases input : inputAt p tape counts pos with
        | none => simp [runInputs,cur,same,input] at h
        | some pair =>
          obtain ⟨a,next⟩ := pair
          cases step : transition p s a with
          | none => simp [runInputs,cur,same,input,step] at h
          | some t => exact .step cur same input step (ih (by simpa [runInputs,cur,same,input,step] using h))

/-- Check both outcomes at the first subsequent visit to the same source test.
The tape may be chosen by the finder. Both arms use that identical tape. -/
def checkFork (p : Program) (menu : Cursor) (left right : Nat) (o : Observation)
    (start : State) (tape : InputTape) (fuel : Nat) : Bool := Id.run do
  let some (e,want) := o.branch | return false
  unless start.cursor == some menu && left != right do return false
  let run := fun i => (transition p start (.choose i)).bind (runInputs p tape o.cursor fuel {})
  let some a := run left | return false
  let some b := run right | return false
  return o.matches a .advance && ({o with branch := some (e,!want)}).matches b .advance

theorem checkFork_sound {p menu left right o start tape fuel}
    (h : checkFork p menu left right o start tape fuel = true) :
    ∃ e want a b l r, o.branch = some (e,want) ∧ start.cursor = some menu ∧ left ≠ right ∧
      transition p start (.choose left) = some l ∧ transition p start (.choose right) = some r ∧
      UnderInputs p tape o.cursor {} l a ∧ UnderInputs p tape o.cursor {} r b ∧
      o.matches a .advance = true ∧ ({o with branch := some (e,!want)}).matches b .advance = true := by
  cases br : o.branch with
  | none => simp [Id.run,checkFork,br] at h
  | some pair =>
    obtain ⟨e,w⟩ := pair
    by_cases same : start.cursor = some menu <;> by_cases eq : left = right <;>
      simp [Id.run,checkFork,br,same,eq] at h
    cases tl : transition p start (.choose left) with
    | none => simp [tl] at h
    | some l =>
      cases tr : transition p start (.choose right) with
      | none => simp [tr,tl] at h; split at h <;> contradiction
      | some r =>
        cases hl : runInputs p tape o.cursor fuel {} l with
        | none => simp [tl,hl] at h
        | some a =>
          cases hr : runInputs p tape o.cursor fuel {} r with
          | none => simp [tl,tr,hl,hr] at h
          | some b =>
            simp [tl,tr,hl,hr] at h
            exact ⟨e,w,a,b,l,r,rfl,same,eq,rfl,rfl,runInputs_sound hl,runInputs_sound hr,h⟩

end Clannad
