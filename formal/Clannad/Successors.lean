import Clannad.Hidden

namespace Clannad.Verify
open Solver

private def throughLines (p : Program) (sites : List (Nat × Nat)) (seed : Path := {}) : R Path := do
  let goals ← sites.mapM fun (sc,line) => do return Observation.mk (← atLine p sc line) none none none 0
  return (← (search p goals seed).mapError fun why => s!"{sites}: {why}").2

/-- Preserve the exact pre-menu state for both choices. The subsequent search
is only a finder: the chapter verifier identifies every intermediate card. -/
private def throughChoice (p : Program) (root : Path) (i : Nat) (sites : List (Nat × Nat)) : R Path := do
  let some path := root.step p (.choose i) | throw "illegal option at the shared menu"
  throughLines p sites path

private def prefixAt (p : Program) (path : Path) (pc : Cursor) : R Path := do
  let mut before : Path := {state := {names := path.state.names}}
  for a in expand path.moves do
    if before.state.cursor == some pc then return before
    let some next := before.step p a | throw "illegal checkpoint history"
    before := next
  throw s!"unlock history did not visit {repr pc}"

def successorPaths (p : Program) (unlock : Path) : R (Array Path) := do
  let mut paths := #[]
  let may ← prefixAt p unlock (← atLine p 2503 120)
  paths := paths.push (← throughChoice p may 0 [(2503,1086),(2504,99)])
  paths := paths.push (← throughChoice p may 1 [(2503,1086),(2505,11)])
  let book := [(4417,907),(4418,1180),(4420,1060)]
  let slope ← menuCheckpoint p 2421 39 ([(4415,382),(2417,1279)] ++ book)
  for i in [0,1] do
    paths := paths.push (← throughChoice p slope i [(4421,1400),(423,11)])
  let morning ← menuCheckpoint p 421 59 ([(4415,382)] ++ book)
  paths := paths.push (← throughChoice p morning 0 [(421,87),(4421,1400),(423,11)])
  let lunch ← throughLines p [(4415,382),(4417,907),(4418,1180),(6418,583),(418,604),(419,11)]
  paths := paths.push lunch
  let nagisa ← menuCheckpoint p 6419 456 [(6418,1252)]
  for i in [0,1] do paths := paths.push (← throughChoice p nagisa i [(419,325),(420,10)])
  let early ← menuCheckpoint p 421 59
  paths := paths.push (← throughChoice p early 0 [(421,87),(421,169)])
  paths := paths.push (← throughLines p [(7100,1275),(421,276),(421,407),(421,693),(422,12)])
  return paths

end Clannad.Verify
