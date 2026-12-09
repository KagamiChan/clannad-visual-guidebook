import Clannad.Verify
import Clannad.Generated.Program

namespace Clannad.Verify
open Generated Solver

def returnToTitle (p : Program) (initial : Path) : R Path := do
  let mut path := initial
  let mut steps := 0
  while path.state.cursor.isSome do
    let some c := path.state.cursor | break
    let some ins := p.fetch c | throw "unexpected EOF before title"
    -- An enabled system menu returns at the first legal interrupt. Without it,
    -- one jump still crosses the whole narration leaf and is charged its steps.
    let (next,cost) ← match ins.op with
      | .nar _ =>
        if path.state.syscomEnabled then
          let some next := path.step p .interrupt | throw "invalid return to title"
          pure (next,1)
        else
          let room := p.narrationRoom c
          if room > 0 then pure (path.afterNarrations c room,room) else
            let some next := path.step p .advance | throw "invalid return to title"
            pure (next,1)
      | .menu .. =>
        let some next := path.step p (if path.state.syscomEnabled then .interrupt else .choose 0)
          | throw "invalid return to title"
        pure (next,1)
      | .dialog _ | .skillInput _ =>
        let some next := path.step p (.answer true) | throw "invalid return to title"
        pure (next,1)
      | _ =>
        let some next := path.step p .advance | throw "invalid return to title"
        pure (next,1)
    path := next
    steps := steps+cost
    if steps > 100000 then throw "no title return in the selected continuation"
  return path

def writeSites (p : Program) (slot : Slot) : List Observation := Id.run do
  let mut sites := #[]
  for sc in p.scenes do
    let code := sc.code
    for pc in [:code.size] do
      if let .set r _ := code[pc]!.op then
        if r == slot then sites := sites.push ⟨⟨sc.id,pc⟩,some .advance,none,none,0⟩
  return sites.toList

def gain (p : Program) (start : Path) (flag : Nat) : R Path := do
  let slot := Slot.mk .g flag
  if start.state.regs.read slot == 1 then return start
  let coordinates : List (Nat × Nat) := match flag with
    | 1 => [(6421,379),(424,43),(6425,2109),(6426,2232),(6430,6006)]
    | 2 => [(1418,498),(6421,379),(424,43),(6425,2109),(6426,36),(6444,470),(1426,2626)]
    | 31 => [(7500,786),(2421,1120),(2422,447),(2422,1835),(424,160),(2428,252),(2510,583),(2511,1478)]
    | 3 => [(2421,1120),(2422,447),(2422,1835),(424,160),(2428,252),(2510,583)]
    | 4 => [(3422,1149),(3423,747),(424,908),(3426,1509),(3430,1020)]
    | 5 => [(4415,382),(4417,907),(4418,1180),(4420,1060),(424,187),(4513,1810)]
    | 6 | 30 => [(5421,675),(424,1105),(5428,874)]
    | 9 => [(424,1040)]
    | 12 => [(7600,272),(7600,785),(7600,1130),(7600,1380),(425,326)]
    | 15 => [(6421,379),(424,43),(6425,2109),(6426,2232),(6429,543),(6444,775)]
    | _ => []
  let waypoints ← coordinates.mapM fun (sc,line) => do
    return Observation.mk (← atLine p sc line) none none none 0
  let mut attempts := #[]
  for site in writeSites p slot do
    match search p (waypoints ++ [site]) start with
    | .ok (_,path) =>
      let mut last := path
      -- These lights occur before the associated route clear in the same run.
      if flag == 31 || flag == 30 then
        let clear := if flag == 31 then 3 else 6
        for ending in writeSites p ⟨.g,clear⟩ do
          if let .ok (_,done) := search p [ending] path then
            last := done
            break
      let t ← returnToTitle p last
      if t.state.regs.read slot == 1 then return t
      attempts := attempts.push s!"{repr site.cursor}: title value {t.state.regs.read slot}"
    | .error why => attempts := attempts.push s!"{repr site.cursor}: {why}"
  throw s!"no verified title checkpoint for G{flag} ({String.intercalate ", " attempts.toList})"

private def unlockWith (p : Program) (order : List Nat) : IO Path := do
  let mut seed := ({} : Path)
  for i in order do
    seed ← IO.ofExcept (gain p seed i)
    IO.println s!"Reached title with G{i}, mode {seed.state.regs.read ⟨.g,1007⟩}"
  let (_,entered) ← IO.ofExcept (search p [⟨⟨6800,0⟩,some .advance,none,none,0⟩] seed)
  return entered

/-- The original full-light order: the April 29 wish is taken, so G32 is set
and the After Story Kouko event branch stays available. -/
def unlockAfterStory (p : Program) : IO Path :=
  unlockWith p [1,2,13,31,3,4,5,30,6,9,12,15]

/-- The complementary real input: taking G15 before G2 leaves G32 clear, which
is the branch that skips the wish and later reaches the other card. -/
def unlockAfterStoryUnspent (p : Program) : IO Path :=
  unlockWith p [1,15,2,13,31,3,4,5,30,6,9,12]

def commonEndings (p : Program) : IO (Array Path) := do
  let prompts : List (List (Nat × Nat)) := [
    [(426,876)], [(7600,272),(7600,785),(7600,1130),(7600,1380),(425,326),(7600,3325)],
    [(3422,1149),(3423,747),(424,908),(3426,1712)], [(3422,1149),(3423,747),(424,908),(3425,695)],
    [(7600,272),(7600,785),(7600,1130),(7600,1380),(425,326),(7600,7857)],
    [(5421,675),(424,1105),(5428,874),(5430,3812)], [(5421,675),(424,1105),(5428,874),(5430,4171)]]
  let mut found := #[]
  for route in prompts do
    let goals ← IO.ofExcept <| route.mapM fun (sc,line) => do
      return Observation.mk (← atLine p sc line) (some .advance) none none 0
    let (_,path) ← IO.ofExcept (search p goals)
    unless path.state.cursor == some ⟨444,0⟩ do throw (IO.userError "expected the common ending entry")
    found := found.push path
  return found

def directEdge (p : Program) (c : Catalog) (chapter : Guide.Section) (src dst : String)
    (seed : Path := {}) (budget := 500000) : R Certificate := do
  let candidates ← objectives c [src,dst]
  let idx := sectionIndex c chapter (some (src,dst))
  let sources := c.goals[src]?.getD #[]
  let targets := c.goals[dst]?.getD #[]
  unless sources.any (fun a => targets.any fun b => directCoverage c chapter a b) do
    throw s!"incomplete intermediate card coverage in {chapter.sectionId}"
  if let some pos := seed.state.cursor then
    for b in targets do
      let action := b.action.getD .advance
      if b.cursor == pos && b.matches seed.state action && sources.any (·.matches seed.state action) then
        if let some t := transition p seed.state action then
          let cert := Certificate.mk seed.state.names (expand seed.moves) [action] t
          if acceptsEdge p c chapter src dst idx cert then return cert
  for goals in candidates do
    if let .ok (cert,_) := search p goals seed budget then
      if acceptsEdge p c chapter src dst idx cert then return cert
  throw s!"no direct successor witness for {src} → {dst}"

def hiddenLightPathsFrom (p : Program) (setup : Path) : R (Array Path) := do
  let flags := setup.state.regs
  unless flags.read ⟨.g,2⟩ == 1 && flags.read ⟨.g,32⟩ == 0 do
    throw "light comparison requires the Fuko clear before the first spend"
  let waypoints ← [(6421,379),(423,1912),(424,43),(6425,2109),(6426,2232),(6428,4542)].mapM
    fun (sc,line) => do return Observation.mk (← atLine p sc line) none none none 0
  let (_,sample) ← search p waypoints setup
  let moves := expand sample.moves
  let before := moves.dropLast
  let some start := replay p {} before | throw "invalid hidden-menu checkpoint"
  let shared := Path.mk start (before.foldl (fun ms a => push ms a) [])
  lightArmsAt p shared

def hiddenLightPaths (p : Program) : R (Array Path) := do
  hiddenLightPathsFrom p (← gain p (← gain p {} 2) 4)

def hiddenLightTest (p : Program) : R Unit := do discard (hiddenLightPaths p)

end Clannad.Verify
