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
  if let some (id,hit) := db.mappedWrites[claim.change.cursor]? then
    let cert ← extract db p hit
    if claim.bindings.any (fun b => b.span == 1 && b.card == id && checkPersistent p c b cert) then
      return ⟨hit.stop⟩
  for b in claim.bindings do
    for (path,_hit) in db.atSiteHits b.site.cursor do
      unless b.site.matches path.state .advance do continue
      let some next := path.step p .advance | continue
      let history := expand path.moves
      if checkPersistent p c b ⟨path.state.names,history,[.advance],next.state⟩ then
        return ⟨history.length+1⟩
  if !db.writes.contains claim.change.cursor then throw "no checked change to the persistent register"
  throw "persistent register changed without a checked matching guide card"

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
      plans := claim.bindings.toList.map (·.goals)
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
