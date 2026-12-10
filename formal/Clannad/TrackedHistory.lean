import Clannad.CardReplay

namespace Clannad.Verify

/-- A declaration reads the latest qualifying visit, including visits to an
unclaimed arm of the same menu. Each query occupies one slot at every cut. -/
structure VisitQuery where
  options : Array Observation
  visit : Option (State × Nat) := none

def VisitQuery.project (opts : Array Observation) (m : Choices) : VisitQuery :=
  ⟨opts,lastVisit opts m.current⟩

def VisitQuery.step (q : VisitQuery) (s : State) (a : Action) : VisitQuery :=
  match a,s.cursor with
  | .enter _,_ => {q with visit := none}
  | .choose i,some _ =>
    if q.options.any (fun o => ({o with action := none} : Observation).matches s a) then
      {q with visit := some (s,i)}
    else q
  | _,_ => q

def VisitQuery.selected (q : VisitQuery) :=
  q.visit.any fun (s,i) => q.options.any fun o => o.matches s (.choose i)

private theorem VisitQuery.step_project (opts : Array Observation) (m : Choices)
    (s : State) (a : Action) :
    (project opts m).step s a = project opts (recordChoice p m s a) := by
  cases a <;> cases cur : s.cursor <;>
    simp [step,project,recordChoice,cur,lastVisit,List.find?_cons,-Array.any_eq_true] <;>
    split <;> simp_all [-Array.any_eq_true] <;> split <;> first | rfl | simp_all

structure TrackedHistory where
  prior : VisitQuery
  excluded : List VisitQuery

def TrackedHistory.project (opts : Array Observation) (excluded : Array (Array Observation))
    (m : Choices) : TrackedHistory :=
  ⟨VisitQuery.project opts m,excluded.toList.map (VisitQuery.project · m)⟩

def TrackedHistory.step (s : State) (h : TrackedHistory) (a : Action) : TrackedHistory :=
  match a with
  | .enter _ | .choose _ => ⟨h.prior.step s a,h.excluded.map (·.step s a)⟩
  | _ => h

def TrackedHistory.allowed (h : TrackedHistory) :=
  h.excluded.all fun q => !q.options.isEmpty && !q.selected

theorem TrackedHistory.allowed_project (opts excluded m) :
    (project opts excluded m).allowed = allowsHistory excluded m := by
  simp [project,allowed,allowsHistory,VisitQuery.selected,VisitQuery.project,List.all_map,
    Array.all_toList,Function.comp_def]

private theorem TrackedHistory.step_project (opts excluded m s a) :
    step s (project opts excluded m) a = project opts excluded (recordChoice p m s a) := by
  have allSteps : (project opts excluded (recordChoice p m s a)) =
      ⟨(VisitQuery.project opts m).step s a,
        (excluded.toList.map (VisitQuery.project · m)).map (·.step s a)⟩ := by
    simp [project,VisitQuery.step_project (p := p),List.map_map,Function.comp_def]
  rw [allSteps]
  cases a <;> simp [step,project,VisitQuery.step,List.map_map,Function.comp_def]

/-- Resume from a VM cut with just the declaration's retained visits. -/
def TrackedHistory.run (p : Program) (s : State) (h : TrackedHistory) :
    List Action → Option (State × TrackedHistory)
  | [] => some (s,h)
  | a :: rest => (transition p s a).bind fun u => run p u (step s h a) rest

/-- For arbitrary incoming VM state and history, the resumed record is exactly
the declaration's projection of full legal replay, including rejection. -/
theorem TrackedHistory.run_sound (p : Program) (opts excluded m s acts) :
    run p s (project opts excluded m) acts =
      (withHistory p s m acts).map (fun (u,mem) => (u,project opts excluded mem)) := by
  induction acts generalizing m s with
  | nil => rfl
  | cons a rest ih =>
    cases ht : transition p s a <;> simp [run,withHistory,ht,step_project (p := p),ih]

/-- Freeze the declaration's latest visit at a legal guard action. The guard
can precede a VM-state merge, so later inputs must not change this observation. -/
structure GuardVisit where
  latest : Option (State × Nat)

/-- An incoming record at a VM cut. A guard observation remains available
until another matching guard or a play boundary. -/
structure GuardHistory where
  choices : TrackedHistory
  observed : Option GuardVisit := none

/-- Execute the VM action once. Its event transformer can be applied to each
incoming history when distinct prefixes have the same full VM state. -/
def guardFrame (p : Program) (g : Observation) (s : State) (a : Action) :
    Option (State × (GuardHistory → GuardHistory)) := do
  let t ← transition p s a
  let matchesGuard := g.matches s a
  return (t,fun h =>
    let observed := if matchesGuard then
        if h.choices.allowed && !h.choices.prior.options.isEmpty then
          some ⟨h.choices.prior.visit⟩ else none
      else if s.cursor.isNone || t.cursor.isNone then none else h.observed
    ⟨TrackedHistory.step s h.choices a,observed⟩)

/-- Project the full choice memory at this cut and at the last matching guard. -/
def GuardHistory.project (opts : Array Observation) (excluded : Array (Array Observation)) (m : Choices) (lastGuard : Option Choices) : GuardHistory :=
  ⟨TrackedHistory.project opts excluded m,lastGuard.bind fun prior =>
    if allowsHistory excluded prior && !opts.isEmpty then
      some ⟨lastVisit opts prior.current⟩ else none⟩

/-- A shared VM step works for every incoming history. The full-trace
specification remembers the entire choice log as it was at the last guard. -/
theorem guardFrame_sound {p g s a t update}
    (frame : guardFrame p g s a = some (t,update)) (opts excluded m lastGuard) :
    transition p s a = some t ∧
    update (GuardHistory.project opts excluded m lastGuard) =
      GuardHistory.project opts excluded (recordChoice p m s a)
        (if g.matches s a then some m else
          if s.cursor.isNone || t.cursor.isNone then none else lastGuard) := by
  cases st : transition p s a with
  | none => simp [guardFrame,st] at frame
  | some u =>
    simp only [guardFrame,st,Option.bind_some,Option.some.injEq,Prod.mk.injEq] at frame
    obtain ⟨rfl,rfl⟩ := frame
    refine ⟨rfl,?_⟩
    simp only [GuardHistory.project,TrackedHistory.step_project (p := p),TrackedHistory.allowed_project]
    split <;> simp_all [TrackedHistory.project,VisitQuery.project] <;> split <;> rfl

def TrackedHistory.observe (p : Program) (g : Observation) (s : State) (a : Action)
    (target : State) (h : TrackedHistory) : Option GuardVisit := do
  let (t,update) ← guardFrame p g s a
  if t == target then (update ⟨h,none⟩).observed else none

def GuardVisit.supports (v : GuardVisit) (chosen : Observation) (skip : Bool) : Bool :=
  match v.latest with
  | none => skip
  | some (s,i) => !skip && chosen.matches s (.choose i)

theorem TrackedHistory.observe_sound {p g s a target opts excluded m v}
    (hit : observe p g s a target (project opts excluded m) = some v) :
    g.matches s a = true ∧ transition p s a = some target ∧
    allowsHistory excluded m = true ∧ opts.isEmpty = false ∧
    v.latest = lastVisit opts m.current := by
  cases st : transition p s a with
  | none => simp [observe,guardFrame,st] at hit
  | some t =>
    by_cases targetEq : t = target
    · subst t
      by_cases matched : g.matches s a = true
      · simp only [observe,guardFrame,st,Option.bind_some,beq_self_eq_true,guard,
          pure,bind,Option.bind,matched,if_true,allowed_project] at hit
        split at hit
        next ok =>
          cases hit
          simpa [project,VisitQuery.project,matched] using ok
        next => contradiction
      · simp [observe,guardFrame,st,matched,ite_self] at hit
    · simp [observe,guardFrame,st,targetEq,guard] at hit

private def runPacked (p : Program) :=
  PackedReplay.track p (fun _ _ room => room) TrackedHistory.step

@[csimp] theorem TrackedHistory.run_eq_packed : TrackedHistory.run = runPacked := by
  funext p s h acts
  exact (PackedReplay.track_eq (run p) (fun _ _ => rfl) (fun _ _ _ _ => rfl)
    (fun _ _ _ => Nat.le_refl _) (fun _ _ _ _ _ => rfl) s h acts).symm

end Clannad.Verify
