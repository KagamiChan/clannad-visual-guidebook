import Clannad.CardReplay
import Clannad.ChoiceEffect
import Clannad.Hidden
import Clannad.GuideHistory

namespace Checks
open Clannad Clannad.Solver Clannad.Verify

private def expect (ok : Bool) (message : String) : IO Unit :=
  unless ok do throw (IO.userError message)

def packedReplayTests : IO Unit := do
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
  expect ((withHistory p {state 0 with syscomEnabled := false} {} [.advance,.interrupt]).isNone)
    "a disabled interrupt inside a leaf must reject the history"
  let forkCode := Code.branch 3 (.narration 3 0 0) (.flat #[⟨1,.dialog ⟨.f,3⟩⟩,
    ⟨2,.menu ⟨.f,4⟩ #[⟨3,none⟩]⟩,⟨4,.go 0⟩])
  let forkProgram := {p with sceneTable := [Scene.mk 6514 #[] forkCode]}
  let start : Path := ⟨state 0,[(.enter 0,1)]⟩
  let cycle := List.replicate 3 Action.advance ++ [.answer true,.choose 0,.advance]
  -- The second visit to the menu has the same concrete state. Stop before choosing again.
  let legal := cycle ++ List.replicate 3 .advance ++ [.answer true]
  for fuel in [0,1,3,4,5,6,8,10,20] do
    let actions := legal.take fuel
    let got := continueFork forkProgram start fuel
    expect (some got.state == replay forkProgram start.state actions &&
      expand got.moves == [.enter 0] ++ actions) "fork fuel, default inputs or repeated-menu cutoff"
  IO.println "Passed packed checker fuel, observation, terminal, history and interrupt cases."

def historyReplayTests : IO Unit := do
  let school := Slot.mk .f 833
  let archive := Slot.mk .g 63
  let pc := Cursor.mk 6514
  let storyPC := Cursor.mk 6800
  let code := Code.branch 1 (.flat #[⟨1,.menu school #[⟨2,none⟩,⟨3,none⟩]⟩]) (.branch 2
    (.narration 2 0 0) (.branch 1 (.flat #[⟨738,.set archive (.read school)⟩])
      (.branch 3 (.narration 3 0 0) (.flat #[⟨739,.returnmenu⟩]))))
  let story := Code.branch 1 (.flat #[⟨21,.set school (.read archive)⟩]) (.narration 3 0 0)
  let overwrite := Code.flat #[⟨1,.jump 6514 3⟩]
  let p : Program := ⟨[Scene.mk 6514 #[] code,Scene.mk 6800 #[] story,Scene.mk 2 #[] overwrite],
    #[⟨1,6514,.lit 1⟩,⟨2,6800,.lit 1⟩,⟨3,2,.lit 1⟩],⟨.g,0⟩,#[],#[]⟩
  let chosen : Observation := ⟨pc 0,some (.choose 1),none,none,0⟩
  let options := #[chosen]
  let play := fun (i : Nat) => [.enter 0,.choose i] ++ List.replicate 4 .advance ++ [.interrupt]
  let load : List Action := [.enter 1,.advance,.advance]
  let makeCert := fun (actions : List Action) => do
    let some target := replay p {} (actions ++ [.advance]) | throw (IO.userError "illegal fixture history")
    return Certificate.mk .steamDefault actions [.advance] target
  let g : Observation := ⟨storyPC 2,none,some (.read school,true),none,0⟩
  let history := play 0 ++ play 1 ++ load
  let runs := history.foldl (fun ms a => push ms a) []
  let snapshot := fun (s : State) (m : Choices) => (s,m.current,m.saved,m.loaded)
  let expected := (withHistory p {} {} history).map (fun (s,m) => snapshot s m)
  let actual := (withHistoryMoves p {} {} ((.choose 9,0)::runs)).map (fun (s,m) => snapshot s m)
  expect (actual.isSome && actual == expected) "RLE replay must retain the current, saved and loaded choices"
  expect ((withHistoryMoves p {} {} [(.choose 1,2),(.enter 0,1)]).isNone)
    "an invalid second action in a non-advance run must reject the whole history"
  let startAt := ({cursor := some (pc 1)} : State)
  for count in [0,1,2,3,4,6,7,8] do
    let compact := (withHistoryMoves p startAt {} [(.advance,count)]).map fun (s,m) => snapshot s m
    let steps := (withHistory p startAt {} (List.replicate count .advance)).map fun (s,m) => snapshot s m
    expect (compact == steps) "RLE advance spanning narration, a school save and a title return"
  let cert ← makeCert history
  expect (savedVisit p options chosen g cert) "saved visit after overwriting the first school save"
  let some alt := savedCounterpart p options chosen g cert | throw (IO.userError "missing saved counterpart")
  let other := {chosen with action := some (.choose 0)}
  let opposite := {g with branch := some (.read school,false)}
  expect (alt.history == play 0 ++ play 0 ++ load && savedVisit p options other opposite alt)
    "the alternative must change only the loaded fork and retain its interrupt and later inputs"
  expect ((savedCounterpart p options chosen g cert (some 1)).isNone &&
    !(savedVisit p options chosen g {cert with names := .custom 7}) &&
    !(savedVisit p options chosen g {cert with target := {}})) "counterpart arm, name profile and target checks"
  let blank ← makeCert (play 1 ++ [.enter 2,.advance,.advance,.advance,.interrupt] ++ load)
  expect (savedVisit p options chosen opposite blank true && !(savedVisit p options other opposite blank))
    "a later save without the selection must replace the earlier one"
  let localGuard := {g with cursor := pc 2}
  let localCert ← makeCert (play 0 ++ [.enter 0,.choose 1,.advance])
  expect (choiceProof p options chosen localGuard localCert false &&
    !(choiceProof p options chosen localGuard localCert false #[options]) &&
    !(choiceProof p options chosen localGuard localCert true)) "same-run fork and exclusion history"
  let staleCert ← makeCert (localCert.history ++ localCert.actions)
  expect (!(choiceProof p options chosen localGuard staleCert false))
    "a previous guard cannot substitute for the certificate's designated final action"
  let initial := GuardHistory.project options #[] {} none
  let some (_,[fresh]) := GuardHistory.run p localGuard {} [initial] (play 1 ++ [.enter 0])
    | throw (IO.userError "guard history title re-entry failed")
  expect ((checkChoiceGuardHistory fresh chosen true).isNone)
    "returning to the title clears the guard before the next play"
  let skipCert ← makeCert (play 1 ++ [.enter 2,.advance])
  expect (choiceProof p options chosen {opposite with cursor := pc 3} skipCert true)
    "entering from the title clears the current-run fork"
  expect (!(choiceProof p #[] chosen localGuard localCert true))
    "a skipped menu without an option identity passed"
  let start := ({} : Path)
  let some arm := (start.step p (.enter 0)).bind (·.step p (.choose 1)) | throw (IO.userError "unreachable arm")
  let arms ← IO.ofExcept (walkArms p arm (.cursors [pc 6]) (some (pc 2)))
  expect (arms.size == 1 && arms[0]!.suffix == some ([5,4,3,2].map pc) &&
    expand arms[0]!.path.moves == [.enter 0,.choose 1] ++ List.replicate 5 .advance)
    "packed hidden arm must retain its marker, interior stop and each suffix PC"
  let longRoute := fun n => {p with sceneTable := [Scene.mk 6514 #[] (.branch n (.narration n 0 0)
    (.flat #[⟨1,.returnmenu⟩]))]}
  let root : Path := {state := {cursor := some (pc 0)}}
  let title := continueFork (longRoute 99998) root 99999
  expect (title.state.cursor.isNone && title.moves == [(.advance,99999)] &&
    (continueFork (longRoute 99999) root 99999).state.cursor.isSome) "title return at the route fuel boundary"
  IO.println "Passed single-pass choice, saved counterpart, hidden trace and route fuel cases."

end Checks
