import Clannad.Hidden
import Clannad.Verify.SeedSearch

namespace Clannad.Verify
open Solver

def menuCheckpoint (p : Program) (sc line : Nat) (via : List (Nat × Nat) := []) : R Path := do
  let lead ← via.mapM fun (s,l) => do return Observation.mk (← atLine p s l) none none none 0
  let pos ← atLine p sc line
  let (cert,path) ← search p (lead ++ [⟨pos,some (.choose 0),none,none,0⟩])
  let history := (expand path.moves).dropLast
  let some s := replay p {names := cert.names} history | throw "invalid menu prefix"
  unless s.cursor == some pos do throw "wrong shared menu checkpoint"
  return ⟨s, history.foldl (fun acc a => push acc a) []⟩

def misaeArms (p : Program) : R (Array Arm) := do
  misaeArmsAt p (← menuCheckpoint p 7500 1243)

def bookArms (p : Program) : R (Array Arm) := do
  bookArmsAt p (← menuCheckpoint p 555 283)

def localArms (p : Program) (j : HiddenJoin) : R (Array Arm) := do
  let start ← menuCheckpoint p j.position.1 j.position.2 j.via
  let next ← atLine p j.nextMenu.1 j.nextMenu.2
  walkArms p start (.cursors [next])

/-- Follow every displayed roster variant through the final shot to the route
dispatch. Only the Kyou formation supplies the two visible option cards. -/
def partnerPaths (p : Program) (menu : Guide.Menu) (variant : Guide.Variant) : R (Array Arm) := do
  let sc ← sceneId menu.scene
  let #[site] := (gameMenus p).filter (fun m => m.cursor.scene == sc && exactOptions m.choices variant.choices)
    | throw s!"{variant.id}: ambiguous shot location"
  let (before,formation) ← match variant.id with
    | "tomoyo" => pure ([(2417,1279)],[(6428,1683)])
    | "yoshino" => pure ([(7100,56)],[(6426,1286),(6430,1124)])
    | "misae" => pure ([],[(6428,4288)])
    | "akio" => pure ([],[(6428,700)])
    | "kyou" => pure ([],[(6428,2137)])
    | _ => throw s!"unknown formation {variant.id}"
  let shared := [(6421,379),(424,43),(6425,2109)]
  let mut start := none
  for route in [shared ++ formation,before ++ shared ++ formation] do
    if let .ok path := menuCheckpoint p sc site.line route then
      start := some path
      break
  let some root := start | throw s!"{variant.id}: no verified formation checkpoint"
  partnerArmsAt p site variant root

end Clannad.Verify
