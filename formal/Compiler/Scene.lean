import Compiler.Names
import Compiler.Asset

namespace Compiler
open Clannad

inductive Node where
  | leaf (l : Line)
  | block (l : Line) (body : Array Node)
  | menu (l : Line) (options : Array Line)
  deriving Inhabited

/-- Split braces before decoding statements, including both arms on a single line. -/
def tree (rows : Array Line) : Result (Array Node) := do
  let mut parents : List (Line × Array Node) := []
  let mut nodes := #[]
  let mut menu : Option Line := none
  let mut opts := #[]
  for l in rows do
    if let some start := menu then
      if l.src == ")" then
        nodes := nodes.push (.menu start opts)
        menu := none
      else opts := opts.push l
      continue
    if ["=selmsg(","=selbtn("].any (compact l.src.toLower).endsWith then
      menu := some l
      opts := #[]
      continue
    if l.src.toUpper.startsWith "#DEFINE" then continue
    let parts := if has l.src "{" || has l.src "}" then
      ((l.src.replace "{" "{\n").replace "}" "\n}\n").splitOn "\n" else [l.src]
    for part in parts do
      let s := part.trim
      if s.isEmpty then continue
      if s == "}" then
        let (head,prev) :: tail := parents | throw s!"line {l.no}: stray close"
        nodes := prev.push (.block head nodes)
        parents := tail
      else if s.endsWith "{" then
        parents := (⟨l.no,(s.dropRight 1).trim⟩, nodes) :: parents
        nodes := #[]
      else nodes := nodes.push (.leaf ⟨l.no,s⟩)
  unless parents.isEmpty && menu.isNone do throw "unterminated block/menu"
  return nodes

inductive Asm where
  | ins (op : Op)
  | mark (label : String)
  | branch (cond : Expr) (label : String)
  | transfer (call : Bool) (scene : Nat) (label : String)
  deriving Inhabited
abbrev Chunk := Array (Nat × Asm)

structure Context where
  defs : Defs
  scene : Nat
  names : Array String
  nameLetters : String
  buttons : Std.HashMap String Nat

def nameMacro (s : String) := s.startsWith "@名前検索" || s.startsWith "@名前比較"

def nameKey (s : String) : String :=
  let words := (arguments s).dropLast.map (fun a => (arguments a).getLast!)
  String.intercalate "/" ((before s "(") :: words)

def serial? (s : String) := (before (after s "(") ",").trim.toNat?

def assign (d : Defs) (s : String) : Result (Option Op) := do
  let parts := s.splitOn "="
  unless parts.length == 2 do return none
  let lhs := parts.head!.trim
  let rhs := parts[1]!.trim
  let modifier := lhs.toList.getLast?
  let dest := if [some '+',some '-',some '*'].contains modifier then (lhs.dropRight 1).trim else lhs
  let raw := resolved d dest
  let some r := reg? raw | do
    if dest.startsWith "＠" && !(["s[","z["].any raw.toLower.startsWith) then throw s!"unknown assignment {s}"
    if dest.toLower.startsWith "f[" || dest.toLower.startsWith "g[" then throw s!"dynamic register {s}"
    return none
  -- Animation scratch is consumed only by the projected drawing/wait code.
  if r.bank == .a then return none
  let e ← expr d rhs
  let value := match modifier with
    | some '+' => Expr.bin .add (.read r) e
    | some '-' => .bin .sub (.read r) e
    | some '*' => .bin .mul (.read r) e
    | _ => e
  return some (.set r value)

def labelZ (n : Nat) := "#z" ++ toString n

def label (s : String) :=
  if s.toLower.startsWith "#z" then
    ((s.drop 2).toNat?.map labelZ).getD s.toLower
  else s.toLower

def xfer (s : String) : Result Asm := do
  let args := arguments s.toLower
  let some id := (args.head!.drop 4).toNat? | throw s!"bad scene {s}"
  let tag ← match args[1]? with
    | none => pure 0 | some n => n.toNat?.elim (.error s!"bad entry {s}") pure
  return .transfer (s.toLower.startsWith "farcall") id (labelZ tag)

def scanCall (s : String) : String × String := Id.run do
  let mut depth := 0
  let mut seen := false
  let mut head := ""
  for c in s.toList do
    head := head.push c
    if c == '(' then depth := depth+1; seen := true
    if c == ')' then depth := depth-1
    if seen && depth == 0 then break
  return (head,(s.drop head.length).trim)

def addressed (s : String) := if has s "早苗" then 1 else 0

private def wipeMenu (s : String) : Option Bool :=
  match s.trim.toLower with
  | "@set_systemmenu_off" => some false
  | "@set_systemmenu_on" => some true
  | _ => none

private def wipeRead (s : String) : Bool :=
  compact (s.trim.toLower) == "a[1000]=syscom.get_no_wipe_anime_onoff"

/-- The only control flow in the audited wipe wrappers branches on the
animation setting. `F[1017]` saves that visual setting, not a story branch. -/
private def wipeHead (s : String) : Bool :=
  match compact (s.trim.toLower) with
  | "if(a[1000]==0)" | "elseif(a[1000]==1)"
  | "if(@waip_anm_save==@on)" | "elseif(@waip_anm_save==@off)"
  | "if(@sw==@on)" | "elseif(@sw==@off)" => true
  | _ => false

private def wipeBodyLeaf (s : String) : Bool :=
  match compact (s.trim.toLower) with
  | "@waip_anm_save=@on" | "@waip_anm_save=@off"
  | "syscom.set_no_wipe_anime_onoff(0)"
  | "syscom.set_no_wipe_anime_onoff(1)" => true
  | _ => false

private partial def wipeBlockBody : List Node → Bool
  | [] => true
  | .leaf l :: rest => wipeBodyLeaf l.src && wipeBlockBody rest
  | _ => false

/-- Project only the two audited wipe wrappers. Any other effect, including a
transfer attached to a conditional body line, rejects the projection so the
generic (fail-closed) macro path runs instead. The saved setting must still be
the documented visual `F[1017]`; a changed alias falls back to fail-closed. -/
private def projectWipe (d : Defs) (name : String) (nodes : List Node) : Option Chunk := Id.run do
  unless ["@waip_anm_so_set","@waip_anm_so_reset"].contains name do return none
  unless (slot d "@WAIP_ANM_SAVE").toOption == some ⟨.f,1017⟩ do return none
  let mut out := #[]
  for node in nodes do
    match node with
    | .leaf l =>
      if let some on := wipeMenu l.src then
        out := out.push (l.no, Asm.ins (.syscom on))
      else unless wipeRead l.src do return none
    | .block head body =>
      unless wipeHead head.src && wipeBlockBody body.toList do return none
    | (.menu ..) => return none
  return some out

partial def statement (c : Context) (l : Line) : Result Chunk := do
  let s := l.src
  let low := s.toLower
  let one := fun (op : Op) => #[(l.no,Asm.ins op)]
  let again := fun text => statement c { l with src := text.trim }
  if s.isEmpty then return #[]
  if s.startsWith "#" then
    if ["#inc_start","#inc_end"].contains low then return #[]
    let mut out := #[(l.no,Asm.mark (label s))]
    if c.scene == 9999 && low.startsWith "#z" then out := out ++ one (.event .credits)
    return out
  if low.startsWith "case(" then
    let (_,tail) := scanCall s
    return ← again tail
  if low.startsWith "farcall(" || low.startsWith "jump(" then
    let (call,tail) := scanCall s
    return #[(l.no,← xfer call)] ++ (← again tail)
  if low.startsWith "goto " || low.startsWith "gosub " || (c.scene == 9600 && has low "= gosub(") then
    -- These transfers skip or repeat only credit/movie animation before its common exit.
    if c.scene == 9999 && ["goto #end_nuke","goto #sr_end","goto #y_end_nuke",
        "goto #nukenuke","goto #bust_start","gosub #cg_house","gosub #main_staff","gosub #peka"].contains
        (" ".intercalate (pieces low)) then return #[]
    if c.scene == 9081 && low == "goto #end" then return #[]
    return #[(l.no,.transfer (!(low.startsWith "goto")) c.scene (label ("#" ++ after low "#")))]
  if s == "@カレンダー" then return one (.syscom false) ++ one (.syscom true)
  if (c.scene == 9074 && (s.startsWith "『" || (s.startsWith "\"" && s != "\"\"") ||
      low.startsWith "nl\"")) || (c.scene == 9071 && s == "………") then return one (.nar none)
  if low == "return" || low.startsWith "return(" then return one .ret
  if ["returnmenu","@returnmenu_nofadeout"].contains low then return one .returnmenu
  if low == "@set_systemmenu_on" || low == "@set_systemmenu_off" then
    return one (.syscom (low.endsWith "_on"))
  if s.startsWith "@プレイデータ＿セーブ(" then
    let r ← slot c.defs "@プレイデータ＿結果"
    return one (.dialog r) ++ one (.set (← slot c.defs (inside s)) (.read r))
  if nameMacro s then
    let key := nameKey s
    let some id := c.names.findIdx? (· == key) | throw s!"unindexed {key}"
    let defaultValue := predicateValue c.nameLetters "岡崎" "朋也" key
    return one (.nameCheck (← slot c.defs (arguments s).getLast!) id defaultValue)
  if s.startsWith "@呼称＿" && has s "→朋也" then
    return one (.set ⟨.address,addressed s⟩ (.lit (if s.endsWith "岡崎さん" then 1 else 0)))
  if low.startsWith "@mes(" || low.startsWith "@mes_par" then
    let (msg,tail) := scanCall s
    let some n := serial? msg | throw s!"bad narration {msg}"
    return one (.nar (some n)) ++ (← again tail)
  if low.startsWith "$disp_centering_mojiobj(" then
    -- The first argument must be the supported message form. Keep the display
    -- as one advance-only presentation observation and lower any trailing
    -- statement instead of silently dropping it.
    let (call,tail) := scanCall s
    let some message := (arguments call).head? | throw s!"bad centered display {call}"
    unless message.toLower.startsWith "@mes_str(" do
      throw s!"unsupported centered display argument {message}"
    let some n := (before (after message "(") ",").trim.toNat? | throw s!"bad centered serial {message}"
    return one (.event (.centered n)) ++ (← again tail)
  if c.scene == 9999 && has low ".create(" then
    let arg := before (after low ".create(") ","
    let asset := if arg.startsWith "$filename_translate(" then inside arg else arg
    if ["bg043b","fgms15","sr_name1","sr_name2","sr_name3"].contains asset then
      return one (.event (.creditArt (assetId asset)))
  if low.startsWith "@haikei=(" then
    let asset := assetId (inside low)
    return one (.event (.background asset))
  if low.startsWith "@set_title(" && has s "エピローグ" || low == "@kotomi_epilogue" then return one (.event .epilogue)
  if low.startsWith "mov.play" || has low ".resume_movie" then return one (.event .movie)
  if low.startsWith "@psc_start" then return one (.event .credits)
  if low.startsWith "@アチーブメント(" then
    let some n := (inside s).toNat? | throw s!"bad achievement {s}"
    let .lit base ← expr c.defs "＠アチーブメントベース" | throw "nonconstant achievement base"
    let dest := Slot.mk .g (base.toNat+n-1)
    let count ← slot c.defs "＠アチーブカウント"
    let doneLabel := s!"ach{l.no}"
    return #[(l.no,.branch (.bin .eq (.read dest) (.lit 0)) doneLabel)] ++
      one (.set dest (.lit 1)) ++ one (.set count (.bin .add (.read count) (.lit 1))) ++
      #[(l.no,.mark doneLabel),(l.no,.branch (.bin .eq (.read count) (.lit 21)) (doneLabel++"all"))] ++
      one (.set (← slot c.defs "＠アチーブメント００２") (.lit 1)) ++ #[(l.no,.mark (doneLabel++"all"))]
  if let some op ← assign c.defs s then return one op
  let lhs := ((before s "=").trim.dropRightWhile (fun ch => ch == '+')).trim
  if s.contains '=' && (resolved c.defs lhs).toLower.startsWith "s[" then return #[]
  -- Source macros may contain an assignment and a farcall on the same physical line.
  if let some m := c.defs.macros[(before low "(").trim]? then
    if let [b] := m.body.toList then
      if has b "=" && !b.startsWith "if" then
        if let some (.set r (.lit n)) := (assign c.defs b).toOption.join then return one (.set r (.lit n))
    if m.body.any (fun b =>
        let lb := b.toLower
        has lb "farcall(" || lb.startsWith "@set_systemmenu_" || b.startsWith "G[" ||
          b.startsWith "＠小物" || b.startsWith "@幻想世界ＥＣ番号=") then
      let args := arguments s
      let sourceNodes ← tree (m.body.map fun b => ⟨l.no,b⟩)
      if let some projected := projectWipe c.defs m.name sourceNodes.toList then return projected
      let rows := m.body.map fun b => ⟨l.no, substitute m.params args b⟩
      let nodes ← tree rows
      let mut result := #[]
      -- Nested expansion drops this macro from the environment, so a cycle
      -- through another macro cannot recurse back into it.
      let bodyCtx := { c with defs := { c.defs with macros := c.defs.macros.erase m.name } }
      let supported := fun (text : String) => statement bodyCtx { l with src := text.trim }
      for node in nodes do
        match node with
        | .leaf b =>
          let text := b.src
          let lb := text.toLower
          if has lb "farcall(" then
            let preLen := (before lb "farcall(").length
            let pre := (text.take preLen).trim
            unless pre.isEmpty do result := result ++ (← supported pre)
            let (call, tail) := scanCall ((text.drop preLen).trim)
            result := result.push (l.no, ← xfer call)
            let tail := tail.trim
            unless tail.isEmpty do result := result ++ (← supported tail)
          else if ["$fantasy_world_ec","$fantasy_world_ec_white"].contains lb then
            result := result.push (l.no,.transfer true 9054 lb)
          else result := result ++ (← supported text)
        | .block head _ =>
          throw s!"{head.no}: unsupported control in macro {m.name}: {head.src}"
        | .menu head _ => throw s!"{head.no}: unsupported menu in macro {m.name}"
      return result
  -- A presentation command may prefix a message or a second control macro.
  if has low "@mes(" then
    let preLen := (before low "@mes(").length
    return (← again (s.take preLen)) ++ (← again (s.drop preLen))
  if s.startsWith "@" then
    let mut depth := 0
    for (i,ch) in s.toList.enum do
      if ch == '@' && i > 0 && depth == 0 && !(i == 1 && s.startsWith "@@") then
        return (← again (s.take i)) ++ (← again (s.drop i))
      if ch == '(' then depth := depth+1
      if ch == ')' then depth := depth-1
    let (head,tail) := if s.contains '(' then scanCall s else ("","")
    if !tail.isEmpty then return (← again head) ++ (← again tail)
    if !s.contains '(' && !s.contains '=' then if let first :: second :: rest := (pieces s) then
      return (← again first) ++ (← again (" ".intercalate (second::rest)))
  let head := commandName s
  let engine := ["a","l","k","s","c","front","back","counter","disp","clear","close","case",
    "input","script","size","print","syscom","pcmevent","steam","mov","timewait","timewait_key",
    "break","savepoint","r","pp","nl","koe","property","$obj_no","$obj_no1","$obj_no2"]
  if c.defs.vocabulary.contains head || engine.contains head ||
      (resolved c.defs head).toLower.startsWith "z[" || low.startsWith "\"" ||
      -- This one literal line is an engine-side no-op in the shared Takafumi scene.
      (c.scene == 9054 && l.no == 20) then return #[]
  if c.scene == 9035 && ["$disp_dialog(@type_saveresult)","$disp_dialog(@type_afterload)"].contains low then
    return #[]
  throw s!"unclassified statement {head}"

def predicate (c : Context) (s : String) : Result Expr :=
  if s.startsWith "@@IF" then pure (.read ⟨.address,addressed s⟩)
  else expr c.defs (inside s)

partial def lowerFrom (c : Context) (nextBlock : Nat) (nodes : List Node) : Result (Chunk × Nat) := do
  let mut rest := nodes
  let mut out := #[]
  let mut nextBlock := nextBlock
  while !rest.isEmpty do
    let node := rest.head!
    rest := rest.tail!
    match node with
    | .leaf l =>
      try out := out ++ (← statement c l)
      catch e => throw s!"{l.no}: {e}"
    | .menu l choices =>
      let opts ← choices.mapM fun opt => do
        let s := (if opt.src.endsWith "," then opt.src.dropRight 1 else opt.src).trim
        let some n := (serial? s).orElse (fun _ => c.buttons[s]?) | throw s!"{opt.no}: unknown menu option"
        pure (Choice.mk opt.no (some n))
      if opts.isEmpty then throw s!"{l.no}: empty menu"
      out := out.push (l.no,.ins (.menu (← slot c.defs (before l.src "=").trim) opts))
    | .block l body =>
      let low := l.src.toLower
      if low.startsWith "if(" || low.startsWith "@@if(" || low.startsWith "if " then
        -- Every if chain owns a globally fresh id. Line numbers collide when
        -- several arms share a physical line or when an if is nested in one.
        let blockId := nextBlock
        nextBlock := nextBlock + 1
        let (first, afterFirst) ← lowerFrom c nextBlock body.toList
        nextBlock := afterFirst
        let mut arms := #[(l, first)]
        while true do
          let .block e b :: tail := rest | break
          unless e.src.toLower.startsWith "else" do break
          let (code, afterArm) ← lowerFrom c nextBlock b.toList
          nextBlock := afterArm
          arms := arms.push (e, code)
          rest := tail
        if arms.all (·.2.isEmpty) then continue
        let endLabel := s!"end{blockId}"
        for (idx,(head,code)) in arms.toList.enum do
          let nextLabel := s!"next{blockId}_{idx}"
          if head.src.toLower != "else" then
            let cond ← (predicate c head.src).mapError (fun e => s!"{head.no}: {e}")
            out := out.push (head.no,.branch cond nextLabel)
          out := out ++ code
          let stops := match code.back? with
            | some (_, .ins .ret) | some (_, .ins .returnmenu) | some (_, .transfer false ..) => true
            | _ => false
          if idx + 1 < arms.size && !stops then
            out := out.push (head.no,.transfer false c.scene endLabel)
          out := out.push (head.no,.mark nextLabel)
        out := out.push (l.no,.mark endLabel)
      else
        let (code, afterBlock) ← lowerFrom c nextBlock body.toList
        nextBlock := afterBlock
        if low.startsWith "command" then
          let sym := (before (pieces low)[1]! "(")
          out := out.push (l.no,.mark sym) ++ code
        else
          unless ["while","switch","for"].contains (commandName low) do
            throw s!"{l.no}: unsupported block {l.src}"
          unless code.isEmpty do throw s!"{l.no}: live control in {l.src}"
  return (out,nextBlock)

def lower (c : Context) (nodes : List Node) : Result Chunk := do
  return (← lowerFrom c 0 nodes).1

end Compiler
