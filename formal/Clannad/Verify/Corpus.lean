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

def finding (kind id status message : String) (steps : Option Nat) : Finding :=
  ⟨kind,id,status,message,steps⟩

structure Report where
  results : Array Finding := #[]
  deriving ToJson, FromJson, Inhabited

def Report.count (r : Report) (status : String) := (r.results.filter (·.status == status)).size

def result (kind id : String) (r : R Nat) (message := "replayed from the fresh title") : Finding :=
  match r with
  | .ok n => finding kind id "PASS" message (some n)
  | .error e => finding kind id "EVIDENCE_GAP" e none

/-- Keep the real checker text when one exists; Bool-only checkers report only
the candidate count and checker name at the call site. -/
def appendLastError (message : String) (lastError : Option String) : String :=
  match lastError with
  | some err => s!"{message}: {err}"
  | none => message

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
      for pos in nodeHistorySites c n do
        historySites := historySites.insert pos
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
      let jumps := (n.jumps.filter fun j => j.kind != "retry" &&
        (j.toAnchor.bind (returnKey (j.toPage.getD 0))).isNone).map (·.target.nodeId)
      let edges := if n.kind == "title_badge" then
        (ch.edges.filter (·.fromId == n.id)).map (·.to) else #[]
      let dests := ((jumps ++ edges).toList.eraseDups).toArray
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
  hit : Hit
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

/-- The branch value both corpus indexing and input exploration record at a site. -/
def traceFeatureAt (op : Op) (eval : Expr → Int) (action : Action) : Option Nat :=
  match op,action with
  | .test e _,_ => some (guardBitsBy eval e)
  | _,.choose i => some i
  | _,.answer b => some (if b then 1 else 0)
  | _,_ => none

inductive TraceFeature where
  | branch (site : Cursor) (value : Nat)
  | successor (src dst : String)
  | unmappedWrite (site : Cursor) (slot : Slot) (before after : Int)
  deriving BEq, Hashable, Inhabited

/-- Index in a compiled option-dispatch test. Other tests on the same register
(after the last option) are not another option. -/
def eqIndexFor (dst : Slot) : Expr → Option Nat
  | .bin .eq (.read r) (.lit n) =>
    if r == dst && n >= 0 then some n.toNat else none
  | _ => none

def menuShape (p : Program) (pos : Cursor) : Option (Slot × Array Choice) := do
  let some ins := p.fetch pos | none
  match ins.op with
  | .menu dst opts => return (dst,opts)
  | _ => none

/-- Entry PC of one option branch in the compiled dispatch chain. -/
def menuOptionEntry? (p : Program) (pos : Cursor) (index : Nat) : Option Nat := do
  let (dst,opts) ← menuShape p pos
  let mut pc := pos.pc+1
  for _ in [:opts.size+2] do
    let some ins := p.fetch ⟨pos.scene,pc⟩ | none
    match ins.op with
    | .test e off =>
      match eqIndexFor dst e with
      | some k => if k == index then return pc+1 else pc := off
      | none => none
    | _ => none
  none

/-- First PC after the option-dispatch chain. Executing a PC beyond it is a
post-menu advance rather than the menu's own terminal return. -/
def menuDispatchEnd? (p : Program) (pos : Cursor) : Option Nat := do
  let (dst,opts) ← menuShape p pos
  let mut pc := pos.pc+1
  let mut stop := pos.pc+1
  for _ in [:opts.size+2] do
    let some ins := p.fetch ⟨pos.scene,pc⟩ | none
    match ins.op with
    | .test e off =>
      match eqIndexFor dst e with
      | some _ => stop := off; pc := off
      | none => return stop
    | _ => return stop
  return stop

/-- The first semantic boundary after one recorded player choice. Only ordinary
automatic advances may intervene; a later choice/answer/interrupt is a different
input and is not this option's outcome. -/
inductive MenuOutcomeShape where
  | retry | exit | advance
  deriving DecidableEq, Repr, Inhabited

structure MenuOutcome where
  shape : MenuOutcomeShape
  steps : Nat
  trace : Nat
  hit : Hit
  start : Cursor
  /-- A bounded tail of source positions from this option's own automatic
  continuation. It is used only to bind a chapter retry edge to the same
  physical menu, never as a substitute for the boundary replay. -/
  recent : Array (Nat × Nat) := #[]
  deriving Inhabited

private structure PendingOutcome where
  menu : Cursor
  index : Nat
  boundary : Option Nat
  depth : Nat
  caller : Option Cursor
  tail : List Cursor
  advanced : Bool
  steps : Nat
  hit : Hit
  recent : Array (Nat × Nat) := #[]
  deriving Inhabited

private def pushRecent (recent : Array (Nat × Nat)) (pos : Nat × Nat) : Array (Nat × Nat) :=
  let next := recent.push pos
  if next.size > 16 then next.extract (next.size-16) next.size else next

/-- The menu's shared post-menu script, not raw PC ordering. Reaching the
dispatch end at a real instruction other than the terminal return is an advance;
reaching the return itself is the menu's own exit. -/
private def reachedPostMenu (pend : PendingOutcome) (pos : Cursor)
    (ins : Option Instr) : Bool :=
  pend.boundary == some pos.pc && pos.scene == pend.menu.scene &&
    match ins with
    | some i => i.op != .ret && i.op != .returnmenu
    | none => false

structure Corpus where
  features : Array (Std.HashSet TraceFeature) := #[]
  newPoints : Array (Cursor × Checkpoint) := #[]
  traces : Array Trace := #[]
  activities : Std.HashMap String (Array (String × Hit)) := {}
  edges : Std.HashMap String (Std.HashMap (String × String) (Array Hit)) := {}
  checkpoints : Std.HashSet (State × List (Option (Cursor × Nat))) := {}
  pool : Std.HashMap Cursor (Array Checkpoint) := {}
  jumps : Std.HashMap (String × String) (Array Hit) := {}
  titles : Array Path := #[{}]
  /-- The first recorded execution of each physical menu option. Coverage,
  discovery and the report all replay this exact trace interval; the trace
  number alone is never evidence. -/
  choiceHits : Std.HashMap (Cursor × Nat) Hit := {}
  /-- Classified continuations observed while indexing each trace. A truncated
  first occurrence simply contributes nothing; a later complete occurrence in
  either file order still contributes its own boundary. -/
  menuOutcomes : Std.HashMap (Cursor × Nat) (Array MenuOutcome) := {}
  optionCards : Std.HashMap String Hit := {}
  writes : Std.HashMap Cursor Hit := {}
  mappedWrites : Std.HashMap Cursor (String × Hit) := {}
  deriving Inhabited

private def addMenuOutcome (db : Corpus) (pend : PendingOutcome) (shape : MenuOutcomeShape)
    (steps : Nat) (recent : Array (Nat × Nat)) (trace : Nat) : Corpus :=
  {db with menuOutcomes := db.menuOutcomes.alter (pend.menu,pend.index) fun
    | some rows => some (rows.push ⟨shape,steps,trace,pend.hit,pend.menu,recent⟩)
    | none => some #[⟨shape,steps,trace,pend.hit,pend.menu,recent⟩]}

def Corpus.edgeHits (db : Corpus) (ch src dst : String) : Array Hit :=
  (db.edges[ch]?.bind (·[(src,dst)]?)).getD #[]

def Corpus.atSiteHits (db : Corpus) (pos : Cursor) : Array (Path × Hit) :=
  (db.pool[pos]?.getD #[]).map fun point => (point.path,point.hit)

def Corpus.atSite (db : Corpus) (pos : Cursor) : Array Path :=
  (db.atSiteHits pos).map (·.1)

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
  let mut features : Std.HashSet TraceFeature := {}
  let mut previous : Std.HashMap String String := {}
  let mut dirty := false
  let mut menuPending : Option PendingOutcome := none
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
              let after := s.afterNarrations pos n
              if let some pend := menuPending then
                let advanced := pend.advanced || reachedPostMenu pend pos (p.fetch pos)
                let recent := pushRecent pend.recent
                  (pos.scene,(p.fetch pos).map (·.line) |>.getD 0)
                if after.cursor == some pend.menu then
                  db := addMenuOutcome db pend .retry (pend.steps+n) recent trace
                  menuPending := none
                else
                  menuPending := some {pend with advanced, steps := pend.steps+n, recent}
              current := ⟨after,push current.moves .advance n⟩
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
              let prev := (departures[dst]?.getD []).filter (·.1 != t.card.id)
              departures := departures.insert dst ((t.card.id,i,t.card.site.order)::prev)
          for t in hits do
            for (src,start,level) in departures[t.card.id]?.getD [] do
              if start < i || level < t.card.site.order || t.sectionId != (hits.find? (·.card.id == src)).get!.sectionId then
                db := {db with jumps := db.jumps.alter (src,t.card.id) (fun hs =>
                  some ((hs.getD #[]).push ⟨start,i+1,trace⟩))}
          pending := pending.filter fun (main,_,_) => !hits.any (fun t => !t.badge && t.sectionId == main)
          for t in hits do
            for (sid,badge) in t.opens do pending := (t.sectionId,sid,badge)::pending
          for (_,sid,id) in pending do
            if hits.any (fun t => t.badge && t.card.id == id) then last := last.erase sid
          pending := pending.filter fun (_,_,id) => !hits.any (fun t => t.badge && t.card.id == id)
        let isMenu := a matches .choose _
        if isMenu || (a matches .answer _) || byPC.sites.contains pos then
          let visit : Hit := ⟨i,i+1,trace⟩
          let points := db.pool[pos]?.getD #[]
          let origins := originsAt cards mem
          unless db.checkpoints.contains (s,origins) do
            let point : Checkpoint := ⟨current,mem,visit,origins⟩
            db := {db with
              checkpoints := db.checkpoints.insert (s,origins)
              pool := db.pool.insert pos (points.push point)
              newPoints := db.newPoints.push (pos,point)}
        if let .choose n := a then
          db := {db with choiceHits := db.choiceHits.insertIfNew (pos,n) ⟨i,i+1,trace⟩}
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
      if let some pend := menuPending then
        if a != .advance then
          -- A later choice/answer/interrupt is a different input. Discard this
          -- candidate before any boundary test can book it as the outcome.
          menuPending := none
        else if state.cursor.isNone then
          menuPending := none
        else
          let advanced := pend.advanced ||
            (match s.cursor with
             | some c => reachedPostMenu pend c ins
             | none => false)
          let steps := pend.steps+1
          let recent := pushRecent pend.recent
            (match s.cursor with
             | some c => (c.scene,(p.fetch c).map (·.line) |>.getD 0)
             | none => (0,0))
          if state.cursor == some pend.menu then
            db := addMenuOutcome db pend .retry steps recent trace
            menuPending := none
          else if ins.any (fun i => i.op == .ret) && state.stack.length < pend.depth then
            if state.cursor == pend.caller && state.stack == pend.tail then
              db := addMenuOutcome db pend (if advanced then .advance else .exit) steps recent trace
            menuPending := none
          else
            menuPending := some {pend with advanced, steps, recent}
      if let .choose n := a then
        if let some pos := s.cursor then
          menuPending := some
            ⟨pos,n,menuDispatchEnd? p pos,s.stack.length,s.stack.head?,s.stack.tail,
              false,0,⟨i,i+1,trace⟩,#[]⟩
      let t : Path := ⟨state,push current.moves a⟩
      if let some pos := s.cursor then
        let feature := ins.bind fun i => traceFeatureAt i.op (Expr.eval s.regs) a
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
      mem := byPC.record p mem s a
      current := t
      i := i+1
      remaining := remaining-1
  unless expected.all (· == current.state) do return .error "corpus endpoint disagrees with replay"
  if current.state.cursor.isNone && !db.titles.any (·.state == current.state) then
    db := {db with titles := db.titles.push current}
  return .ok {db with features := db.features.push features}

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
    traces := db.traces ++ part.traces
    newPoints := points
    checkpoints := keys
    pool, edges, activities, titles
    choiceHits := keepFirst db.choiceHits part.choiceHits
    menuOutcomes := part.menuOutcomes.fold (fun m k hs =>
      m.insert k ((m[k]?.getD #[]) ++ hs)) db.menuOutcomes
    jumps := part.jumps.fold (fun m k hs => m.insert k ((m[k]?.getD #[]) ++ hs)) db.jumps
    optionCards := keepFirst db.optionCards part.optionCards
    writes := keepFirst db.writes part.writes
    mappedWrites := keepFirst db.mappedWrites part.mappedWrites }

def Corpus.indexTapes (p : Program) (idx : Tags) (tapes : Array Trace) (offset := 0) : IO Corpus := do
  let mut db : Corpus := {}
  -- Bound the number of live partial indexes while long tapes are replaying.
  for base in [:tapes.size:16] do
    let mut jobs := #[]
    for i in [base:min tapes.size (base+16)] do
      let tape := tapes[i]!
      jobs := jobs.push (← IO.asTask do
        let result ← IO.lazyPure fun _ => ({} : Corpus).indexTrace p idx tape none (offset+i)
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

def writeTapes (tapes : Array Trace) (file : System.FilePath) : IO Unit := do
  let tmp : System.FilePath := file.toString ++ s!".{← IO.Process.getPID}.{← IO.monoNanosNow}.tmp"
  try
    IO.FS.withFile tmp .writeNew fun out => out.putStrLn (toJson tapes).compress
    IO.FS.rename tmp file
  finally
    if ← tmp.pathExists then IO.FS.removeFile tmp

abbrev Proved := Std.HashMap (String × String) Hit

inductive Domain where
  | graph | history | persistent | menus | jumps
  deriving DecidableEq, Inhabited

structure VerifyOptions where
  /-- Replay a raw `Array Trace` cache without writing anything. -/
  corpus : Option System.FilePath := none
  /-- Write the final in-memory traces as raw `Array Trace` JSON. -/
  saveCorpus : Option System.FilePath := none
  sectionId : Option String := none
  only : Option Domain := none
  strict : Bool := false
  output : Option String := none
  deriving Inhabited

def VerifyOptions.includes (opts : VerifyOptions) (domain : Domain) := opts.only.all (· == domain)

def VerifyOptions.sectionMatches (opts : VerifyOptions) (sectionId : String) : Bool :=
  opts.sectionId.all (· == sectionId)

/-- The Nagisa light outcomes share one restricted section scope. -/
def VerifyOptions.lights (opts : VerifyOptions) : Bool :=
  opts.includes .persistent && opts.sectionMatches "nagisa/51"

def VerifyOptions.checkCorpusModes (opts : VerifyOptions) : Except String Unit := do
  if opts.corpus.isSome && opts.saveCorpus.isSome then
    throw "--corpus and --save-corpus are mutually exclusive"

def parseOptions (args : List String) : Except String VerifyOptions := do
  let rec parse (opts : VerifyOptions) : List String → Except String VerifyOptions
    | [] => do
      opts.checkCorpusModes
      return opts
    | "--section" :: id :: rest => parse {opts with sectionId := some id} rest
    | "--only" :: value :: rest => do
      let domain ← match value with
        | "graph" => pure Domain.graph
        | "history" => pure Domain.history
        | "persistent" => pure Domain.persistent
        | "menus" => pure Domain.menus
        | "jumps" => pure Domain.jumps
        | _ => throw s!"unknown verification domain {value}"
      parse {opts with only := some domain} rest
    | "--strict-gaps" :: rest => parse {opts with strict := true} rest
    | "--json" :: file :: rest | "export-json" :: file :: rest =>
      parse {opts with output := some file} rest
    | "--corpus" :: file :: rest => do
      if opts.corpus.isSome then throw "choose one corpus file"
      parse {opts with corpus := some file} rest
    | "--save-corpus" :: file :: rest => do
      if opts.saveCorpus.isSome then throw "choose one corpus output file"
      parse {opts with saveCorpus := some file} rest
    | flag :: _ => throw s!"unknown or incomplete option {flag}"
  parse {} args

end Clannad.Verify
