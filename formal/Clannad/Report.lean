import Clannad.Persistent
import Clannad.Basketball
import Clannad.Successors
import Clannad.Hidden
import Clannad.Generated.Reachability
import Lean.Data.Json.Printer

namespace Clannad.Verify
open Generated Solver Lean

structure Finding where
  kind : String
  id : String
  status : String
  message : String
  steps : Option Nat := none
  deriving ToJson, FromJson, Inhabited

structure Report where
  results : Array Finding := #[]
  deriving ToJson, FromJson, Inhabited

def Report.count (r : Report) (status : String) := (r.results.filter (·.status == status)).size

structure Tag where
  sectionId : String
  card : CardSite
  opens : List (String × String) := []
  badge : Bool := false
  destinations : Array String := #[]
  deriving Inhabited

abbrev Tags := Std.HashMap Cursor (Array Tag)

private def returnKey (page : Nat) (anchor : String) : Option String := do
  let pre := s!"p{page}_ret"
  guard (anchor.startsWith pre && anchor.length > pre.length)
  return anchor.drop pre.length

private def entranceMatches (main badge : Guide.Node) (out : Guide.Jump) (anchor : String) : Bool :=
  main.anchors.contains anchor && badge.kind == "title_badge" && out.toPage == some badge.page &&
    (returnKey main.page anchor).any fun key =>
      let name := s!"p{badge.page}_{key}"
      out.toAnchor == some name && badge.anchors.contains name

def tags (book : Array Guide.Section) (c : Catalog) : Tags := Id.run do
  let mut index : Tags := {}
  for ch in book do
    for n in ch.nodes do
      let opens := n.jumps.toList.filterMap fun j => do
        let badge ← c.nodes[j.target.nodeId]?
        guard (c.sectionsByNode[badge.id]? == some j.target.sectionId &&
          n.anchors.any (entranceMatches n badge j))
        return (j.target.sectionId,badge.id)
      let dests := (n.jumps.filter fun j => j.kind != "retry" &&
        (j.toAnchor.bind (returnKey (j.toPage.getD 0))).isNone).map (·.target.nodeId)
      for o in c.goals[n.id]?.getD #[] do
        index := index.insert o.cursor ((index[o.cursor]?.getD #[]).push
          ⟨ch.sectionId,mappedSite c n o,opens,n.kind == "title_badge",dests⟩)
  return index

structure Hit where
  start : Nat
  stop : Nat
  trace : Nat
  deriving Inhabited, ToJson

/-- Only histories that can affect a choice claim at this instruction split
an otherwise identical game state. Menus and unrelated sites use the empty key. -/
structure Checkpoint where
  path : Path
  memory : Choices
  origins : List (Option (Cursor × Nat))
  deriving Inhabited

def originsAt (cards : Array Tag) (mem : Choices) := cards.toList.flatMap fun t =>
  let visits := if t.card.fromSave then mem.loaded.getD [] else mem.current
  let origin := fun opts history => (lastVisit opts history).bind fun (s,i) => s.cursor.map (·,i)
  (t.card.prior.toList.map (origin · visits)) ++
    (t.card.excludedChoices.toList.map (origin · mem.current))

structure Corpus where
  traces : Array (Array Action) := #[]
  activities : Std.HashMap String (Array (String × Hit)) := {}
  edges : Std.HashMap (String × String) Hit := {}
  pool : Std.HashMap Cursor (Array Checkpoint) := {}
  jumps : Std.HashMap (String × String) Hit := {}
  titles : Array Path := #[{}]
  seenChoices : Std.HashSet (Cursor × Nat) := {}
  optionCards : Std.HashMap String Hit := {}
  writes : Std.HashMap Cursor Hit := {}
  mappedWrites : Std.HashMap Cursor (String × Hit) := {}
  deriving Inhabited

def Corpus.atSite (db : Corpus) (pos : Cursor) : Array Path :=
  (db.pool[pos]?.getD #[]).map (·.path)

/-- Index the actual ordered observations of a replay. Title entry starts a new
run. The checker replays each reported interval with the chapter's own card set. -/
def Corpus.add (db : Corpus) (p : Program) (byPC : Tags) (path : Path) : R Corpus := Id.run do
  let moves := (expand path.moves).toArray
  let trace := db.traces.size
  let mut db := {db with traces := db.traces.push moves}
  let mut pending : List (String × String × String) := []
  let mut departures : Std.HashMap String (List (String × Nat × Nat)) := {}
  let mut mainCards : Std.HashSet String := {}
  let mut last : Std.HashMap String (Array String × Nat) := {}
  let mut current : Path := {}
  let mut mem : Choices := {}
  let mut dirty := false
  for i in [:moves.size] do
    let a := moves[i]!
    let s := current.state
    if a matches .enter _ then
      last := {}
      pending := []
      departures := {}
      unless db.titles.any (·.state == s) do db := {db with titles := db.titles.push current}
    if let some pos := s.cursor then
      -- Only a persistent write can change the next title during a run.
      if dirty then
        if let some restart := current.step p .interrupt then
          unless db.titles.any (·.state == restart.state) do
            db := {db with titles := db.titles.push restart}
          dirty := false
      let cards := byPC[pos]?.getD #[]
      -- End the previous detail instance only on a real entrance. Another
      -- main-card observation before the badge cancels the pending expansion.
      if !cards.isEmpty then
        let hits := cards.filter (fun t => t.card.matches s a mem)
        for t in hits do
          if (t.card.site.action matches some (.choose _)) && !db.optionCards.contains t.card.id then
            db := {db with optionCards := db.optionCards.insert t.card.id ⟨i,i+1,trace⟩}
          for dst in t.destinations do
            if !db.jumps.contains (t.card.id,dst) then
              let prev := (departures[dst]?.getD []).filter (·.1 != t.card.id)
              departures := departures.insert dst ((t.card.id,i,t.card.site.order)::prev)
        for t in hits do
          for (src,start,level) in departures[t.card.id]?.getD [] do
            if (start < i || level < t.card.site.order || t.sectionId != (hits.find? (·.card.id == src)).get!.sectionId) &&
                !db.jumps.contains (src,t.card.id) then
              db := {db with jumps := db.jumps.insert (src,t.card.id) ⟨start,i+1,trace⟩}
        pending := pending.filter fun (main,_,_) => !hits.any (fun t => !t.badge && t.sectionId == main)
        for t in hits do
          for (sid,badge) in t.opens do pending := (t.sectionId,sid,badge)::pending
        for (_,sid,id) in pending do
          if hits.any (fun t => t.badge && t.card.id == id) then last := last.erase sid
        pending := pending.filter fun (_,_,id) => !hits.any (fun t => t.badge && t.card.id == id)
      let isMenu := a matches .choose _
      if isMenu || (a matches .answer _) || byPC.contains pos then
        let points := db.pool[pos]?.getD #[]
        let origins := originsAt cards mem
        if !points.any (fun x => x.path.state == s && x.origins == origins) then
          db := {db with pool := db.pool.insert pos (points.push ⟨current,mem,origins⟩)}
      if let .choose n := a then db := {db with seenChoices := db.seenChoices.insert (pos,n)}
      for level in (cards.toList.map (·.card.site.order)).eraseDups.mergeSort (· ≤ ·) do
        let mut groups : Std.HashMap String (Array String) := {}
        for t in cards do
          if !t.badge && t.card.site.order == level && t.card.matches s a mem then
            if !t.opens.isEmpty then mainCards := mainCards.insert t.card.id
            let ids := groups[t.sectionId]?.getD #[]
            unless ids.contains t.card.id do groups := groups.insert t.sectionId (ids.push t.card.id)
        for (ch,ids) in groups do
          if let some (sources,startIndex) := last[ch]? then
            if let #[src] := sources then
              if let #[dst] := ids then
                if mainCards.contains src then
                  let visits := db.activities[src]?.getD #[]
                  db := {db with activities := db.activities.insert src (visits.push (dst,⟨startIndex,i+1,trace⟩))}
                if !db.edges.contains (src,dst) then
                  db := {db with edges := db.edges.insert (src,dst) ⟨startIndex,i+1,trace⟩}
          last := last.insert ch (ids,i)
    let some t := current.step p a | return .error s!"illegal action at trace {trace} step {i}"
    if let some pos := s.cursor then
      if let some (.set slot _) := (p.fetch pos).map Instr.op then
        if slot.bank == .g && s.regs.read slot != t.state.regs.read slot then
          dirty := true
          let hit : Hit := ⟨i,i+1,trace⟩
          unless db.writes.contains pos do db := {db with writes := db.writes.insert pos hit}
          unless db.mappedWrites.contains pos do
            if let some tag := (byPC[pos]?.getD #[]).find? (fun tag => tag.card.matches s a mem) then
              db := {db with mappedWrites := db.mappedWrites.insert pos (tag.card.id,hit)}
    mem := recordChoice p mem s a
    current := t
  unless current.state == path.state do return .error "corpus endpoint disagrees with replay"
  if current.state.cursor.isNone && !db.titles.any (·.state == current.state) then
    db := {db with titles := db.titles.push current}
  return .ok db

def extract (db : Corpus) (p : Program) (h : Hit) : R Certificate := do
  let some run := db.traces[h.trace]? | throw "unknown trace"
  let history := (run.extract 0 h.start).toList
  let actions := (run.extract h.start h.stop).toList
  let some target := replay p {} (history ++ actions) | throw "invalid trace interval"
  return ⟨.steamDefault,history,actions,target⟩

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
def checksActivity (p : Program) (c : Catalog) (main : Guide.Section) (master badge detail dst : String)
    (cert : Certificate) : Bool := Id.run do
  unless main.edges.any (fun e => e.fromId == master && e.to == dst) &&
      acceptsEdge p c main master dst (sectionIndex c main) cert do return false
  let some (s,m) := withHistory p {names := cert.names} {} cert.history | return false
  let mut state := s
  let mut mem := m
  let mut opened := false
  let entries := sitesFor c badge
  let details := sitesFor c detail
  let masters := sitesFor c master
  let successors := sitesFor c dst
  let some trace := replayTrace p s cert.actions | return false
  let length := cert.actions.length
  if trace.length != length then return false
  for (i,((pc,ins),a)) in (trace.zip cert.actions).enum do
    if state.cursor != some pc then return false
    let atEntry := entries.filter fun b => b.matches state a mem && (i != 0 ||
      masters.any (fun m => m.matches state a mem && m.site.order ≤ b.site.order))
    if details.any (fun d => d.matches state a mem &&
        (opened || atEntry.any (fun b => b.site.order ≤ d.site.order)) &&
        (i+1 < length || successors.any (fun t => t.matches state a mem && d.site.order ≤ t.site.order))) then
      return true
    opened := opened || !atEntry.isEmpty
    let some next := execute p state pc ins.op a | return false
    mem := recordChoice p mem state a
    state := next
  return false

def eventReturn (p : Program) (c : Catalog) (book : Array Guide.Section) (db : Corpus)
    (detail : Guide.Node) (j : Guide.Jump) : R Nat := do
  let badge ← pairedEntry c detail j
  let some main := book.find? (·.sectionId == j.target.sectionId) | throw "missing main section"
  for (dst,hit) in db.activities[j.target.nodeId]?.getD #[] do
    let cert ← extract db p hit
    if checksActivity p c main j.target.nodeId badge.id detail.id dst cert then return hit.stop
  throw "missing same-activity entry, detail and main successor"

def edgeFromTrace (p : Program) (c : Catalog) (chapter : Guide.Section) (db : Corpus)
    (src dst : String) : R Certificate := do
  let some hit := db.edges[(src,dst)]? | throw "unobserved successor"
  let cert ← extract db p hit
  let idx := sectionIndex c chapter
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
  for ((src,dst),_) in db.edges do
    if declared.contains (src,dst) then continue
    let some node := c.nodes[src]? | continue
    if node.kind == "quit" || node.terminal == some true || node.dateRole == some "exit" then continue
    let some sid := c.sectionsByNode[src]? | continue
    unless c.sectionsByNode[dst]? == some sid do continue
    let some ch := book.find? (·.sectionId == sid) | continue
    if let .ok cert := edgeFromTrace p c ch db src dst then
      let some target := c.nodes[dst]? | continue
      if node.jumps.any (fun j => j.kind == "gotolink" && j.internal == some true &&
          j.target.sectionId == sid && j.target.nodeId == dst &&
          j.toAnchor.all target.anchors.contains && j.toPage.all (· == target.page)) then continue
      if viaBadge p c ch node dst cert then continue
      missing := missing.push ⟨"missingSuccessor",src ++ " → " ++ dst,"ERROR",
        "the next guide observation on this run has no declared edge",some (cert.history.length+cert.actions.length)⟩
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

def result (kind id : String) (r : R Nat) (message := "replayed from the fresh title") : Finding := match r with
  | .ok n => ⟨kind,id,"PASS",message,some n⟩
  | .error e => ⟨kind,id,"EVIDENCE_GAP",e,none⟩

/-- A skipped menu has no selected arm. Two historical answers can therefore
describe the same bypass, but only within the same question, guard and history. -/
private def skipSiblings (p : Program) (c : Catalog) (ch : Guide.Section) (n : Guide.Node) :
    Array Guide.Node := Id.run do
  let .ok (opts,guards) := historyAnchors p c n | return #[]
  let parents := ch.edges.filter (·.to == n.id) |>.map (·.fromId)
  let sites := fun (xs : Array Observation) => xs.map fun o => {o with action := none}
  return ch.nodes.filter fun other => Id.run do
    if other.id == n.id || other.choiceRef.isNone ||
        !ch.edges.any (fun e => e.to == other.id && parents.contains e.fromId &&
          (c.nodes[e.fromId]?).any (·.kind == "condition")) then return false
    let .ok (os,gs) := historyAnchors p c other | return false
    return opts != os && sites opts == sites os && guards == gs &&
      usesSchoolSave c n == usesSchoolSave c other && excludedOptions c n == excludedOptions c other

def skipFinding (p : Program) (c : Catalog) (ch : Guide.Section) (n : Guide.Node)
    (explicit skipped : R Nat) : Option Finding := Id.run do
  let declared := n.includesSkipped == some true
  let both := explicit >>= fun _ => skipped
  let .ok count := skipped | return if declared then some (result "includesSkipped" n.id both) else none
  let siblings := skipSiblings p c ch n
  let marked := fun (node : Guide.Node) => node.routeBadges.any fun b =>
    b.effect == "untrigger" && b.key == "not-triggered"
  let err := fun msg => some (Finding.mk "includesSkipped" n.id "ERROR" msg (some count))
  if declared then
    if siblings.any (·.includesSkipped == some true) then
      return err "multiple historical answers claim the same checked bypass"
    if !marked n && siblings.any marked then
      return err "the checked bypass belongs to the sibling with the guide's skipped-menu badge"
    return some (result "includesSkipped" n.id both)
  if !marked n && siblings.any (fun other => marked other || other.includesSkipped == some true) then
    return none
  if explicit.isOk || marked n then
    return err (if usesSchoolSave c n then "the loaded school run skipped the referenced menu"
      else "the guard also matches with no visit to the referenced menu in this run")
  return none

private def mappingFindings (c : Catalog) (ch : Guide.Section) : Array Finding :=
  (missingCards c ch).map fun id =>
    ⟨"cardMapping",id,"EVIDENCE_GAP",s!"missing source mapping in {ch.sectionId} ({c.nodes[id]!.kind})",none⟩

private def commentOptionFinding (p : Program) (c : Catalog) (db : Corpus) (key : String)
    (ref : Guide.Ref) : Finding :=
  match liveOptions p c ref with
  | .error why => ⟨"comment.choiceRef",key,"ERROR",why,none⟩
  | .ok opts => result "comment.choiceRef" key (do
      let some h := db.optionCards[ref.nodeId]? | throw "no checked visit to the referenced option"
      let cert ← extract db p h
      let goals := (c.goals[ref.nodeId]?.getD #[]).filter fun o =>
        opts.any fun (pos,i) => o.cursor == pos && o.action == some (.choose i)
      unless goals.any (fun o => checkCertificate p [o] cert) && checkEndpoints p c ref.nodeId ref.nodeId cert do
        throw "referenced option failed replay in its guide context"
      return h.stop) s!"checked the physical option named by {ref.nodeId}"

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
  let mut s : State := {}
  let mut mem := ({} : Choices)
  let mut events := (#[] : Array Nat)
  let moves := expand path.moves
  for a in moves do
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
  unless s == path.state && events == ((if spent then #[0,1,2] else #[]) ++ (if met then #[3] else #[])) &&
      checkWitness p ⟨{},moves,s⟩ do throw s!"{id}: wrong downstream events on the replay"
  return moves.length

def outcomeFinding (p : Program) (c : Catalog) (book : Array Guide.Section) (path : Path)
    (sc : Nat) (spent : Bool) (met := spent) : Finding :=
  let key := s!"{sc}/light/{spent}/meeting/{met}"
  match lightOutcome p c book path sc spent met with
  | .ok steps => ⟨"hiddenOutcome",key,"PASS","verified the event card against both inventory writes and the meeting",some steps⟩
  | .error msg => ⟨"hiddenOutcome",key,"ERROR",msg,none⟩

/-- The physical debit, flag and meeting must all occur in the current
playthrough. An existing G32 from a previous entry cannot qualify a guide error. -/
private def spendSequence (p : Program) : R (List Observation) := do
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

private def secondLightFinding (p : Program) (c : Catalog) (book : Array Guide.Section) (db : Corpus) : Finding := Id.run do
  let gap := fun msg => Finding.mk "hiddenOutcome" "6729/light/true/meeting/true" "EVIDENCE_GAP" msg none
  let .ok goals := spendSequence p | return gap "missing source mapping for the second debit and meeting"
  for path in db.atSite goals.getLast!.cursor do
    let some next := path.step p .advance | continue
    if inCurrentRun p goals next then return outcomeFinding p c book next 6729 true
  return gap "no checked second light debit and meeting in the current run"

def watchLight (p : Program) (idx : Tags) : Tags := Id.run do
  let .ok goals := spendSequence p | return idx
  let pos := goals.getLast!.cursor
  return idx.insert pos (idx[pos]?.getD #[])

def hiddenCoverage (p : Program) (c : Catalog) (menuPages : Array Guide.Page) (byPC : Tags)
    (initial : Corpus) (book : Array Guide.Section) : R (Corpus × Array Finding) := do
  let mut db := initial
  let mut records := #[]
  let mut seen : Std.HashSet (Cursor × Nat) := {}
  let mut arms := (← misaeArms p) ++ (← bookArms p)
  for j in localJoins do
    let localRuns ← localArms p j
    localAgreement p c j localRuns
    arms := arms ++ localRuns
  for arm in arms do
    for opt in arm.decisions do seen := seen.insert opt
    db ← db.add p byPC arm.path
  let strategy ← atLine p 6428 4542
  let empty ← gain p {} 2
  unless empty.state.regs.read ⟨.g,0⟩ == 0 do throw "expected the Fuko clear with an empty inventory"
  let emptyPaths ← hiddenLightPathsFrom p empty
  for (i,path) in emptyPaths.toList.enum do
    db ← db.add p byPC path
    let finding := outcomeFinding p c book path 6429 false (i == 1)
    records := records.push {finding with id := finding.id ++ "/empty"}
  let paths ← hiddenLightPathsFrom p (← gain p empty 4)
  for (index,path) in paths.toList.enum do
    db ← db.add p byPC path
    records := records.push (outcomeFinding p c book path 6429 (index == 1))
    seen := seen.insert (strategy,index)
  -- Reuse the persistent title immediately before the fork's run to reach the
  -- other April 29 script. Its visually identical event has a separate guide card.
  let tape := expand paths[0]!.moves
  let before := tape.reverse.dropWhile (fun a => !(a matches .enter _))
  let prefixMoves := before.drop 1 |>.reverse
  let some title := replay p {} prefixMoves | throw "invalid persistent title prefix"
  let seed := Path.mk title (prefixMoves.foldl (fun ms a => push ms a) [])
  let route ← [(6421,379),(424,43),(6425,2109),(6426,1935),(6727,114),(6729,463)].mapM
    fun (scene,line) => do return Observation.mk (← atLine p scene line) none none none 0
  let (_,other) ← search p route seed
  db ← db.add p byPC other
  records := records.push (outcomeFinding p c book other 6729 true)
  for page in menuPages do
    for m in page.hiddenMenus do
      let pos ← atLine p (← sceneId m.scene) m.menuLine
      for opt in m.choices do
        unless seen.contains (pos,opt.index) do throw s!"{m.scriptMenuId}/{opt.index}: unexplored branch"
        records := records.push ⟨"hiddenMenu",s!"{m.scriptMenuId}/{opt.index}","PASS",
          "replayed from a shared legal menu state to the downstream outcome",none⟩
  return (db,records)

set_option compiler.extract_closed false in
def testHidden (sections : Array Guide.Section) (pages : Array Guide.Page) : IO Unit := do
  let c ← IO.ofExcept (catalog program sections pages)
  let (db,items) ← IO.ofExcept (hiddenCoverage program c pages (watchLight program (tags sections c)) {} sections)
  for item in items do
    unless item.status == "PASS" do throw (IO.userError s!"{item.id}: {item.message}")
  for (sc,trace,id) in [(6429,db.traces.size-2,"p53_box_7_1"),(6729,db.traces.size-1,"p53_box_9_0")] do
    let moves := db.traces[trace]!.toList
    let some t := replay program {} moves | throw (IO.userError "invalid hidden trace")
    let path := Path.mk t (moves.foldl (fun ms a => push ms a) [])
    let changed := {c with goals := c.goals.erase id}
    let missing := sections.map fun ch => {ch with edges := ch.edges.filter (·.to != id)}
    unless (outcomeFinding program changed sections path sc true).status == "ERROR" &&
        (outcomeFinding program c missing path sc true).status == "ERROR" do
      throw (IO.userError s!"{id}: missing mapped light outcome or incoming edge passed")
  let cutLight := sections.map fun ch => {ch with edges := ch.edges.filter fun e =>
    !(e.fromId == "p53_box_8_0" && e.to == "p53_box_9_0")}
  unless (secondLightFinding program c sections db).status == "PASS" &&
      (secondLightFinding program c cutLight db).status == "ERROR" &&
      (secondLightFinding program c cutLight {}).status == "EVIDENCE_GAP" do
    throw (IO.userError "second light report lost the distinction between a missing trace and a missing edge")
  let removed := sections.map fun ch => {ch with edges := ch.edges.filter fun e =>
    !(e.fromId == "p26_box_8_0" && e.to == "p26_box_9_0")}
  let baseline := missingObserved program c sections db
  let mutation := missingObserved program c removed db
  for f in baseline do IO.println s!"{f.kind}: {f.id}"
  let date ← IO.ofExcept (atLine program 425 11)
  let gunfight ← IO.ofExcept (atLine program 425 984)
  let mut witnessed := false
  for path in db.atSite gunfight do
    let mut run : State := {}
    let mut entry := false
    for a in expand path.moves do
      if a matches .enter _ then entry := false
      if run.cursor == some date then
        if (sitesFor c "p23_box_0_0").any (fun o => o.site.matches run a) then
          throw (IO.userError "gunfight's April 25 appeared as the public chapter entry")
        entry := true
      let some next := transition program run a | throw (IO.userError "invalid gunfight prefix")
      run := next
    if entry && run == path.state then witnessed := true
  unless witnessed do throw (IO.userError "missing real gunfight counterexample at 0425:984")
  for pair in [("p3_box_20_0","p3_box_0_0"),("p24_box_0_0","p24_box_0_1"),("p47_box_0_0","p47_box_0_1"),
      ("p5_box_14_1","p6_box_2_0"),("p5_box_18_0","p6_box_2_0"),
      ("p6_box_1_0","p6_box_8_1"),("p6_box_3_0","p6_box_0_0")] do
    if db.edges.contains pair then
      throw (IO.userError s!"illustration or wrong date accepted as a successor: {pair.1} → {pair.2}")
  unless (mutation.filter (fun f => !baseline.any (·.id == f.id))).map (·.id) ==
      #["p26_box_8_0 → p26_box_9_0"] do
    throw (IO.userError "deleted Misae clear edge missing from reverse audit")
  IO.println s!"{(items.filter (·.kind == "hiddenMenu")).size} hidden menu arms and {(items.filter (·.kind == "hiddenOutcome")).size} light outcomes checked."

def affectionTest (p : Program) (c : Catalog) : R Unit := do
  let root ← menuCheckpoint p 4505 184 [(4415,382),(4417,907),(4418,1180),(4420,1060),(424,187)]
  let loc ← atLine p 4505 753
  let some (.test (.bin .or _ threshold) _) := (p.fetch loc).map Instr.op
    | throw "expected the confession or affection test"
  for i in [0,1] do
    let some chosen := root.step p (.choose i) | throw "invalid confession choice"
    let (cert,_) ← search p [⟨loc,some .advance,none,none,0⟩] chosen
    let some (state,mem) := withHistory p {} {} cert.history | throw "illegal confession history"
    let hit := fun id => (sitesFor c id).any (fun card => card.matches state .advance mem)
    let low := threshold.eval state.regs != 0
    unless cert.actions == [.advance] && hit "p42_box_3_0" == (i == 0) &&
        hit "p42_box_4_0" == (i == 0 && low) && hit "p42_box_4_1" == (i == 0 && !low) do
      throw s!"4505:184/{i}: affection cards disagree with the actual nested test"

private def eventWriterTest : IO Unit := do
  let flag : Slot := ⟨.f,1⟩
  let other : Slot := ⟨.f,2⟩
  let test := Expr.bin .or (.read flag) (.read other)
  let scene := Scene.mk 1 #[] (.flat #[⟨1,.set flag (.lit 1)⟩,⟨2,.test test 2⟩,⟨3,.returnmenu⟩])
  let p := Program.mk [scene] #[⟨0,1,.lit 1⟩] ⟨.g,0⟩ #[] #[]
  let writer : Observation := ⟨⟨1,0⟩,some .advance,none,none,0⟩
  let target := {writer with cursor := ⟨1,1⟩}
  let some sensitive := sensitiveGuard test flag target 1 | throw (IO.userError "missing sensitive register")
  let moves := [.enter 0,.advance,.advance]
  let some state := replay p {} moves | throw (IO.userError "invalid writer fixture")
  unless uniqueWrite p flag writer.cursor &&
      checkEventRun p flag [writer,sensitive] ⟨.steamDefault,[],moves,state⟩ do
    throw (IO.userError "missed a local event and its sensitive guard")
  let masked : State := {cursor := some target.cursor,regs := [(flag,1),(other,1)]}
  if sensitive.matches masked .advance then throw (IO.userError "masked OR literal accepted")
  let second := moves ++ [.advance,.enter 0]
  let some entry := replay p {} second | throw (IO.userError "invalid second entry")
  if checkEventRun p flag [writer] ⟨.steamDefault,[],second,entry⟩ then
    throw (IO.userError "an earlier run satisfied a local event claim")

/-- The mapped first conjunct and an explicit predicate at the same source
instruction depend on different event writers. Both physical flags vary. -/
private def mappedEventTest : IO Unit := do
  let a : Slot := ⟨.f,1⟩
  let b : Slot := ⟨.f,2⟩
  let writer := fun id slot => Scene.mk id #[] (.flat #[⟨1,.set slot (.lit 1)⟩,⟨2,.ret⟩])
  let dest := Scene.mk 30 #[] (.flat #[⟨1,.test (.bin .and (.read a) (.read b)) 1⟩,
    ⟨2,.test (.read b) 2⟩,⟨3,.test (.bin .eq (.read a) (.read b)) 3⟩,
    ⟨4,.test (.bin .eq (.read a) (.lit 0)) 4⟩,⟨5,.returnmenu⟩])
  let first := Scene.mk 1 #[] (.flat #[⟨1,.call 10 0⟩,⟨2,.call 20 0⟩,⟨3,.jump 30 0⟩])
  let onlyA := Scene.mk 2 #[] (.flat #[⟨1,.call 10 0⟩,⟨2,.jump 30 0⟩])
  let onlyB := Scene.mk 3 #[] (.flat #[⟨1,.call 20 0⟩,⟨2,.jump 30 0⟩])
  let empty := Scene.mk 4 #[] (.flat #[⟨1,.jump 30 0⟩])
  let p := Program.mk [first,onlyA,onlyB,writer 10 a,writer 20 b,dest,empty]
    #[⟨1,1,.lit 1⟩,⟨2,2,.lit 1⟩,⟨3,3,.lit 1⟩,⟨4,4,.lit 1⟩] ⟨.g,0⟩ #[] #[]
  let node := fun id kind (point : Guide.ScriptPoint) =>
    ({id,kind,page := 1,scriptPoints := some #[point],jumps := #[],anchors := #[],routeBadges := #[]} : Guide.Node)
  let wa := node "A" "option" {scene := "seen10.ss",line := 1}
  let wb := node "B" "option" {scene := "seen20.ss",line := 1}
  let parent := node "conjunct" "condition" {scene := "seen30.ss",line := 1,conjunct := some 0,stage := some 1}
  let explicit := node "predicate" "condition" {
    scene := "seen30.ss",line := 1
    predicate := some {scene := "seen30.ss",line := 2,taken := true}}
  let equal := node "equal" "condition" {scene := "seen30.ss",line := 3}
  let inverted := node "inverted" "condition" {scene := "seen30.ss",line := 4}
  let ch : Guide.Section := {
    sectionId := "test",route := "",sourcePages := #[],dateMilestones := #[]
    subgraphs := #[],nodes := #[wa,wb,parent,explicit,equal,inverted], edges := #[]}
  let c ← IO.ofExcept (catalog p #[ch] #[])
  let mut db : Corpus := {}
  let mut correlated : Corpus := {}
  for i in [0,3,1,2] do
    let some entry := ({} : Path).step p (.enter i) | throw (IO.userError "unreachable test entry")
    db ← IO.ofExcept (db.add p (tags #[ch] c) (continueFork p entry))
    if i == 3 then correlated := db
  let event := fun (question : Guide.Node) (pool : Corpus) =>
    conditionEvidence p c ch question ⟨"test",wa.id⟩ {} pool.atSite false
  if (event equal correlated).isOk then throw (IO.userError "equal predicate outcomes accepted")
  discard <| IO.ofExcept (event equal db)
  discard <| IO.ofExcept (event inverted correlated)
  for (question,yes,no) in [(parent,wa,wb),(explicit,wb,wa)] do
    let check := fun (event : Guide.Node) => conditionEvidence p c ch question ⟨"test",event.id⟩ {} db.atSite false
    discard <| IO.ofExcept (check yes)
    if (check no).isOk then throw (IO.userError "an unrelated event satisfied a mapped predicate")

/-- The UI follows an internal link directly or through a named, attached
badge. Both declarations must agree with the replayed successor. -/
private def internalSuccessorTest : IO Unit := do
  let scene := Scene.mk 1 #[] (.flat #[⟨1,.nar none⟩,⟨2,.nar none⟩,⟨3,.returnmenu⟩,⟨4,.returnmenu⟩])
  let p := Program.mk [scene] #[⟨0,1,.lit 1⟩] ⟨.g,0⟩ #[] #[]
  let node := fun id kind line =>
    ({id,kind,page := 1,scriptPoints := some #[{scene := "seen1.ss",line}],
      jumps := #[],anchors := #[],routeBadges := #[]} : Guide.Node)
  let menu := node "menu" "selection" 3
  let badge := {node "badge" "title_badge" 2 with attachedTo := some menu.id, anchors := #["named"]}
  let jump : Guide.Jump := {kind := "gotolink",internal := some true,target := ⟨"test",menu.id⟩}
  let named := {jump with target := ⟨"test",badge.id⟩,toAnchor := some "named"}
  let some entry := ({} : Path).step p (.enter 0) | throw (IO.userError "unreachable test entry")
  let run := continueFork p entry
  for (link,attachment,expected) in [(jump,badge,true),(named,badge,true),
      ({jump with target := ⟨"test","wrong"⟩},badge,false),
      ({named with toAnchor := some "wrong"},badge,false),
      (named,{badge with attachedTo := some "wrong"},false),
      (named,{badge with scriptPoints := (node "absent" "title_badge" 4).scriptPoints},false)] do
    let src := {node "retry" "option" 1 with jumps := #[link]}
    let ch : Guide.Section := {
      sectionId := "test",route := "",sourcePages := #[],dateMilestones := #[]
      subgraphs := #[],nodes := #[src,attachment,menu],edges := #[]}
    let c ← IO.ofExcept (catalog p #[ch] #[])
    let db ← IO.ofExcept (({} : Corpus).add p (tags #[ch] c) run)
    discard <| IO.ofExcept (edgeFromTrace p c ch db src.id menu.id)
    unless (missingObserved p c #[ch] db).isEmpty == expected do
      throw (IO.userError s!"wrong internal successor result for {repr link}")

private def lunchDefUseTest (p : Program) (c : Catalog) : R Nat := do
  let ch := c.chapters["events/39"]!
  let parent := c.nodes["p39_box_6_2"]!
  let card := c.nodes["p39_box_7_0"]!
  let (opts,guards) ← historyAnchors p c card
  let g := guards[0]!
  let some (e,b) := g.branch | throw "missing lunch guard"
  let writer ← atLine p 6421 238
  let mut paths : Array Path := #[]
  let point := fun sc line action => do return Observation.mk (← atLine p sc line) action none none 0
  for hadLunch in [true,false] do
    let prior ← if hadLunch then point 6421 238 none else point 416 1170 (some (.choose 1))
    let via := [← point 415 1796 (some (.choose 0)),prior,
      ← point 424 989 (some (.choose 1)),← point 7400 183 (some (.choose 1))]
    let (_,path) ← search p (via ++ [{g with branch := some (e,if hadLunch then b else !b)}])
    let history := (expand path.moves).dropLast
    let some state := replay p {} history | throw "invalid lunch path"
    paths := paths.push ⟨state,history.foldl (fun ms a => push ms a) []⟩
  let lookup := fun pos => if pos == g.cursor then paths else #[]
  let steps ← precedingChoice p c card false lookup lookup false
  discard <| conditionEvidence p c ch parent parent.conditionRef.get!
    (({} : Std.HashMap String (R Nat)).insert card.id (.ok steps)) lookup false
  let other := {opts[0]! with action := some (.choose 1)}
  let wrong ← atLine p 6421 379
  if (defUseWitness p opts opts[0]! g wrong paths #[]).isSome ||
      (defUseWitness p opts other g writer paths #[]).isSome then
    throw "unrelated write or opposite lunch option accepted"
  let some (origin,_) := forkSetup p opts[0]!.cursor ⟨.steamDefault,expand paths[0]!.moves,[],paths[0]!.state⟩
    | throw "missing physical lunch menu"
  if ArmExclusion.excludes p opts[0]!.cursor writer origin.state 0 then throw "actual writer arm excluded"
  unless ArmExclusion.excludes p opts[0]!.cursor writer origin.state 1 do throw "window arm lacks an exclusion"
  return steps

private def skipOwnerTest (p : Program) (c : Catalog) : IO Unit := do
  let ch := c.chapters["public/21"]!
  let plain := c.nodes["p21_box_6_1"]!
  let owner := c.nodes["p21_box_6_2"]!
  let other := c.nodes["p21_box_6_0"]!
  let classify := fun (a b : Guide.Node) (first second : Bool) (ev : R Nat) =>
    let n := {a with includesSkipped := some first}
    let sibling := {b with includesSkipped := some second}
    let chapter := {ch with nodes := #[n,sibling]}
    (skipFinding p c chapter n (.ok 1) ev).map (·.status)
  let hit : R Nat := .ok 1
  unless classify plain owner false true hit == none &&
      classify owner plain true false hit == some "PASS" &&
      classify owner plain false false hit == some "ERROR" &&
      classify plain owner true false hit == some "ERROR" &&
      classify owner plain true true hit == some "ERROR" &&
      classify plain other false true hit == some "ERROR" &&
      classify owner plain true false (.error "no replay") == some "EVIDENCE_GAP" do
    throw (IO.userError "skipped historical answers must have one owner at the matching guard")

set_option compiler.extract_closed false in
def referenceTests (sections : Array Guide.Section) (pages : Array Guide.Page) : IO Unit := do
  eventWriterTest
  mappedEventTest
  internalSuccessorTest
  let p := program
  let c ← IO.ofExcept (catalog p sections pages)
  skipOwnerTest p c
  IO.println s!"page 39 lunch choice and condition: {← IO.ofExcept (lunchDefUseTest p c)} checked actions"
  let ref : Guide.Ref := ⟨"public/2","p2_box_8_0"⟩
  let status := fun r => (commentOptionFinding p c {} "option/0/0" r).status
  unless status ref == "EVIDENCE_GAP" && status {ref with sectionId := "missing"} == "ERROR" &&
      status {ref with nodeId := "missing"} == "ERROR" do
    throw (IO.userError "invalid comment option and missing replay evidence were misclassified")
  let badge := "p25_box_0_0"
  let card := "p25_box_0_1"
  let chapter := (sections.find? (·.sectionId == "events/25")).get!
  let rows := mappingFindings {c with goals := (c.goals.erase badge).erase card} chapter
  unless !rows.any (·.id == badge) && rows.any (fun r => r.id == card && r.status == "EVIDENCE_GAP") do
    throw (IO.userError "card mapping did not distinguish a badge from an ordinary unmapped card")
  IO.ofExcept (affectionTest p c)
  let empty := fun (_ : Cursor) => (#[] : Array Path)
  for id in ["p23_box_2_0","p23_box_12_1","p43_box_4_0","p46_box_2_0","p49_box_1_1"] do
    let n := c.nodes[id]!
    for skipped in [false,true] do
      match precedingChoice p c n skipped empty empty with
      | .ok steps => IO.println s!"{id} skipped={skipped}: {steps} checked actions"
      | .error msg => throw (IO.userError s!"{id} skipped={skipped}: {msg}")
  for id in ["p10_box_12_0","p10_box_12_1"] do
    let steps ← IO.ofExcept (precedingChoice p c c.nodes[id]! false empty empty)
    IO.println s!"{id}: {steps} checked actions through the lunch gate"
  let n := c.nodes["p29_box_17_0"]!
  let some ref := n.conditionRef | throw (IO.userError "missing Misae clear reference")
  let chapter := (sections.find? (·.sectionId == "tomoyo/27")).get!
  discard <| IO.ofExcept (conditionEvidence p c chapter n ref {} empty)
  if (conditionEvidence p c chapter n {ref with nodeId := "p26_box_10_0"} {} empty).isOk then
    throw (IO.userError "Misae bad ending accepted as the source of the clear flag")
  let opposite := c.nodes["p23_box_2_1"]!
  if (precedingChoice p c opposite true empty empty).isOk then
    throw (IO.userError "the confession branch accepted a skipped menu")

set_option compiler.extract_closed false in
def endingCardTests (sections : Array Guide.Section) (pages : Array Guide.Page) : IO Unit := do
  let p := program
  let c ← IO.ofExcept (catalog p sections pages)
  let chapter := (sections.find? (·.sectionId == "yukine/31")).get!
  let coords := [(5421,675),(424,1105),(5428,874)]
  let route ← IO.ofExcept <| coords.mapM fun (sc,line) => do return Observation.mk (← atLine p sc line) none none none 0
  let (_,seed) ← IO.ofExcept (search p route)
  for e in chapter.edges do
    if e.endingWitness.isNone then continue
    let cert ← IO.ofExcept (directEdge p c chapter e.fromId e.to seed)
    IO.ofExcept (validateEnding p c e cert)
    if e.to == "p31_box_13_1" then
      let swapped := {c with nodes := c.nodes.insert e.to {c.nodes[e.to]! with presentation := some "bg010"}}
      if (validateEnding p swapped e cert).isOk then
        throw (IO.userError "shared narration at 0444:33 accepted the wrong full presentation")

def kappeiMenuPath (p : Program) : R Path := do
  let before ← [(1418,498),(7600,272),(7600,785),(7600,1130)].mapM fun (sc,l) => do
    return Observation.mk (← atLine p sc l) none none none 0
  let stage ← atLine p 7600 1380
  let after ← atLine p 425 326
  for site in [(423,756),(6423,1073)] do
    let menu ← atLine p site.1 site.2
    if let .ok (_,path) := search p (before ++ [⟨menu,some (.choose 1),none,none,0⟩,
        ⟨stage,none,none,none,0⟩,⟨after,none,none,none,0⟩]) then return path
  throw "no school run meeting Fuko and reaching Kappei after the juice choice"

set_option compiler.extract_closed false in
def kappeiSkippedTest (sections : Array Guide.Section) (pages : Array Guide.Page) : IO Unit := do
  let p := program
  let c ← IO.ofExcept (catalog p sections pages)
  let ch := (sections.find? (·.sectionId == "kappei/37")).get!
  let goals ← IO.ofExcept <| [(7600,272),(7600,785),(7600,1130),(7600,1380),(425,326),(7600,7857)].mapM
    fun (sc,l) => do return Observation.mk (← atLine p sc l) none none none 0
  let (_,path) ← IO.ofExcept (search p goals)
  let done ← IO.ofExcept (toNaturalTitle p path {})
  let db ← IO.ofExcept (({} : Corpus).add p (tags #[ch] c) done)
  let lookup := db.atSite
  for (parent,arm,dst) in [("p37_box_1_0","p37_box_2_1","p37_box_7_0"),
      ("p37_box_10_0","p37_box_11_1","p37_box_13_0")] do
    discard <| IO.ofExcept (precedingChoice p c c.nodes[arm]! true lookup lookup)
    discard <| IO.ofExcept (edgeFromTrace p c ch db parent arm)
    discard <| IO.ofExcept (edgeFromTrace p c ch db arm dst)
    if db.edges.contains (parent,dst) then throw (IO.userError s!"{parent} bypassed its historical branch")
    IO.println s!"{parent} → {arm} → {dst}: checked on the skipped-menu run"
  let explicit ← IO.ofExcept (kappeiMenuPath p)
  let db ← IO.ofExcept (db.add p (tags #[ch] c) explicit)
  let lookup := db.atSite
  for id in ["p37_box_2_0","p37_box_2_1"] do
    let steps ← IO.ofExcept (precedingChoice p c c.nodes[id]! false lookup lookup)
    IO.println s!"{id}: explicit choice on {steps} checked steps"

def partnerCoverage (p : Program) (menuPages : Array Guide.Page) (idx : Tags) (initial : Corpus) :
    R (Corpus × Array Finding) := do
  let mut db := initial
  let mut notes := #[]
  for page in menuPages do
    for m in page.menus do
      for v in m.variants.getD #[] do
        match partnerPaths p m v with
        | .error why => notes := notes.push ⟨"partner",v.id,"EVIDENCE_GAP",why,none⟩
        | .ok arms =>
          for arm in arms do
            db ← db.add p idx arm.path
            let index := arm.decisions.head!.2
            notes := notes.push ⟨"partner",s!"{v.id}/{index}","PASS",
              s!"final shot reaches scene {arm.path.state.cursor.get!.scene}",some (expand arm.path.moves).length⟩
  return (db,notes)

set_option compiler.extract_closed false in
def partnerTest (pages : Array Guide.Page) : IO Unit := do
  let (_,notes) ← IO.ofExcept (partnerCoverage program pages {} {})
  for note in notes do IO.println s!"{note.id}: {note.status} {note.message}"
  unless notes.size == 10 && notes.all (·.status == "PASS") do throw (IO.userError "incomplete partner coverage")

def schoolCorpus (p : Program) (c : Catalog) (idx : Tags) (title : Path) (initial : Corpus) : R Corpus := do
  let second ← yoshinoRepeat p c title
  let mut db ← initial.add p idx second
  for story in ← schoolVariants p title do db ← db.add p idx story
  return db

set_option compiler.extract_closed false in
def savedSchoolTest (sections : Array Guide.Section) (pages : Array Guide.Page)
    (entered : Path) : IO Unit := do
  let p := program
  let c ← IO.ofExcept (catalog p sections pages)
  let title ← IO.ofExcept (returnToTitle p entered)
  let pos ← IO.ofExcept (atLine p 6800 10735)
  let tags := tags sections c
  let dialog ← IO.ofExcept (atLine p 6514 721)
  let mut common := none
  for overwrite in [false,true] do
    let school ← IO.ofExcept (playEntry p title 0 (schoolInputs ++
      [(6502,725,[.choose 1]),(6514,721,[.answer overwrite])]))
    let mut pre := title
    let mut answered := false
    for a in (expand school.moves).drop (expand title.moves).length do
      if pre.state.cursor == some dialog then
        unless a == .answer overwrite && pre.state.regs.read ⟨.f,601⟩ == 0 &&
            pre.state.regs.read ⟨.g,56⟩ == 1 && common.all (· == pre.moves) do
          throw (IO.userError "school save dialog does not fork the same play history")
        common := some pre.moves
        answered := true
        break
      let some t := pre.step p a | throw (IO.userError "illegal school prefix")
      pre := t
    unless answered do throw (IO.userError "school save dialog was skipped")
    let story ← IO.ofExcept (playEntry p school 1 graduationInputs)
    let db ← IO.ofExcept (({} : Corpus).add p tags story)
    let id := if overwrite then "p64_box_9_2" else "p64_box_9_1"
    let wrong := if overwrite then "p64_box_9_1" else "p64_box_9_2"
    let lookup := db.atSite
    unless school.state.regs.read ⟨.g,56⟩ == (if overwrite then 0 else 1) do
      throw (IO.userError s!"wrong archive after overwrite={overwrite}")
    let steps ← IO.ofExcept (precedingChoice p c c.nodes[id]! false lookup lookup)
    let some guardPath := (lookup pos).back? | throw (IO.userError "missing Sanae test")
    let some next := guardPath.step p .advance | throw (IO.userError "invalid Sanae test")
    let cert := Certificate.mk .steamDefault (expand guardPath.moves) [.advance] next.state
    let (options,_) ← IO.ofExcept (historyAnchors p c c.nodes[id]!)
    let (others,_) ← IO.ofExcept (historyAnchors p c c.nodes[wrong]!)
    let g := (c.goals[id]!)[0]!
    unless steps > 0 && (options.any fun o => savedVisit p options o g cert) &&
        !(others.any fun o => savedVisit p others o g cert) do
      throw (IO.userError "the other school choice matched the loaded run")
    IO.println s!"{id}: overwrite={overwrite}, G56={school.state.regs.read ⟨.g,56⟩}, {steps} steps"
  let db ← IO.ofExcept (schoolCorpus p c tags title {})
  IO.println "Yoshino refusal: verified both G35 values and the early scene return"
  let lookup := db.atSite
  let mut failed := #[]
  for ch in sections do
    for n in ch.nodes do
      if usesSchoolSave c n then
        match precedingChoice p c n false lookup lookup with
        | .ok steps => IO.println s!"{n.id}: saved choice, {steps} steps"
        | .error why => failed := failed.push n.id; IO.println s!"{n.id}: {why}"
  unless failed.isEmpty do throw (IO.userError s!"missing school evidence: {failed}")
  for ch in sections.filter (·.sectionId.startsWith "after-story/") do
    for n in ch.nodes do
      if n.choiceRef.isNone then continue
      let (opts,gs) ← IO.ofExcept (historyAnchors p c n)
      let verifies := fun g (cert : Certificate) => opts.any fun o =>
        if usesSchoolSave c n then savedVisit p opts o g cert true
        else choiceProof p opts o g cert true (excludedOptions c n)
      let mut skipped := false
      for g in gs do
        for seed in lookup g.cursor do
          let some next := seed.step p .advance | continue
          if verifies g ⟨seed.state.names,expand seed.moves,[.advance],next.state⟩ then
            skipped := true
            break
        if skipped then break
      -- The saved-school fixtures vary the earlier school inputs. A current-run
      -- bypass can instead depend on a choice after entering After Story.
      if !skipped && n.includesSkipped == some true && !usesSchoolSave c n then
        let some start := title.step p (.enter 1) | throw (IO.userError "After Story entry unavailable")
        for g in gs do
          let graph := buildGraph p #[g]
          let ret := graph.returnDistances
          let accept := fun (path : Path) (_ : Nat) => Id.run do
            let moves := expand path.moves
            let some last := moves.getLast? | return false
            return verifies g ⟨path.state.names,moves.dropLast,[last],path.state⟩
          let sites := Std.HashSet.ofList ((opts ++ (excludedOptions c n).flatten).toList.map (·.cursor))
          if findPrepared p graph ret #[g] (prepare graph ret #[g]) #[start] 500000 accept sites false
              matches .found .. then skipped := true; break
      unless skipped == (n.includesSkipped == some true) do
        throw (IO.userError s!"{n.id}: declared skip disagrees with the school corpus")
      if skipped then IO.println s!"{n.id}: verified skipped menu"
  let chapters := sections.filter (·.sectionId.startsWith "after-story/")
  let missing := missingObserved p c chapters db
  unless missing.isEmpty do throw (IO.userError s!"missing school successors: {missing.map (·.id)}")
  let chapter := (chapters.find? (·.sectionId == "after-story/62")).get!
  for (src,dst) in [("p64_box_11_0","p64_box_13_0"),("p67_box_10_0","p67_box_12_0"),
      ("p67_box_15_0","p67_box_18_0")] do
    discard <| IO.ofExcept (edgeFromTrace p c chapter db src dst)
    let cut := {chapter with edges := chapter.edges.filter fun e => !(e.fromId == src && e.to == dst)}
    unless (missingObserved p c #[cut] db).any (fun f => f.id == src ++ " → " ++ dst) do
      throw (IO.userError s!"missing repeat-run successor {src} → {dst} went undetected")

def successorCorpus (p : Program) (index : Tags) (initial : Corpus) (unlock : Path) : R Corpus := do
  let mut corpus := initial
  for path in ← successorPaths p unlock do corpus ← corpus.add p index path
  return corpus

set_option compiler.extract_closed false in
def successorTest (sections : Array Guide.Section) (pages : Array Guide.Page)
    (unlock : Path) : IO Unit := do
  let p := program
  let c ← IO.ofExcept (catalog p sections pages)
  let chapters := sections.filter fun ch => ["public/7","public/10","public/12","public/13","public/15",
    "tomoyo/27","kotomi/40"].contains ch.sectionId
  let index := tags chapters c
  let baseline ← IO.ofExcept (({} : Corpus).add p index unlock)
  let db ← IO.ofExcept (successorCorpus p index baseline unlock)
  for (src,dst) in [("p28_box_8_0","p28_box_9_0"),("p28_box_9_0","p28_box_10_0"),
      ("p28_box_9_0","p28_box_10_1"),("p28_box_10_0","p28_box_11_0"),("p28_box_10_1","p28_box_14_0"),
      ("p40_box_13_0","p40_box_14_0"),("p40_box_13_0","p40_box_14_1"),("p40_box_6_1","p40_box_11_1"),
      ("p40_box_12_3","p40_box_15_0"),("p14_box_1_1","p14_box_6_1"),("p14_box_7_3","p13_box_5_0"),("p13_box_13_3","p13_box_19_0"),
      ("p8_box_9_1","p8_box_10_1"),("p10_box_8_1","p10_box_10_0"),("p10_box_8_0","p10_box_10_0")] do
    let ch := (chapters.find? (·.sectionId == c.sectionsByNode[src]!)).get!
    let cert ← IO.ofExcept ((edgeFromTrace p c ch db src dst).mapError (fun why => s!"{src} → {dst}: {why}"))
    if src == "p40_box_13_0" then
      let publicChapter := (chapters.find? (·.sectionId == "public/13")).get!
      let wrong := if dst == "p40_box_14_0" then "p14_box_9_0" else "p14_box_9_1"
      if checkMapped p (sectionIndex c publicChapter) "p14_box_8_0" wrong cert then
        throw (IO.userError "Kotomi's shared menu was also accepted in the public chapter")
    IO.println s!"{src} → {dst}: {cert.history.length+cert.actions.length} steps"
  let lookup := db.atSite
  for id in ["p28_box_10_0","p28_box_10_1"] do
    discard <| IO.ofExcept (precedingChoice p c c.nodes[id]! false lookup lookup)
  discard <| IO.ofExcept (precedingChoice p c c.nodes["p40_box_12_3"]! true lookup lookup)
  let publicChapter := (chapters.find? (·.sectionId == "public/13")).get!
  let parent := c.nodes["p13_box_12_1"]!
  discard <| IO.ofExcept (conditionEvidence p c publicChapter parent parent.conditionRef.get! {} lookup)
  let differences := missingObserved p c chapters db
  for f in differences do IO.println s!"{f.kind}: {f.id}"
  unless differences.isEmpty do throw (IO.userError "unexpected direct successors in route replay")
  let removed := chapters.map fun ch => {ch with edges := ch.edges.filter fun e =>
    !(e.fromId == "p13_box_13_3" && e.to == "p13_box_19_0")}
  unless (missingObserved p c removed db).map (·.id) == #["p13_box_13_3 → p13_box_19_0"] do
    throw (IO.userError "deleting the Yoshino bypass did not reproduce the missing successor")

private def coachHistoryTest (p : Program) (c : Catalog) (idx : Tags) : IO Unit := do
  let (refused,skipped) ← IO.ofExcept (coachHistories p)
  let card := c.nodes["p58_box_15_1"]!
  let (options,guards) ← IO.ofExcept (historyAnchors p c card)
  let pos ← IO.ofExcept (atLine p 6430 959)
  for order in [[refused,skipped],[skipped,refused]] do
    let mut db : Corpus := {}
    for path in order do db ← IO.ofExcept (db.add p idx path)
    unless (db.atSite pos).size == 2 do throw (IO.userError "lost one of the two converged histories")
    for skip in [true,false] do
      let found := (db.atSite pos).any fun path => (path.step p .advance).any fun next =>
        let cert := Certificate.mk .steamDefault (expand path.moves) [.advance] next.state
        guards.any fun g => options.any fun o => choiceProof p options o g cert skip
      unless found do throw (IO.userError s!"Yukimura pool lacks evidence for skipped={skip}")
      discard <| IO.ofExcept (precedingChoice p c card skip db.atSite db.atSite)

private def activityTest (p : Program) (c : Catalog) (book : Array Guide.Section) (db : Corpus)
    (first : Path) : IO Unit := do
  let main := (book.find? (·.sectionId == "nagisa/51")).get!
  let master := "p53_box_14_0"
  let badge := "p58_box_10_0"
  let detail := "p58_box_16_0"
  let dst := "p53_box_15_0"
  let check := fun catalog cert => checksActivity p catalog main master badge detail dst cert
  let mut positive := false
  for (target,hit) in db.activities[master]?.getD #[] do
    if target != dst then continue
    let cert ← IO.ofExcept (extract db p hit)
    if check c cert then
      positive := true
      let late := (c.goals[dst]!).map fun o => {o with stage := 20}
      let early := (c.goals[master]!).map fun o => {o with stage := 2}
      if check {c with goals := c.goals.insert detail late} cert ||
          check {c with goals := c.goals.insert master early} cert then
        throw (IO.userError "detail after the successor or badge before the main card passed")
      break
  unless positive do throw (IO.userError "missing Yoshino handoff")
  let wrong := c.nodes["p56_box_13_0"]!.jumps[0]!
  if (eventReturn p c book db c.nodes[detail]! wrong).isOk then
    throw (IO.userError "wrong main activity accepted Yoshino's handoff")
  let second ← IO.ofExcept (playEntry p first 0 schoolInputs)
  let two ← IO.ofExcept (({} : Corpus).add p (tags book c) second)
  let searchCard := "p52_box_1_0"
  let #[(next,a),(_,b)] := two.activities[searchCard]?.getD #[] |
    throw (IO.userError "expected two legal instances of the search")
  let mixed ← IO.ofExcept (extract two p {a with stop := b.stop})
  unless checkWitness p ⟨{},mixed.history ++ mixed.actions,mixed.target⟩ do
    throw (IO.userError "invalid two-run counterexample")
  if checksActivity p c main searchCard "p56_box_0_0" "p57_box_4_0" next mixed then
    throw (IO.userError "two different basketball searches formed one activity")

set_option compiler.extract_closed false in
def basketballTest (sections : Array Guide.Section) (pages : Array Guide.Page) : IO Unit := do
  let p := program
  let c ← IO.ofExcept (catalog p sections pages)
  let chapters := sections.filter fun ch => ["events/56","nagisa/51"].contains ch.sectionId
  let idx := tags chapters c
  let mut db : Corpus := {}
  coachHistoryTest p c idx
  let paths ← IO.ofExcept (basketballPaths p)
  for path in paths do
    db ← IO.ofExcept (db.add p idx path)
  activityTest p c chapters db paths[0]!
  for ch in chapters do
    for e in ch.edges do
      let cert ← IO.ofExcept ((findEdge p c ch db e).mapError (fun why => s!"{e.id}: {why}"))
      discard <| IO.ofExcept (validateEnding p c e cert)
    for n in ch.nodes do
      for j in n.jumps do
        if j.toAnchor.any (fun key => (key.splitOn "_ret").length == 2) then
          let steps ← IO.ofExcept ((eventReturn p c chapters db n j).mapError (fun why => s!"{n.id}: {why}"))
          IO.println s!"return {n.id}: {steps} steps"
  let missing := missingObserved p c chapters db
  for f in missing do IO.println s!"{f.kind}: {f.id}"
  unless missing.isEmpty do throw (IO.userError "unexpected successor in basketball replay")
  let cut := chapters.map fun ch => {ch with edges := ch.edges.filter fun e =>
    !(e.fromId == "p56_box_1_1" && e.to == "p56_box_0_1")}
  unless (missingObserved p c cut db).map (·.id) == #["p56_box_1_1 → p56_box_0_1"] do
    throw (IO.userError "old building repeat edge went undetected")
  IO.println s!"Checked {chapters.foldl (fun n ch => n + ch.edges.size) 0} basketball and Nagisa edges."

/-- Search tasks use source mappings from the catalog. Missing mappings never
become goals, and every candidate must pass the checker for its claim. -/
private structure Task where
  key : String × String
  plans : List (List Observation)
  covered : Corpus → Bool
  accepts : Certificate → Bool
  extend : Bool := false
  historySites : Std.HashSet Cursor := {}

set_option compiler.extract_closed false in
/-- Both source histories reach exactly the same menu state. Searching that
state from the first history cannot discharge a claim about the other one. -/
private def slicedHistoryTest : IO Unit := do
  let r : Slot := ⟨.f,0⟩
  let menu := Op.menu r #[⟨1,some 1⟩,⟨2,some 2⟩]
  let scene := Scene.mk 1 #[] (.flat #[⟨1,menu⟩,⟨2,.set r (.lit 0)⟩,⟨3,menu⟩,⟨4,.returnmenu⟩])
  let p := Program.mk [scene] #[⟨1,1,.lit 1⟩] ⟨.g,0⟩ #[] #[]
  let some start := ({} : Path).step p (.enter 0) | throw (IO.userError "missing entry")
  let arm := fun i => (start.step p (.choose i)).bind (·.step p .advance)
  let some a := arm 0 | throw (IO.userError "missing first history")
  let some b := arm 1 | throw (IO.userError "missing second history")
  unless a.state == b.state do throw (IO.userError "histories did not converge")
  let goal : Observation := ⟨⟨1,2⟩,some (.choose 0),none,none,0⟩
  let exclusions := #[#[{goal with cursor := ⟨1,0⟩}], #[goal]]
  let visits := fun i j => ({current := [(a.state,j),(start.state,i)]} : Choices)
  unless allowsHistory exclusions (visits 1 1) &&
      !allowsHistory exclusions (visits 0 1) && !allowsHistory exclusions (visits 1 0) do
    throw (IO.userError "a later menu masked an independently excluded earlier option")
  let graph := buildGraph p #[goal]
  let ret := graph.returnDistances
  let slices := prepare graph ret #[goal]
  let accept := fun (path : Path) (_ : Nat) =>
    expand path.moves == [.enter 0,.choose 1,.advance,.choose 0] &&
      checkWitness p ⟨{},expand path.moves,path.state⟩
  for order in [#[a,b],#[b,a]] do
    let starts := predecessorSeeds graph ret slices[0]! goal
      (({} : Std.HashMap Cursor (Array Path)).insert goal.cursor order) #[] id
    unless starts.size == 2 do throw (IO.userError "lost a converged search prefix")
    unless findPrepared p graph ret #[goal] slices starts 100 accept matches .found .. do
      throw (IO.userError "candidate rejection masked another reachable history")
  let relevant := Std.HashSet.ofList [Cursor.mk 1 0]
  unless findPrepared p graph ret #[goal] slices #[start] 100 accept relevant matches .found .. do
    throw (IO.userError "slice merged a relevant choice before its guard")

  let flag : Slot := ⟨.g,1⟩
  let first := Scene.mk 1 #[] (.flat #[⟨1,.set flag (.lit 1)⟩,⟨2,.nar none⟩,
    ⟨3,.set flag (.lit 0)⟩,⟨4,.returnmenu⟩])
  let second := Scene.mk 2 #[] (.flat #[⟨5,.returnmenu⟩])
  let p := Program.mk [first,second] #[⟨1,1,.lit 1⟩,⟨2,2,.read flag⟩] ⟨.g,0⟩ #[] #[]
  let goal : Observation := ⟨⟨2,0⟩,some .advance,none,none,0⟩
  let graph := buildGraph p #[goal]
  let ret := graph.returnDistances
  let accept := fun (path : Path) (cut : Nat) =>
    let moves := expand path.moves
    checkCertificate p [goal] ⟨.steamDefault,moves.take cut,moves.drop cut,path.state⟩
  let .found path _ := findPrepared p graph ret #[goal] (prepare graph ret #[goal]) #[{}] 100 accept
    | throw (IO.userError "second entry unreachable through the legal narration interrupt")
  unless findPrepared p graph ret #[goal] (prepare graph ret #[goal]) #[{}] 1 accept matches .limit .. do
    throw (IO.userError "unfinished title frontier reported exhaustion")
  unless expand path.moves == [.enter 0,.advance,.interrupt,.enter 1,.advance] do
    throw (IO.userError "unexpected second-entry replay")

private def jumpClaim (p : Program) (c : Catalog) (book : Array Guide.Section) (db : Corpus)
    (ch : Guide.Section) (n : Guide.Node) (j : Guide.Jump) : R Nat := do
  checkRefSection c j.target
  let dst := c.nodes[j.target.nodeId]!
  unless j.toAnchor.all dst.anchors.contains && j.toPage.all (· == dst.page) do
    throw "jump does not name an anchor on its destination"
  if (j.toAnchor.bind (returnKey (j.toPage.getD 0))).isSome then return ← eventReturn p c book db n j
  if j.kind == "retry" then
    let cert ← edgeFromTrace p c ch db n.id dst.id
    return cert.history.length+cert.actions.length
  let some hit := db.jumps[(n.id,dst.id)]? | throw "unobserved jump"
  let cert ← extract db p hit
  unless checkEndpoints p c n.id dst.id cert do throw "jump interval failed replay"
  return hit.stop

/-- Check a changing write jointly with its guide card, including the scoped
card on the far side of a declared first-clear award. -/
def persistentEvidence (p : Program) (c : Catalog) (db : Corpus) (claim : PersistentClaim) : R Nat := do
  if claim.bindings.isEmpty then throw "missing guide mapping for this persistent outcome"
  if let some (id,hit) := db.mappedWrites[claim.change.cursor]? then
    let cert ← extract db p hit
    if claim.bindings.any (fun b => b.span == 1 && b.card == id && checkPersistent p c b cert) then return hit.stop
  for b in claim.bindings do
    if b.span == 1 then continue
    for path in db.atSite b.site.cursor do
      unless b.site.matches path.state .advance do continue
      let some next := path.step p .advance | continue
      let history := expand path.moves
      if checkPersistent p c b ⟨path.state.names,history,[.advance],next.state⟩ then return history.length+1
  if !db.writes.contains claim.change.cursor then throw "no checked change to the persistent register"
  throw "persistent register changed without a checked matching guide card"

private def strategyInventories (p : Program) : Array (Bool × Observation) := Id.run do
  let .ok pos := atLine p 6428 4542 | return #[]
  return #[false,true].map fun empty =>
    let guard := Expr.bin .and (.bin .eq (.read ⟨.g,2⟩) (.lit 1))
      (.bin .and (.bin .eq (.read ⟨.g,32⟩) (.lit 0))
        (.bin (if empty then .eq else .gt) (.read ⟨.g,0⟩) (.lit 0)))
    (empty,⟨pos,some (.choose 0),none,some (guard,true),0⟩)

private def workItems (p : Program) (book : Array Guide.Section) (c : Catalog)
    (outcomes : Array PersistentClaim) : Array Task := Id.run do
  let mut work : Array Task := #[]
  for (empty,o) in strategyInventories p do
    work := work.push ⟨("strategyInventory",toString empty),[[o]],
      fun db => (db.atSite o.cursor).any (fun path => o.matches path.state (.choose 0)),
      (fun cert => checkCertificate p [o] cert),true,{}⟩
  for m in gameMenus p do
    for i in [:m.choices.size] do
      let o : Observation := ⟨m.cursor,some (.choose i),none,none,0⟩
      work := work.push ⟨("menuOption",s!"{scriptKey m.cursor.scene m.line}/{i}"),[[o]],
        fun db => db.seenChoices.contains (m.cursor,i),(fun cert => checkCertificate p [o] cert),true,{}⟩
  if let .ok goals := spendSequence p then
    work := work.push ⟨("hiddenOutcome","6729/light/true/meeting/true"),[goals],
      fun db => (secondLightFinding p c book db).status != "EVIDENCE_GAP",
      (fun cert => checkCertificate p goals cert),false,{}⟩
  for claim in outcomes do
    if claim.bindings.isEmpty then continue
    let histories := claim.bindings.toList.flatMap fun b =>
      let n := c.nodes[b.card]!
      ((referencedOptions c n).getD #[] ++ (excludedOptions c n).flatten).toList.map (·.cursor)
    work := work.push ⟨("persistentOutcome",claim.key),claim.bindings.toList.map (·.goals),
      fun db => (persistentEvidence p c db claim).isOk,
      fun cert => claim.bindings.any (fun b => checkPersistent p c b cert),true,Std.HashSet.ofList histories⟩
  for ch in book do
    let standard := sectionIndex c ch
    let histories := Std.HashSet.ofList <| ch.nodes.toList.flatMap fun n =>
      ((referencedOptions c n).getD #[] ++ (excludedOptions c n).flatten).toList.map (·.cursor)
    for e in ch.edges do
      let some sources := c.goals[e.fromId]? | continue
      let some dests := c.goals[e.to]? | continue
      unless sources.any (fun a => dests.any (directCoverage c ch a ·)) do continue
      let idx := if c.nodes[e.fromId]?.any (·.kind == "title_badge") then
        sectionIndex c ch (some (e.fromId,e.to)) else standard
      let .ok plans := objectives c [e.fromId,e.to] | continue
      let check := fun cert => acceptsEdge p c ch e.fromId e.to idx cert && (validateEnding p c e cert).isOk
      work := work.push ⟨("edge",ch.sectionId ++ "/" ++ e.id),plans,fun db => Id.run do
        let some hit := db.edges[(e.fromId,e.to)]? | return false
        return ((extract db p hit).toOption.any check), check,false,histories⟩
    for n in ch.nodes do
      for j in n.jumps do
        let dst := j.target.nodeId
        if !(checkRefSection c j.target).isOk || !(c.nodes[dst]?).any (fun d =>
          j.toAnchor.all d.anchors.contains && j.toPage.all (· == d.page)) then continue
        let key := ("jump",n.id ++ " → " ++ dst)
        let covered := fun db => (jumpClaim p c book db ch n j).isOk
        if (j.toAnchor.bind (returnKey (j.toPage.getD 0))).isSome then
          let .ok badge := pairedEntry c n j | continue
          let some main := book.find? (·.sectionId == j.target.sectionId) | continue
          for e in main.edges.filter (·.fromId == dst) do
            if !(missingCards c main).isEmpty then continue
            let ids := [dst,badge.id] ++ (if badge.id == n.id then [] else [n.id]) ++ [e.to]
            let .ok plans := objectives c ids | continue
            work := work.push ⟨key,plans,covered,checksActivity p c main dst badge.id n.id e.to,false,histories⟩
        else
          let .ok plans := objectives c [n.id,dst] | continue
          let check := if j.kind == "retry" then acceptsEdge p c ch n.id dst (sectionIndex c ch)
            else checkEndpoints p c n.id dst
          work := work.push ⟨key,plans,covered,check,false,histories⟩
      let mut arms := if n.choiceRef.isSome then #[(n,"choiceRef")] else #[]
      if let some ref := n.conditionRef then
        if (checkRefSection c ref).isOk then
          let children := (ch.edges.filter (·.fromId == n.id)).filterMap fun e => c.nodes[e.to]?
          let writers := eventWriters p c ref
          if !writers.isEmpty || c.nodes[ref.nodeId]?.any (·.kind == "quit") then
            for writer in writers do
              let slot := writer.slot
              for (site,(o,e)) in (c.conditionTests[n.id]?.getD #[]).toList.enum do
                for positive in [true,false] do
                  let some on := eventGuard e slot o 1 positive | continue
                  let some off := eventGuard e slot o 0 (!positive) | continue
                  for (v,g) in [(1,on),(0,off)] do
                    let check := writer.check p (v == 1) g
                    work := work.push ⟨("conditionWitness",s!"{n.id}/{writer.site.cursor.scene}/{writer.site.cursor.pc}/{site}/{positive}/{v}"),
                      [[g]],fun db => (db.atSite g.cursor).any fun path => g.matches path.state .advance &&
                        (path.step p .advance).any fun t => check ⟨t.state.names,expand path.moves,[.advance],t.state⟩,
                      check,false,{}⟩
          else if !children.any (·.choiceRef.isSome) then
            let refs := if (liveOptions p c ref).isOk then #[ref] else
              (c.menuPairs.filter (·.1 == ref.nodeId)).map fun (_,id) => Guide.Ref.mk ref.sectionId id
            for child in children do
              for opt in refs do
                arms := arms.push ({child with choiceRef := some opt},"conditionChoice/" ++ n.id ++ "/" ++ opt.nodeId)
      for (arm,kind) in arms do
        let n := arm
        let .ok (opts,guards) := historyAnchors p c n | continue
        for skip in [false,true] do
          if skip && kind != "choiceRef" then continue
          let check := fun (cert : Certificate) => Id.run do
            let all := cert.history ++ cert.actions
            let some a := all.getLast? | return false
            let last := {cert with history := all.dropLast, actions := [a]}
            return guards.any fun g => opts.any fun o =>
              if usesSchoolSave c n then
                if skip then savedVisit p opts o g last true else (savedCounterpart p opts o g last).isSome
              else choiceProof p opts o g last skip (excludedOptions c n)
          let saved := usesSchoolSave c n
          let excluded := excludedOptions c n
          let eligible := fun (mem : Choices) => Id.run do
            if !saved && !allowsHistory excluded mem then return false
            let some visits := (if saved then mem.loaded else some mem.current) | return false
            match lastVisit opts visits with
            | none => return skip
            | some (prior,i) => return !skip && opts.any (fun o => o.matches prior (.choose i))
          let plans := guards.toList.flatMap fun g =>
            [[g]] ++ (if skip || usesSchoolSave c n then [] else opts.toList.map fun o => [o,g])
          work := work.push ⟨(if skip then "includesSkipped" else kind,n.id),plans,
            fun db => guards.any fun g => (db.pool[g.cursor]?.getD #[]).any fun point =>
              g.matches point.path.state .advance && eligible point.memory && (point.path.step p .advance).any fun t =>
                check ⟨t.state.names,expand point.path.moves,[.advance],t.state⟩,check,false,Std.HashSet.ofList ((opts ++ (excludedOptions c n).flatten).toList.map (·.cursor))⟩
  return work

private structure Discovery where
  db : Corpus
  proved : Std.HashMap (String × String) Nat := {}
  limits : Std.HashSet (String × String) := {}
  deriving Inhabited

/-- Saturate the finite set of mapped obligations and physical menu options.
New successful replays supply legal checkpoints for previously failed searches.
Exhaustion here is never used for a negative theorem. -/
private def discover (p : Program) (tasks : Array Task) (idx : Tags) (initial : Corpus) : IO Discovery := do
  let graph := buildGraph p ((idx.toList.map fun (pc,_) => Observation.mk pc none none none 0).toArray)
  let ret := graph.returnDistances
  let mut d : Discovery := ⟨initial,{},{}⟩
  let mut pending := tasks
  let mut round := 0
  repeat
    round := round+1
    IO.println s!"Worklist round {round}: {pending.size} tasks, {d.db.traces.size} replays."
    let mut retry := #[]
    let mut progress := false
    for task in pending do
      if d.proved.contains task.key || task.covered d.db then continue
      let mut found := false
      for plan in task.plans do
        let first :: _ := plan | continue
        let goals := plan.toArray
        let slices := prepare graph ret goals
        let some firstSlice := slices[0]? | continue
        let starts := predecessorSeeds graph ret firstSlice first d.db.pool d.db.titles (·.path)
        let cert := fun (path : Path) (cut : Nat) =>
          let acts := expand path.moves
          Certificate.mk path.state.names (acts.take cut) (acts.drop cut) path.state
        let result := findPrepared p graph ret goals slices starts 192 (fun path cut => task.accepts (cert path cut)) task.historySites
        match result with
        | .found path _ =>
          let db ← IO.ofExcept (d.db.add p idx (if task.extend then continueFork p path else path))
          let steps := path.moves.foldl (fun n x => n+x.2) 0
          d := {d with db,proved := d.proved.insert task.key steps}
          found := true
          progress := true
          break
        | .limit .. => d := {d with limits := d.limits.insert task.key}
        | .exhausted => pure ()
      unless found do retry := retry.push task
    unless progress do break
    pending := retry
  return d

/-- Start with the checked action data already distributed with the reachability
certificate. Every prefix is replayed and indexed against this book's mappings. -/
def seedCorpus (p : Program) (idx : Tags) : IO Corpus := do
  let mut db : Corpus := {}
  for (endpoint,chunks) in Positive.seedBlocks.reverse do
    let moves := chunks.foldl (fun acc chunk => chunk.foldl (fun ms block =>
      block.actions.foldl (fun xs a => push xs a) ms) acc) []
    let path := Path.mk endpoint moves
    db ← IO.ofExcept (db.add p idx (continueFork p path))
  return db

/-- Prefix state for trying another external input while keeping the decisions
    already recorded at subsequent menus. Full traces still go through Corpus.add. -/
private structure InputPrefix where
  path : Path
  played : InputTape := {}
  memory : Choices := {}
  previous : Std.HashMap String String := {}
  deriving Inhabited

private structure InputRun where
  start : InputPrefix
  tape : InputTape
  saved : Option Store := none
  loaded : Bool := false
  deriving Inhabited

private structure InputCoverage where
  branches : Std.HashSet (Nat × Nat) := {}
  successors : Std.HashSet (String × String) := {}
  deriving Inhabited

/-- Count partial truth assignments too. Satisfying the first literal of a
    compound guard can make a later intervention productive. -/
private def guardBits (e : Expr) (regs : Store) (bits : Nat := 1) : Nat :=
  match e with
  | .bin .and a b | .bin .or a b => guardBits b regs (guardBits a regs bits)
  | other => 2 * bits + (if other.eval regs != 0 then 1 else 0)

private def scanInputs (p : Program) (graph : Graph) (idx : Tags) (run : InputRun)
    (coverage : InputCoverage) (forks : Bool) (firstUnrecorded := false) (stopBefore : Option Observation := none) :
    InputPrefix × InputCoverage × Array InputRun := Id.run do
  let mut cur := run.start
  let mut seen := coverage
  let mut choices := #[]
  let mut loops : Std.HashMap Cursor (List (State × Action)) := {}
  for _ in [:30000] do
    let some (path,id) := skipCues graph cur.path | break
    let n := graph.nodes[id]!
    cur := {cur with path}
    if stopBefore.any (fun o => o.matches path.state (o.action.getD .advance)) then break
    let input := match n.ins.op with
      | .menu _ options => (List.range options.size).map Action.choose
      | .dialog _ | .skillInput _ => [.answer true,.answer false]
      | _ => []
    let mut action := Action.advance
    if !input.isEmpty then
      let used := cur.played[n.pos]?.getD #[]
      let sequence := run.tape[n.pos]?.getD #[]
      let recorded := sequence[used.size]?
      let visited := loops[n.pos]?.getD []
      let some a := recorded.orElse (fun _ =>
        input.find? (fun a => !(visited.contains (path.state,a)))) | break
      action := a
      if forks || (firstUnrecorded && recorded.isNone && choices.isEmpty) then
        for alt in input do
          if alt == a then continue
          let changed := (used.push alt) ++ sequence.extract (used.size+1) sequence.size
          choices := choices.push {start := cur, tape := run.tape.insert n.pos changed}
      loops := loops.insert n.pos ((path.state,a)::visited)
      cur := {cur with played := cur.played.insert n.pos (used.push a)}
    let feature := match n.ins.op,action with
      | .test e _,_ => some (guardBits e path.state.regs)
      | _,.choose i => some i
      | _,.answer b => some (if b then 1 else 0)
      | _,_ => none
    if let some f := feature then
      unless seen.branches.contains (id,f) do
        seen := {seen with branches := seen.branches.insert (id,f)}
    if let some cards := idx[n.pos]? then
      for tag in cards do
        if tag.badge || !tag.card.matches path.state action cur.memory then continue
        let src := cur.previous[tag.sectionId]?.getD ""
        let edge := (src,tag.card.id)
        unless seen.successors.contains edge do
          seen := {seen with successors := seen.successors.insert edge}
        cur := {cur with previous := cur.previous.insert tag.sectionId tag.card.id}
    let some next := execute p path.state n.pos n.ins.op action | break
    cur := {cur with
      path := ⟨next,push path.moves action⟩
      memory := recordChoice p cur.memory path.state action}
  return (cur,seen,choices)

/-- The source save ends with a consecutive block of school-to-title copies. -/
private def savedValues (p : Program) (endPos : Cursor) (regs : Store) : Store := Id.run do
  let mut values := []
  for offset in [:endPos.pc+1] do
    let some (.set dst (.read src)) := (p.fetch {endPos with pc := endPos.pc-offset}).map Instr.op | break
    unless dst.bank == .g && src.bank == .f do break
    values := (dst,regs.read dst) :: values
  return values

/-- Preserve the reachable prefix and saved menu history at each entry. Blank
title replays are additional candidates. Deduplicate only identical histories and inputs. -/
private def inputRuns (p : Program) (db : Corpus) : Array InputRun := Id.run do
  let mut runs := #[]
  let mut unique : Std.HashSet (Moves × List (Cursor × Action) × Option Store × Bool) := {}
  for actions in db.traces do
    let mut path : Path := {}
    let mut mem : Choices := {}
    let mut starts : Array InputPrefix := #[]
    let mut tape : InputTape := {}
    let mut key := []
    let mut saved := none
    let mut loaded := false
    for i in [:actions.size] do
      let a := actions[i]!
      let some next := path.step p a | break
      mem := recordChoice p mem path.state a
      if a matches .enter _ then
        starts := #[⟨next,{},mem,{}⟩]
        if !path.moves.isEmpty then
          if let some blank := ({} : Path).step p a then starts := starts.push ⟨blank,{},{},{}⟩
        tape := {}
        key := []
        saved := none
        loaded := false
      if let some pos := path.state.cursor then
        if a == .advance then
          if schoolTransfer p pos true then saved := some (savedValues p pos next.state.regs)
          if schoolTransfer p pos false then loaded := true
      if (a matches .choose _ | .answer _) then
        if let some pc := path.state.cursor then
          tape := tape.insert pc ((tape[pc]?.getD #[]).push a)
          key := (pc,a)::key
      path := next
      if path.state.cursor.isNone || i+1 == actions.size then
        for start in starts do
          unless unique.contains (start.path.moves,key,saved,loaded) do
            unique := unique.insert (start.path.moves,key,saved,loaded)
            runs := runs.push ⟨start,tape,saved,loaded⟩
        starts := #[]
  return runs

set_option compiler.extract_closed false in
/-- The same cafeteria and combo inputs reach both outcomes of the real
Koumura clear test. Extract both entries again from their checked histories. -/
private def inventoryProfileTest (sections : Array Guide.Section) (pages : Array Guide.Page) : IO Unit := do
  let p := program
  let catalog ← IO.ofExcept (catalog p sections pages)
  let ch := (sections.find? (·.sectionId == "events/30")).get!
  let idx := tags #[ch] catalog
  let seed ← seedCorpus p idx
  let some clear := seed.titles.find? (fun path => path.state.regs.read ⟨.g,15⟩ == 1)
    | throw (IO.userError "no reachable G15 title in the seed corpus")
  let lunch ← IO.ofExcept (atLine p 2426 155)
  let graph := buildGraph p ((idx.toList.map fun (pc,_) => Observation.mk pc none none none 0).toArray)
  -- Both partial runs end immediately after the same new-game entry. Their
  -- empty input tapes coincide. Their reachable title prefixes must survive.
  let mut sample : Corpus := {}
  for title in [({} : Path),clear] do
    let some start := title.step p (.enter 0) | throw (IO.userError "new game unavailable")
    sample ← IO.ofExcept (sample.add p idx start)
  let entries := (inputRuns p sample).filter (·.tape.isEmpty)
  unless entries.size == 2 do throw (IO.userError "profile extraction lost a reachable title inventory")
  let src := "p30_box_19_0"
  let dests := #["p30_box_20_1","p30_box_20_0"]
  for run in inputRuns p seed do
    if !run.tape.contains lunch then continue
    let tape := run.tape.insert lunch #[.choose 1]
    let mut steps := #[0,0]
    for entry in entries do
      let k := if entry.start.path.state.regs.read ⟨.g,15⟩ == 1 then 1 else 0
      let (stop,_,_) := scanInputs p graph idx {entry with tape} {} false
      let db ← IO.ofExcept (({} : Corpus).add p idx stop.path)
      let .ok cert := edgeFromTrace p catalog ch db src dests[k]! | break
      steps := steps.set! k (cert.history.length+cert.actions.length)
    if steps.all (· > 0) then
      for k in [:2] do IO.println s!"64-hit G15={k}: {src} → {dests[k]!}, {steps[k]!} checked steps"
      return
  throw (IO.userError "no checked opposite 64-hit outcomes for the same tape")

/-- Equal title inventories can restore different choices from the school save. -/
private def savedProfileTest : IO Unit := do
  let pick := Op.menu ⟨.f,0⟩ #[⟨1,some 1⟩,⟨2,some 2⟩]
  let save := Scene.mk 6514 #[] (.flat #[⟨1,pick⟩,⟨738,.set ⟨.g,63⟩ (.read ⟨.f,833⟩)⟩,⟨739,.returnmenu⟩])
  let load_ := Scene.mk 6800 #[] (.flat #[⟨21,.set ⟨.f,833⟩ (.read ⟨.g,63⟩)⟩,⟨22,.returnmenu⟩])
  let p := Program.mk [save,load_] #[⟨1,6514,.lit 1⟩,⟨2,6800,.lit 1⟩] ⟨.g,0⟩ #[] #[]
  let mut db : Corpus := {}
  for i in [0,1] do
    let actions := [.enter 0,.choose i,.advance,.advance,.enter 1,.advance,.advance]
    let some last := actions.foldlM (fun path a => path.step p a) ({} : Path)
      | throw (IO.userError "invalid save fixture")
    db ← IO.ofExcept (db.add p {} last)
  let graph := buildGraph p #[]
  let mut restored := #[]
  for run in inputRuns p db do
    if run.start.path.state.cursor != some ⟨6800,0⟩ then continue
    let (stop,_,_) := scanInputs p graph {} run {} false
    if let some ((_,i)::_) := stop.memory.loaded then restored := restored.push i
  unless restored.contains 0 && restored.contains 1 do
    throw (IO.userError "profile extraction conflated two saved school histories")

def worklistHistoryTest (sections : Array Guide.Section) (pages : Array Guide.Page) : IO Unit := do
  slicedHistoryTest
  savedProfileTest
  inventoryProfileTest sections pages

private def expandRuns (p : Program) (idx ordered : Tags) (graph : Graph)
    (initial : Corpus) (runs : Array InputRun) (done_ : Corpus → Bool) : IO Corpus := do
  let mut queue := runs.map fun run => (run,run.start)
  let mut coverage : InputCoverage := {}
  let mut db := initial
  for run in runs do
    let (stop,next,_) := scanInputs p graph ordered run coverage false
    if next.successors.size > coverage.successors.size || next.branches.size > coverage.branches.size then
      db ← IO.ofExcept (db.add p idx stop.path)
      if done_ db then return db
      coverage := next
  let mut head := 0
  while head < queue.size do
    let (run,entry) := queue[head]!
    head := head+1
    let (_,_,forks) := scanInputs p graph ordered run coverage true
    for fork in forks do
      -- Changing an input can expose a decision absent from the original run.
      -- Try its legal arms before discarding an otherwise familiar continuation.
      let (stop,next,unrecorded) := scanInputs p graph ordered fork coverage false true
      let productive := next.successors.size > coverage.successors.size || next.branches.size > coverage.branches.size
      let candidates := if productive then #[fork] else unrecorded
      for candidate in candidates do
        let (endPath,seen,_) := if productive then (stop,next,#[]) else
          scanInputs p graph ordered candidate coverage false
        if seen.successors.size > coverage.successors.size || seen.branches.size > coverage.branches.size then
          db ← IO.ofExcept (db.add p idx endPath.path)
          if done_ db then return db
          let tape := endPath.played.fold (fun tape pos used =>
            let prior := tape[pos]?.getD #[]
            tape.insert pos (used ++ prior.extract used.size prior.size)) candidate.tape
          queue := queue.push ({start := entry,tape},entry)
          coverage := seen
    if head % 100 == 0 then
      IO.println s!"Input exploration: {head}/{queue.size} profiles"
      (← IO.getStdout).flush
  IO.println s!"Input exploration: {head} profiles, {db.traces.size} checked replays."
  return db

/-- Expand downstream decisions on existing legal input profiles. A changed
    guard or successor can expose another useful fork on the same continuation. -/
def expandInputs (p : Program) (idx : Tags) (initial : Corpus)
    (done_ : Corpus → Bool := fun _ => false) : IO Corpus := do
  let graph := buildGraph p ((idx.toList.map fun (pc,_) => Observation.mk pc none none none 0).toArray)
  let ordered := idx.map fun _ xs => xs.qsort (fun a b => a.card.site.order < b.card.site.order)
  let runs := (inputRuns p initial).qsort (fun a b => a.start.path.moves.length < b.start.path.moves.length)
  return ← expandRuns p idx ordered graph initial runs done_

/-- Replay a donor entry's external choices from a different reachable title.
The title history includes its original save and every promotion. -/
private def fromTitle (p : Program) (title : Path) (donor : InputRun) : Option InputRun := do
  let (.enter i,_) :: _ := donor.start.path.moves | none
  let start ← title.step p (.enter i)
  let (_,mem) ← withHistory p {names := title.state.names} {} (expand title.moves)
  return {donor with start := ⟨start,{},recordChoice p mem title.state (.enter i),{}⟩}

private def titleBefore (p : Program) (run : InputRun) : Option Path := do
  let (.enter _,1) :: moves := run.start.path.moves | none
  return ⟨← replay p {names := run.start.path.state.names} (expand moves),moves⟩

private def readsOnlyTitle : Expr → Bool
  | .lit _ => true
  | .read r => r.bank == .g
  | .bin _ a b => readsOnlyTitle a && readsOnlyTitle b

private def titlePredicates (g : Graph) : Array Expr := Id.run do
  let mut predicates := #[]
  for node in g.nodes do
    let .test e _ := node.ins.op | continue
    for pred in (conjuncts e).flatMap disjuncts do
      if readsOnlyTitle pred && !predicates.contains pred then predicates := predicates.push pred
  return predicates

/-- An increment can move two inventories on the same side of a test to
different outcomes on the next entry. Keep counter values up through the
largest tested literal and one class above it. -/
private def titleCounters (tests : Array Expr) : Array (Slot × Int) := Id.run do
  let mut upper : Std.HashMap Slot Int := {}
  for e in tests do
    let .bin _ (.read k) (.lit n) := e | continue
    if n > 1 then upper := upper.insert k (max (upper[k]?.getD n) n)
  return upper.toList.toArray

/-- Reuse input profiles at observed guarded menus, then compose actual save
producers and consumers. Choose the longest observed consumer tape to retain
downstream decisions while the ordinary fork worklist explores its alternatives. -/
def crossEntryInputs (p : Program) (idx : Tags) (initial : Corpus)
    (atMenus : Array Observation) : IO Corpus := do
  let graph := buildGraph p ((idx.toList.map fun (pc,_) => Observation.mk pc none none none 0).toArray)
  let ordered := idx.map fun _ xs => xs.qsort (fun a b => a.card.site.order < b.card.site.order)
  let profiles := inputRuns p initial
  let mut db := initial
  for goal in atMenus do
    let action := goal.action.getD .advance
    if (db.atSite goal.cursor).any (fun path => goal.matches path.state action) then continue
    let mut found := false
    for title in initial.titles do
      unless goal.scope.all (fun (e,b) => (e.eval title.state.regs != 0) == b) do continue
      for donor in profiles do
        unless donor.tape.contains goal.cursor do continue
        let some run := fromTitle p title donor | continue
        let (stop,_,_) := scanInputs p graph ordered run {} false false (some goal)
        unless goal.matches stop.path.state action do continue
        let some next := stop.path.step p action | continue
        db ← IO.ofExcept (db.add p idx next)
        found := true
        break
      if found then break
  let mut loads : Std.HashMap Cursor InputRun := {}
  for run in profiles do
    let some pos := run.start.path.state.cursor | continue
    if run.loaded && (loads[pos]?).all (fun prev => prev.tape.size < run.tape.size) then
      loads := loads.insert pos run
  let predicates := titlePredicates graph
  let counters := titleCounters predicates
  for (_,consumer) in loads do
    let some base := titleBefore p consumer | continue
    let mut archives : Std.HashSet Store := {}
    let mut starts := #[]
    for donor in profiles do
      let some archive := donor.saved | continue
      if archives.contains archive then continue
      let some run := fromTitle p base donor | continue
      let (endSchool,_,_) := scanInputs p graph ordered run {} false
      unless endSchool.path.state.cursor.isNone && archive.all (fun (r,v) => endSchool.path.state.regs.read r == v) do continue
      let some story := fromTitle p endSchool.path consumer | continue
      archives := archives.insert archive
      starts := starts.push story
    -- Replay on newly witnessed outcomes of source tests over persistent registers. A
    -- fresh predicate outcome after another award can enable the next ending.
    let mut consumed : Std.HashSet (List Int × Nat × Bool) := {}
    let mut first := true
    repeat
      let mut fresh := #[]
      for title in db.titles do
        let (.enter i,_) :: _ := consumer.start.path.moves | continue
        unless (title.step p (.enter i)).isSome do continue
        let counts := counters.toList.map fun (k,upper) => min (upper+1) (title.state.regs.read k)
        let mut novel := false
        for i in [:predicates.size] do
          let feature := (counts,i,predicates[i]!.eval title.state.regs != 0)
          unless consumed.contains feature do
            novel := true
            consumed := consumed.insert feature
        unless novel do continue
        if let some run := fromTitle p title consumer then fresh := fresh.push run
      if first then fresh := starts ++ fresh
      first := false
      if fresh.isEmpty then break
      db ← expandRuns p idx ordered graph db fresh (fun _ => false)
  return db

/-- Forward intraprocedural reachability is used only to rank search seeds.
Calls may return and retries are left to concrete execution. -/
private def localGuards (p : Program) (target : Cursor) : Array (Cursor × Expr × Bool) := Id.run do
  let some sc := p.findScene? target.scene | return #[]
  let code := sc.code
  let mut reaches := (Array.mkArray (target.pc+1) false).set! target.pc true
  let mut guards := #[]
  for offset in [:target.pc] do
    let pc := target.pc-1-offset
    let falls := reaches[pc+1]!
    let possible := match code[pc]!.op with
      | .go dst => pc < dst && reaches[dst]?.getD false
      | .test _ dst => falls || (pc < dst && reaches[dst]?.getD false)
      | .jump .. | .ret | .returnmenu => false
      | _ => falls
    if let .test e dst := code[pc]!.op then
      let other := pc < dst && reaches[dst]?.getD false
      if falls != other then guards := guards.push (⟨sc.id,pc⟩,e,falls)
    reaches := reaches.set! pc possible
  return guards

/-- Keep the continuation which actually reached a guarding test, and try it
after a different history at a shared input. Prefer a prefix which already has
the needed guard value and agrees on the remaining story registers. -/
private def bridgeGuard (p : Program) (graph : Graph) (db : Corpus) (donor : Path)
    (e : Expr) (polarity : Bool) (goal : Observation) : Option Path := Id.run do
  let mut tape : InputTape := {}
  let mut decisions := []
  let mut state : State := {names := donor.state.names}
  for a in expand donor.moves do
    if a matches .enter _ then
      tape := {}
      decisions := []
    if (a matches .choose _ | .answer _) then
      let some pos := state.cursor | return none
      decisions := (pos,state,tape)::decisions
      tape := tape.insert pos ((tape[pos]?.getD #[]).push a)
    let some next := transition p state a | return none
    state := next
  for (pos,s,played) in decisions do
    if (e.eval s.regs != 0) == polarity then continue
    let mut best := none
    let mut distance := 0
    for point in db.pool[pos]?.getD #[] do
      let t := point.path.state
      unless t.stack == s.stack && (e.eval t.regs != 0) == polarity do continue
      let different := (s.regs.filter fun (k,v) => t.regs.read k != v).length +
        (t.regs.filter fun (k,_) => s.regs.read k == 0).length
      if best.isNone || different < distance then
        best := some point
        distance := different
    let some point := best | continue
    let run : InputRun := {start := ⟨point.path,played,point.memory,{}⟩, tape}
    let (stop,_,_) := scanInputs p graph {} run {} false false (some goal)
    if goal.matches stop.path.state (.choose 0) then return some stop.path
  return none

/-- Search unseen physical menus from covered tests in the same scene. Each
accepted splice executes the real inputs again from its own reachable prefix. -/
def bridgeMenus (p : Program) (idx : Tags) (initial : Corpus) : IO Corpus := do
  let mut db := initial
  let graph := buildGraph p #[]
  for m in gameMenus p do
    if db.seenChoices.contains (m.cursor,0) then continue
    let goal : Observation := ⟨m.cursor,some (.choose 0),none,none,0⟩
    let mut found := false
    for (pos,e,polarity) in localGuards p m.cursor do
      for donor in db.atSite pos do
        if (e.eval donor.state.regs != 0) == polarity then continue
        let some path := bridgeGuard p graph db donor e polarity goal | continue
        for i in [:m.choices.size] do
          let some next := path.step p (.choose i) | continue
          db ← IO.ofExcept (db.add p idx (continueFork p next))
        found := true
        break
      if found then break
  return db

/-- Expand all physical arms for which the corpus already has a reachable
menu state. Each new continuation can expose further menus in any chapter. -/
private def forkMenus (p : Program) (idx : Tags) (initial : Corpus) : IO Corpus := do
  let menus := gameMenus p
  let mut db := initial
  repeat
    let old := db.seenChoices.size
    for menu in menus do
      let some points := db.pool[menu.cursor]? | continue
      let some point := points[0]? | continue
      for i in [:menu.choices.size] do
        if db.seenChoices.contains (menu.cursor,i) then continue
        let some next := point.path.step p (.choose i) | continue
        db ← IO.ofExcept (db.add p idx (continueFork p next))
    if old == db.seenChoices.size then break
  return db

/-- All book-level input discovery starts from the distributed reachable seeds. -/
def inputCorpus (p : Program) (index : Tags) : IO Corpus := do
  let explored ← expandInputs p index (← seedCorpus p index)
  let composed ← crossEntryInputs p index explored ((strategyInventories p).map (·.2))
  forkMenus p index (← bridgeMenus p index composed)

private def downstream (p : Program) (c : Catalog) (book : Array Guide.Section)
    (menuPages : Array Guide.Page) (idx : Tags) (initial : Corpus) : IO (Corpus × Array Finding) := do
  let mut db := initial
  let mut seen : Std.HashSet (Cursor × Nat) := {}
  let mut rows := #[]
  let mut groups : Array ((Nat × Nat) × (Path → R (Array Arm))) := #[
    ((7500,1243),misaeArmsAt p),((555,283),bookArmsAt p)]
  for join in localJoins do
    groups := groups.push (join.position,fun path => do
      let next ← atLine p join.nextMenu.1 join.nextMenu.2
      let arms ← walkArms p path (·.cursor == some next)
      localAgreement p c join arms
      return arms)
  for ((sc,line),check) in groups do
    let pos ← IO.ofExcept (atLine p sc line)
    for path in db.atSite pos do
      let .ok arms := check path | continue
      for arm in arms do
        for opt in arm.decisions do seen := seen.insert opt
        db ← IO.ofExcept (db.add p idx arm.path)
      break
  let strategy ← IO.ofExcept (atLine p 6428 4542)
  let mut checkedStrategy := true
  for empty in [true,false] do
    let mut results := #[]
    for path in db.atSite strategy do
      let regs := path.state.regs
      unless regs.read ⟨.g,2⟩ == 1 && regs.read ⟨.g,32⟩ == 0 &&
          (regs.read ⟨.g,0⟩ == 0) == empty do continue
      let .ok arms := lightArmsAt p path | continue
      for (i,arm) in arms.toList.enum do
        let f := outcomeFinding p c book arm 6429 (!empty && i == 1) (i == 1)
        results := results.push {f with id := f.id ++ (if empty then "/empty" else "")}
        db ← IO.ofExcept (db.add p idx arm)
      break
    if results.isEmpty then
      checkedStrategy := false
      for i in [false,true] do
        results := results.push ⟨"hiddenOutcome",s!"6429/light/{!empty && i}/meeting/{i}" ++
          (if empty then "/empty" else ""),"EVIDENCE_GAP","no checked strategy fork with the required inventory",none⟩
    rows := rows ++ results
  if checkedStrategy then seen := (seen.insert (strategy,0)).insert (strategy,1)
  rows := rows.push (secondLightFinding p c book db)
  let menus := gameMenus p
  for page in menuPages do
    for m in page.hiddenMenus do
      let pos ← IO.ofExcept (atLine p (← IO.ofExcept (sceneId m.scene)) m.menuLine)
      for opt in m.choices do
        let key := s!"{m.scriptMenuId}/{opt.index}"
        rows := rows.push (if seen.contains (pos,opt.index) then
          ⟨"hiddenMenu",key,"PASS","checked the downstream branches from a shared legal prefix",none⟩
          else ⟨"hiddenMenu",key,"EVIDENCE_GAP","no checked downstream comparison for this menu arm",none⟩)
    for m in page.menus do
      for v in m.variants.getD #[] do
        let sc ← IO.ofExcept (sceneId m.scene)
        let mut proved := #[]
        if let #[site] := menus.filter (fun x => x.cursor.scene == sc && exactOptions x.choices v.choices) then
          for path in db.atSite site.cursor do
            let .ok arms := partnerArmsAt p site v path | continue
            for arm in arms do
              db ← IO.ofExcept (db.add p idx arm.path)
              proved := proved.push arm.decisions.head!.2
            break
        for opt in v.choices do
          let key := s!"{v.id}/{opt.index}"
          rows := rows.push (if proved.contains opt.index then
            ⟨"partner",key,"PASS","checked the final shot and route dispatch",none⟩
            else ⟨"partner",key,"EVIDENCE_GAP","no checked dispatch from this roster",none⟩)
  return (db,rows)

def verifyBook (book : Array Guide.Section) (menuPages : Array Guide.Page) : IO Report := do
  let p := program
  let c ← match catalog p book menuPages with
    | .ok c => pure c
    | .error msg => return ⟨#[⟨"menu","source-inventory","ERROR",msg,none⟩]⟩
  let outcomes ← match persistentClaims p book c with
    | .ok claims => pure claims
    | .error msg => return ⟨#[⟨"persistentOutcome","guide-mappings","ERROR",msg,none⟩]⟩
  let mut report : Report := ⟨book.flatMap (mappingFindings c)⟩
  for (src,dst) in missingMenuEdges c book do
    report := ⟨report.results.push ⟨"menu",src ++ " → " ++ dst,"ERROR","game option has no successor edge",none⟩⟩
  let index := watchLight p (tags book c)
  let forks ← inputCorpus p index
  let (initial,_) ← downstream p c book menuPages index forks
  let discovery ← discover p (workItems p book c outcomes) index initial
  let (corpus,findings) ← downstream p c book menuPages index discovery.db
  report := ⟨report.results ++ findings⟩
  for m in gameMenus p do
    for i in [:m.choices.size] do
      let id := s!"{scriptKey m.cursor.scene m.line}/{i}"
      report := ⟨report.results.push (if corpus.seenChoices.contains (m.cursor,i) then
        ⟨"menuOption",id,"PASS","executed the physical option from a reachable prefix",none⟩ else
        ⟨"menuOption",id,"EVIDENCE_GAP","mapped physical option not observed in legal replays",none⟩)⟩
  for ch in book do
    for e in ch.edges do
      let key := ch.sectionId ++ "/" ++ e.id
      let evidence := do
        if let some count := discovery.proved[("edge",key)]? then return count
        let some src := c.goals[e.fromId]? | throw s!"missing source anchor {e.fromId}"
        let some dst := c.goals[e.to]? | throw s!"missing target anchor {e.to}"
        unless src.any (fun a => dst.any (directCoverage c ch a ·)) do
          throw s!"incomplete intermediate card coverage in {ch.sectionId}"
        let cert ← edgeFromTrace p c ch corpus e.fromId e.to
        validateEnding p c e cert
        return cert.history.length+cert.actions.length
      report := ⟨report.results.push (result "edge" key evidence)⟩
  let passedEdges := Std.HashSet.ofList <| report.results.toList.filterMap fun f =>
    if f.kind == "edge" && f.status == "PASS" then some f.id else none
  for key in Ending.presentationKeys do
    let declared := book.toList.flatMap fun ch => ch.edges.toList.filterMap fun e =>
      if c.nodes[e.to]?.bind (·.presentation) == some key then some (ch.sectionId ++ "/" ++ e.id) else none
    let proved := declared.any passedEdges.contains
    report := ⟨report.results.push ⟨"endingPresentation",key,if proved then "PASS" else "EVIDENCE_GAP",
      if proved then "replayed the full source presentation on its declared incoming edge"
      else if declared.isEmpty then "missing guide mapping for this distinct source presentation"
      else "no checked incoming edge for the full presentation",none⟩⟩
  for claim in outcomes do
    let evidence := match discovery.proved[("persistentOutcome",claim.key)]? with
      | some steps => .ok steps
      | none => persistentEvidence p c corpus claim
    report := ⟨report.results.push (result "persistentOutcome" claim.key evidence
      "replayed the changing register and its mapped guide card")⟩
  report := ⟨report.results ++ missingObserved p c book corpus⟩
  let lookup := corpus.atSite
  let mut choices : Std.HashMap String (R Nat) := {}
  for ch in book do
    for n in ch.nodes do
      if n.choiceRef.isSome then
        choices := choices.insert n.id (match discovery.proved[("choiceRef",n.id)]? with
          | some steps => .ok steps
          | none => precedingChoice p c n false lookup lookup false)
  for ch in book do
    for n in ch.nodes do
      for j in n.jumps do
        let key := n.id ++ " → " ++ j.target.nodeId
        report := ⟨report.results.push (result "jump" key (do
          if let some steps := discovery.proved[("jump",key)]? then return steps
          unless c.goals.contains n.id do throw s!"missing jump source {n.id}"
          unless c.goals.contains j.target.nodeId do throw s!"missing jump target {j.target.nodeId}"
          jumpClaim p c book corpus ch n j))⟩
      if let some evidence := choices[n.id]? then
        report := ⟨report.results.push (result "choiceRef" n.id evidence
          (if usesSchoolSave c n then "replayed both school choices through the accepted save, load and current test"
           else "replayed the current-run choice and checked the alternate guard outcome"))⟩
        let skipped := match discovery.proved[("includesSkipped",n.id)]? with
          | some steps => .ok steps
          | none => precedingChoice p c n true lookup lookup false
        if let some row := skipFinding p c ch n evidence skipped then
          report := ⟨report.results.push row⟩
      else if n.includesSkipped == some true then
        report := ⟨report.results.push ⟨"includesSkipped",n.id,"ERROR","no referenced choice",none⟩⟩
      if let some ref := n.conditionRef then
        let evidence := conditionEvidence p c ch n ref choices lookup false
        report := ⟨report.results.push (result "conditionRef" n.id evidence)⟩
      for (gi,g) in (n.comment.bind (·.optionGroups) |>.getD #[]).toList.enum do
        for (ci,choice) in g.choices.toList.enum do
          let key := s!"{n.id}/{gi}/{ci}"
          report := ⟨report.results.push (commentOptionFinding p c corpus key choice.choiceRef)⟩
  let findings := report.results.map fun f =>
    if f.status == "EVIDENCE_GAP" && discovery.limits.contains (f.kind,f.id) then
      {f with message := f.message ++ " (mapped target, sliced search reached its state budget)"}
    else f
  return ⟨findings⟩

def query (ids : List String) (sections : Array Guide.Section) (pages : Array Guide.Page) : IO Unit := do
  let c ← IO.ofExcept (catalog program sections pages)
  let some src := ids.head? | throw (IO.userError "missing starting card")
  let dst := ids.getLast!
  let plans ← IO.ofExcept (objectives c ids)
  let idx := (tags sections c).map fun _ xs => xs.map fun t =>
    if t.card.id == src && !t.destinations.contains dst then {t with destinations := t.destinations.push dst}
    else t
  let corpus ← seedCorpus program idx
  let key := ("query",String.intercalate " → " ids)
  let sites := (ids.flatMap fun id => (sitesFor c id).toList.flatMap fun s =>
    ((s.prior.getD #[] ++ s.excludedChoices.flatten).map (·.cursor)).toList)
  let accepts := checkEndpoints program c src dst
  let existing := fun (db : Corpus) => [db.edges[(src,dst)]?,db.jumps[(src,dst)]?].findSome? fun h => do
    let hit ← h
    let cert ← (extract db program hit).toOption
    guard (accepts cert)
    return hit.stop
  let task : Task := ⟨key,plans,fun _ => false,accepts,false,Std.HashSet.ofList sites⟩
  let showResult := fun (steps : Nat) => IO.println s!"{key.2}: {steps} checked steps from the title"
  if let some steps := existing corpus then return ← showResult steps
  let fast ← discover program #[task] idx corpus
  if let some steps := fast.proved[key]? then return ← showResult steps
  let expanded ← expandInputs program idx corpus (fun db => (existing db).isSome)
  if let some steps := existing expanded then return ← showResult steps
  let finalSearch ← discover program #[task] idx expanded
  if let some steps := finalSearch.proved[key]? then return ← showResult steps
  if finalSearch.limits.contains key then throw (IO.userError "no checked witness within the search budget")
  throw (IO.userError "exhausted the prepared search without a checked witness")

def writeReport (file : System.FilePath) (r : Report) : IO Unit := do
  if let some parent := file.parent then IO.FS.createDirAll parent
  IO.FS.writeFile file ((toJson r).pretty ++ "\n")

def verifyAll (strict : Bool) (file : Option String)
    (sections : Array Guide.Section) (pages : Array Guide.Page) : IO Unit := do
  let report ← verifyBook sections pages
  if let some name := file then writeReport name report
  let errors := report.count "ERROR"
  let warnings := report.count "WARN"
  let gaps := report.count "EVIDENCE_GAP"
  IO.println s!"{report.count "PASS"} PASS, {errors} ERROR, {warnings} WARN, {gaps} EVIDENCE_GAP"
  if errors > 0 || (strict && (warnings+gaps > 0)) then throw (IO.userError "guide verification failed")

def diffReports (left right : String) : IO Unit := do
  let read := fun (path : String) => do
    let json ← IO.ofExcept (Json.parse (← IO.FS.readFile path))
    IO.ofExcept (fromJson? (α := Report) json)
  let before ← read left
  let after ← read right
  let key := fun f : Finding => (f.kind,f.id)
  let old := Std.HashMap.ofList (before.results.toList.map fun f => (key f,f.status))
  let new := Std.HashMap.ofList (after.results.toList.map fun f => (key f,f.status))
  for k in ((old.toList ++ new.toList).map Prod.fst).eraseDups do
    if old[k]? != new[k]? then IO.println s!"{k.1} {k.2}: {old[k]?.getD "absent"} → {new[k]?.getD "absent"}"

end Clannad.Verify
