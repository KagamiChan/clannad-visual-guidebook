import Clannad.GuideHistory
import Clannad.Verify.Graph
import Clannad.Verify.Task

namespace Clannad.Verify
open Generated Solver Lean

/-- Production and report consumption share one jump id. A target reached by a
single jump keeps the historical id; equal-target jumps from one node carry
their position so their separate proofs cannot be exchanged. -/
def jumpKey (n : Guide.Node) (index : Nat) : String :=
  let dst := ((n.jumps[index]?).map (·.target.nodeId)).getD ""
  if (n.jumps.filter (·.target.nodeId == dst)).size > 1 then
    s!"{n.id} → {dst} #{index}"
  else s!"{n.id} → {dst}"

/-- Resolve both anchor names and both destinations of an event expansion. -/
def pairedEntry (c : Catalog) (detail : Guide.Node) (back : Guide.Jump) : R Guide.Node := do
  checkRefSection c back.target
  let main := c.nodes[back.target.nodeId]!
  let some anchor := back.toAnchor | throw "missing return anchor"
  unless main.anchors.contains anchor && back.toPage == some main.page do throw "wrong main card anchor"
  let some sid := c.sectionsByNode[detail.id]? | throw "unknown event section"
  let #[out] := main.jumps.filter (fun j => j.target.sectionId == sid &&
    (c.nodes[j.target.nodeId]?).any (fun b => entranceMatches main b j anchor)) |
    throw "expected one matching event entrance"
  checkRefSection c out.target
  return c.nodes[out.target.nodeId]!

/-- Check the enclosing main-card successor as a single same-run certificate.
Within that exact interval the expansion must open before its detail is seen. -/
private def checksActivityFrom (p : Program) (c : Catalog) (main : Guide.Section) (master badge detail dst : String)
    (cert : Certificate) (s : State) (m : Choices) : Bool := Id.run do
  unless main.edges.any (fun e => e.fromId == master && e.to == dst) do return false
  unless edgeTarget p c main master dst (sectionIndex c main) cert.names s m cert.actions == some cert.target do
    return false
  let mut state := s
  let mut mem := m
  let mut opened := false
  let entries := sitesFor c badge
  let details := sitesFor c detail
  let masters := sitesFor c master
  let successors := sitesFor c dst
  let length := cert.actions.length
  let mut i := 0
  for a in cert.actions do
    let atEntry := entries.filter fun b => b.matches state a mem && (i != 0 ||
      masters.any (fun m => m.matches state a mem && m.site.order ≤ b.site.order))
    if details.any (fun d => d.matches state a mem &&
        (opened || atEntry.any (fun b => b.site.order ≤ d.site.order)) &&
        (i+1 < length || successors.any (fun t => t.matches state a mem && d.site.order ≤ t.site.order))) then
      return true
    opened := opened || !atEntry.isEmpty
    let some next := transition p state a | return false
    mem := recordChoice p mem state a
    state := next
    i := i + 1
  return false

def checksActivity (p : Program) (c : Catalog) (main : Guide.Section) (master badge detail dst : String)
    (cert : Certificate) : Bool :=
  (withHistory p {names := cert.names} {} cert.history).any fun (s,m) =>
    checksActivityFrom p c main master badge detail dst cert s m

def eventReturn (p : Program) (c : Catalog) (book : Array Guide.Section) (db : Corpus)
    (detail : Guide.Node) (j : Guide.Jump) : R Evidence := do
  let badge ← pairedEntry c detail j
  let some main := book.find? (·.sectionId == j.target.sectionId) | throw "missing main section"
  let candidates := db.activities[j.target.nodeId]?.getD #[]
  if candidates.isEmpty then throw "no observed activity candidate for this event return"
  for (dst,hit) in candidates do
    let (cert,start) ← traceInterval p db hit false
    if checksActivityFrom p c main j.target.nodeId badge.id detail.id dst cert start.state start.choices then
      return ⟨hit.stop⟩
  throw s!"all {candidates.size} activity candidates rejected by the same-activity checker"

def jumpClaim (p : Program) (c : Catalog) (book : Array Guide.Section) (db : Corpus)
    (ch : Guide.Section) (n : Guide.Node) (j : Guide.Jump) : R Evidence := do
  checkRefSection c j.target
  let dst := c.nodes[j.target.nodeId]!
  unless j.toAnchor.all dst.anchors.contains && j.toPage.all (· == dst.page) do
    throw "jump does not name an anchor on its destination"
  if (j.toAnchor.bind (returnKey (j.toPage.getD 0))).isSome then return ← eventReturn p c book db n j
  if j.kind == "retry" then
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

def commentOptionFinding (p : Program) (c : Catalog) (db : Corpus) (key : String)
    (ref : Guide.Ref) : Finding :=
  match liveOptions p c ref with
  | .error why => finding "comment.choiceRef" key "ERROR" why none
  | .ok opts => result "comment.choiceRef" key (do
      let some h := db.optionCards[ref.nodeId]? | throw "no checked visit to the referenced option"
      let cert ← extract db p h
      let goals := (c.goals[ref.nodeId]?.getD #[]).filter fun o =>
        opts.any fun (pos,i) => o.cursor == pos && o.action == some (.choose i)
      unless goals.any (fun o => checkCertificate p [o] cert) && checkEndpoints p c ref.nodeId ref.nodeId cert do
        throw "referenced option failed replay in its guide context"
      return h.stop) s!"checked the physical option named by {ref.nodeId}"

def jumpFindings (p : Program) (c : Catalog) (book : Array Guide.Section) (ch : Guide.Section) (corpus : Corpus)
    (proved : Proved) : Array Finding := Id.run do
  let mut rows := #[]
  for n in ch.nodes do
    for (index,j) in n.jumps.toList.enum do
      let key := jumpKey n index
      let evidence : R Evidence := do
        if let some hit := proved[("jump",key)]? then return ⟨hit.stop⟩
        unless c.goals.contains n.id do throw s!"missing jump source {n.id}"
        unless c.goals.contains j.target.nodeId do throw s!"missing jump target {j.target.nodeId}"
        jumpClaim p c book corpus ch n j
      rows := rows.push (result "jump" key (evidence.map (·.steps)))
    for (gi,g) in (n.comment.bind (·.optionGroups) |>.getD #[]).toList.enum do
      for (ci,choice) in g.choices.toList.enum do
        let key := s!"{n.id}/{gi}/{ci}"
        rows := rows.push (commentOptionFinding p c corpus key choice.choiceRef)
  return rows

/-- Jump tasks for one node, including event returns and retry edges. -/
def jumpTasks (p : Program) (c : Catalog) (book : Array Guide.Section) (ch : Guide.Section)
    (n : Guide.Node) (histories : Std.HashSet Cursor) (localHistory : Bool)
    (scope : VerifyOptions) : Array Task := Id.run do
  let mut work := #[]
  for (index,j) in n.jumps.toList.enum do
    unless scope.includes .jumps do break
    let dst := j.target.nodeId
    if !(checkRefSection c j.target).isOk || !(c.nodes[dst]?).any (fun d =>
      j.toAnchor.all d.anchors.contains && j.toPage.all (· == d.page)) then continue
    let key := ("jump",jumpKey n index)
    let covered : Corpus → Bool := fun db => (jumpClaim p c book db ch n j).isOk
    if (j.toAnchor.bind (returnKey (j.toPage.getD 0))).isSome then
      let .ok badge := pairedEntry c n j | continue
      let some main := book.find? (·.sectionId == j.target.sectionId) | continue
      for e in main.edges.filter (·.fromId == dst) do
        if !(missingCards c main).isEmpty then continue
        let ids := [dst,badge.id] ++ (if badge.id == n.id then [] else [n.id]) ++ [e.to]
        let .ok goalPlans := objectives c ids | continue
        work := work.push {
          key := key
          plans := goalPlans
          covered := covered
          accepts := checksActivity p c main dst badge.id n.id e.to
          historySites := histories
          indexed := some (fun db => (db.activities[dst]?.getD #[]).map (·.2))
          titleStateOnly := !main.nodes.any (usesSchoolSave c) && ![badge.id,n.id].any
            (fun id => (sitesFor c id).any (·.fromSave)) }
    else
      let .ok goalPlans := objectives c [n.id,dst] | pure ()
      let check := if j.kind == "retry" then acceptsEdge p c ch n.id dst (sectionIndex c ch)
        else checkEndpoints p c n.id dst
      let indexed : Option (Corpus → Array Hit) := if j.kind == "retry" then
        some (fun db => db.edgeHits ch.sectionId n.id dst)
        else some (fun db => db.jumps[(n.id,dst)]?.getD #[])
      let localJump := if j.kind == "retry" then localHistory else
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
