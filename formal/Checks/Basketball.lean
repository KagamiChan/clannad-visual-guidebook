import Checks.SchoolRoutes
import Checks.Hidden
import Clannad.Verify.SeedSearch

namespace Clannad.Verify
open Solver

private def choices (sc line : Nat) (indices : List Nat) : RouteInput :=
  (sc,line,indices.map Action.choose)

/-- Search the four rooms without recruiting anyone. Re-entering the old
building after both rooms have been visited returns to the area menu. -/
private def rooms (areas : List Nat) : List RouteInput :=
  [choices 6428 769 areas, choices 6428 2899 [0,1], choices 6428 774 [0,1]] ++
  [1006,1927,2713,3416,3670,3798].map (fun line => choices 6428 line [1])

/-- Replay to the requested visit. Keep the legal prefix and the number of
visits to another physical instruction before that point. -/
def basketballVisit (p : Program) (run : Path) (stop count : Cursor) (visit : Nat := 1) : R (Path × Nat) := do
  let mut path : Path := {}
  let mut stops := 0
  let mut seen := 0
  for a in expand run.moves do
    if path.state.cursor == some stop then
      stops := stops+1
      if stops == visit then return (path,seen)
    if path.state.cursor == some count then seen := seen+1
    let some next := path.step p a | throw "invalid basketball replay"
    path := next
  throw s!"missing basketball visit {visit} to {repr stop}"

def coachHistories (p : Program) : R (Path × Path) := do
  let offered := rooms [1,1,0,0] ++ [choices 6426 1929 [0],choices 6428 578 [1],
    choices 420 115 [0],choices 7100 56 [1],choices 7100 270 [0]]
  let mut paths := #[]
  for (look,count) in [(0,1),(1,0)] do
    let inputs := schoolInputs ++ offered ++ [choices 6426 1191 [look],choices 6426 1216 [1]]
    let run ← playEntry p {} 0 inputs
    let (path,n) ← basketballVisit p run (← atLine p 6430 959) (← atLine p 6426 1216)
    unless n == count do throw "wrong Yukimura menu history"
    paths := paths.push path
  unless paths[0]!.state == paths[1]!.state do throw "Yukimura histories did not converge"
  let some refused := paths[0]!.step p .advance | throw "Yukimura guard did not execute"
  let some skipped := paths[1]!.step p .advance | throw "skipped Yukimura guard did not execute"
  return (refused,skipped)

def basketballPaths (p : Program) : R (Array Path) := do
  let clear := rooms [1,1,0,0]
  let accompany := [choices 6426 1929 [0]]
  let akio := accompany ++ [choices 6428 578 [1]]
  let offer := akio ++ [choices 420 115 [0],choices 7100 56 [1],
    choices 6426 1191 [0],choices 6426 1216 [0]]
  let routes := [rooms [1,1,1,0,0], clear, clear ++ accompany, clear ++ akio,
    clear ++ offer ++ [choices 7100 270 [0]], clear ++ offer ++ [choices 7100 270 [1]],
    clear ++ [choices 6426 1191 [1],choices 7100 56 [1]],
    clear ++ [choices 6423 924 [0]], clear ++ [choices 6426 1191 [0],choices 6426 1216 [1]],
    [choices 6428 769 [1,0],choices 6428 2899 [0],choices 6428 774 [1]],
    [choices 6428 769 [1],choices 6428 2899 [1]],
    [choices 6428 769 [1,0],choices 6428 2899 [1],choices 6428 3670 [1],choices 6428 774 [1]],
    [choices 6428 769 [0,1],choices 6428 774 [1],choices 6428 1927 [1],choices 6428 2899 [1]],
    [choices 6428 769 [0],choices 6428 774 [1]],
    rooms [0,0,0,0,1,1,1] ++ [choices 6428 774 [0,0,1,1],choices 6428 2899 [1,1,0]],
    rooms [1,1,1,0,0] ++ [choices 6428 2899 [0,0,1]],
    clear ++ [choices 3415 135 [1],choices 415 2196 [1],choices 423 1344 [1]],
    clear ++ akio ++ [choices 6727 114 [1]],
    clear ++ akio ++ [choices 6728 510 [1], choices 6729 1254 [1]],
    [choices 6427 121 [1],choices 6427 691 [1],choices 6501 957 [1],
      choices 6502 725 [1],choices 6510 91 [1],choices 6511 136 [1]],
    [choices 6427 121 [1],choices 6501 957 [2],choices 6510 91 [2],choices 6511 837 [1]],
    [choices 6428 769 [0,1],choices 6428 774 [1],choices 6428 1927 [1],choices 3415 135 [1],
      choices 6428 2899 [1]]]
  let mut paths := #[]
  for (i,controls) in routes.enum do
    let path ← (playEntry p {} 0 (schoolInputs ++ controls)).mapError (fun why => s!"basketball route {i}: {why}")
    paths := paths.push path
  -- Each room can be the last unsuccessful visit before the day resumes.
  for (areas,lastMenu) in [([1,1,0,0],774),([0,0,1,1],2899),([0,0,1,1],774)] do
    let controls := rooms areas ++ [choices 6428 lastMenu [1,0]]
    paths := paths.push (← playEntry p {} 0 (schoolInputs ++ controls))
  let (repeatPath,n) ← basketballVisit p paths[0]! (← atLine p 6428 769) (← atLine p 6428 2899) 4
  unless n == 2 && checkWitness p ⟨{},expand repeatPath.moves,repeatPath.state⟩ do
    throw "third visit to the old building reopened a room"
  for (i,sc,line,times,nagisa,akioFlag,yoshino) in
      [(1,6428,760,0,1,0,0),(2,6428,666,1,1,0,0),(3,6428,702,1,1,1,0),
       (4,6430,2150,1,0,0,1),(5,6430,3681,1,1,1,0)] do
    let (done,visits) ← basketballVisit p paths[i]! (← atLine p sc line) (← atLine p 6428 578)
    let regs := done.state.regs
    unless visits == times && regs.read ⟨.f,829⟩ == nagisa && regs.read ⟨.f,828⟩ == akioFlag &&
        regs.read ⟨.f,831⟩ == yoshino && checkWitness p ⟨{},expand done.moves,done.state⟩ do
      throw s!"wrong formation at {sc}:{line}"
  let (refusal,skip) ← coachHistories p
  paths := (paths.push refusal).push skip
  let remaining := [choices 6428 769 [0,1,0,1,0,1,0,1],choices 6428 774 [1,0,1,0],
    choices 6428 2899 [1,0,1,0]]
  let tomoyo ← menuCheckpoint p 6428 1006 [(2417,1279),(6421,379)]
  for i in [0,1,2,3] do
    let tape ← routeTape p (remaining ++ [choices 6428 1006 [if i == 3 then 1 else 0], choices 6428 1499 [i%3]])
    paths := paths.push (← toNaturalTitle p tomoyo tape)
  let fuko ← menuCheckpoint p 6428 3416 [(1418,498),(6421,379),(6425,2109)]
  for i in [0,1] do
    let tape ← routeTape p (remaining ++ [choices 6428 3416 [i]])
    paths := paths.push (← toNaturalTitle p fuko tape)
  -- A prior Yukimura clear supplies a real orb. The Fuko clear supplies the
  -- other prerequisite for the two distinct April 29 debits.
  let strategy := schoolInputs ++ [choices 6428 4457 [1],choices 6428 4542 [1],choices 6430 4376 [0]]
  let award ← playEntry p {} 0 strategy
  unless award.state.regs.read ⟨.g,15⟩ == 1 && award.state.regs.read ⟨.g,0⟩ > 0 do
    throw "Yukimura did not award the first orb"
  let title ← gain p award 2
  paths := (paths.push award).push (← playEntry p title 0 strategy)
  for i in [0,1] do
    paths := paths.push (← playEntry p title 0 (schoolInputs ++ clear ++ akio ++
      [choices 6728 510 [i],choices 6729 1254 [1]]))
  return paths

end Clannad.Verify
