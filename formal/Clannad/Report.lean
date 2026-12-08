import Clannad.Basketball
import Clannad.Successors
import Clannad.Hidden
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
      for o in c.goals[n.id]?.getD #[] do
        index := index.insert o.cursor ((index[o.cursor]?.getD #[]).push ⟨ch.sectionId,mappedSite c n o,opens,n.kind == "title_badge"⟩)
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
  origins : List (Option (Cursor × Nat))
  deriving Inhabited

def originsAt (cards : Array Tag) (mem : Choices) := cards.toList.filterMap fun t => do
  let options ← t.card.prior
  let visits := if t.card.fromSave then mem.loaded.getD [] else mem.current
  return (lastVisit options visits).bind fun (s,i) => s.cursor.map (·,i)

structure Corpus where
  traces : Array (Array Action) := #[]
  activities : Std.HashMap String (Array (String × Hit)) := {}
  edges : Std.HashMap (String × String) Hit := {}
  pool : Std.HashMap Cursor (Array Checkpoint) := {}
  seenChoices : Std.HashSet (Cursor × Nat) := {}
  deriving Inhabited

def Corpus.atSite (db : Corpus) (pos : Cursor) : Array Path :=
  (db.pool[pos]?.getD #[]).map (·.path)

/-- Index the actual ordered observations of a replay. Title entry starts a new
run. The checker replays each reported interval with the chapter's own card set. -/
def Corpus.add (db : Corpus) (p : Program) (byPC : Tags) (path : Path) : R Corpus := do
  let moves := (expand path.moves).toArray
  let trace := db.traces.size
  let mut db := {db with traces := db.traces.push moves}
  let mut pending : List (String × String × String) := []
  let mut mainCards : Std.HashSet String := {}
  let mut last : Std.HashMap String (Array String × Nat) := {}
  let mut current : Path := {}
  let mut mem : Choices := {}
  for i in [:moves.size] do
    let a := moves[i]!
    let s := current.state
    if a matches .enter _ then
      last := {}
      pending := []
    if let some pos := s.cursor then
      let cards := byPC[pos]?.getD #[]
      -- End the previous detail instance only on a real entrance. Another
      -- main-card observation before the badge cancels the pending expansion.
      if !cards.isEmpty then
        let hits := cards.filter (fun t => t.card.matches s a mem)
        pending := pending.filter fun (main,_,_) => !hits.any (fun t => !t.badge && t.sectionId == main)
        for t in hits do
          for (sid,badge) in t.opens do pending := (t.sectionId,sid,badge)::pending
        for (_,sid,id) in pending do
          if hits.any (fun t => t.badge && t.card.id == id) then last := last.erase sid
        pending := pending.filter fun (_,_,id) => !hits.any (fun t => t.badge && t.card.id == id)
      let isMenu := a matches .choose _
      if isMenu || !cards.isEmpty then
        let points := db.pool[pos]?.getD #[]
        let origins := originsAt cards mem
        if !points.any (fun x => x.path.state == s && x.origins == origins) then
          db := {db with pool := db.pool.insert pos (points.push ⟨current,origins⟩)}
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
    let some t := current.step p a | throw s!"illegal action at trace {trace} step {i}"
    mem := recordChoice p mem s a
    current := t
  unless current.state == path.state do throw "corpus endpoint disagrees with replay"
  return db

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
        j.toAnchor.any badge.anchors.contains && ch.edges.any (fun e => e.fromId == badge.id && e.to == dst) do continue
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

def hiddenCoverage (p : Program) (c : Catalog) (menuPages : Array Guide.Page) (byPC : Tags)
    (initial : Corpus) (book := sections) : R (Corpus × Array Finding) := do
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

def testHidden : IO Unit := do
  let c ← IO.ofExcept (catalog program)
  let (db,items) ← IO.ofExcept (hiddenCoverage program c pages (tags sections c) {})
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

def referenceTests : IO Unit := do
  let p := program
  let c ← IO.ofExcept (catalog p)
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

def endingCardTests : IO Unit := do
  let p := program
  let c ← IO.ofExcept (catalog p)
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

def kappeiSkippedTest : IO Unit := do
  let p := program
  let c ← IO.ofExcept (catalog p)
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

def partnerTest : IO Unit := do
  let (_,notes) ← IO.ofExcept (partnerCoverage program pages {} {})
  for note in notes do IO.println s!"{note.id}: {note.status} {note.message}"
  unless notes.size == 10 && notes.all (·.status == "PASS") do throw (IO.userError "incomplete partner coverage")

def schoolCorpus (p : Program) (c : Catalog) (idx : Tags) (title : Path) (initial : Corpus) : R Corpus := do
  let second ← yoshinoRepeat p c title
  let mut db ← initial.add p idx second
  for story in ← schoolVariants p title do db ← db.add p idx story
  return db

def savedSchoolTest (entered : Path) : IO Unit := do
  let p := program
  let c ← IO.ofExcept (catalog p)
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
      let mut skipped := false
      for g in gs do
        for seed in lookup g.cursor do
          let some next := seed.step p .advance | continue
          let cert := Certificate.mk .steamDefault (expand seed.moves) [.advance] next.state
          if opts.any (fun o => if usesSchoolSave c n then savedVisit p opts o g cert true
              else choiceProof p opts o g cert true) then skipped := true; break
        if skipped then break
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

def successorTest (unlock : Path) : IO Unit := do
  let p := program
  let c ← IO.ofExcept (catalog p)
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

def basketballTest : IO Unit := do
  let p := program
  let c ← IO.ofExcept (catalog p)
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

def verifyBook (book : Array Guide.Section) (menuPages : Array Guide.Page) : IO Report := do
  let p := program
  let .ok c := catalog p book menuPages | return ⟨#[⟨"menu","source-inventory","ERROR",
    (match catalog p book menuPages with | .error msg => msg | _ => ""),none⟩]⟩
  let mut report : Report := {}
  for (src,dst) in missingMenuEdges c book do
    report := ⟨report.results.push ⟨"menu",src ++ " → " ++ dst,"ERROR","game option has no successor edge",none⟩⟩
  let index := tags book c
  let mut corpus := ({} : Corpus)
  let entered ← unlockAfterStory p
  corpus ← IO.ofExcept (corpus.add p index entered)
  match (returnToTitle p entered).bind (fun title => schoolCorpus p c index title corpus) with
  | .ok updated => corpus := updated
  | .error why => report := ⟨report.results.push ⟨"schoolSave","routes","EVIDENCE_GAP",why,none⟩⟩
  match successorCorpus p index corpus entered with
  | .ok updated => corpus := updated
  | .error why => report := ⟨report.results.push ⟨"successor","route checkpoints","EVIDENCE_GAP",why,none⟩⟩
  match basketballPaths p with
  | .ok paths => for path in paths do corpus ← IO.ofExcept (corpus.add p index path)
  | .error why => report := ⟨report.results.push ⟨"basketball","route replays","EVIDENCE_GAP",why,none⟩⟩
  if let .ok path := kappeiMenuPath p then corpus ← IO.ofExcept (corpus.add p index path)
  for ending in ← commonEndings p do
    let arms ← IO.ofExcept (walkArms p ending (·.cursor.isNone))
    for a in arms do corpus ← IO.ofExcept (corpus.add p index a.path)
  match hiddenCoverage p c menuPages index corpus book with
  | .error msg => report := ⟨report.results.push ⟨"hiddenMenu","downstream","EVIDENCE_GAP",msg,none⟩⟩
  | .ok (updated,findings) => corpus := updated; report := ⟨report.results ++ findings⟩
  let (withPartners,variants) ← IO.ofExcept (partnerCoverage p menuPages index corpus)
  corpus := withPartners
  report := ⟨report.results ++ variants⟩
  for ch in book do
    for e in ch.edges do
      let attempt := findEdge p c ch corpus e
      if let .ok cert := attempt then
        if !corpus.edges.contains (e.fromId,e.to) then
          let moves := (cert.history ++ cert.actions).foldl (fun ms a => push ms a) []
          corpus ← IO.ofExcept (corpus.add p index ⟨cert.target,moves⟩)
      let evidence := do
        let cert ← attempt
        validateEnding p c e cert
        return cert.history.length + cert.actions.length
      report := ⟨report.results.push (result "edge" (ch.sectionId ++ "/" ++ e.id) evidence)⟩
  report := ⟨report.results ++ missingObserved p c book corpus⟩
  let lookup := corpus.atSite
  let mut choices : Std.HashMap String (R Nat) := {}
  for ch in book do
    for n in ch.nodes do
      if n.choiceRef.isSome then
        choices := choices.insert n.id (precedingChoice p c n false lookup lookup)
  for ch in book do
    for n in ch.nodes do
      for j in n.jumps do
        let key := n.id ++ " → " ++ j.target.nodeId
        report := ⟨report.results.push (result "jump" key (do
          checkRefSection c j.target
          let dest := c.nodes[j.target.nodeId]!
          unless j.toAnchor.all dest.anchors.contains && j.toPage.all (· == dest.page) do
            throw "jump does not name an anchor on its destination"
          if j.toAnchor.any (fun key => (key.splitOn "_ret").length == 2) then return ← eventReturn p c book corpus n j
          if j.kind == "retry" then
            let cert ← edgeFromTrace p c ch corpus n.id j.target.nodeId
            return cert.history.length + cert.actions.length
          let start ← (c.goals[n.id]?).elim (.error "missing jump source") pure
          for site in start do
            for seed in lookup site.cursor do
              if let .ok cert := reachFrom p c n.id j.target.nodeId seed 3000 then
                return cert.history.length + cert.actions.length
          let cert ← reachFrom p c n.id j.target.nodeId {} 3000
          return cert.history.length + cert.actions.length))⟩
      if let some evidence := choices[n.id]? then
        report := ⟨report.results.push (result "choiceRef" n.id evidence
          (if usesSchoolSave c n then "replayed both school choices through the accepted save, load and current test"
           else "replayed the current-run choice and checked the alternate guard outcome"))⟩
        if n.includesSkipped == some true then
          let both := do
            let _ ← evidence
            precedingChoice p c n true lookup lookup
          report := ⟨report.results.push (result "includesSkipped" n.id both)⟩
        else if evidence.isOk then
          if let .ok count := precedingChoice p c n true lookup lookup then
            report := ⟨report.results.push ⟨"includesSkipped",n.id,"ERROR",
              (if usesSchoolSave c n then "the loaded school run skipped the referenced menu"
               else "the guard also matches with no visit to the referenced menu in this run"),some count⟩⟩
      else if n.includesSkipped == some true then
        report := ⟨report.results.push ⟨"includesSkipped",n.id,"ERROR","no referenced choice",none⟩⟩
      if let some ref := n.conditionRef then
        let evidence := conditionEvidence p c ch n ref choices lookup
        report := ⟨report.results.push (result "conditionRef" n.id evidence)⟩
      for (gi,g) in (n.comment.bind (·.optionGroups) |>.getD #[]).toList.enum do
        for (ci,choice) in g.choices.toList.enum do
          let key := s!"{n.id}/{gi}/{ci}"
          let f : Finding := match liveOptions p c choice.choiceRef with
            | .ok opts => ⟨"comment.choiceRef",key,"PASS",s!"{choice.choiceRef.nodeId}: {opts.size} verified game option mapping(s)",none⟩
            | .error err => ⟨"comment.choiceRef",key,"ERROR",err,none⟩
          report := ⟨report.results.push f⟩
  return report

def writeReport (file : System.FilePath) (r : Report) : IO Unit := do
  if let some parent := file.parent then IO.FS.createDirAll parent
  IO.FS.writeFile file ((toJson r).pretty ++ "\n")

def verifyAll (strict : Bool) (file : Option String) : IO Unit := do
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
