import Compiler.Program

namespace Compiler
open Clannad

private def require (b : Bool) (why : String) : Result Unit := unless b do throw why

private def checkIncludes (d : Defs) : Result Unit := do
  for (k,v) in [("＠等しい",1),("＠異なる",0),("＠あり",1),("＠なし",0),
      ("＠はい",1),("＠いいえ",0),("＠ＹＥＳ",1),("＠ＮＯ",0)] do
    require ((← expr d k) == .lit v) s!"finite result encoding changed: {k}"
  for (name,op) in [("@set_systemmenu_on","syscom.set_syscom_menu_enable"),
      ("@set_systemmenu_off","syscom.set_syscom_menu_disable"),
      ("@returnmenu_nofadeout","syscom.return_to_menu(0,0,0)")] do
    require ((d.macros[name]?.bind (·.body[0]?)).map compact == some op) s!"changed macro {name}"
  let some dialog := d.macros["@プレイデータ＿セーブ"]? | throw "missing dialog"
  require (dialog.body.map (compact ·.toLower) == #["if(@btn_yes==$disp_dialog(@type_gamedata)){",
    "@プレイデータ＿結果=＠はい","}","else{","@プレイデータ＿結果=＠いいえ","}","@result=@プレイデータ＿結果"])
    "changed playdata dialog"

private def usesScratch : Expr → Bool
  | .lit _ => false
  | .read s => s.bank == .a
  | .bin _ l r => usesScratch l || usesScratch r

/-- Source inventory independent of the statement/block lowering. In particular, every
message (also one following a presentation prefix) has its original line and serial,
and every explicit farcall/jump resolves to the first instruction at its actual #Z entry. -/
def audit (dir : System.FilePath) (p : Program) : IO Unit := do
  let inc ← source (dir / "_CL_forCLANNAD.inc")
  checked "include contracts" (checkIncludes (definitions inc))
  let mut keys := #[]
  let mut narrations := 0
  let mut menus := 0
  let mut centered := 0
  let mut skillCalls := 0
  let mut skillScenes : Std.HashSet Nat := {}
  for sc in p.scenes do
    let digits := toString sc.id
    let file := "seen" ++ String.mk (List.replicate (4-digits.length) '0') ++ digits ++ ".ss"
    let rows ← source (dir / file)
    let mut index : Std.HashMap Nat (List Op) := {}
    for ins in sc.code do
      index := index.insert ins.line (ins.op :: (index[ins.line]?).getD [])
      match ins.op with
      | .set _ e | .test e _ =>
        if usesScratch e then throw (IO.userError s!"{file}:{ins.line}: erased local reaches story")
      | _ => pure ()
    for line in rows do
      if nameMacro line.src then
        let k := nameKey line.src
        unless keys.contains k do keys := keys.push k
      let s := line.src.toLower
      let ops := (index[line.no]?).getD []
      let check := fun (ok : Bool) => unless ok do throw (IO.userError s!"{file}:{line.no}: source/IR mismatch")
      for marker in ["@mes(","@mes_par0(","@mes_par1(","@mes_par2(","@mes_par3("] do
        for part in (s.splitOn marker).drop 1 do
          let serial := (before part ",").toNat?
          check (serial.isSome && ops.contains (.nar serial))
          narrations := narrations+1
      if s.endsWith "=selmsg(" || s.endsWith "=selbtn(" then
        check (ops.any (· matches .menu ..))
        menus := menus+1
      if has s "$disp_centering_mojiobj(" then
        let some message := (arguments line.src).head? | throw (IO.userError s!"{file}:{line.no}: centered display")
        unless message.toLower.startsWith "@mes_str(" do
          throw (IO.userError s!"{file}:{line.no}: unsupported centered argument")
        let some serial := (before (after message "(") ",").trim.toNat?
          | throw (IO.userError s!"{file}:{line.no}: centered serial")
        check (ops.contains (.event (.centered serial)))
        centered := centered+1
      for key in ["farcall(seen","jump(seen"] do
        if has s key then
          let args := (before (after s key) ")").splitOn ","
          let some id := args.head!.toNat? | throw (IO.userError file)
          let tag := (args[1]?.bind (·.trim.toNat?)).getD 0
          let target := (p.scenes.find? (·.id == id)).bind (fun dest => dest.entries.find? (·.number == tag))
          let some entry := target | throw (IO.userError s!"{file}:{line.no}: missing #Z{tag}")
          check (ops.contains (if key == "farcall(seen" then .call id entry.pc
            else if id == sc.id then .go entry.pc else .jump id entry.pc))
      -- The macro's S[1015] message search only drives presentation. Keep the
      -- eight-scene call inventory visible without projecting a message value.
      if has line.src "@風子スキルマスター(" then
        let some routine := p.scenes.find? (·.id == 9070) | throw (IO.userError "missing seen9070")
        let some entry := routine.entries.find? (·.number == 1) | throw (IO.userError "missing seen9070 #Z01")
        check (ops.contains (.call 9070 entry.pc))
        skillCalls := skillCalls+1
        skillScenes := skillScenes.insert sc.id
    if sc.id == 9600 then
      for n in [84,85] do
        let t ← checked file (tree #[⟨n,← checked file (atLine rows n)⟩])
        let #[.block a #[.leaf x], .block b #[.leaf y]] := t | throw (IO.userError s!"{file}:{n}: inline arms")
        checkArms a x b y
  for (family,first,expected) in [
      ("コスモ海","朋也",[false,false,false,false,true,false,false]),
      ("銀河コスモ宇宙","宇宙",[false,false,true,true,true,true,false]),
      ("コスモ","斉藤",[true,true,false,false,true,false,false]),
      ("岡崎","朋也",[false,false,false,false,false,false,true])] do
    let mask := profileMask keys "コスモ斉藤大宇宙太郎" family first
    unless p.nameProfiles.contains mask do throw (IO.userError "missing custom name profile")
    let mut actual := []
    for n in [1724,1735,1767,1769,1771,1770,1717] do
      let some sc := p.scenes.find? (·.id == 6417) | throw (IO.userError "seen6417")
      let some ins := sc.code.find? (·.line == n) | throw (IO.userError s!"missing name site {n}")
      let .nameCheck _ id _ := ins.op | throw (IO.userError "name site opcode")
      actual := mask.testBit id :: actual
    unless actual.reverse == expected do throw (IO.userError "custom name evaluation")
  unless narrations == 101502 && menus == 309 && centered == 2 do
    throw (IO.userError s!"inventory {narrations}/{menus}/{centered}")
  unless skillCalls == 24 && skillScenes.size == 8 do
    throw (IO.userError s!"Fuko skill inventory {skillCalls}/{skillScenes.size}")
  IO.println s!"Source inventory checked {narrations} narration sites, {menus} menus, {centered} centered displays and {skillCalls} Fuko skill calls."
where
  checkArms (a x b y : Line) : IO Unit := do
    unless a.src.startsWith "if(" && b.src == "else" && (compact x.src).endsWith "=0" &&
        (compact y.src).endsWith "=-1" && before x.src "=" == before y.src "=" do
      throw (IO.userError "seen9600 inline assignment mismatch")

end Compiler
