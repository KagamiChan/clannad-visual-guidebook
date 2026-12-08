import Compiler.Emit
import Compiler.Audit

def main (args : List String) : IO Unit := do
  let dir :: rest := args | throw (IO.userError "compile-source DIR [--check]")
  unless rest == [] || rest == ["--check"] do throw (IO.userError "compile-source DIR [--check]")
  let p ← Compiler.compile dir
  Compiler.audit dir p
  let path := "Clannad/Generated/Program.lean"
  let output := Compiler.emitProgram p
  if rest.isEmpty then
    IO.FS.createDirAll "Clannad/Generated"
    IO.FS.writeFile path output
  else unless (← IO.FS.readFile path).crlfToLf == output do throw (IO.userError "stale Program.lean")
  IO.println s!"{p.scenes.size} scenes, {p.nameProfiles.size} realizable name profiles"
