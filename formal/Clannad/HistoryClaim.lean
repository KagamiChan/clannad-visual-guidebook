import Clannad.CardReplay

namespace Clannad

/-- A recorded menu visit keeps the state at which the option was selected.
Every entry of the current choice memory was pushed by a real `.choose` action. -/
theorem recordChoice_current_mem (p : Program) (m : Choices) (s : State) (a : Action) :
    ∀ x ∈ (recordChoice p m s a).current,
      x ∈ m.current ∨ ∃ i, a = .choose i ∧ x = (s,i) := by
  intro x hx
  cases a with
  | choose i =>
    cases hcur : s.cursor with
    | none => simp [recordChoice,hcur] at hx; exact Or.inl hx
    | some pos =>
      simp only [recordChoice,hcur,List.mem_cons] at hx
      rcases hx with hx | hx
      · exact Or.inr ⟨i,rfl,hx⟩
      · exact Or.inl hx
  | enter i => simp [recordChoice] at hx
  | advance =>
    cases hcur : s.cursor with
    | none => simp [recordChoice,hcur] at hx; exact Or.inl hx
    | some pos =>
      simp only [recordChoice,hcur] at hx
      by_cases h1 : schoolTransfer p pos true = true
      · simp [h1] at hx; exact Or.inl hx
      · by_cases h2 : schoolTransfer p pos false = true
        · simp [h1,h2] at hx; exact Or.inl hx
        · simp [h1,h2] at hx; exact Or.inl hx
  | interrupt => simp [recordChoice] at hx; exact Or.inl hx
  | answer b => simp [recordChoice] at hx; exact Or.inl hx

/-- Any visit retained by a recorded run came from an executed menu choice at
that same state. A title entry clears the memory, so it cannot invent one. -/
theorem Recorded.mem_chosen {p : Program} {s : State} {m : Choices} {t : State} {last : Choices}
    (h : Recorded p s m t last) :
    ∀ prior i, (prior,i) ∈ last.current →
      (prior,i) ∈ m.current ∨ ∃ mid, transition p prior (.choose i) = some mid := by
  induction h with
  | nil => intro prior i hx; exact Or.inl hx
  | cons step rest ih =>
    rename_i s' a' u' m' t' last'
    intro prior i hx
    rcases ih prior i hx with hx | hx
    · rcases recordChoice_current_mem p m' s' a' (prior,i) hx with hx | ⟨j,hj,hx⟩
      · exact Or.inl hx
      · obtain ⟨rfl,rfl⟩ := hx
        exact Or.inr ⟨_, by simpa [hj] using step⟩
    · exact Or.inr hx

/-- A recorded run is a legal execution. -/
theorem Recorded.reachable {p : Program} {s : State} {m last : Choices} {t : State}
    (h : Recorded p s m t last) : Reachable p s t := by
  induction h with
  | nil => exact .refl _
  | cons step rest ih => exact .cons (.act _ step) ih

theorem lastVisit_mem {opts : Array Observation} {mem : MenuVisits} {x : State × Nat}
    (h : lastVisit opts mem = some x) : x ∈ mem := by
  unfold lastVisit at h
  exact List.mem_of_find?_eq_some h

/-- A visit the memory retains is an option the run really selected. -/
theorem Recorded.visit_chosen {p : Program} {s before : State} {m mem : Choices} {opts : Array Observation}
    {prior : State} {i : Nat}
    (run : Recorded p s m before mem) (empty : m.current = [])
    (visit : lastVisit opts mem.current = some (prior,i))
    (hit : opts.any (fun o => o.matches prior (.choose i)) = true) :
    (∃ o ∈ opts, o.matches prior (.choose i) = true) ∧
      ∃ mid, transition p prior (.choose i) = some mid := by
  obtain ⟨idx,x,hmatch⟩ := Array.any_eq_true.mp hit
  have mem' := lastVisit_mem visit
  rcases Recorded.mem_chosen run prior i mem' with old | chosen
  · simp [empty] at old
  · exact ⟨⟨opts[idx],Array.getElem_mem x,hmatch⟩,chosen⟩

/-- `CardSite.matches` decomposes into the displayed observation and the prior
history the claim reads. A positive row requires a recorded visit whose option
matches the declared arm; a declared-skip row requires no visit at all. -/
theorem CardSite.matches_prior {card : CardSite} {s : State} {a : Action}
    {mem : Choices} {opts : Array Observation}
    (h : card.matches s a mem = true) (prior : card.prior = some opts)
    (fromSave : card.fromSave = false) :
    card.site.matches s a = true ∧
    ((∃ prev i, lastVisit opts mem.current = some (prev,i) ∧
        opts.any (fun o => o.matches prev (.choose i)) = true) ∨
      (card.skipped = true ∧ lastVisit opts mem.current = none)) := by
  unfold CardSite.matches at h
  rw [Bool.and_eq_true,Bool.and_eq_true] at h
  obtain ⟨⟨site,_⟩,hist⟩ := h
  simp only [prior] at hist
  rw [fromSave] at hist
  simp only [Bool.false_eq_true,if_false,Option.all_some,Option.any_some] at hist
  refine ⟨site,?_⟩
  cases visit : lastVisit opts mem.current with
  | none =>
      rw [visit] at hist
      rw [Bool.and_eq_true] at hist
      exact Or.inr ⟨hist.2,rfl⟩
  | some pair =>
      rw [visit] at hist
      exact Or.inl ⟨pair.1,pair.2,rfl,hist⟩

/-- A projected guide row checked against the memory the run kept at the
observation. The certificate's final action is the observation; the prefix is
replayed once to obtain both its endpoint and its choice memory. -/
def historySiteCheck (p : Program) (card : CardSite) (cert : Certificate) : Bool :=
  match (cert.history ++ cert.actions).getLast? with
  | some .advance =>
    validProfile p cert.names &&
    match withHistory p {names := cert.names} {}
        ((cert.history ++ cert.actions).dropLast) with
    | some (before,mem) =>
      (transition p before .advance == some cert.target) &&
      card.matches before .advance mem
    | none => false
  | _ => false

/-- Soundness of the projected history check: the record is a legal execution,
the observation holds under the memory accumulated at that step, and the memory
was produced by the run. The meaning of a positive or declared-skip row is the
`CardSite.matches_prior` decomposition; for a positive row the retained visit is
an option the run actually selected (`Recorded.visit_chosen`). -/
theorem historySiteCheck_sound {p : Program} {card : CardSite} {cert : Certificate}
    (h : historySiteCheck p card cert = true) :
    validProfile p cert.names = true ∧
    ∃ before mem,
      (cert.history ++ cert.actions).getLast? = some .advance ∧
      withHistory p {names := cert.names} {}
        ((cert.history ++ cert.actions).dropLast) = some (before,mem) ∧
      transition p before .advance = some cert.target ∧
      card.matches before .advance mem = true ∧
      Recorded p {names := cert.names} {} before mem ∧
      Reachable p {names := cert.names} before := by
  unfold historySiteCheck at h
  cases lastEq : (cert.history ++ cert.actions).getLast? with
  | none => simp [lastEq] at h
  | some act =>
    cases act with
    | advance =>
      simp only [lastEq] at h
      rw [Bool.and_eq_true] at h
      obtain ⟨valid,h⟩ := h
      cases run : withHistory p {names := cert.names} {}
          ((cert.history ++ cert.actions).dropLast) with
      | none => simp [run] at h
      | some pair =>
        obtain ⟨before,mem⟩ := pair
        simp only [run] at h
        rw [Bool.and_eq_true] at h
        obtain ⟨target,hit⟩ := h
        have rec := withHistory_sound run
        exact ⟨valid,before,mem,rfl,rfl,beq_iff_eq.mp target,hit,rec,rec.reachable⟩
    | choose i => simp [lastEq] at h
    | enter i => simp [lastEq] at h
    | interrupt => simp [lastEq] at h
    | answer b => simp [lastEq] at h

end Clannad
