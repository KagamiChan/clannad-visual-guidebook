import Clannad.GuideHistory
import Clannad.Verify.SeedSearch

namespace Clannad.Verify
open Solver

/-- External inputs only. Every route starts with the supplied legal path,
and finishes by executing the return to the title in the original program. -/
abbrev RouteInput := Nat × Nat × List Action

def routeTape (p : Program) (script : List RouteInput) : R InputTape := do
  let mut tape := {}
  for (sc,line,actions) in script do
    tape := tape.insert (← atLine p sc line) actions.toArray
  return tape

def toNaturalTitle (p : Program) (start : Path) (tape : InputTape) : R Path := do
  let mut path := start
  let mut counts : VisitCounts := {}
  let mut fuel := 100000
  while fuel > 0 do
    let some pos := path.state.cursor | return path
    let n := min fuel (p.narrationRoom pos)
    if n > 0 then
      path := path.afterNarrations pos n
      fuel := fuel-n
      continue
    let some (a,next) := inputAt p tape counts pos | throw s!"no instruction at {repr pos}"
    let some nextPath := path.step p a | throw s!"illegal route input at {repr pos}"
    counts := next
    path := nextPath
    fuel := fuel-1
  throw "route did not return to title"

def schoolInputs : List RouteInput := [
  (415,445,[.choose 1]),(415,1500,[.choose 1]),(416,462,[.choose 1]),
  (6421,104,[.choose 1]),(6423,924,[.choose 1]),(6424,651,[.choose 1]),
  (6426,1929,[.choose 1]),(6428,769,[.choose 0,.choose 1,.choose 0]),
  (6428,774,[.choose 0,.choose 1]),(6430,1549,[.choose 1]),(6430,2150,[.choose 1]),
  (6430,2809,[.choose 1]),(6430,3681,[.choose 1]),(6430,4376,[.choose 1])]

def graduationInputs : List RouteInput := [
  (6800,11028,[.choose 1]),(6800,11780,[.choose 1])]

def playEntry (p : Program) (title : Path) (entry : Nat) (inputs : List RouteInput) : R Path := do
  let some start := title.step p (.enter entry) | throw s!"title entry {entry} unavailable"
  toNaturalTitle p start (← routeTape p inputs)

/-- Revisit the school route from the unlocked title. Some combinations
bypass another referenced menu (not answering the phone skips Mei's visit). -/
def schoolVariants (p : Program) (title : Path) : R (Array Path) := do
  let extra : List (List RouteInput) := [
    [],
    [(7100,56,[.choose 1])],
    [(7100,56,[.choose 1]),(7100,270,[.choose 1]),(6422,1280,[.choose 1]),
      (423,1344,[.choose 1]),(6502,725,[.choose 1])],
    [(6426,1929,[.choose 0])]]
  let mut stories := #[]
  for controls in extra do
    let school ← playEntry p title 0 (schoolInputs ++ controls)
    stories := stories.push (← playEntry p school 1 graduationInputs)
  let goals ← [(2417,1279),(6421,379)].mapM fun (sc,line) => do
    return Observation.mk (← atLine p sc line) none none none 0
  let (_,prefixPath) ← search p goals title
  for i in [0,1] do
    let tape ← routeTape p (schoolInputs ++ [(6422,124,[.choose i])])
    let school ← toNaturalTitle p prefixPath tape
    stories := stories.push (← playEntry p school 1 graduationInputs)
  return stories

/-- The Ushio clear reopens Yoshino's scene even when the saved school run
refused to help. Its own CD test then returns before the first menu. -/
def yoshinoRepeat (p : Program) (c : Catalog) (title : Path) : R Path := do
  let mut start ← playEntry p title 0 (schoolInputs ++
    [(420,115,[.choose 0]),(7100,56,[.choose 1]),(7100,270,[.choose 1])])
  let refused := c.nodes["after_story_0660"]!
  let helped := c.nodes["after_story_0650"]!
  let guardPC ← atLine p 6800 10748
  let inner ← atLine p 7100 1623
  let menu ← atLine p 7100 1658
  let (options,guards) ← historyAnchors p c refused
  let some g := guards.find? (·.cursor == guardPC) | throw "missing Yoshino CD guard"
  let (other,yes) ← historyAnchors p c helped
  let some positive := yes.find? (·.cursor == guardPC) | throw "missing help guard"
  for clear in [false,true] do
    unless start.state.regs.read ⟨.g,55⟩ == 0 && (start.state.regs.read ⟨.g,35⟩ != 0) == clear do
      throw "unexpected CD or Ushio clear at the title"
    let story ← playEntry p start 1 graduationInputs
    let moves := expand story.moves
    let mut path := start
    let mut tested := false
    let mut called := false
    for a in moves.drop (expand start.moves).length do
      let s := path.state
      let some next := path.step p a | throw "illegal After Story action"
      if s.cursor == some guardPC then
        let cert := Certificate.mk s.names (expand path.moves) [a] next.state
        unless options.any (fun o => savedVisit p options o g cert) &&
            !(other.any fun o => savedVisit p other o positive cert) &&
            (testAt p g).any (fun e => (e.eval s.regs == 0) == clear) do
          throw "Yoshino card does not distinguish the saved CD choice from the Ushio clear"
        tested := true
      if s.cursor == some inner then called := true
      if s.cursor == some menu then throw "the refusal reached the Yoshino conversation menu"
      path := next
    unless tested && called == clear do throw "wrong Yoshino scene entry"
    start := story
  return start

end Clannad.Verify
