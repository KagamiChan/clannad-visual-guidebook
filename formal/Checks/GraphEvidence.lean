import Clannad.Verify.Persistent
import Clannad.Verify.Jumps

namespace Checks.GraphEvidence
open Clannad Verify Solver

private def node (id kind : String) : Guide.Node := {(default : Guide.Node) with id,kind}
private def chapter (id : String) (nodes : Array Guide.Node) (edges : Array Guide.Edge) : Guide.Section :=
  {(default : Guide.Section) with sectionId := id,nodes,edges}
private def edge (src dst : String) (w : Option Guide.SourcePoint := none) : Guide.Edge :=
  ⟨"edge",src,dst,"direct",w⟩

private def edgeTests : R Unit := do
  let pos := Cursor.mk 1
  let sc := Scene.mk 1 #[] (.branch 4 (.narration 4 0x04000000030000000200000001 0x280000001e000000140000000a)
    (.flat #[⟨5,.returnmenu⟩]))
  let p := Program.mk [sc] #[⟨0,1,.lit 1⟩] ⟨.g,0⟩ #[] #[]
  let card := fun id kind line =>
    {node id kind with scriptPoints := some #[{scene := "seen1.ss",line}]}
  let badge := {card "label" "title_badge" 2 with attachedTo := some "dst", anchors := #["label"]}
  let w : Guide.SourcePoint := {scene := "seen1.ss",line := 3,serial := some "30"}
  let e := edge "src" "dst" (some w)
  let ch := chapter "test" #[card "src" "option" 1,badge,card "dst" "option" 4] #[e]
  let c ← catalog p #[ch] #[]
  let idx := sectionIndex c ch
  let cert : Certificate := ⟨.steamDefault,[.enter 0],List.replicate 4 .advance,{cursor := pos 4}⟩
  let blocked := {ch with nodes := ch.nodes.push (node "unmapped" "option")}
  let changed := {c with goals := c.goals.erase "dst"}
  unless (missingCards c ch).isEmpty && missingCards c blocked == #["unmapped"] &&
      missingCards changed ch == #["dst"] && ((sectionIndex changed ch)[pos 3]?).isNone &&
      idx[pos 1]?.isNone && ((sectionIndex c ch (some ("label","dst")))[pos 1]?).isSome &&
      ((sectionIndex c ch (some ("label","wrong")))[pos 1]?).isNone do throw "section cache"
  let wrongCue := {e with endingWitness := some {w with line := 4,serial := some "30"}}
  unless checkedEndingEdge p c ch e idx cert &&
      !checkedEndingEdge p c blocked e idx cert &&
      !checkedEndingEdge p c ch e idx {cert with target := {}} &&
      !checkedEndingEdge p c ch e idx {cert with names := .custom 0} &&
      !checkedEndingEdge p c ch wrongCue idx cert do throw "checked ending edge"
  let db : Corpus := {traces := #[⟨.steamDefault,#[(.enter 0,1),(.advance,4)]⟩]}
  let past := {cert with history := [.enter 0,.advance,.advance,.advance], actions := [.advance]}
  unless checkedTraceEnding p c ch e idx db ⟨1,5,0⟩ &&
      !checkedTraceEnding p c ch e idx db ⟨2,5,0⟩ &&
      !(validateEnding p c e past).isOk do throw "cue outside the interval"
  let detail := {c with
    nodes := c.nodes.insert "detail" (node "detail" "option")
    goals := c.goals.insert "detail" #[⟨pos 2,none,none,none,0⟩]}
  unless checksActivity p detail ch "src" "label" "detail" "dst" cert &&
      !checksActivity p detail ch "src" "detail" "label" "dst" cert do throw "activity order"
  let jump : Guide.Jump := {kind := "gotolink",target := ⟨"test","label"⟩,toAnchor := some "label"}
  for (anchor,miss) in [("label",false),("wrong",true)] do
    let src := {card "src" "option" 1 with jumps := #[{jump with toAnchor := some anchor}]}
    let undeclared := {ch with nodes := ch.nodes.set! 0 src,edges := #[]}
    let catalog ← catalog p #[undeclared] #[]
    let corpus ← ({} : Corpus).indexTrace p (tags p #[undeclared] catalog) db.traces[0]!
    let rows := missingObserved p catalog #[undeclared] corpus
    unless rows.any (fun r => r.id == "src → dst" && r.steps == some 5) == miss do
      throw "reverse audit of a named badge"

private def commonEndingTests : R Unit := do
  let sc := Generated.scene444
  let p := Program.mk [sc,⟨2,#[],.flat #[⟨1,.returnmenu⟩]⟩]
    #[⟨0,444,.lit 1⟩,⟨0,2,.lit 1⟩] ⟨.g,0⟩ #[] #[]
  let some xs := Ending.render sc.stream [] 0 100 | throw "fixture ending"
  let some key := Ending.presentationKeys.find? (fun k => Ending.templateFor k == some xs)
    | throw "fixture presentation"
  let some ins := xs.find? (fun i => i.op matches .nar (some _)) | throw "fixture narration"
  let .nar (some serial) := ins.op | throw "fixture serial"
  let e := edge "src" "dst" (some {scene := "seen0444.ss",line := ins.line,serial := some (toString serial)})
  let dst := {node "dst" "quit" with presentation := some key}
  let c : Catalog := {nodes := (∅ : Std.HashMap String Guide.Node).insert "dst" dst}
  let mut s : State := {cursor := some ⟨444,0⟩}
  let mut n := 0
  while s.cursor.isSome && n < 100 do
    let some t := transition p s .advance | throw "fixture ending step"
    s := t
    n := n+1
  for cut in [0,1,n] do
    let cert := Certificate.mk .steamDefault (.enter 0 :: List.replicate cut .advance)
      (List.replicate (n-cut) .advance) s
    validateEnding p c e cert
    let later := {cert with history := cert.history ++ cert.actions, actions := [.enter 1,.advance]}
    let some target := replay p s later.actions | throw "fixture re-entry"
    if (validateEnding p c e {later with target}).isOk then throw "stale ending after re-entry"

private def lightTests : R Unit := do
  let sc := Scene.mk 6429 #[] (.branch 1 (.flat #[⟨1,.set ⟨.g,0⟩ (.lit 1)⟩])
    (.branch 4 (.narration 4 0x04000000030000000200000001 0)
      (.flat #[⟨413,.set ⟨.g,32⟩ (.lit 1)⟩,⟨414,.set ⟨.g,0⟩ (.lit 0)⟩,
               ⟨543,.set ⟨.f,29⟩ (.lit 1)⟩,⟨600,.returnmenu⟩])))
  let p := Program.mk [sc] #[⟨0,6429,.lit 1⟩] ⟨.g,0⟩ #[] #[]
  let arm := node "p53_box_6_3" "condition"
  let dst := node "p53_box_7_1" "option"
  let ch := chapter "nagisa/51" #[arm,dst] #[edge arm.id dst.id]
  let c : Catalog := {
    nodes := (∅ : Std.HashMap String Guide.Node).insert arm.id arm |>.insert dst.id dst
    goals := (∅ : Std.HashMap String (Array Observation)).insert dst.id #[{cursor := ⟨6429,6⟩}]}
  let moves : Moves := [(.advance,8),(.enter 0,1),(.interrupt,1),(.advance,2),(.enter 0,1)]
  let some s := replay p {} (expand moves) | throw "fixture light path"
  for pc in [1,2,4] do
    let observed := {c with goals := c.goals.insert arm.id #[{cursor := ⟨6429,pc⟩}]}
    let count ← lightOutcome p observed #[ch] ⟨s,moves⟩ 6429 true
    unless count == 13 && !(lightOutcome p observed #[ch] ⟨{},moves⟩ 6429 true).isOk do
      throw "packed light guard, reset or endpoint"
  -- The path was recorded under a custom name profile. Replaying it from the
  -- default profile changes the final name mode and must not be accepted.
  let names := NameMode.custom 0
  let some renamed := replay p {names := names} (expand moves) | throw "fixture custom light path"
  for pc in [1,2,4] do
    let observed := {c with goals := c.goals.insert arm.id #[{cursor := ⟨6429,pc⟩}]}
    unless (lightOutcome p observed #[ch] ⟨renamed,moves⟩ 6429 true).isOk do
      throw "light outcome dropped its recorded name profile"
  if (lightOutcome p c #[ch] ⟨s,moves⟩ 6429 true).isOk then throw "missing light guard"

def run : IO Unit := IO.ofExcept do
  edgeTests
  commonEndingTests
  lightTests

end Checks.GraphEvidence

#eval Checks.GraphEvidence.run
