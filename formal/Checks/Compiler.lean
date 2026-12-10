import Compiler.Program
import Clannad.Semantics

namespace Checks.Compiler
open _root_.Compiler _root_.Clannad

private def expect (ok : Bool) (message : String) : IO Unit :=
  unless ok do throw (IO.userError message)

private def expectError (result : Except String α) (message : String) : IO Unit :=
  match result with
  | .error _ => pure ()
  | .ok _ => throw (IO.userError message)

private def context (defs : Defs := {}) : Context := ⟨defs,1,#[],"",{}⟩

private def lowerSource (defs : Defs) (src : String) : Except String Chunk := do
  let rows : Array Line := #[⟨1,src⟩]
  lower (context defs) (← tree rows).toList

/-- Every branch/transfer names a defined mark and no mark is repeated. -/
private def labelProblems (chunk : Chunk) : Array String := Id.run do
  let mut marks : Std.HashSet String := {}
  let mut problems := #[]
  for (_,a) in chunk do
    if let .mark tag := a then
      if marks.contains tag then problems := problems.push s!"duplicate {tag}"
      marks := marks.insert tag
  for (_,a) in chunk do
    let target? : Option String := match a with
      | .branch _ tag | .transfer _ _ tag => some tag
      | _ => none
    if let some tag := target? then
      unless marks.contains tag do problems := problems.push s!"missing {tag}"
  return problems

private def isSet (chunk : Chunk) (slot : Slot) (value : Int) : Bool :=
  chunk.any fun (_,a) => match a with
    | .ins (.set s (.lit n)) => s == slot && n == value
    | _ => false

private def isSyscom (chunk : Chunk) (on : Bool) : Bool :=
  chunk.any fun (_,a) => match a with
    | .ins (.syscom b) => b == on
    | _ => false

private def calls (chunk : Chunk) (scene : Nat) (tag : String) : Bool :=
  chunk.any fun (_,a) => match a with
    | .transfer true id label => id == scene && label == tag
    | _ => false

private def narrates (chunk : Chunk) (serial : Nat) : Bool :=
  chunk.any fun (_,a) => match a with
    | .ins (.nar (some n)) => n == serial
    | _ => false

private def ifLabelsTest : IO Unit := do
  let sameLine ← IO.ofExcept (lowerSource {} "if(G[0]){G[1]=1}else{G[1]=2} G[3]=9")
  expect ((labelProblems sameLine).isEmpty) "same-line if/else reused a label"
  let scenes ← IO.ofExcept (link #[⟨1,sameLine⟩])
  expect (scenes.size == 1) "same-line if/else did not link"
  let p := Program.mk scenes.toList #[⟨0,1,.lit 1⟩] ⟨.g,9⟩ #[] #[]
  -- Run through the shared continuation after the if so a missing jump to the
  -- end label would fall into the else arm and change G1.
  let run : Nat → Option State := fun value => Id.run do
    let mut s : State := {regs := [(⟨.g,0⟩,value)]}
    let some entered := transition p s (.enter 0) | return none
    s := entered
    for _ in [:8] do
      if s.regs.read ⟨.g,3⟩ == 9 then break
      let some next := transition p s .advance | return none
      s := next
    return some s
  expect ((run 1).map (fun (s : State) => (s.regs.read ⟨.g,1⟩,s.regs.read ⟨.g,3⟩)) == some (1,9))
    "taken then-arm fell into the else arm before the shared continuation"
  expect ((run 0).map (fun (s : State) => (s.regs.read ⟨.g,1⟩,s.regs.read ⟨.g,3⟩)) == some (2,9))
    "false condition missed the else arm before the shared continuation"
  let nested ← IO.ofExcept
    (lowerSource {} "if(G[0]){if(G[1]){G[2]=1}else{G[2]=2}}else{G[2]=3}")
  expect ((labelProblems nested).isEmpty) "nested if on one line reused a label"
  discard <| IO.ofExcept (link #[⟨1,nested⟩])
  let siblings ← IO.ofExcept (lowerSource {} "if(G[0]){G[1]=1} if(G[2]){G[3]=2}")
  expect ((labelProblems siblings).isEmpty) "two sibling if blocks on one line reused a label"
  discard <| IO.ofExcept (link #[⟨1,siblings⟩])

private def commentTest : IO Unit := do
  let quoted ← IO.ofExcept do
    let (code,block) := uncomment "@mes(\"a//b;c\")" false
    unless !block do throw "string content opened a block comment"
    return code
  expect (quoted == "@mes(\"a//b;c\")")
    "a line comment or semicolon inside a string was treated as syntax"
  let (markers,openBlock) := uncomment "@mes(\"/* keep */\")" false
  expect (markers == "@mes(\"/* keep */\")" && !openBlock)
    "block comment markers inside a string were treated as syntax"
  let (blockLine,stillOpen) := uncomment "/* a // b */ code" false
  expect (blockLine == " code" && !stillOpen)
    "a line comment inside a block comment swallowed the code after it"
  let (openLine,openBlock) := uncomment "prefix /* trailing" false
  expect (openLine == "prefix " && openBlock) "an open block comment was lost"
  let (closed,stillOpen) := uncomment "after */ suffix // gone" true
  expect (closed == " suffix " && !stillOpen) "closing a block comment lost the rest of the line"
  let (semi,_) := uncomment "code ; comment" false
  expect (semi == "code ") "semicolon did not start a line comment"

private def mesTest : IO Unit := do
  -- The prefixed message marker is matched case-insensitively. Computing the
  -- prefix length from the lowered text prevents a mixed-case infinite loop.
  let chunk ← IO.ofExcept (statement (context {}) ⟨1,"@カレンダー@MES(123,\"x\")"⟩)
  expect (narrates chunk 123) "prefixed mixed-case @MES( did not emit narration"
  expect (isSyscom chunk false && isSyscom chunk true) "the presentation prefix was dropped"
  let plain ← IO.ofExcept (statement (context {}) ⟨1,"@MES(77,\"x\")"⟩)
  expect (narrates plain 77) "a plain mixed-case @MES( stopped narrating"

private def macroTest : IO Unit := do
  let macroWith (body : Array String) : Defs :=
    { macros := ({} : Std.HashMap String Macro).insert "testmacro" ⟨"testmacro",[],body⟩ }
  let merged ← IO.ofExcept (statement (context (macroWith #["@SET_SYSTEMMENU_OFF","G[1]=1",
    "farcall(seen9054,0)","@MES(123,\"x\")"])) ⟨1,"TESTMACRO()"⟩)
  expect (isSyscom merged false) "macro system-menu write was dropped"
  expect (isSet merged ⟨.g,1⟩ 1) "macro instruction after the system-menu write was dropped"
  expect (calls merged 9054 (labelZ 0)) "macro farcall was dropped"
  expect (narrates merged 123) "macro message after the farcall was dropped"
  let order := merged.toList.filterMap fun (_,a) => match a with
    | .ins (.syscom false) => some 0
    | .ins (.set ⟨.g,1⟩ (.lit 1)) => some 1
    | .transfer true 9054 _ => some 2
    | .ins (.nar (some 123)) => some 3
    | _ => none
  expect (order == [0,1,2,3]) "macro body instructions were reordered"
  let inline ← IO.ofExcept
    (statement (context (macroWith #["G[1]=1 FARCALL(seen9054,0) @MES(9,\"x\")"])) ⟨1,"TESTMACRO()"⟩)
  expect (isSet inline ⟨.g,1⟩ 1 && calls inline 9054 (labelZ 0) && narrates inline 9)
    "an inline farcall dropped its prefix or tail instruction"
  let lowerCall ← IO.ofExcept
    (statement (context (macroWith #["farcall(seen9054,0)"])) ⟨1,"TESTMACRO()"⟩)
  expect (calls lowerCall 9054 (labelZ 0)) "lowercase macro farcall was dropped"
  let upperCall ← IO.ofExcept
    (statement (context (macroWith #["FARCALL(seen9054,1)"])) ⟨1,"TESTMACRO()"⟩)
  expect (calls upperCall 9054 (labelZ 1)) "uppercase macro farcall was dropped"
  -- A formal must not rewrite a longer alias: @DNAME_CHRA is S[1001], not
  -- @DNAME followed by "_CHRA".
  let prefixDefs : Defs :=
    { aliases := ({} : Dict).insert "@dname_chra" "S[1001]"
      macros := ({} : Std.HashMap String Macro).insert "button"
        ⟨"button",["@DNAME"],#["@DNAME_CHRA = @DNAME","FARCALL(seen9054,0)"]⟩ }
  let buttonCall ← IO.ofExcept (statement (context prefixDefs) ⟨1,"BUTTON(cgbt11)"⟩)
  expect (calls buttonCall 9054 (labelZ 0)) "a formal was replaced inside a longer alias"
  -- The wipe wrappers only save/restore a visual setting. Projection is
  -- restricted to their audited source forms so another effect cannot vanish.
  let menuOrder (chunk : Chunk) := chunk.toList.filterMap fun (_,a) => match a with
    | .ins (.syscom b) => some b
    | _ => none
  let wipeAlias : Dict := ({} : Dict).insert "@waip_anm_save" "F[1017]"
  let wipeSet : Defs :=
    { aliases := wipeAlias
      macros := ({} : Std.HashMap String Macro).insert "@waip_anm_so_set"
        ⟨"@waip_anm_so_set",["@SW"],
          #["@SET_SYSTEMMENU_OFF","A[1000]=syscom.get_no_wipe_anime_onoff",
            "IF(A[1000]==0){","@WAIP_ANM_SAVE=@ON","}",
            "ELSEIF(A[1000]==1){","@WAIP_ANM_SAVE=@OFF","}",
            "IF(@SW==@ON){","syscom.set_no_wipe_anime_onoff(0)","}",
            "ELSEIF(@SW==@OFF){","syscom.set_no_wipe_anime_onoff(1)","}"]⟩ }
  let wipeOff ← IO.ofExcept (statement (context wipeSet) ⟨1,"@WAIP_ANM_SO_SET(@ON)"⟩)
  expect (menuOrder wipeOff == [false]) "wipe setter system-menu transition changed"
  let wipeReset : Defs :=
    { aliases := wipeAlias
      macros := ({} : Std.HashMap String Macro).insert "@waip_anm_so_reset"
        ⟨"@waip_anm_so_reset",[],
          #["IF(@WAIP_ANM_SAVE==@ON){","syscom.set_no_wipe_anime_onoff(0)","}",
            "ELSEIF(@WAIP_ANM_SAVE==@OFF){","syscom.set_no_wipe_anime_onoff(1)","}",
            "@SET_SYSTEMMENU_ON"]⟩ }
  let wipeOn ← IO.ofExcept (statement (context wipeReset) ⟨1,"@WAIP_ANM_SO_RESET"⟩)
  expect (menuOrder wipeOn == [true]) "wipe reset system-menu transition changed"
  let adverseWipe : Defs :=
    { aliases := wipeAlias
      macros := ({} : Std.HashMap String Macro).insert "@waip_anm_so_set"
        ⟨"@waip_anm_so_set",["@SW"],
          #["@SET_SYSTEMMENU_OFF","IF(A[1000]==0){",
            "@WAIP_ANM_SAVE=@ON FARCALL(seen9054,0)","}"]⟩ }
  expectError (statement (context adverseWipe) ⟨1,"@WAIP_ANM_SO_SET(@ON)"⟩)
    "wipe projection dropped an inline transfer in a conditional body"
  let changedAlias : Defs := { wipeSet with aliases := ({} : Dict).insert "@waip_anm_save" "G[1]" }
  expectError (statement (context changedAlias) ⟨1,"@WAIP_ANM_SO_SET(@ON)"⟩)
    "wipe projection accepted a story register in place of F[1017]"
  let guarded : Defs :=
    { macros := ({} : Std.HashMap String Macro).insert "guarded"
        ⟨"guarded",[],#["IF(G[0]==0){","G[1]=1","}"]⟩ }
  expectError (statement (context guarded) ⟨1,"GUARDED()"⟩)
    "a gameplay write inside macro control flow was silently dropped"
  -- The Fuko skill-master message is a run-time `$mes_sel` lookup keyed by its
  -- serial. Two calls with the same lookup identity but different ignored
  -- source fallbacks must lower to the same automatic call, without inventing
  -- an A[100] write.
  let skillDefs : Defs :=
    { aliases := ({} : Dict).insert "＠風子スキルマスター文字列" "S[1015]"
      macros := ({} : Std.HashMap String Macro).insert "@風子スキルマスター"
        ⟨"@風子スキルマスター",["@STR"],
          #["＠風子スキルマスター文字列 = @STR","FARCALL(seen9070,01)"]⟩ }
  let firstSkill ← IO.ofExcept
    (statement (context skillDefs) ⟨1,"@風子スキルマスター(@mes_str(1, ,風子使い))"⟩)
  let secondSkill ← IO.ofExcept
    (statement (context skillDefs) ⟨1,"@風子スキルマスター(@mes_str(1, ,風子マスター))"⟩)
  let singletonSkillCall (chunk : Chunk) : Bool :=
    match chunk.toList with
    | [(_, .transfer true 9070 label)] => label == labelZ 1
    | _ => false
  let skillSearch ← IO.ofExcept
    (statement { context {} with scene := 9070 }
      ⟨153,"A[0000]=＠風子スキルマスター文字列.search(@mes_str(17001060, ,風子使い))"⟩)
  expect (singletonSkillCall firstSkill && singletonSkillCall secondSkill && skillSearch.isEmpty)
    "Fuko skill lowering depended on ignored message text or projected the presentation search"

private def centeredDisplayTest : IO Unit := do
  let display (serial : Nat) :=
    s!"$disp_centering_mojiobj(@mes_str({serial}, ,text),10,@front,0,0,32,0,0,30,255,0,0,0)"
  let centered (chunk : Chunk) (serial : Nat) : Bool :=
    match chunk.toList with
    | (_, .ins (.event (.centered n))) :: _ => n == serial
    | _ => false
  for serial in [11030050,11032270] do
    let chunk ← IO.ofExcept (statement (context {}) ⟨1,display serial⟩)
    expect (chunk.size == 1 && centered chunk serial)
      s!"centered display {serial} was not one presentation event"
    expect (!chunk.any (fun (_,a) => match a with
      | .ins (.menu ..) | .ins (.dialog _) => true
      | _ => false)) "centered display introduced a player decision"
  expectError (statement (context {}) ⟨1,"$disp_centering_mojiobj(\"text\",10)"⟩)
    "centered display accepted a non-message argument"
  expectError (statement (context {}) ⟨1,"$disp_centering_mojiobj($other_str(11030050),10)"⟩)
    "centered display accepted an unsupported nested numeric function"
  let trailing ← IO.ofExcept (statement (context {}) ⟨1,display 11030050 ++ " G[1]=1"⟩)
  expect (centered trailing 11030050 && isSet trailing ⟨.g,1⟩ 1)
    "centered display dropped a supported trailing statement"
  expectError (statement (context {}) ⟨1,display 11030050 ++ " BOGUS()"⟩)
    "centered display silently dropped an unsupported trailing statement"

def run : IO Unit := do
  ifLabelsTest
  commentTest
  mesTest
  macroTest
  centeredDisplayTest
  IO.println "Checked compiler if/else labels, comment scanning, mixed-case @MES, merged macro bodies, automatic Fuko skill calls and centered displays."

end Checks.Compiler
