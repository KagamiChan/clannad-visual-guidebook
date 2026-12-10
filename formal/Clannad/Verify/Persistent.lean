import Clannad.Persistent
import Clannad.Verify.Graph
import Clannad.Verify.Task

namespace Clannad.Verify
open Generated Solver Lean

/-- Check a changing write jointly with its guide card, including the scoped
card on the far side of a declared first-clear award. -/
def persistentEvidence (p : Program) (c : Catalog) (db : Corpus) (claim : PersistentClaim) :
    R Evidence := do
  if claim.bindings.isEmpty then throw "missing guide mapping for this persistent outcome"
  let mut mappedTried := 0
  let mut lastError : Option String := none
  if let some (id,hit) := db.mappedWrites[claim.change.cursor]? then
    mappedTried := mappedTried + 1
    match extract db p hit with
    | .error err => lastError := some err
    | .ok cert =>
      if claim.bindings.any (fun b => b.span == 1 && b.card == id && checkPersistent p c b cert) then
        return ⟨hit.stop⟩
      lastError := some "mapped persistent write rejected by the guide-card checker"
  -- A changing write supplies a candidate trace for either ordering of the
  -- write and its card. Replay that candidate before scanning other runs.
  let writeBindings := claim.bindings.filter (·.write.isSome)
  let checkRun := fun (trace : Trace) => Id.run do
    let total := trace.moves.foldl (fun n (_,k) => n+k) 0
    let moves := trace.slice 0 total
    for b in writeBindings do
      let some (cut,actions,target) := completionCut p c b b.goals trace.names moves | continue
      if checkPersistent p c b ⟨trace.names,[],actions,target⟩ then return some cut
    return none
  if !writeBindings.isEmpty then
    let some first := db.writes[claim.change.cursor]?
      | throw s!"no checked change to the persistent register ({claim.bindings.size} mapped bindings)"
    if let some trace := db.traces[first.trace]? then
      if let some cut := checkRun trace then return ⟨cut⟩
    for i in [:db.traces.size] do
      if first.trace == i then continue
      if let some cut := checkRun db.traces[i]! then return ⟨cut⟩
  let mut siteCandidates := 0
  for b in claim.bindings do
    for (path,_hit) in db.atSiteHits b.site.cursor do
      siteCandidates := siteCandidates + 1
      unless b.site.matches path.state .advance do continue
      let some next := path.step p .advance | continue
      let history := expand path.moves
      if checkPersistent p c b ⟨path.state.names,history,[.advance],next.state⟩ then
        return ⟨history.length+1⟩
  let summary := s!"{claim.bindings.size} mapped bindings, {mappedTried} mapped writes checked, {siteCandidates} site candidates seen"
  if !db.writes.contains claim.change.cursor then
    throw (appendLastError s!"no checked change to the persistent register ({summary})" lastError)
  throw (appendLastError s!"persistent register changed without a checked matching guide card ({summary})"
    lastError)

private def poolHits (db : Corpus) (cursors : List Cursor) : Array Hit := Id.run do
  let mut hits := #[]
  for cursor in cursors do
    for point in db.pool[cursor]?.getD #[] do hits := hits.push point.hit
  return hits

/-- Persistent outcome tasks: one search per claim whose sparse bindings are known. -/
def persistentTasks (p : Program) (c : Catalog) (_book : Array Guide.Section)
    (outcomes : Array PersistentClaim) (scope : VerifyOptions) : Array Task := Id.run do
  let mut work := #[]
  for claim in outcomes do
    unless scope.includes .persistent do break
    if claim.bindings.isEmpty then continue
    let histories := claim.bindings.toList.flatMap fun b =>
      (nodeHistorySites c (c.nodes[b.card]!)).toList
    work := work.push {
      key := ("persistentOutcome",claim.key)
      plans := claim.bindings.toList.map fun b => b.goals.map (·.observation)
      covered := fun db => (persistentEvidence p c db claim).isOk
      accepts := fun cert => claim.bindings.any (fun b => checkPersistent p c b cert)
      extend := true
      historySites := Std.HashSet.ofList histories
      indexed := some fun db => (db.mappedWrites[claim.change.cursor]?.toList.map (·.2)).toArray ++
        poolHits db (claim.bindings.toList.map (·.site.cursor))
      titleStateOnly := claim.bindings.all (fun b => !(sitesFor c b.card).any (·.fromSave)) }
  return work

def persistentFindings (p : Program) (c : Catalog) (outcomes : Array PersistentClaim) (corpus : Corpus)
    (proved : Proved) : Array Finding := Id.run do
  let mut rows := #[]
  for claim in outcomes do
    let evidence : R Evidence := match proved[("persistentOutcome",claim.key)]? with
      | some hit => .ok ⟨hit.stop⟩
      | none => persistentEvidence p c corpus claim
    rows := rows.push (result "persistentOutcome" claim.key (evidence.map (·.steps))
      "replayed the changing register and its mapped guide card")
  return rows

end Clannad.Verify
