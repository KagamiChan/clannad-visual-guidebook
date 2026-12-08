import Clannad.Syntax

namespace Clannad

/-- A compact source map avoids elaborating a separate Lean term for every line of
dialogue. A bare line consumes the next typed operation. A line/serial pair is a
narration instruction. The source compiler emits both streams in lockstep. -/
def sceneData (id : Nat) (entries : Array SceneEntry) (sourceMap : String) (ops : Array Op) : Scene := Id.run do
  let mut code := #[]
  let mut i := 0
  for row in sourceMap.splitOn " " do
    match row.splitOn "/" with
    | [line, serial] => code := code.push ⟨line.toNat!, .nar (some serial.toNat!)⟩
    | [line] =>
      code := code.push ⟨line.toNat!, ops[i]!⟩
      i := i+1
    | _ => panic! "malformed source map"
  if i != ops.size then panic! "unused op"
  return ⟨id,entries,code⟩

end Clannad
