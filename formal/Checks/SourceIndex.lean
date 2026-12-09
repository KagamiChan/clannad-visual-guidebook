import Clannad.GuideHistory

namespace Checks
open Clannad Clannad.Verify

private def require (value : Bool) (message : String) : IO Unit :=
  unless value do throw (IO.userError message)

/-- Source enumeration used by the writer check, including shadowed scene IDs.
A slot with no writer is not uniquely written. -/
private def scanUnique (p : Program) (slot : Slot) (site : Cursor) : Bool :=
  p.mode != slot &&
    p.sceneList.any (fun sc => (List.range (ReadFlow.limit sc.stream)).any fun pc =>
      (sc.stream.fetch pc).any fun i => i.op.destination == some slot) &&
    p.sceneList.all fun sc =>
      (List.range (ReadFlow.limit sc.stream)).all fun pc => (sc.stream.fetch pc).all fun i =>
        i.op.destination != some slot || (sc.id == site.scene && pc == site.pc && i.op == .set slot (.lit 1))

def sourceIndexTests : IO Unit := do
  let p := Generated.program
  for id in [1,415,6514,6800,9999] do
    let some scene := p.sceneList.find? (·.id == id) | throw (IO.userError s!"missing fixture scene {id}")
    let rows := scene.code
    let sample := [rows[0]!,rows[rows.size/2]!,rows[rows.size-1]!] ++
      (rows.find? (·.op matches .nar _)).toList ++ (rows.find? (·.op matches .menu ..)).toList
    for row in sample do
      let expected := (rows.findIdx? (·.line == row.line)).map (Cursor.mk id)
      require ((atLine p id row.line).toOption == expected) s!"wrong first PC in scene {id} at line {row.line}"
  for (id,slot) in [(415,Slot.mk .f 630),(6514,Slot.mk .g 103),(6800,Slot.mk .f 43)] do
    let rows := (p.findScene? id).get!.code
    let some pc := rows.findIdx? (·.op == .set slot (.lit 1)) | throw (IO.userError "missing real writer")
    let site := Cursor.mk id pc
    require (scanUnique p slot site && uniqueWrite p slot site) s!"real unique writer at {repr site}"
    for (k,pos) in [(slot,⟨id,pc+1⟩),(⟨.f,1089⟩,site),(p.mode,site),(⟨.g,1000000⟩,site)] do
      require (uniqueWrite p k pos == scanUnique p k pos) s!"writer mismatch for {repr k} at {repr pos}"
  let flag := Slot.mk .f 1
  let ignored := Slot.mk .f 2
  let first := Code.branch 1 (.flat #[⟨10,.set flag (.lit 1)⟩,⟨77,.set ignored (.lit 0)⟩]) (.branch 2
    (.narration 2 (10 + (20 <<< 32)) 0) (.flat #[⟨10,.ret⟩]))
  let other := fun value => Code.flat #[⟨99,.set flag (.lit value)⟩,⟨98,.dialog ⟨.f,3⟩⟩,
    ⟨97,.menu ⟨.f,4⟩ #[]⟩,⟨96,.nameCheck ⟨.f,5⟩ 0 true⟩,⟨95,.skillInput ⟨.f,6⟩⟩]
  let make := fun value => {p with sceneTable := [Scene.mk 7 #[] first,Scene.mk 7 #[] (other value)]}
  let repeated := make 1
  let site := Cursor.mk 7 0
  require ((atLine repeated 7 10).toOption == some site && (atLine repeated 7 20).toOption == some ⟨7,3⟩ &&
    (atLine repeated 7 77).toOption == some ⟨7,1⟩) "first source occurrence across flat and packed leaves"
  require ((atLine repeated 7 99 matches .error "no instruction at seen7:99") &&
    (atLine repeated 8 99 matches .error "unknown scene 8")) "missing lines and shadowed scenes"
  require (uniqueWrite repeated flag site && !uniqueWrite (make 0) flag site &&
    !uniqueWrite repeated ignored site) "duplicate writer or clipped leaf"
  let twice := {p with sceneTable := [Scene.mk 7 #[] (.flat #[⟨1,.set flag (.lit 1)⟩,⟨2,.set flag (.lit 1)⟩])]}
  require (repeated.sceneTable.sourceIndex.writers[flag]!.sites == #[site,site] &&
    twice.sceneTable.sourceIndex.writers[flag]!.sites == #[site,⟨7,1⟩] && !uniqueWrite twice flag site)
    "literal-one writes at repeated and distinct cursors"
  -- A title-mode slot must stay excluded even when it has exactly one literal-one writer.
  let modeProgram := {p with sceneTable := [Scene.mk 7 #[] (.flat #[⟨1,.set repeated.mode (.lit 1)⟩,⟨2,.returnmenu⟩])]}
  let modeSite := Cursor.mk 7 0
  require ((modeProgram.sceneTable.sourceIndex.writers[repeated.mode]?).any (·.sites == #[modeSite]) &&
    (modeProgram.fetch modeSite).any (·.op == .set repeated.mode (.lit 1)) &&
    !uniqueWrite modeProgram repeated.mode modeSite) "title promotion exception"
  for i in [1:5] do
    let slot := Slot.mk .f (i+2)
    require (!uniqueWrite repeated slot ⟨7,i⟩ && !scanUnique repeated slot ⟨7,i⟩)
      "input or name check misidentified as a literal assignment"
  IO.println "Checked source lines and writer indexes against the script and duplicate-scene fixtures."

end Checks
