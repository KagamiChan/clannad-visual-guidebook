import Clannad.Verify
import Clannad.BatchSyntax
import Clannad.Presentation
import Clannad.Verify.SeedSearch
open Clannad Generated Solver Verify

private def stateText (s : State) := Id.run do
  let cur := fun c : Cursor => s!"⟨{c.scene},{c.pc}⟩"
  let pos := (s.cursor.map fun c => "some " ++ cur c).getD "none"
  let stack := "[" ++ ",".intercalate (s.stack.map cur) ++ "]"
  let regs := s.regs.map fun (r,v) =>
    let bank := match r.bank with | .f => "f" | .g => "g" | .a => "a" | .address => "address"
    s!"(⟨.{bank},{r.index}⟩,{v})"
  return s!"⟨{pos},{stack},[{",".intercalate regs}],{s.syscomEnabled},.steamDefault⟩"

private def words (bs : List BatchAction) : String := Id.run do
  let mut parts := #[]
  let mut advances := 0
  for b in bs do
    if let .act .advance := b then advances := advances+1; continue
    if advances > 0 then parts := parts.push s!"a{advances}"; advances := 0
    parts := parts.push <| match b with
      | .narration n => s!"n{n}"
      | .act (.choose i) => s!"c{i}"
      | .act (.answer true) => "y"
      | .act (.answer false) => "f"
      | .act .interrupt => "i"
      | _ => panic! "unexpected scene action"
  if advances > 0 then parts := parts.push s!"a{advances}"
  return String.intercalate " " parts.toList

/-- A chunk is redundant when an earlier chunk starts and ends in the same states
and takes the same actions. -/
private structure ChunkKey where
  start : State
  actions : String
  stop : State
  deriving BEq

structure Writer where
  seenScenes : Std.HashSet Nat := {}
  seenChunks : Array (ChunkKey × Nat) := #[]
  views : Array String := #[]
  states : Array String := #[]
  chunks : Array String := #[]
  endpoints : Array String := #[]
  seeds : Array String := #[]

private def emitRun (w : Writer) (name : String) (start : State) (proofStart : String)
    (path : Path) (drop : Nat) (wrap : Option String) (shared : Option String) (seed : Bool) :
    Except String (Writer × Array String × String) := do
  let all := (expand path.moves).toArray
  let actions := all.extract drop all.size
  let mut s := start
  let mut i := 0
  let mut out := w
  let mut previous := proofStart
  let mut facts := #[]
  let mut blocks := #[]
  while i < actions.size do
    let chunkStart := s
    let mut chunks := #[]
    let stop := min actions.size (i+1024)
    while i < stop do
      let some pos := s.cursor | do
        let .enter entry := actions[i]! | throw "illegal title action"
        let some t := transition program s (.enter entry) | throw "locked entry"
        s := t
        chunks := chunks.push s!".single (.enter {entry})"
        i := i+1
        continue
      let sid := pos.scene
      let some sc := program.scenes.find? (·.id == sid) | throw "unknown scene in path"
      if !out.seenScenes.contains sid then
        let view := s!"def view{sid} : SceneView program := SceneView.ofFind {sid} scene{sid} rfl"
        out := {out with seenScenes := out.seenScenes.insert sid, views := out.views.push view}
      let mut bs := #[]
      while i < stop && s.cursor.map (·.scene) == some sid do
        let pc := s.cursor.get!.pc
        let a := actions[i]!
        let mut n := 0
        if a == .advance then
          let limit := min (stop-i) (sc.stream.narrations pc)
          while n < limit && actions[i+n]! == .advance do n := n+1
        if n > 0 then
          s := {s with cursor := some ⟨sid,pc+n⟩}
          bs := bs.push (.narration n)
          i := i+n
        else
          let some t := transition program s a | throw s!"invalid path at {i}"
          s := t
          bs := bs.push (.act a)
          i := i+1
      chunks := chunks.push s!".scene view{sid} (batch! \"{words bs.toList}\")"
    let body := ",".intercalate chunks.toList
    let key : ChunkKey := {start := chunkStart, actions := body, stop := s}
    let k ← match out.seenChunks.find? (fun (k', _) => k' == key) with
      | some (_, k) => pure k
      | none => do
        let k := out.chunks.size
        let script := s!"def blocks{k} : List (Block program) := [{body}]"
        let fact := s!"theorem chunk{k} : Reachable program {previous} state{k} := script_reachable (bs := blocks{k}) (by decide +kernel)"
        out := {out with
          states := out.states.push s!"def state{k} : State := {stateText s}"
          chunks := out.chunks.push (script ++ "\n" ++ fact)
          seenChunks := out.seenChunks.push (key, k)}
        pure k
    facts := facts.push s!"chunk{k}"
    blocks := blocks.push s!"blocks{k}"
    previous := s!"state{k}"
  unless s == path.state do throw "trace reconstruction disagrees with solver"
  -- Compose chronologically, without reducing intermediate states.
  let proof := facts.toList.foldr (fun f t => if t == "" then f else s!"{f}.trans ({t})") ""
  let theoremProof := match wrap with
    | none => proof
    | some pre => if proof == "" then pre else s!"{pre}.trans ({proof})"
  let defName := name ++ "State"
  let blockList := s!"[{",".intercalate blocks.toList}]"
  let seedBody := match shared with
    | none => blockList
    | some base => s!"{base} ++ {blockList}"
  out := {out with
    endpoints := out.endpoints ++ #[s!"def {defName} := {previous}",
      s!"theorem {name} : Reachable program " ++ "({} : State) " ++ s!"{defName} := {theoremProof}"]}
  if seed then out := {out with seeds := out.seeds.push s!"  ({defName},{seedBody})"}
  return (out, blocks, previous)

private def writeModules (w : Writer) (check : Bool) : IO Unit := do
  let dir : System.FilePath := "Clannad/Generated/Reachability"
  IO.FS.createDirAll dir
  let write := fun (path : System.FilePath) (content : String) => do
    if check then
      unless (← IO.FS.readFile path).crlfToLf == content do throw (IO.userError s!"stale {path}")
    else IO.FS.writeFile path content
  let wrap := fun (imports : Array String) (rows : Array String) =>
    "\n".intercalate ((#["-- Generated by reachability-certificate."] ++ imports ++
      #["namespace Clannad.Generated.Positive","open Clannad.Generated","set_option maxRecDepth 100000",
        "set_option maxHeartbeats 0","set_option Elab.async false"] ++ rows ++
      #["end Clannad.Generated.Positive",""]).toList)
  write (dir / "Views.lean") (wrap #["import Clannad.BatchSyntax","import Clannad.Generated.Program"] w.views)
  write (dir / "States.lean") (wrap #["import Clannad.Semantics"] w.states)
  let shared := #["import Clannad.Generated.Reachability.Views", "import Clannad.Generated.Reachability.States"]
  let mut imports := #[]
  let mut parts := #[]
  let chunksPerPart := 5
  for start in [0:w.chunks.size:chunksPerPart] do
    let name := s!"Part{parts.size}"
    write (dir / (name ++ ".lean")) (wrap shared (w.chunks.extract start (start + chunksPerPart)))
    parts := parts.push name
    imports := imports.push s!"import Clannad.Generated.Reachability.{name}"
  let stale := (← dir.readDir).filterMap fun entry => do
    let file := entry.fileName
    guard (file.startsWith "Part" && file.endsWith ".lean")
    let name := file.dropRight 5
    guard (name.drop 4).toNat?.isSome
    guard !parts.contains name
    return entry.path
  if check then
    unless stale.isEmpty do throw (IO.userError s!"stale {stale[0]!}")
  else
    for path in stale do IO.FS.removeFile path
  write "Clannad/Generated/Reachability.lean" (wrap imports (w.endpoints ++
    #["def seedBlocks : List (State × List (List (Block program))) := [", ",\n".intercalate w.seeds.toList ++ "]"]))

def main (args : List String) : IO Unit := do
  let title ← unlockAfterStoryTitle program
  let titleActions := (expand title.moves).length
  let (base, baseBlockNames, baseLast) ← IO.ofExcept
    (emitRun {} "afterStoryTitle" {} "({} : State)" title 0 none none false)
  let baseBlocks := s!"[{",".intercalate baseBlockNames.toList}]"
  let baseEndpoints := base.endpoints.push
    s!"def afterStoryTitleBlocks : List (List (Block program)) := {baseBlocks}"
  let base := {base with endpoints := baseEndpoints}
  let unspent ← afterStoryFromTitle program title
  let (w1, _, _) ← IO.ofExcept (emitRun base "afterStory" title.state baseLast
    unspent titleActions (some "afterStoryTitle") (some "afterStoryTitleBlocks") true)
  let spent ← afterStorySpent program title
  let (w2, _, _) ← IO.ofExcept (emitRun w1 "afterStorySpent" title.state baseLast
    spent titleActions (some "afterStoryTitle") (some "afterStoryTitleBlocks") true)
  let ends ← commonEndings program
  let mut w := w2
  for i in [:ends.size] do
    let (next, _, _) ← IO.ofExcept (emitRun w s!"ending{i}" {} "({} : State)" ends[i]! 0 none none true)
    w := next
  unless args == [] || args == ["--check"] do throw (IO.userError "reachability-certificate [--check]")
  writeModules w (args == ["--check"])
