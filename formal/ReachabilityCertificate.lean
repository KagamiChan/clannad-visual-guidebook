import Clannad.Verify
import Clannad.BatchSyntax
import Clannad.Presentation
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

structure Writer where
  views : Std.HashSet Nat := {}
  lines : Array String := #[]
  count : Nat := 0

private def emitPath (w : Writer) (name : String) (path : Path) : Except String Writer := do
  let actions := (expand path.moves).toArray
  let mut s : State := {}
  let mut i := 0
  let mut out := w
  let mut previous := "({} : State)"
  let mut facts := #[]
  while i < actions.size do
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
      if !out.views.contains sid then
        let view := s!"private def view{sid} : SceneView program := SceneView.ofFind {sid} scene{sid} rfl"
        out := {out with views := out.views.insert sid, lines := out.lines.push view}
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
    let k := out.count
    let last := s!"state{k}"
    let cmds := s!"blocks{k}"
    out := {out with count := k+1, lines := out.lines ++ #[
      s!"private def {last} : State := {stateText s}",
      s!"private def {cmds} : List (Block program) := [{",".intercalate chunks.toList}]",
      s!"private theorem chunk{k} : Reachable program {previous} {last} := script_reachable (bs := {cmds}) (by decide +kernel)"]}
    facts := facts.push s!"chunk{k}"
    previous := last
  unless s == path.state do throw "trace reconstruction disagrees with solver"
  out := {out with lines := out.lines.push s!"def {name}State := {previous}"}
  -- Compose chronologically, without reducing intermediate states.
  let proof := facts.toList.foldr (fun f t => if t == "" then f else s!"{f}.trans ({t})") ""
  return {out with lines := out.lines.push (s!"theorem {name} : Reachable program " ++ "({} : State) " ++ s!"{name}State := {proof}")}

private def writeModules (lines : Array String) (check : Bool) : IO Unit := do
  let dir : System.FilePath := "Clannad/Generated/Reachability"
  IO.FS.createDirAll dir
  let mut body := #[]
  let mut parts := #[]
  let mut chunkCount := 0
  let mut views := #[]
  let mut seeds := #[]
  let mut blocks := #[]
  for line in lines do
    if line.startsWith "private def blocks" then
      blocks := blocks.push (line.drop 12 |>.takeWhile (· != ' '))
    let endpoint := line.drop 4 |>.takeWhile (· != ' ')
    if line.startsWith "def " && endpoint.endsWith "State" then
      seeds := seeds.push s!"  ({endpoint},[{",".intercalate blocks.toList}])"
      blocks := #[]
    if line.startsWith "private def view" then
      views := views.push (line.drop 8)
    else if line.startsWith "private def state" || line.startsWith "private def blocks" ||
        line.startsWith "private theorem chunk" || line.startsWith "def " || line.startsWith "theorem " then
      if line.startsWith "private def state" && chunkCount == 5 then
        parts := parts.push body
        body := #[]
        chunkCount := 0
      if line.startsWith "private theorem chunk" then chunkCount := chunkCount+1
      body := body.push (if line.startsWith "private " then line.drop 8 else line)
  parts := parts.push body
  let write := fun (path : System.FilePath) (content : String) => do
    if check then
      unless (← IO.FS.readFile path).crlfToLf == content do throw (IO.userError s!"stale {path}")
    else IO.FS.writeFile path content
  let wrap := fun (imports : Array String) (rows : Array String) =>
    "\n".intercalate ((#["-- Generated by reachability-certificate."] ++ imports ++
      #["namespace Clannad.Generated.Positive","open Clannad.Generated","set_option maxRecDepth 100000",
        "set_option maxHeartbeats 0","set_option Elab.async false"] ++ rows ++
      #["end Clannad.Generated.Positive",""]).toList)
  write (dir / "Views.lean") (wrap #["import Clannad.BatchSyntax","import Clannad.Generated.Program"] views)
  let mut prev := "Views"
  for i in [:parts.size] do
    let name := s!"Part{i}"
    write (dir / (name ++ ".lean")) (wrap #[s!"import Clannad.Generated.Reachability.{prev}"] parts[i]!)
    prev := name
  write "Clannad/Generated/Reachability.lean" (wrap #[s!"import Clannad.Generated.Reachability.{prev}"]
    #["def seedBlocks : List (State × List (List (Block program))) := [", ",\n".intercalate seeds.toList ++ "]"])

def main (args : List String) : IO Unit := do
  let mut w : Writer := {lines := #["-- Generated by reachability-certificate from verified solver paths.",
    "import Clannad.BatchSyntax","import Clannad.Generated.Program","namespace Clannad.Generated.Positive",
    "open Clannad.Generated","set_option maxRecDepth 100000","set_option maxHeartbeats 0","set_option Elab.async false"]}
  w ← IO.ofExcept (emitPath w "afterStory" (← unlockAfterStory program))
  let ends ← commonEndings program
  for i in [:ends.size] do
    w ← IO.ofExcept (emitPath w s!"ending{i}" ends[i]!)
  unless args == [] || args == ["--check"] do throw (IO.userError "reachability-certificate [--check]")
  writeModules w.lines (args == ["--check"])
