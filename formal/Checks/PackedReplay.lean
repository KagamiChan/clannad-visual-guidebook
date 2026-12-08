import Clannad.CardReplay
import Clannad.ChoiceEffect

open Clannad

private def expect (ok : Bool) (message : String) : IO Unit :=
  unless ok do throw (IO.userError message)

def main : IO Unit := do
  let code := Code.branch 4 (.narration 4 738 0) (.flat #[⟨20,.menu ⟨.f,0⟩ #[⟨21,none⟩]⟩])
  let p : Program := ⟨[Scene.mk 6514 #[] code],#[],⟨.g,0⟩,#[],#[]⟩
  let pc := Cursor.mk 6514
  let atPC := fun i => Observation.mk (pc i) none none none 0
  let state := fun i => ({cursor := some (pc i)} : State)
  let moves := List.replicate 4 Action.advance
  for distance in [0,2,4] do
    expect ((runInputs p {} (pc distance) distance {} (state 0)).isNone)
      "the input checker must spend fuel to inspect the reached site"
    expect (runInputs p {} (pc distance) (distance+1) {} (state 0) == some (state distance))
      "the input checker missed the site inside or at the end of a leaf"
  expect (replayVisits p (state 0) [atPC 0,atPC 2,atPC 3,atPC 4] moves ==
    some (state 4,[atPC 4])) "ordered observations at packed PCs"
  expect (untilCard p [] (atPC 3) (state 0) moves == some (state 4))
    "the final advance must check its destination even outside the card list"
  expect ((untilCard p [atPC 2] (atPC 3) (state 0) moves).isNone) "intermediate card in a leaf"
  let card := fun id i => ({id,site := atPC i} : CardSite)
  let idx : CardIndex := (∅ : CardIndex).insert (pc 3) #[card "end" 3]
  expect (nextMapped p idx "end" (state 0) {} moves == some (state 4)) "mapped terminal advance"
  expect ((nextMapped p (idx.insert (pc 1) #[card "middle" 1]) "end" (state 0) {} moves).isNone)
    "intervening mapped layer in a leaf"
  expect ((nextMapped p idx "end" (state 0) {} (moves.take 3)).isNone) "missing terminal layer"
  let visits := [(state 4,0)]
  let some (reached,mem) := withHistory p (state 0) {current := visits} moves
    | throw (IO.userError "packed history failed")
  expect (reached == state 4 && mem.current == visits && mem.saved.isNone)
    "narration at the school save's source line must preserve history"
  expect (replayPrior p (pc 4) (state 0) (some 7) moves == some (state 4,some 7))
    "narration must retain the prior selection"
  expect ((replayPrior p (pc 4) (state 0) (some 7) (moves ++ [.choose 0])).map Prod.snd == some (some 0))
    "the menu after a leaf must update the prior selection"
  expect ((withHistory p {state 0 with syscomEnabled := false} {} [.advance,.interrupt]).isNone)
    "a disabled interrupt inside a leaf must reject the history"
  IO.println "Passed packed checker fuel, observation, terminal, history and interrupt cases."
