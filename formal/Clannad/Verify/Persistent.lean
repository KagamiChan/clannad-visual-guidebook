import Clannad.Persistent
import Clannad.Verify.Graph

namespace Clannad.Verify
open Generated Solver Lean

/-- Replay the current playthrough and compare the guide's event and incoming
branch with the actual durable flag write, inventory debit and subsequent meeting. -/
def lightOutcome (p : Program) (c : Catalog) (book : Array Guide.Section) (path : Path)
    (sc : Nat) (spent : Bool) (met := spent) : R Nat := do
  let (flagLine,orbLine,meetingLine,arm,id) := if sc == 6429 then
    (413,414,543,"p53_box_6_3","p53_box_7_1") else (321,322,463,"p53_box_8_0","p53_box_9_0")
  let flag ← atLine p sc flagLine
  let orb ← atLine p sc orbLine
  let meeting ← atLine p sc meetingLine
  let some chapter := book.find? (·.sectionId == "nagisa/51") | throw "missing Nagisa chapter"
  unless chapter.edges.any (fun e => e.fromId == arm && e.to == id) do
    throw s!"missing declared light outcome {arm} → {id}"
  let some card := c.nodes[id]? | throw s!"missing light event {id}"
  let sites := (c.goals[id]?.getD #[]).map (mappedSite c card)
  unless sites.size == 1 && sites[0]!.site.cursor == orb do
    throw s!"{id} does not identify the inventory write at {sc}:{orbLine}"
  let some branch := c.nodes[arm]? | throw s!"missing light condition outcome {arm}"
  let guards := (c.goals[arm]?.getD #[]).map (mappedSite c branch)
  let mut s : State := {names := path.state.names}
  let mut mem := ({} : Choices)
  let mut events := (#[] : Array Nat)
  let watched := #[flag,orb,meeting] ++ guards.map (·.site.cursor)
  let mut steps := 0
  for (a,count) in path.moves.reverse do
    steps := steps+count
    let mut left := count
    while left > 0 do
      if a == .advance then
        if let some pos := s.cursor then
          let room := min left (p.narrationRoom pos)
          if room > 0 then
            let n := watched.foldl (fun n pc => PackedReplay.before pos pc n) room
            if n > 0 then
              s := s.afterNarrations pos n
              left := left-n
              continue
      let some t := transition p s a | throw "illegal action in hidden outcome witness"
      if a matches .enter _ then events := #[]
      if guards.any (fun g => g.matches s a mem) then events := events.push 0
      if s.cursor == some flag then
        unless s.regs.read ⟨.g,32⟩ == 0 && t.regs.read ⟨.g,32⟩ == 1 do throw "missing persistent spend flag"
        events := events.push 1
      if s.cursor == some orb then
        unless sites[0]!.matches s a mem && s.regs.read ⟨.g,0⟩ > 0 &&
            t.regs.read ⟨.g,0⟩ == s.regs.read ⟨.g,0⟩ - 1 do throw s!"{id}: missing orb debit"
        events := events.push 2
      if s.cursor == some meeting then
        unless s.regs.read ⟨.f,29⟩ == 0 && t.regs.read ⟨.f,29⟩ == 1 do throw "missing meeting event"
        events := events.push 3
      mem := recordChoice p mem s a
      s := t
      left := left-1
  unless s == path.state && events == ((if spent then #[0,1,2] else #[]) ++ (if met then #[3] else #[])) &&
      checkWitness p ⟨{names := path.state.names},expand path.moves,s⟩ do throw s!"{id}: wrong downstream events on the replay"
  return steps

def outcomeFinding (p : Program) (c : Catalog) (book : Array Guide.Section) (path : Path)
    (sc : Nat) (spent : Bool) (met := spent) (traces : List Nat := []) : Finding :=
  let key := s!"{sc}/light/{spent}/meeting/{met}"
  match lightOutcome p c book path sc spent met with
  | .ok steps => finding "hiddenOutcome" key "PASS"
      "verified the event card against both inventory writes and the meeting" (some steps) traces
  | .error msg => finding "hiddenOutcome" key "ERROR" msg none traces

/-- The physical debit, flag and meeting must all occur in the current
playthrough. An existing G32 from a previous entry cannot qualify a guide error. -/
def spendSequence (p : Program) : R (List Observation) := do
  let changed := fun sc line reg (before : Expr) => do
    let pos ← atLine p sc line
    let some (.set k value) := (p.fetch pos).map Instr.op | throw "missing source write"
    unless k == reg do throw "wrong register at light outcome"
    let expected := if k == ⟨.g,0⟩ then Expr.bin .sub (.read k) (.lit 1) else .lit 1
    return Observation.mk pos (some .advance) none (some (.bin .and before (.bin .eq value expected),true)) 0
  let once := fun k => Expr.bin .eq (.read k) (.lit 0)
  return [← changed 6729 321 ⟨.g,32⟩ (once ⟨.g,32⟩),
    ← changed 6729 322 ⟨.g,0⟩ (.bin .gt (.read ⟨.g,0⟩) (.lit 0)),
    ← changed 6729 463 ⟨.f,29⟩ (once ⟨.f,29⟩)]

private def inCurrentRun (p : Program) (goals : List Observation) (path : Path) : Bool :=
  let moves := expand path.moves
  let run := moves.reverse.takeWhile (fun a => !(a matches .enter _))
  checkCertificate p goals ⟨path.state.names,moves.take (moves.length-run.length),run.reverse,path.state⟩

def secondLightFinding (p : Program) (c : Catalog) (book : Array Guide.Section) (db : Corpus) : Finding := Id.run do
  let gap := fun msg => finding "hiddenOutcome" "6729/light/true/meeting/true" "EVIDENCE_GAP" msg none
  let .ok goals := spendSequence p | return gap "missing source mapping for the second debit and meeting"
  for (path,hit) in db.atSiteHits goals.getLast!.cursor do
    let some next := path.step p .advance | continue
    if inCurrentRun p goals next then return outcomeFinding p c book next 6729 true true [hit.trace]
  return gap "no checked second light debit and meeting in the current run"

def watchLight (p : Program) (idx : Tags) : Tags := Id.run do
  let .ok goals := spendSequence p | return idx
  let pos := goals.getLast!.cursor
  return idx.withSites (idx.sites.insert pos (idx.sites[pos]?.getD #[]))

/-- Check a changing write jointly with its guide card, including the scoped
card on the far side of a declared first-clear award. -/
def persistentEvidence (p : Program) (c : Catalog) (db : Corpus) (claim : PersistentClaim) :
    R Evidence := do
  if claim.bindings.isEmpty then throw "missing guide mapping for this persistent outcome"
  if let some (id,hit) := db.mappedWrites[claim.change.cursor]? then
    let cert ← extract db p hit
    if claim.bindings.any (fun b => b.span == 1 && b.card == id && checkPersistent p c b cert) then
      return ⟨hit.stop,[hit.trace]⟩
  for b in claim.bindings do
    for (path,hit) in db.atSiteHits b.site.cursor do
      unless b.site.matches path.state .advance do continue
      let some next := path.step p .advance | continue
      let history := expand path.moves
      if checkPersistent p c b ⟨path.state.names,history,[.advance],next.state⟩ then
        return ⟨history.length+1,[hit.trace]⟩
  if !db.writes.contains claim.change.cursor then throw "no checked change to the persistent register"
  throw "persistent register changed without a checked matching guide card"

def strategyInventories (p : Program) : Array (Bool × Observation) := Id.run do
  let .ok pos := atLine p 6428 4542 | return #[]
  return #[false,true].map fun empty =>
    let guard := Expr.bin .and (.bin .eq (.read ⟨.g,2⟩) (.lit 1))
      (.bin .and (.bin .eq (.read ⟨.g,32⟩) (.lit 0))
        (.bin (if empty then .eq else .gt) (.read ⟨.g,0⟩) (.lit 0)))
    (empty,⟨pos,some (.choose 0),none,some (guard,true),0⟩)

def persistentFindings (p : Program) (c : Catalog) (outcomes : Array PersistentClaim) (corpus : Corpus)
    (proved : Proved) : Array Finding := Id.run do
  let mut rows := #[]
  for claim in outcomes do
    let evidence := match proved[("persistentOutcome",claim.key)]? with
      | some hit => .ok (⟨hit.stop,[hit.trace]⟩ : Evidence)
      | none => persistentEvidence p c corpus claim
    rows := rows.push (resultEvidence "persistentOutcome" claim.key evidence
      "replayed the changing register and its mapped guide card")
  return rows

end Clannad.Verify
