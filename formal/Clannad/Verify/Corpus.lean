import Clannad.GuideHistory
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

def result (kind id : String) (r : R Nat) (message := "replayed from the fresh title") : Finding := match r with
  | .ok n => ⟨kind,id,"PASS",message,some n⟩
  | .error e => ⟨kind,id,"EVIDENCE_GAP",e,none⟩

structure Tag where
  sectionId : String
  card : CardSite
  opens : List (String × String) := []
  badge : Bool := false
  destinations : Array String := #[]
  deriving Inhabited

abbrev CardTags := Std.HashMap Cursor (Array Tag)

structure Tags where
  sites : CardTags := {}
  ordered : CardTags := {}
  pcs : Std.HashMap Nat (Array Nat) := {}
  historySites : Std.HashSet Cursor := {}
  deriving Inhabited

def Tags.withSites (idx : Tags) (sites : CardTags) : Tags := Id.run do
  let mut pcs : Std.HashMap Nat (Array Nat) := {}
  for (pos,_) in sites do
    pcs := pcs.insert pos.scene ((pcs[pos.scene]?.getD #[]).push pos.pc)
  return {idx with sites, pcs := pcs.map fun _ xs => xs.qsort (· < ·)
                   ordered := sites.map fun _ xs => xs.qsort (fun a b => a.card.site.order < b.card.site.order)}

def Tags.graph (idx : Tags) (p : Program) : Graph :=
  buildGraph p (idx.sites.toList.map (fun (pc,_) => Observation.mk pc none none none 0)).toArray

def Tags.freeRoom (idx : Tags) (pos : Cursor) (room : Nat) : Nat := Id.run do
  let xs := idx.pcs[pos.scene]?.getD #[]
  let mut lo := 0
  let mut hi := xs.size
  while lo < hi do
    let mid := (lo+hi)/2
    if xs[mid]! < pos.pc then lo := mid+1 else hi := mid
  return min room ((xs[lo]?.getD (pos.pc+room))-pos.pc)

def Tags.record (idx : Tags) (p : Program) (mem : Choices) (s : State) (a : Action) :=
  if (a matches .choose _) && !s.cursor.any idx.historySites.contains then mem else recordChoice p mem s a

def returnKey (page : Nat) (anchor : String) : Option String := do
  let pre := s!"p{page}_ret"
  guard (anchor.startsWith pre && anchor.length > pre.length)
  return anchor.drop pre.length

def entranceMatches (main badge : Guide.Node) (out : Guide.Jump) (anchor : String) : Bool :=
  main.anchors.contains anchor && badge.kind == "title_badge" && out.toPage == some badge.page &&
    (returnKey main.page anchor).any fun key =>
      let name := s!"p{badge.page}_{key}"
      out.toAnchor == some name && badge.anchors.contains name

def tags (p : Program) (book : Array Guide.Section) (c : Catalog) : Tags := Id.run do
  let mut index : CardTags := {}
  let mut historySites : Std.HashSet Cursor := {}
  for (_,ch) in c.chapters do
    for n in ch.nodes do
      for o in (referencedOptions c n).getD #[] ++ (excludedOptions c n).flatten do
        historySites := historySites.insert o.cursor
      let some ref := n.conditionRef | continue
      let children := (ch.edges.filter (·.fromId == n.id)).filterMap fun e => c.nodes[e.to]?
      if children.isEmpty || children.any (·.choiceRef.isSome) then continue
      for opt in conditionMenuRefs p c ref do
        let .ok options := liveOptions p c opt | continue
        for (site,_) in options do historySites := historySites.insert site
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
  return ({historySites} : Tags).withSites index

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

deriving instance ToJson, FromJson for NameMode, Action
deriving instance Hashable for State

/-- Chronological runs, starting at a fresh title with the recorded name profile. -/
structure Trace where
  names : NameMode
  moves : Array (Action × Nat)
  deriving Inhabited, DecidableEq, Hashable, ToJson, FromJson

def Trace.ofPath (path : Path) : Trace :=
  ⟨path.state.names,path.moves.reverse.toArray⟩

def Trace.slice (t : Trace) (start stop : Nat) : List Action := Id.run do
  let mut offset := 0
  let mut result := []
  for (a,n) in t.moves do
    if offset ≥ stop then break
    let count := min stop (offset+n) - max start offset
    result := List.replicate count a ++ result
    offset := offset+n
  return result.reverse

def Trace.afterPrefix (t : Trace) (prefixPath : Path) : Option Moves := do
  guard (t.names == prefixPath.state.names)
  let mut rest := t.moves.toList
  for (a,n) in prefixPath.moves.reverse do
    let (b,k) :: tail := rest | none
    guard (a == b && n ≤ k)
    rest := if n == k then tail else (b,k-n)::tail
  return rest

/-- Count partial truth assignments too. Satisfying the first literal of a
    compound guard can make a later intervention productive. -/
def guardBitsBy (eval : Expr → Int) (e : Expr) (bits : Nat := 1) : Nat :=
  match e with
  | .bin .and a b | .bin .or a b => guardBitsBy eval b (guardBitsBy eval a bits)
  | other => 2 * bits + (if eval other != 0 then 1 else 0)

def guardBits (e : Expr) (regs : Store) := guardBitsBy (Expr.eval regs) e

inductive TraceFeature where
  | branch (site : Cursor) (value : Nat)
  | successor (src dst : String)
  | unmappedWrite (site : Cursor) (slot : Slot) (before after : Int)
  deriving BEq, Hashable, Inhabited

structure Corpus where
  features : Array (Std.HashSet TraceFeature) := #[]
  visits : Array (Std.HashMap Cursor (Array Hit)) := #[]
  newPoints : Array (Cursor × Checkpoint) := #[]
  traces : Array Trace := #[]
  activities : Std.HashMap String (Array (String × Hit)) := {}
  edges : Std.HashMap String (Std.HashMap (String × String) (Array Hit)) := {}
  checkpoints : Std.HashSet (State × List (Option (Cursor × Nat))) := {}
  pool : Std.HashMap Cursor (Array Checkpoint) := {}
  jumps : Std.HashMap (String × String) Hit := {}
  titles : Array Path := #[{}]
  seenChoices : Std.HashSet (Cursor × Nat) := {}
  optionCards : Std.HashMap String Hit := {}
  writes : Std.HashMap Cursor Hit := {}
  mappedWrites : Std.HashMap Cursor (String × Hit) := {}
  deriving Inhabited

def Corpus.edgeHits (db : Corpus) (ch src dst : String) : Array Hit :=
  (db.edges[ch]?.bind (·[(src,dst)]?)).getD #[]

def Corpus.atSite (db : Corpus) (pos : Cursor) : Array Path :=
  (db.pool[pos]?.getD #[]).map (·.path)

/-- Index the actual ordered observations of a replay. Title entry starts a new
run. The checker replays each reported interval with the chapter's own card set. -/
def Corpus.indexTrace (db : Corpus) (p : Program) (byPC : Tags) (tape : Trace)
    (expected : Option State := none) (trace := db.traces.size) : R Corpus := Id.run do
  unless validProfile p tape.names do return .error s!"invalid name profile in trace {trace}"
  let mut db : Corpus := {db with traces := db.traces.push tape}
  let mut pending : List (String × String × String) := []
  let mut departures : Std.HashMap String (List (String × Nat × Nat)) := {}
  let mut mainCards : Std.HashSet String := {}
  let mut last : Std.HashMap String (Array String × Nat) := {}
  let mut current : Path := {state := {names := tape.names}}
  let mut mem : Choices := {}
  let mut visits : Std.HashMap Cursor (Array Hit) := {}
  let mut features : Std.HashSet TraceFeature := {}
  let mut previous : Std.HashMap String String := {}
  let mut dirty := false
  let mut i := 0
  for (a,count) in tape.moves do
    let mut remaining := count
    while remaining > 0 do
      let s := current.state
      if a matches .enter _ then
        last := {}
        pending := []
        previous := {}
        departures := {}
        unless db.titles.any (·.state == s) do db := {db with titles := db.titles.push current}
      if let some pos := s.cursor then
        -- Only a persistent write can change the next title during a run.
        if dirty then
          if let some restart := current.step p .interrupt then
            unless db.titles.any (·.state == restart.state) do
              db := {db with titles := db.titles.push restart}
            dirty := false
        if a == .advance then
          let room := min remaining (p.narrationRoom pos)
          if room > 0 then
            let n := byPC.freeRoom pos room
            if n > 0 then
              current := ⟨s.afterNarrations pos n,push current.moves .advance n⟩
              i := i+n
              remaining := remaining-n
              continue
        let cards := byPC.sites[pos]?.getD #[]
        for tag in byPC.ordered[pos]?.getD #[] do
          unless tag.badge || !tag.card.matches s a mem do
            features := features.insert (.successor (previous[tag.sectionId]?.getD "") tag.card.id)
            previous := previous.insert tag.sectionId tag.card.id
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
        if isMenu || (a matches .answer _) || byPC.sites.contains pos then
          let visit : Hit := ⟨i,i+1,trace⟩
          visits := visits.insert pos ((visits[pos]?.getD #[]).push visit)
          let points := db.pool[pos]?.getD #[]
          let origins := originsAt cards mem
          unless db.checkpoints.contains (s,origins) do
            let point : Checkpoint := ⟨current,mem,origins⟩
            db := {db with
              checkpoints := db.checkpoints.insert (s,origins)
              pool := db.pool.insert pos (points.push point)
              newPoints := db.newPoints.push (pos,point)}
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
                    let activities := db.activities[src]?.getD #[]
                    db := {db with activities := db.activities.insert src (activities.push (dst,⟨startIndex,i+1,trace⟩))}
                  let edges := db.edges[ch]?.getD {}
                  let hits := (edges[(src,dst)]?.getD #[]).push ⟨startIndex,i+1,trace⟩
                  db := {db with edges := db.edges.insert ch (edges.insert (src,dst) hits)}
            last := last.insert ch (ids,i)
      let ins := s.cursor.bind (p.fetch ·)
      let next := match s.cursor with
        | some pos => ins.bind fun op => execute p s pos op.op a
        | none => enterTitle p s a
      let some state := next | return .error s!"illegal action at trace {trace} step {i}"
      let t : Path := ⟨state,push current.moves a⟩
      if let some pos := s.cursor then
        let feature := match ins.map Instr.op,a with
          | some (.test e _),_ => some (guardBits e s.regs)
          | _,.choose j => some j
          | _,.answer v => some (if v then 1 else 0)
          | _,_ => none
        if let some value := feature then features := features.insert (.branch pos value)
        if let some (.set slot _) := ins.map Instr.op then
          if slot.bank == .g && s.regs.read slot != state.regs.read slot then
            dirty := true
            let hit : Hit := ⟨i,i+1,trace⟩
            unless db.writes.contains pos do db := {db with writes := db.writes.insert pos hit}
            if let some tag := (byPC.sites[pos]?.getD #[]).find? (fun tag => tag.card.matches s a mem) then
              unless db.mappedWrites.contains pos do
                db := {db with mappedWrites := db.mappedWrites.insert pos (tag.card.id,hit)}
            else
              features := features.insert (.unmappedWrite pos slot (s.regs.read slot) (state.regs.read slot))
            unless byPC.sites.contains pos do
              visits := visits.insert pos ((visits[pos]?.getD #[]).push hit)
      mem := byPC.record p mem s a
      current := t
      i := i+1
      remaining := remaining-1
  unless expected.all (· == current.state) do return .error "corpus endpoint disagrees with replay"
  if current.state.cursor.isNone && !db.titles.any (·.state == current.state) then
    db := {db with titles := db.titles.push current}
  return .ok {db with features := db.features.push features, visits := db.visits.push visits}

def Corpus.add (db : Corpus) (p : Program) (byPC : Tags) (path : Path) : R Corpus :=
  db.indexTrace p byPC (.ofPath path) (some path.state)

def extract (db : Corpus) (p : Program) (h : Hit) : R Certificate := do
  let some run := db.traces[h.trace]? | throw "unknown trace"
  let history := run.slice 0 h.start
  let actions := run.slice h.start h.stop
  let some target := replay p {names := run.names} (history ++ actions) | throw "invalid trace interval"
  return ⟨run.names,history,actions,target⟩

private def keepFirst [BEq α] [Hashable α] (old incoming : Std.HashMap α β) :=
  incoming.fold (fun out k v => if out.contains k then out else out.insert k v) old

/-- Each local trace already uses its final trace number. Append observations in
file order, keeping the earliest checkpoint and witness for first-hit indexes. -/
def Corpus.mergeTrace (db part : Corpus) : Corpus := Id.run do
  let mut edges := db.edges
  for (ch,entries) in part.edges do
    let merged := entries.fold (fun m k hs => m.insert k ((m[k]?.getD #[]) ++ hs)) (edges[ch]?.getD {})
    edges := edges.insert ch merged
  let activities := part.activities.fold (fun m k hs => m.insert k ((m[k]?.getD #[]) ++ hs)) db.activities
  let mut pool := db.pool
  let mut keys := db.checkpoints
  let mut points := db.newPoints
  for (pos,point) in part.newPoints do
    let key := (point.path.state,point.origins)
    unless keys.contains key do
      keys := keys.insert key
      pool := pool.insert pos ((pool[pos]?.getD #[]).push point)
      points := points.push (pos,point)
  let titles := part.titles.foldl (fun ts t => if ts.any (·.state == t.state) then ts else ts.push t) db.titles
  return {
    features := db.features ++ part.features
    visits := db.visits ++ part.visits
    traces := db.traces ++ part.traces
    newPoints := points
    checkpoints := keys
    pool, edges, activities, titles
    seenChoices := part.seenChoices.fold (·.insert ·) db.seenChoices
    jumps := keepFirst db.jumps part.jumps
    optionCards := keepFirst db.optionCards part.optionCards
    writes := keepFirst db.writes part.writes
    mappedWrites := keepFirst db.mappedWrites part.mappedWrites }

def Corpus.indexTapes (p : Program) (idx : Tags) (tapes : Array Trace) : IO Corpus := do
  let mut db : Corpus := {}
  -- Bound the number of live partial indexes while long tapes are replaying.
  for base in [:tapes.size:16] do
    let mut jobs := #[]
    for i in [base:min tapes.size (base+16)] do
      let tape := tapes[i]!
      jobs := jobs.push (← IO.asTask do
        let result ← IO.lazyPure fun _ => ({} : Corpus).indexTrace p idx tape none i
        IO.ofExcept result)
    for job in jobs do db := db.mergeTrace (← IO.wait job >>= IO.ofExcept)
  return db

def Corpus.read (p : Program) (index : Tags) (file : System.FilePath) : IO Corpus := do
  let json ← IO.ofExcept (Json.parse (← IO.FS.readFile file))
  let tapes ← IO.ofExcept (fromJson? (α := Array Trace) json)
  let tapes := tapes.map fun t =>
    let normalized := t.moves.foldl (fun ms (a,n) => push ms a n) []
    {t with moves := normalized.reverse.toArray}
  indexTapes p index tapes

def Corpus.write (db : Corpus) (file : System.FilePath) : IO Unit := do
  let tmp : System.FilePath := file.toString ++ s!".{← IO.Process.getPID}.{← IO.monoNanosNow}.tmp"
  try
    IO.FS.withFile tmp .writeNew fun out => out.putStrLn (toJson db.traces).compress
    IO.FS.rename tmp file
  finally
    if ← tmp.pathExists then IO.FS.removeFile tmp

private def evidenceKeys (report : Report) : Std.HashSet (String × String × String) :=
  report.results.foldl (init := {}) fun keys row =>
    if row.status == "PASS" || row.status == "ERROR" then keys.insert (row.kind,row.id,row.status)
    else keys

/-- Trial deletions run the same pure checker on all remaining tapes together.
    In particular, coverage of either arm alone cannot substitute for a checked pair. -/
def Corpus.minimize (initial : Corpus) (p : Program) (idx : Tags) (check : Corpus → IO Report)
    (global : Bool) (checkInitial := check) : IO (Corpus × Report) := do
  let index := indexTapes p idx
  let mut seen : Std.HashSet Trace := {}
  let mut tapes := #[]
  for tape in initial.traces do
    unless seen.contains tape do
      tapes := tapes.push tape
      seen := seen.insert tape
  let unique ← if tapes.size == initial.traces.size then pure initial else index tapes
  let mut db : Corpus := unique
  let mut report ← checkInitial db
  unless global do return (db,report)
  let mut owners : Std.HashMap TraceFeature Nat := {}
  for fs in db.features do
    for f in fs do owners := owners.insert f (owners[f]?.getD 0 + 1)
  let mut evidence := evidenceKeys report
  repeat
    let mut changed := false
    for offset in [:tapes.size] do
      let i := tapes.size-1-offset
      let fs := db.features[i]!
      if fs.toList.any (fun f => owners[f]? == some 1) then continue
      let rest := db.traces.eraseIdx! i
      let candidate ← index rest
      let next ← check candidate
      let keys := evidenceKeys next
      if evidence.toList.all keys.contains then
        for f in fs do owners := owners.insert f (owners[f]!-1)
        db := candidate
        report := next
        evidence := keys
        changed := true
    tapes := db.traces
    unless changed do break
  return (db,report)

abbrev Proved := Std.HashMap (String × String) Nat

inductive Domain where
  | graph | history | persistent | menus | jumps
  deriving DecidableEq, Inhabited

inductive CorpusMode where
  | read (file : System.FilePath)
  | update (file : System.FilePath)
  deriving Inhabited

structure VerifyOptions where
  mode : CorpusMode := .update ".lake/witnesses.json"
  sectionId : Option String := none
  only : Option Domain := none
  strict : Bool := false
  output : Option String := none
  deriving Inhabited

def VerifyOptions.includes (opts : VerifyOptions) (domain : Domain) := opts.only.all (· == domain)

end Clannad.Verify
