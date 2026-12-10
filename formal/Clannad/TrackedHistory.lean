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

/-- Replay a continuation once from a common VM state, updating each incoming
history with the same guard event at every step. -/
def GuardHistory.run (p : Program) (g : Observation) (s : State) (hs : List GuardHistory) :
    List Action → Option (State × List GuardHistory)
  | [] => some (s,hs)
  | a :: rest => do
    let (t,update) ← guardFrame p g s a
    run p g t (hs.map update) rest

/-- Reference replay with the complete menu log and its snapshot at the last
matching guard. Each incoming prefix supplies its own pair of logs. -/
def GuardHistory.fullRun (p : Program) (g : Observation) (s : State)
    (logs : List (Choices × Option Choices)) : List Action → Option (State × List (Choices × Option Choices))
  | [] => some (s,logs)
  | a :: rest => do
    let t ← transition p s a
    let logs := logs.map fun (m,lastGuard) =>
      (recordChoice p m s a, if g.matches s a then some m else
        if s.cursor.isNone || t.cursor.isNone then none else lastGuard)
    fullRun p g t logs rest

/-- The retained guard at the end of an arbitrary shared continuation agrees
with full replay for every incoming prefix, in order, including illegal runs. -/
theorem GuardHistory.run_sound (p g opts excluded s logs acts) :
    let projectLog := fun (m,lastGuard) => project opts excluded m lastGuard
    run p g s (logs.map projectLog) acts =
      (fullRun p g s logs acts).map (fun (t,ls) => (t,ls.map projectLog)) := by
  induction acts generalizing s logs with
  | nil => rfl
  | cons a rest ih =>
    cases frame : guardFrame p g s a with
    | none =>
      cases st : transition p s a <;> simp_all [run,fullRun,guardFrame]
    | some pair =>
      obtain ⟨t,update⟩ := pair
      have step := (guardFrame_sound frame opts excluded {} none).1
      simp only [run,frame,fullRun,step,Option.bind_some]
      simpa [List.map_map,Function.comp_def, fun m last => (guardFrame_sound frame opts excluded m last).2] using
        ih t (logs.map fun (m,last) => (recordChoice p m s a, if g.matches s a then some m else
          if s.cursor.isNone || t.cursor.isNone then none else last))

private def guardStep (p : Program) (g : Observation) (s : State)
    (hs : List GuardHistory) (a : Action) :=
  (guardFrame p g s a).map fun (t,update) => (t,hs.map update)

private def packedGuardRun (p : Program) (g : Observation) :=
  PackedReplay.run p false (fun pos _ room => PackedReplay.before pos g.cursor room)
    (guardStep p g) (fun s hs => some (s,hs)) (guardStep p g)

/-- Packed narration may skip only the span strictly before the watched guard. -/
@[csimp] theorem GuardHistory.run_eq_packed : GuardHistory.run = packedGuardRun := by
  funext p g s hs acts
  apply Eq.symm
  apply PackedReplay.run_eq (run p g) (fun _ _ => rfl)
  · intro u records a
    cases frame : guardFrame p g u a <;> simp [run,guardStep,frame]
  · intro u records a b tail
    cases frame : guardFrame p g u a <;> simp [run,guardStep,frame]
  · intro u records pos i bound tail _
    have ne : (⟨pos.scene,pos.pc+i⟩ : Cursor) ≠ g.cursor := PackedReplay.before_ne bound
    have move := PackedReplay.advance p u (Nat.lt_of_lt_of_le bound PackedReplay.before_le)
    simp only [run,guardFrame,move,Option.bind_some]
    simp [Observation.matches,State.afterNarrations,ne,TrackedHistory.step]

def TrackedHistory.observe (p : Program) (g : Observation) (s : State) (a : Action)
    (target : State) (h : TrackedHistory) : Option GuardVisit := do
  let (t,[record]) ← GuardHistory.run p g s [⟨h,none⟩] [a] | none
  if t == target then record.observed else none

def GuardVisit.supports (v : GuardVisit) (chosen : Observation) (skip : Bool) : Bool :=
  match v.latest with
  | none => skip
  | some (s,i) => !skip && chosen.matches s (.choose i)

/-- Read the visit captured at the guard under the declaration's skip policy.
A missing guard cannot establish a skipped menu. -/
def checkChoiceGuardHistory (h : GuardHistory) (chosen : Observation) (includesSkipped : Bool) :
    Option GuardVisit :=
  h.observed.filter fun visit =>
    visit.supports chosen false || (includesSkipped && visit.supports chosen true)

/-- The verdict on a retained observation is the declaration's predicate on
the full menu log from that guard, including exclusions and skip ownership. -/
theorem checkChoiceGuardHistory_sound (opts excluded m last chosen includesSkipped) :
    (checkChoiceGuardHistory (GuardHistory.project opts excluded m last) chosen includesSkipped).isSome =
      last.any fun log => allowsHistory excluded log && !opts.isEmpty &&
        match lastVisit opts log.current with
        | none => includesSkipped
        | some (s,i) => chosen.matches s (.choose i) := by
  cases last with
  | none => rfl
  | some log =>
    cases allow : allowsHistory excluded log <;> cases empty : opts.isEmpty <;>
      cases visit : lastVisit opts log.current <;>
      simp [checkChoiceGuardHistory,GuardHistory.project,GuardVisit.supports,allow,empty,visit,
        Option.filter] <;> split <;> simp_all

theorem TrackedHistory.observe_sound {p g s a target opts excluded m v}
    (hit : observe p g s a target (project opts excluded m) = some v) :
    g.matches s a = true ∧ transition p s a = some target ∧
    allowsHistory excluded m = true ∧ opts.isEmpty = false ∧
    v.latest = lastVisit opts m.current := by
  cases st : transition p s a with
  | none => simp [observe,GuardHistory.run,guardFrame,st] at hit
  | some t =>
    by_cases targetEq : t = target
    · subst t
      by_cases matched : g.matches s a = true
      · simp only [observe,GuardHistory.run,guardFrame,st,Option.bind_some,beq_self_eq_true,guard,
          pure,bind,Option.bind,List.map_cons,List.map_nil,matched,if_true,allowed_project] at hit
        split at hit
        next ok =>
          cases hit
          simpa [project,VisitQuery.project,matched] using ok
        next => contradiction
      · simp [observe,GuardHistory.run,guardFrame,st,matched,ite_self] at hit
    · simp [observe,GuardHistory.run,guardFrame,st,targetEq,guard] at hit

private def runPacked (p : Program) :=
  PackedReplay.track p (fun _ _ room => room) TrackedHistory.step

@[csimp] theorem TrackedHistory.run_eq_packed : TrackedHistory.run = runPacked := by
  funext p s h acts
  exact (PackedReplay.track_eq (run p) (fun _ _ => rfl) (fun _ _ _ _ => rfl)
    (fun _ _ _ => Nat.le_refl _) (fun _ _ _ _ _ => rfl) s h acts).symm

end Clannad.Verify
