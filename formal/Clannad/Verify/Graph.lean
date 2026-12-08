import Clannad.Verify.Corpus

namespace Clannad.Verify
open Solver

def edgeFromTrace (p : Program) (c : Catalog) (chapter : Guide.Section) (db : Corpus)
    (src dst : String) : R Certificate := do
  let hits := db.edgeHits chapter.sectionId src dst
  if hits.isEmpty then throw "unobserved successor"
  let idx := sectionIndex c chapter
  for hit in hits do
    let cert ← extract db p hit
    if acceptsEdge p c chapter src dst idx cert then return cert
  throw "interval rejected by direct successor checker"

def findEdge (p : Program) (c : Catalog) (ch : Guide.Section) (db : Corpus)
    (e : Guide.Edge) : R Certificate := do
  let some sources := c.goals[e.fromId]? | throw s!"missing source anchor {e.fromId}"
  let some dests := c.goals[e.to]? | throw s!"missing target anchor {e.to}"
  unless sources.any (fun a => dests.any (fun b => directCoverage c ch a b)) do
    throw s!"incomplete intermediate card coverage in {ch.sectionId}"
  if let .ok cert := edgeFromTrace p c ch db e.fromId e.to then return cert
  for a in sources do
    for seed in db.atSite a.cursor do
      if let .ok cert := directEdge p c ch e.fromId e.to seed 2000 then return cert
  directEdge p c ch e.fromId e.to {} 3000

/-- A drawn return link can land on the badge attached to the next menu.
Split the actual successor interval at that badge and replay both pieces. -/
def viaBadge (p : Program) (c : Catalog) (ch : Guide.Section) (src : Guide.Node) (dst : String)
    (cert : Certificate) : Bool := Id.run do
  for j in src.jumps do
    if j.target.sectionId != ch.sectionId then continue
    let some badge := c.nodes[j.target.nodeId]? | continue
    unless badge.kind == "title_badge" && badge.attachedTo == some dst &&
        j.toAnchor.any badge.anchors.contains && j.toPage.all (· == badge.page) do continue
    let sites := sitesFor c badge.id
    let some (start,m) := withHistory p {names := cert.names} {} cert.history | continue
    let mut state := start
    let mut mem := m
    for (i,a) in cert.actions.enum do
      let some next := transition p state a | return false
      if sites.any (fun o => o.matches state a mem) then
        let left := {cert with actions := cert.actions.take (i+1), target := next}
        let right := {cert with history := cert.history ++ cert.actions.take i, actions := cert.actions.drop i}
        if checkEndpoints p c src.id badge.id left &&
            acceptsEdge p c ch badge.id dst (sectionIndex c ch (some (badge.id,dst))) right then return true
      mem := recordChoice p mem state a
      state := next
  return false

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
      let some target := c.nodes[dst]? | continue
      if node.jumps.any (fun j => j.kind == "gotolink" && j.internal == some true &&
          j.target.sectionId == ch.sectionId && j.target.nodeId == dst &&
          j.toAnchor.all target.anchors.contains && j.toPage.all (· == target.page)) then continue
      for hit in hits do
        let .ok cert := extract db p hit | continue
        unless acceptsEdge p c ch src dst idx cert do continue
        if viaBadge p c ch node dst cert then continue
        missing := missing.push ⟨"missingSuccessor",src ++ " → " ++ dst,"ERROR",
          "the next guide observation on this run has no declared edge",some hit.stop⟩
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

def validateEnding (p : Program) (c : Catalog) (e : Guide.Edge) (cert : Certificate) : R Unit := do
  let key := (c.nodes[e.to]?).bind (·.presentation)
  let some w := e.endingWitness | do
    if key.isSome then throw "missing source witness for a numbered common ending"
    return
  let cue ← pointAt p w
  if cue.cursor.scene != 444 then
    unless key.isNone && checkCertificate p [cue] cert do throw "ending cue missing in this interval"
    return
  let some xs := key.bind Ending.templateFor | throw "missing full ending presentation"
  let some ins := p.fetch cue.cursor | throw "unknown ending cue"
  let mut s : State := {names := cert.names}
  let mut entry := none
  for a in cert.history ++ cert.actions do
    if s.cursor == some ⟨444,0⟩ then entry := some s
    if a matches .interrupt | .enter _ then entry := none
    let some next := transition p s a | throw "illegal ending path"
    s := next
  let some start := entry | throw "no common ending entry in this run"
  unless s == cert.target && s.cursor.isNone && Ending.checkEndingCard start xs ins do
    throw "full presentation at the actual ending entry differs"

def mappingFindings (c : Catalog) (ch : Guide.Section) : Array Finding :=
  (missingCards c ch).map fun id =>
    ⟨"cardMapping",id,"EVIDENCE_GAP",s!"missing source mapping in {ch.sectionId} ({c.nodes[id]!.kind})",none⟩

def graphFindings (p : Program) (c : Catalog) (ch : Guide.Section) (corpus : Corpus)
    (proved : Proved) : Array Finding := Id.run do
  let mut rows := mappingFindings c ch
  let declared := Std.HashSet.ofList (ch.edges.toList.map fun e => (e.fromId,e.to))
  for (src,dst) in c.menuPairs do
    if c.sectionsByNode[src]? == some ch.sectionId && !declared.contains (src,dst) then
      rows := rows.push ⟨"menu",src ++ " → " ++ dst,"ERROR","game option has no successor edge",none⟩
  for e in ch.edges do
    let key := ch.sectionId ++ "/" ++ e.id
    let evidence := do
      if let some count := proved[("edge",key)]? then return count
      let some src := c.goals[e.fromId]? | throw s!"missing source anchor {e.fromId}"
      let some dst := c.goals[e.to]? | throw s!"missing target anchor {e.to}"
      unless src.any (fun a => dst.any (directCoverage c ch a ·)) do
        throw s!"incomplete intermediate card coverage in {ch.sectionId}"
      let cert ← edgeFromTrace p c ch corpus e.fromId e.to
      validateEnding p c e cert
      return cert.history.length+cert.actions.length
    rows := rows.push (result "edge" key evidence)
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
    rows := rows.push ⟨"endingPresentation",key,if proved then "PASS" else "EVIDENCE_GAP",
      if proved then "replayed the full source presentation on its declared incoming edge"
      else if declared.isEmpty then "missing guide mapping for this distinct source presentation"
      else "no checked incoming edge for the full presentation",none⟩
  return rows

end Clannad.Verify
