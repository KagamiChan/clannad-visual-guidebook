import Clannad.Mutation

namespace Clannad

theorem Store.lookupFilter (s : Store) (p : Slot → Bool) (k : Slot) :
    (s.filter (p ·.1)).lookup k = if p k then s.lookup k else none := by
  induction s with
  | nil => simp
  | cons pair tail ih =>
    obtain ⟨r,v⟩ := pair
    by_cases eq : k = r
    · subst r; cases h : p k <;> simp [List.filter, List.lookup_cons, h, ih]
    · cases h : p r <;> simp [List.filter, List.lookup_cons, h, beq_false_of_ne eq, ih]

theorem Store.read_write (s : Store) (r k : Slot) (v : Int) :
    (s.write r v).read k = if k = r then v else s.read k := by
  have f := Store.lookupFilter s (· != r) k
  unfold Store.read Store.write
  split
  · rename_i z
    rw [f]
    have zv : v = 0 := eq_of_beq z
    by_cases e : k = r <;> simp [e,zv]
  · simp only [List.lookup_cons, f]
    by_cases e : k = r
    · simp [e]
    · simp [e,beq_false_of_ne e]

theorem Store.read_persistent (s : Store) (i : Nat) :
    Store.read (s.filter (·.1.bank == .g)) ⟨.g,i⟩ = s.read ⟨.g,i⟩ := by
  simpa [Store.read] using congrArg (·.getD 0) (Store.lookupFilter s (·.bank == .g) ⟨.g,i⟩)

namespace Mutation

def Locked (r : Store) := r.read clearFlag = 0 ∧ r.read mode < 2

def Outside (c : Cursor) := c.scene ≠ 6800

structure Safe (s : State) : Prop where
  regs : Locked s.regs
  cursor : ∀ c ∈ s.cursor, Outside c
  stack : ∀ c ∈ s.stack, Outside c

private theorem locked_filter (h : Locked r) : Locked (r.filter (·.1.bank == .g)) := by
  simpa [Locked, mode, clearFlag, Store.read_persistent] using h

private theorem locked_write (h : Locked r) (hm : dst ≠ mode)
    (hc : dst ≠ clearFlag ∨ value = 0) : Locked (r.write dst value) := by
  obtain ⟨h1,h2⟩ := h
  simp only [Locked, Store.read_write, Ne.symm hm, if_false, h2, and_true]
  split
  · rename_i eq; exact hc.resolve_left (not_not_intro eq.symm)
  · exact h1

private theorem locked_one (h : Locked r) : Locked (r.write mode 1) := by
  simp [Locked, Store.read_write, h.1, clearFlag, mode]

private def firstGuard := (Generated.program.promotions[0]!).guard
private def secondGuard := (Generated.program.promotions[1]!).guard
private def thirdGuard := (Generated.program.promotions[2]!).guard

private theorem second_off (h : Locked r) : secondGuard.eval r = 0 := by
  have hz := h.1
  simp [secondGuard, Generated.program, Expr.eval, truth, clearFlag] at hz ⊢
  simp [hz]

private theorem third_off (h : Locked r) : thirdGuard.eval r = 0 := by
  have hlt := h.2
  simp [thirdGuard, Generated.program, Expr.eval, truth, mode] at hlt ⊢
  simp [Int.not_le.mpr hlt]

private theorem locked_titleUpdate (h : Locked r) : Locked (titleUpdate mutant r) := by
  let r₁ := if firstGuard.eval r != 0 then r.write mode 1 else r
  have h₁ : Locked r₁ := by dsimp [r₁]; split <;> first | exact locked_one h | exact h
  change Locked (if thirdGuard.eval (if secondGuard.eval r₁ != 0 then r₁.write mode 2 else r₁) != 0
    then (if secondGuard.eval r₁ != 0 then r₁.write mode 2 else r₁).write mode 3
    else (if secondGuard.eval r₁ != 0 then r₁.write mode 2 else r₁))
  simpa [second_off h₁, third_off h₁] using h₁

private theorem safe_title (h : Safe s) : Safe (title mutant s) :=
  { regs := locked_titleUpdate (r := s.regs.filter (·.1.bank == .g)) (locked_filter h.regs)
    cursor := by change ∀ c ∈ (none : Option Cursor), Outside c; simp
    stack := by change ∀ c ∈ ([] : List Cursor), Outside c; simp }

private theorem safe_enter (h : Safe s) (ok : enterTitle mutant s a = some t) : Safe t := by
  cases a <;> simp [enterTitle] at ok
  rename_i i
  cases i with
  | zero =>
    change some { names := s.names, cursor := some ⟨414,0⟩, regs := s.regs.filter (·.1.bank == .g) } = some t at ok
    cases ok
    exact ⟨locked_filter h.regs, by simp [Outside], by simp⟩
  | succ i =>
    cases i with
    | zero =>
      have off : (Generated.program.entries[1]!).guard.eval s.regs = 0 := by
        have lt := h.regs.2
        simpa [Generated.program, Expr.eval, truth, mode] using (Int.not_le.mpr lt)
      have resolved : mutant.entries[0+1]? = some (Generated.program.entries[1]!) := rfl
      simp [resolved, off, guard] at ok
      contradiction
    | succ i =>
      have noEntry : mutant.entries[i+2]? = none := Array.getElem?_eq_none (by change 2 ≤ i+2; omega)
      simp [noEntry] at ok

private theorem safe_execute {p : Program} (pt : Safe (title p s)) (h : Safe s) (hc : Outside c) (permit : allowed op = true)
    (ok : execute p s c op a = some t) : Safe t := by
  have hs := h.stack
  cases op <;> cases a <;> simp only [execute, allowed, Bool.and_eq_true,
    bne_iff_ne, Bool.or_eq_true, beq_iff_eq, Option.pure_def] at ok permit <;>
    try contradiction
  all_goals try (split at ok <;> try contradiction)
  all_goals try simp only [Option.bind_eq_bind, Option.bind, guard] at ok
  all_goals repeat' first | split at ok | contradiction
  all_goals cases ok
  all_goals first
    | exact pt
    | constructor <;> simp_all [Outside, Option.mem_def, h.regs, List.mem_cons]
  all_goals apply locked_write h.regs permit.1
  all_goals first
    | exact Or.inl permit.2
    | rcases permit.2 with e|e
      · exact Or.inl e
      · simp [e, Expr.eval]

private theorem safe_step (h : Safe s) (step : Step mutant s t) : Safe t := by
  obtain ⟨a,ok⟩ := step
  cases cur : s.cursor with
  | none => exact safe_enter h (by simpa [transition, cur] using ok)
  | some c =>
    cases ins : mutant.fetch c with
    | none => simp [transition, cur, ins] at ok
    | some i =>
      exact safe_execute (safe_title h) h (h.cursor c cur)
        (Program.checkExplicit_sound audited (fun _ _ => rfl) ins)
        (by simpa [transition, cur, ins] using ok)

private theorem safe_reachable (reach : Reachable mutant s t) (h : Safe s) : Safe t := by
  induction reach with
  | refl => exact h
  | cons step _ ih => exact ih (safe_step h step)

/-- No play history, including a legal early title return or a custom name,
can enter After Story after suppressing the original Nagisa clear write. -/
theorem blocked_afterStory (names : NameMode) (reach : Reachable mutant { names } t) :
    t.regs.read clearFlag = 0 ∧ t.regs.read mode < 2 ∧ ∀ c ∈ t.cursor, c.scene ≠ 6800 := by
  have start : Safe {names} := ⟨by change (0 : Int) = 0 ∧ (0 : Int) < 2; decide, by simp, by simp⟩
  have h := safe_reachable reach start
  exact ⟨h.regs.1,h.regs.2,h.cursor⟩

end Mutation
end Clannad
