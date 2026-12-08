import Clannad.Verify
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

abbrev Tags := Std.HashMap Cursor (Array Tag)

def returnKey (page : Nat) (anchor : String) : Option String := do
  let pre := s!"p{page}_ret"
  guard (anchor.startsWith pre && anchor.length > pre.length)
  return anchor.drop pre.length

def entranceMatches (main badge : Guide.Node) (out : Guide.Jump) (anchor : String) : Bool :=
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

deriving instance ToJson, FromJson for NameMode, Action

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

structure Corpus where
  traces : Array Trace := #[]
  activities : Std.HashMap String (Array (String × Hit)) := {}
  edges : Std.HashMap String (Std.HashMap (String × String) (Array Hit)) := {}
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
    (expected : Option State := none) : R Corpus := Id.run do
  let trace := db.traces.size
  let mut db := {db with traces := db.traces.push tape}
  let mut pending : List (String × String × String) := []
  let mut departures : Std.HashMap String (List (String × Nat × Nat)) := {}
  let mut mainCards : Std.HashSet String := {}
  let mut last : Std.HashMap String (Array String × Nat) := {}
  let mut current : Path := {state := {names := tape.names}}
  let mut mem : Choices := {}
  let mut dirty := false
  let mut i := 0
  for (a,count) in tape.moves do
    for _ in [:count] do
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
                  let edges := db.edges[ch]?.getD {}
                  let hits := (edges[(src,dst)]?.getD #[]).push ⟨startIndex,i+1,trace⟩
                  db := {db with edges := db.edges.insert ch (edges.insert (src,dst) hits)}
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
      i := i+1
  unless expected.all (· == current.state) do return .error "corpus endpoint disagrees with replay"
  if current.state.cursor.isNone && !db.titles.any (·.state == current.state) then
    db := {db with titles := db.titles.push current}
  return .ok db

def Corpus.add (db : Corpus) (p : Program) (byPC : Tags) (path : Path) : R Corpus :=
  db.indexTrace p byPC (.ofPath path) (some path.state)

def extract (db : Corpus) (p : Program) (h : Hit) : R Certificate := do
  let some run := db.traces[h.trace]? | throw "unknown trace"
  let history := run.slice 0 h.start
  let actions := run.slice h.start h.stop
  let some target := replay p {names := run.names} (history ++ actions) | throw "invalid trace interval"
  return ⟨run.names,history,actions,target⟩

def Corpus.read (p : Program) (index : Tags) (file : System.FilePath) : IO Corpus := do
  let json ← IO.ofExcept (Json.parse (← IO.FS.readFile file))
  let tapes ← IO.ofExcept (fromJson? (α := Array Trace) json)
  IO.ofExcept (tapes.foldlM (fun db t => db.indexTrace p index t) ({} : Corpus))

end Clannad.Verify
