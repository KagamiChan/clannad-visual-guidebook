import Clannad.Verify.Corpus
import Clannad.Verify.Task

namespace Clannad.Verify
open Solver

private def endingEntry (s : State) (entry : Option State) (a : Action) : Option State :=
  if a matches .enter _ | .interrupt then none
  else if s.cursor == some ⟨444,0⟩ then some s else entry

/-- Keep the most recent uninterrupted common-ending entry only for a
presentation check. Both modes produce the same starting state and choices. -/
structure EdgeStart where
  state : State
  choices : Choices
  entry : Option State := none

private def replayStart (p : Program) (names : NameMode) (history : List Action)
    (presentation : Bool) : Option EdgeStart := do
  unless presentation do
    let (s,m) ← withHistory p {names} {} history
    return ⟨s,m,none⟩
  let (s,m,entry) ← PackedReplay.track p (fun pos _ => PackedReplay.before pos ⟨444,0⟩)
    (fun s (m,entry) a => (recordChoice p m s a,endingEntry s entry a))
    {names} (({} : Choices),(none : Option State)) history
  return ⟨s,m,entry⟩

def traceInterval (p : Program) (db : Corpus) (h : Hit) (presentation : Bool) :
    R (Certificate × EdgeStart) := do
  let some run := db.traces[h.trace]? | throw "unknown trace"
  let history := run.slice 0 h.start
  let actions := run.slice h.start h.stop
  let some start := replayStart p run.names history presentation | throw "invalid trace interval"
  let some target := replay p start.state actions | throw "invalid trace interval"
  return (⟨run.names,history,actions,target⟩,start)

private def acceptedTrace (p : Program) (c : Catalog) (chapter : Guide.Section) (db : Corpus)
    (src dst : String) (presentation : Bool) : R (Certificate × EdgeStart × Hit) := do
  let hits := db.edgeHits chapter.sectionId src dst
  if hits.isEmpty then throw "unobserved successor"
  let idx := sectionIndex c chapter
  let mut lastError : Option String := none
  for hit in hits do
    match traceInterval p db hit presentation with
    | .error err => lastError := some err
    | .ok (cert,start) =>
      if edgeTarget p c chapter src dst idx cert.names start.state start.choices cert.actions ==
          some cert.target then return (cert,start,hit)
      lastError := some "interval rejected by direct successor checker"
  throw (appendLastError s!"all {hits.size} successor candidates rejected" lastError)

def edgeFromTrace (p : Program) (c : Catalog) (chapter : Guide.Section) (db : Corpus)
    (src dst : String) : R (Certificate × Hit) := do
  let (cert,_,hit) ← acceptedTrace p c chapter db src dst false
  return (cert,hit)

/-- Compare replay-derived successors against the declared graph, independently
of the forward loop over declarations. Exiting a section ends its observation. -/
def missingObserved (p : Program) (c : Catalog) (book : Array Guide.Section) (db : Corpus) :
    Array Finding := Id.run do
  let declared := Std.HashSet.ofList (book.toList.flatMap fun ch =>
    ch.edges.toList.map (fun e => (e.fromId,e.to)))
  let mut missing := #[]
  for ch in book do
    let idx := sectionIndex c ch
    for ((src,dst),hits) in db.edges[ch.sectionId]?.getD {} do
      if declared.contains (src,dst) then continue
      let some node := c.nodes[src]? | continue
      if node.kind == "quit" || node.terminal == some true || node.dateRole == some "exit" then continue
      unless c.sectionsByNode[dst]? == some ch.sectionId do continue
      if node.jumps.any (fun j => j.kind == .menuReturn &&
          j.target.sectionId == ch.sectionId && j.target.nodeId == dst) then continue
      for hit in hits do
        let .ok (cert,start) := traceInterval p db hit false | continue
        unless edgeTarget p c ch src dst idx cert.names start.state start.choices cert.actions ==
            some cert.target do continue
        missing := missing.push (finding "missingSuccessor" (src ++ " → " ++ dst) "ERROR"
          "the next guide observation on this run has no declared edge" (some hit.stop))
        break
  return missing.qsort (·.id < ·.id)

def pointAt (p : Program) (w : Guide.SourcePoint) : R Observation := do
  let pos ← atLine p (← sceneId w.scene) w.line
  let some i := p.fetch pos | throw "missing ending instruction"
  unless w.serial.isSome || w.asset.isSome do throw "ending witness missing serial or asset"
  if let some sn := w.serial then
    let some n := sn.toNat? | throw "invalid ending serial"
    unless i.op == .nar (some n) do throw "ending serial mismatch"
  if let some asset := w.asset then
    let .event (.background n) := i.op | throw "expected ending background"
    unless (String.mk (Nat.toDigits 16 n)).toLower == asset do throw "ending background mismatch"
  return ⟨pos,some .advance,none,none,0⟩

private def validateEndingFrom (p : Program) (c : Catalog) (e : Guide.Edge) (cert : Certificate)
    (startFor : Bool → Option EdgeStart) : R Unit := do
  let key := (c.nodes[e.to]?).bind (·.presentation)
  let some w := e.endingWitness | do
    if key.isSome then throw "missing source witness for a numbered common ending"
    return
  let cue ← pointAt p w
  if cue.cursor.scene != 444 then
    unless key.isNone && validProfile p cert.names && Epoch.sameRun.permits cert.actions &&
        (startFor false).any (fun start =>
          replayVisits p start.state [cue] cert.actions == some (cert.target,[])) do
      throw "ending cue missing in this interval"
    return
  let some xs := key.bind Ending.templateFor | throw "missing full ending presentation"
  let some ins := p.fetch cue.cursor | throw "unknown ending cue"
  let some start := startFor true | throw "illegal ending path"
  let some (s,entry) := PackedReplay.track p (fun pos _ => PackedReplay.before pos ⟨444,0⟩)
    endingEntry start.state start.entry cert.actions | throw "illegal ending path"
  let some entry := entry | throw "no common ending entry in this run"
  unless s == cert.target && s.cursor.isNone && Ending.checkEndingCard entry xs ins do
    throw "full presentation at the actual ending entry differs"

def validateEnding (p : Program) (c : Catalog) (e : Guide.Edge) (cert : Certificate) : R Unit :=
  validateEndingFrom p c e cert (replayStart p cert.names cert.history)

private def needsEntry (c : Catalog) (e : Guide.Edge) : Bool :=
  e.endingWitness.isSome && (c.nodes[e.to]?.bind (·.presentation)).isSome

private def validEndingEdgeFrom (p : Program) (c : Catalog) (ch : Guide.Section) (e : Guide.Edge)
    (idx : CardIndex) (cert : Certificate) (start : EdgeStart) : Bool :=
  edgeTarget p c ch e.fromId e.to idx cert.names start.state start.choices cert.actions ==
    some cert.target && (validateEndingFrom p c e cert (fun _ => some start)).isOk

def checkedEndingEdge (p : Program) (c : Catalog) (ch : Guide.Section) (e : Guide.Edge)
    (idx : CardIndex) (cert : Certificate) : Bool :=
  (replayStart p cert.names cert.history (needsEntry c e)).any
    (validEndingEdgeFrom p c ch e idx cert)

def checkedTraceEnding (p : Program) (c : Catalog) (ch : Guide.Section) (e : Guide.Edge)
    (idx : CardIndex) (db : Corpus) (hit : Hit) : Bool :=
  (traceInterval p db hit (needsEntry c e)).toOption.any fun (cert,start) =>
    validEndingEdgeFrom p c ch e idx cert start

/-- Edge IDs that occur more than once in one chapter. The report key is the
chapter and ID, so every colliding edge must be excluded before a witness can be
cached or reused. -/
private def duplicateEdgeIds (ch : Guide.Section) : Std.HashSet String := Id.run do
  let mut seen : Std.HashSet String := {}
  let mut duplicates : Std.HashSet String := {}
  for e in ch.edges do
    if seen.contains e.id then duplicates := duplicates.insert e.id
    else seen := seen.insert e.id
  return duplicates

def mappingFindings (c : Catalog) (ch : Guide.Section) : Array Finding :=
  (missingCards c ch).map fun id =>
    finding "cardMapping" id "EVIDENCE_GAP"
      s!"missing source mapping in {ch.sectionId} ({c.nodes[id]!.kind})" none

def graphFindings (p : Program) (c : Catalog) (ch : Guide.Section) (corpus : Corpus)
    (proved : Proved) : Array Finding := Id.run do
  let mut rows := mappingFindings c ch
  let declared := Std.HashSet.ofList (ch.edges.toList.map fun e => (e.fromId,e.to))
  for (src,dst) in c.menuPairs do
    if c.sectionsByNode[src]? == some ch.sectionId && !declared.contains (src,dst) then
      rows := rows.push (finding "menu" (src ++ " → " ++ dst) "ERROR" "game option has no successor edge" none)
  let duplicates := duplicateEdgeIds ch
  for e in ch.edges do
    let key := ch.sectionId ++ "/" ++ e.id
    -- A duplicate ID cannot identify one declared successor. Report every
    -- colliding edge with both endpoints before any proved witness is consulted.
    if duplicates.contains e.id then
      let conflicts := ch.edges.filter fun other => other.id == e.id &&
        (other.fromId != e.fromId || other.to != e.to)
      let detail := if conflicts.isEmpty then "another copy of the same endpoints"
        else String.intercalate ", " <| conflicts.toList.map fun other =>
          s!"{other.fromId} → {other.to}"
      rows := rows.push (finding "edge" key "ERROR"
        s!"duplicate edge id {e.id} in {ch.sectionId}: {e.fromId} → {e.to} conflicts with {detail}" none)
      continue
    let evidence : R Evidence := do
      if let some hit := proved[("edge",key)]? then return ⟨hit.stop⟩
      let some src := c.goals[e.fromId]? | throw s!"missing source anchor {e.fromId}"
      let some dst := c.goals[e.to]? | throw s!"missing target anchor {e.to}"
      unless src.any (fun a => dst.any (directCoverage c ch a ·)) do
        throw s!"incomplete intermediate card coverage in {ch.sectionId}"
      let (cert,start,_hit) ← acceptedTrace p c ch corpus e.fromId e.to (needsEntry c e)
      validateEndingFrom p c e cert (fun _ => some start)
      return ⟨cert.history.length+cert.actions.length⟩
    rows := rows.push (result "edge" key (evidence.map (·.steps)))
  return rows ++ missingObserved p c #[ch] corpus

def presentationFindings (c : Catalog) (book : Array Guide.Section) (edges : Array Finding)
    (localOnly : Bool) : Array Finding := Id.run do
  let mut rows := #[]
  let passedEdges := Std.HashSet.ofList <| edges.toList.filterMap fun f =>
    if f.kind == "edge" && f.status == "PASS" then some f.id else none
  for key in Ending.presentationKeys do
    let declared := book.toList.flatMap fun ch => ch.edges.toList.filterMap fun e =>
      if c.nodes[e.to]?.bind (·.presentation) == some key then some (ch.sectionId ++ "/" ++ e.id) else none
    if localOnly && declared.isEmpty then continue
    let proved := declared.any passedEdges.contains
    rows := rows.push (finding "endingPresentation" key (if proved then "PASS" else "EVIDENCE_GAP")
      (if proved then "replayed the full source presentation on its declared incoming edge"
      else if declared.isEmpty then "missing guide mapping for this distinct source presentation"
      else "no checked incoming edge for the full presentation") none)
  return rows

/-- Graph tasks for one chapter: each declared edge whose endpoints are mapped. -/
def graphTasks (p : Program) (c : Catalog) (ch : Guide.Section) (histories : Std.HashSet Cursor)
    (localHistory : Bool) (scope : VerifyOptions) : Array Task := Id.run do
  let mut work := #[]
  let standard := sectionIndex c ch
  let duplicates := duplicateEdgeIds ch
  for e in ch.edges do
    unless scope.includes .graph do break
    -- A duplicated key would let the first proved direction answer for every
    -- edge with the same ID. None of them may enter the proof cache.
    if duplicates.contains e.id then continue
    let some sources := c.goals[e.fromId]? | continue
    let some dests := c.goals[e.to]? | continue
    unless sources.any (fun a => dests.any (directCoverage c ch a ·)) do continue
    let idx := standard
    let .ok plans := objectives c [e.fromId,e.to] | continue
    let check := checkedEndingEdge p c ch e idx
    let hits := fun (db : Corpus) => db.edgeHits ch.sectionId e.fromId e.to
    let covered := fun db => (hits db).any (checkedTraceEnding p c ch e idx db)
    work := work.push {
      key := ("edge",ch.sectionId ++ "/" ++ e.id)
      plans := plans
      covered := covered
      accepts := check
      historySites := histories
      indexed := some hits
      titleStateOnly := localHistory }
  return work

/-- Production and report consumption share one jump id. A target reached by a
single jump keeps the historical id; equal-target jumps from one node carry
their position so their separate proofs cannot be exchanged. -/
def jumpKey (n : Guide.Node) (index : Nat) : String :=
  let dst := ((n.jumps[index]?).map (·.target.nodeId)).getD ""
  if (n.jumps.filter (·.target.nodeId == dst)).size > 1 then
    s!"{n.id} → {dst} #{index}"
  else s!"{n.id} → {dst}"

def jumpClaim (p : Program) (c : Catalog) (db : Corpus)
    (ch : Guide.Section) (n : Guide.Node) (j : Guide.Jump) : R Evidence := do
  checkRefSection c j.target
  let dst := c.nodes[j.target.nodeId]!
  if j.kind != .transition then
    let (cert,_hit) ← edgeFromTrace p c ch db n.id dst.id
    return ⟨cert.history.length+cert.actions.length⟩
  let hits := db.jumps[(n.id,dst.id)]?.getD #[]
  if hits.isEmpty then throw "unobserved jump"
  let mut lastError : Option String := none
  for hit in hits do
    match extract db p hit with
    | .error err => lastError := some err
    | .ok cert =>
      if checkEndpoints p c n.id dst.id cert then return ⟨hit.stop⟩
      lastError := some "jump candidate rejected by the endpoint checker"
  throw (appendLastError s!"all {hits.size} jump candidates rejected" lastError)

def jumpFindings (p : Program) (c : Catalog) (ch : Guide.Section) (corpus : Corpus)
    (proved : Proved) : Array Finding := Id.run do
  let mut rows := #[]
  for n in ch.nodes do
    for (index,j) in n.jumps.toList.enum do
      let key := jumpKey n index
      if (j.kind != .transition) != (j.target.sectionId == ch.sectionId) then
        rows := rows.push (finding "jump" key "ERROR" "jump kind disagrees with its target section" none)
        continue
      let evidence : R Evidence := do
        if let some hit := proved[("jump",key)]? then return ⟨hit.stop⟩
        unless c.goals.contains n.id do throw s!"missing jump source {n.id}"
        unless c.goals.contains j.target.nodeId do throw s!"missing jump target {j.target.nodeId}"
        jumpClaim p c corpus ch n j
      rows := rows.push (result "jump" key (evidence.map (·.steps)))
  return rows

/-- Jump tasks for cross-section transitions and retry edges. -/
def jumpTasks (p : Program) (c : Catalog) (ch : Guide.Section)
    (n : Guide.Node) (histories : Std.HashSet Cursor) (localHistory : Bool)
    (scope : VerifyOptions) : Array Task := Id.run do
  let mut work := #[]
  for (index,j) in n.jumps.toList.enum do
    unless scope.includes .jumps do break
    let dst := j.target.nodeId
    unless (checkRefSection c j.target).isOk do continue
    let key := ("jump",jumpKey n index)
    let covered : Corpus → Bool := fun db => (jumpClaim p c db ch n j).isOk
    let .ok goalPlans := objectives c [n.id,dst] | continue
    let check := if j.kind != .transition then acceptsEdge p c ch n.id dst (sectionIndex c ch)
      else checkEndpoints p c n.id dst
    let indexed : Option (Corpus → Array Hit) := if j.kind != .transition then
      some (fun db => db.edgeHits ch.sectionId n.id dst)
      else some (fun db => db.jumps[(n.id,dst)]?.getD #[])
    let localJump := if j.kind != .transition then localHistory else
      ![n.id,dst].any (fun id => (sitesFor c id).any (·.fromSave))
    work := work.push {
      key := key
      plans := goalPlans
      covered := covered
      accepts := check
      historySites := histories
      indexed := indexed
      titleStateOnly := localJump }
  return work

end Clannad.Verify
