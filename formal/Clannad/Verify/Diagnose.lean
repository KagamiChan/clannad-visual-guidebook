import Clannad.Report

namespace Clannad.Verify
open Generated Solver Lean

/-- Resolve the actual report row for a kind/id, using the same domain checker
that produced it. Rows without a search task are still real report rows. -/
private def locateRows (p : Program) (graph : Graph) (c : Catalog) (book : Array Guide.Section)
    (pages : Array Guide.Page) (menus : Array GameMenu) (claims : Array PersistentClaim)
    (idx : Tags) (db : Corpus) (proved : Proved) (kind : String) : IO (Array Finding) := do
  match kind with
  | "persistentOutcome" => return persistentFindings p c claims db proved
  | "choiceRef" | "includesSkipped" | "conditionRef" =>
    return ← historyFindings p c book db proved
  | "edge" | "cardMapping" | "menu" | "missingSuccessor" =>
    let mut rows := #[]
    for ch in book do rows := rows ++ graphFindings p c ch db proved
    return rows
  | "endingPresentation" =>
    let mut edges := #[]
    for ch in book do edges := edges ++ graphFindings p c ch db proved
    return presentationFindings c book edges false
  | "jump" | "comment.choiceRef" =>
    let mut rows := #[]
    for ch in book do rows := rows ++ jumpFindings p c book ch db proved
    return rows
  | "menuOption" => return menuFindings menus db
  | "hiddenOutcome" | "hiddenMenu" | "partner" =>
    let needMenus := kind == "hiddenMenu" || kind == "partner"
    let (_,_,rows) ← downstream p graph c book pages idx db false needMenus (kind == "hiddenOutcome")
    return rows
  | _ => return #[]

private def isStrategyHidden (pages : Array Guide.Page) (id : String) : Bool :=
  pages.any fun page => page.hiddenMenus.any fun m =>
    (sceneId m.scene).toOption == some 6428 &&
      m.choices.any fun opt => s!"{m.scriptMenuId}/{opt.index}" == id

/-- Windows may decode the argv arrow as replacement characters. Compare the
exact report-row id, or the same id with only its separator replaced. Other
spaces and the surrounding ids are untouched. -/
private def rowIdMatches (requested actual : String) : Bool :=
  let bad := String.singleton (Char.ofNat 0xFFFD)
  requested == actual ||
    requested == actual.replace " → " (" " ++ bad ++ bad ++ " ") ||
    requested == actual.replace " → " (" " ++ bad ++ " ")

private def reportTasks (tasks : Array Task) (pages : Array Guide.Page)
    (kind id : String) : Array Task := Id.run do
  let add := fun (selected : Array Task) (task : Task) =>
    if selected.any (·.key == task.key) then selected else selected.push task
  let mut selected : Array Task := #[]
  for task in tasks do
    if task.reportKey == (kind,id) || task.key == (kind,id) then selected := add selected task
  if kind == "hiddenOutcome" && id.startsWith "6429/light/" then
    let empty := id.endsWith "/empty"
    for task in tasks do
      if task.key == ("strategyInventory",toString empty) then selected := add selected task
  else if kind == "hiddenMenu" && isStrategyHidden pages id then
    for task in tasks do
      if task.key.1 == "strategyInventory" then selected := add selected task
  return selected

private def printPlan (task : Task) : IO Unit := do
  IO.println s!"  task {task.key.1}/{task.key.2} -> report {task.reportKey.1}/{task.reportKey.2}, {task.plans.length} plan(s)"
  for plan in task.plans do
    let goals := plan.toArray
    let first := goals[0]?.map (fun o => s!"{o.cursor.scene}:{o.cursor.pc}") |>.getD "?"
    let last := goals[goals.size-1]?.map (fun o => s!"{o.cursor.scene}:{o.cursor.pc}") |>.getD "?"
    IO.println s!"    goals {goals.size}: start {first}, target {last}"

private def printIndexSample (p : Program) (db : Corpus) (task : Task) : IO Unit := do
  let hits := task.indexed.map (· db) |>.getD #[]
  if hits.isEmpty then
    IO.println "  indexed candidates: 0"
  else
    IO.println s!"  indexed candidates: {hits.size}"
    for hit in hits.take 5 do
      let verdict := match extract db p hit with
        | .error err => s!"replay error: {err}"
        | .ok cert => if task.accepts cert then "accepted" else s!"rejected by {task.key.1} checker"
      IO.println s!"    trace {hit.trace} [{hit.start},{hit.stop}) -> {verdict}"

private def stopReason (diag : SearchDiag) (found : Bool) : String :=
  if found then "found"
  else if diag.missingGoal then
    s!"missingGoal ({diag.missingGoalReason.getD "goal cursor absent from the graph"})"
  else if diag.hitPoppedLimit then "popped limit"
  else if diag.hitExpandedLimit then "expanded limit"
  else if diag.titleFrontierLimited then "title frontier limit"
  else "exhausted"

private def printHit (p : Program) (db : Corpus) (hit : Hit) : IO Unit := do
  match traceInterval p db hit false with
  | .error err => IO.println s!"    trace {hit.trace} [{hit.start},{hit.stop}) -> replay error: {err}"
  | .ok (cert,_) => IO.println s!"    trace {hit.trace} [{hit.start},{hit.stop}) -> {cert.actions.length} actions"

private def printHits (p : Program) (db : Corpus) (hits : Array Hit) : IO Unit := do
  for hit in hits.take 5 do printHit p db hit
  if hits.size > 5 then IO.println s!"    ... {hits.size-5} more hit(s)"

private def printDirect (p : Program) (c : Catalog) (book : Array Guide.Section)
    (claims : Array PersistentClaim) (db : Corpus) (kind id : String) : IO Unit := do
  match kind with
  | "persistentOutcome" =>
    match claims.find? (·.key == id) with
    | none => IO.println s!"  no persistent claim named {id}"
    | some claim =>
      let mapped := db.mappedWrites[claim.change.cursor]?.map (fun (card,_) => card) |>.getD "none"
      IO.println s!"  change {claim.change.cursor.scene}:{claim.change.cursor.pc}, bindings {claim.bindings.size}, observed write {db.writes.contains claim.change.cursor}, mapped write {mapped}"
      for b in claim.bindings do
        IO.println s!"    binding card {b.card}, site {b.site.cursor.scene}:{b.site.cursor.pc}, span {b.span}, site candidates {(db.atSite b.site.cursor).size}"
  | "choiceRef" | "conditionRef" =>
    match c.nodes[id]? with
    | none => IO.println s!"  no guide node named {id}"
    | some n =>
      IO.println s!"  node {n.id} ({n.kind}) in {c.sectionsByNode[id]?.getD "?"}"
      if let some ref := n.choiceRef then IO.println s!"    choiceRef {ref.sectionId}/{ref.nodeId}"
      if let some ref := n.conditionRef then IO.println s!"    conditionRef {ref.sectionId}/{ref.nodeId}"
      for goal in c.goals[id]?.getD #[] do
        if goal.branch.isSome then
          IO.println s!"    guard {goal.cursor.scene}:{goal.cursor.pc}, checkpoint candidates {(db.atSite goal.cursor).size}"
  | "edge" =>
    let some ch := book.find? (fun ch => id.startsWith (ch.sectionId ++ "/")) |
      IO.println s!"  no chapter owns edge {id}"
      return
    let eid := id.drop (ch.sectionId.length+1)
    match ch.edges.find? (·.id == eid) with
    | none => IO.println s!"  no declared edge {eid} in {ch.sectionId}"
    | some e =>
      let isBadge := c.nodes[e.fromId]?.any (·.kind == "title_badge")
      let hits := if isBadge then db.jumps[(e.fromId,e.to)]?.getD #[]
        else db.edgeHits ch.sectionId e.fromId e.to
      let index := if isBadge then "jump" else "chapter-edge"
      IO.println s!"  declared {ch.sectionId}/{e.id}: {e.fromId} -> {e.to}, {hits.size} {index} hit(s)"
      printHits p db hits
  | "missingSuccessor" =>
    let parts := id.splitOn " → "
    match parts with
    | [src,dst] =>
      match c.sectionsByNode[src]? with
      | none => IO.println s!"  no section maps source {src}"
      | some sectionId =>
        match book.find? (·.sectionId == sectionId) with
        | none => IO.println s!"  no chapter {sectionId} owns {id}"
        | some ch =>
          let hits := (db.edges[ch.sectionId]?.getD {})[(src,dst)]?.getD #[]
          let declared := ch.edges.any (fun e => e.fromId == src && e.to == dst)
          IO.println s!"  observed edge {src} -> {dst} in {ch.sectionId}, declared {declared}, {hits.size} hit(s)"
          printHits p db hits
    | _ => IO.println s!"  malformed missingSuccessor id {id}"
  | "jump" =>
    let mut found := false
    for ch in book do
      for n in ch.nodes do
        for (index,j) in n.jumps.toList.enum do
          if jumpKey n index == id then
            found := true
            let dst := j.target.nodeId
            let hits := if j.kind == "retry" then db.edgeHits ch.sectionId n.id dst
              else if (j.toAnchor.bind (returnKey (j.toPage.getD 0))).isSome then
                (db.activities[dst]?.getD #[]).map (·.2)
              else db.jumps[(n.id,dst)]?.getD #[]
            IO.println s!"  jump {id}: {n.id} ({n.kind}) -> {dst}, retry {j.kind == "retry"}, {hits.size} hit(s)"
            printHits p db hits
    unless found do IO.println s!"  no jump key {id} in the guide"
  | _ => pure ()

def diagnose (kind id : String) (opts : VerifyOptions)
    (book : Array Guide.Section) (pages : Array Guide.Page) : IO Unit := do
  let p := program
  let c ← IO.ofExcept (catalog p book pages)
  let claims ← IO.ofExcept (persistentClaims p book c)
  let menus := gameMenus p
  let idx := watchLight p (tags p book c)
  let tasks := workItems p book c claims menus {}
  let graph := idx.graph p
  let db ← match opts.corpus with
    | some file => Corpus.read p idx file
    | none => seedCorpus p idx
  let source := match opts.corpus with
    | some file => file.toString
    | none => "fresh seed corpus"
  IO.println s!"Diagnose {kind} {id} on {db.traces.size} traces ({source})."
  let (proved,indexed) ← replayProofsDetailed p tasks db
  let rows ← locateRows p graph c book pages menus claims idx db proved kind
  let matched := rows.filter fun f => f.kind == kind && rowIdMatches id f.id
  if matched.isEmpty then
    IO.println s!"No {kind} {id} report row on this corpus."
    return
  let resolvedId := matched[0]!.id
  for row in matched do
    let steps := row.steps.map (fun n => s!", {n} steps") |>.getD ""
    IO.println s!"[{row.status}] {row.kind} {row.id}: {row.message}{steps}"
  printDirect p c book claims db kind resolvedId
  let selected := reportTasks tasks pages kind resolvedId
  if selected.isEmpty then
    IO.println "No search task for this report row (direct domain evidence only)."
    return
  for task in selected do
    printPlan task
    printIndexSample p db task
    let (diag,found) := diagnoseTask p graph task db
    let (indexedTried,indexedRejected) := indexed[task.reportKey]?.getD (diag.indexedHitsTried,0)
    let diag := {diag with indexedHitsTried := indexedTried, checkerRejections := diag.checkerRejections+indexedRejected}
    IO.println s!"  single solve: {stopReason diag found.isSome}; rootsTried {diag.rootsTried}; maxStage {diag.maxStage.1}/{diag.maxStage.2}; expanded {diag.expandedStates}"
    IO.println s!"  indexedHitsTried {diag.indexedHitsTried}; checkerRejections {diag.checkerRejections}; checker {diag.checker.getD "-"}"
    if let some sample := diag.sampleRejection then
      IO.println s!"  sampleRejection: {sample}"
    if let some (path,cut,stop) := found then
      IO.println s!"  found witness: {stop} steps, cut {cut}, final cursor {repr path.state.cursor}"

end Clannad.Verify
