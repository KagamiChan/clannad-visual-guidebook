import Clannad.Solver

namespace Checks
open Clannad Clannad.Solver

private def require (ok : Bool) (message : String) : IO Unit :=
  unless ok do throw (IO.userError message)

private def checkStore (rows : Store) (regs : FastStore) (slots : List Slot) : IO Unit := do
  require (regs.toStore == rows) "search store lost a row or changed its order"
  for slot in slots do
    require (regs.read slot == rows.read slot) "search store did not return the first value"
  let masks := [0,bit slots.head!,slots.foldl (fun m r => m ||| bit r) 0]
  for mask in masks do
    let expected := (rows.filterMap fun (slot,v) =>
      if mask &&& bit slot != 0 then some ((bit slot).log2,v) else none).mergeSort (·.1 ≤ ·.1)
    require (regs.project mask == expected) "search key lost a live register or reordered shadowed rows"

def searchStateTests : IO Unit := do
  let flag := Slot.mk .f 2
  let mode := Slot.mk .g 0
  let saved := Slot.mk .g 17
  let other := Slot.mk .g 3
  let shadow := Slot.mk .g 11
  let localA := Slot.mk .a 97
  let addr := Slot.mk .address 23
  let slots := [flag,mode,saved,other,shadow,localA,addr]
  let seed : Store := [(shadow,0),(flag,3),(saved,4),(other,5),(shadow,9),(saved,-7),(addr,0),(localA,-1)]
  let mut rows := seed
  let mut indexed := FastStore.ofStore seed
  checkStore rows indexed slots
  for (slot,value) in [(addr,3),(saved,4),(shadow,0),(flag,-2),(flag,0),(other,5),(shadow,8),(mode,0)] do
    rows := rows.write slot value
    indexed := indexed.write slot value
    checkStore rows indexed slots
  let pc := Cursor.mk 1
  let opts : Array Choice := #[⟨1,none⟩,⟨2,none⟩]
  let ops : List Op := [.menu flag opts,.set saved (.read flag),.set other (.lit 4),
    .set saved (.lit 7),.returnmenu]
  let scene := Scene.mk 1 #[] (.flat (ops.toArray.map (Instr.mk 0)))
  let p : Program := ⟨[scene],#[⟨0,1,.read saved⟩],mode,
    #[⟨0,.read saved,1⟩,⟨1,.read mode,2⟩],#[2]⟩
  let actions : List Action := [.advance,.interrupt,.choose 0,.choose 1,.choose 2,.answer false,.answer true,.enter 0]
  let controls : List Op := [.test (.read flag) 18,.test (.read shadow) 19,.go 3,.jump 5 8,.call 2 7,.ret,
    .syscom false,.syscom true,.nar none,.event .credits,.dialog flag,.skillInput addr,
    .nameCheck saved 1 false,.nameCheck saved 2 true]
  let binary : List Bin := [.add,.sub,.mul,.eq,.ne,.lt,.le,.gt,.ge,.and,.or]
  let expressions := binary.map fun op => Op.set flag (.bin op (.read saved) (.read localA))
  for names in [NameMode.steamDefault,.custom 0,.custom 4] do
    for enabled in [true,false] do
      for stack in [[],[pc 8]] do
        let s : State := {cursor := some (pc 2),regs := seed,names,syscomEnabled := enabled,stack}
        let fs := FastState.ofState s
        for op in ops ++ controls ++ expressions do
          for a in actions do
            require ((fs.execute p (pc 2) op a).map FastState.toState == execute p s (pc 2) op a)
              s!"search transition differs at {repr op} with {repr a}"
        let o : Observation := ⟨pc 2,some .advance,some (.read shadow,false),some (.read flag,true),0⟩
        for a in actions do require (fs.matches o a == o.matches s a) "search goal match differs"
  let initial : State := {regs := seed,names := .custom 0}
  let start : Path := {state := initial}
  let fs := FastState.ofState initial
  for i in [0,1] do
    require ((fs.enter p i).map FastState.toState == transition p initial (.enter i)) "search title entry differs"
  let goal : Observation := ⟨pc 4,some .advance,none,none,0⟩
  let goals := #[goal]
  let graph := buildGraph p goals
  let ret := graph.returnDistances
  let slices := prepare graph ret goals
  for arm in [0,1] do
    let witness := [.enter 0,.choose arm,.advance,.advance,.advance,.advance]
    let some target := replay p initial witness | throw (IO.userError "trusted search fixture is illegal")
    let accept := fun (path : Path) cut =>
      cut == 5 && path.state == target && expand path.moves == witness &&
      checkWitness p ⟨initial,expand path.moves,path.state⟩
    let .found path cut := findPrepared p graph ret goals slices #[start] 12 accept
      (({} : Std.HashSet Cursor).insert (pc 0)) | throw (IO.userError s!"lost accepted arm {arm}")
    require (accept path cut && path.state.regs.read mode == 2) "search lost promotion order or the witness cut"
  IO.println "Checked indexed registers, ordered states, title promotions, live keys and trusted acceptance of both arms."

end Checks
