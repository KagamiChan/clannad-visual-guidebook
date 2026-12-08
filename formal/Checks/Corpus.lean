import Clannad.Verify.Graph

namespace Clannad.Checks
open Verify Lean

def checkSavedSuccessor (p : Program) (book : Array Guide.Section) (pages : Array Guide.Page) : IO Unit :=
  IO.FS.withTempDir fun dir => do
    let file := dir / "corpus.json"
    let tape : Trace := ⟨.steamDefault, #[(.enter 0,1),(.advance,308),(.choose 0,1)]⟩
    IO.FS.writeFile file (toJson #[tape]).compress
    let c ← IO.ofExcept (catalog p book pages)
    let ch := c.chapters["public/1"]!
    let src := "p1_box_7_0"
    let dst := "p1_box_8_0"
    let db ← Corpus.read p (tags book c) file
    let cert ← IO.ofExcept (edgeFromTrace p c ch db src dst)
    unless cert.history.length + cert.actions.length == 310 do
      throw (IO.userError "wrong length for the saved prologue choice")
    let removed := {ch with edges := ch.edges.filter fun e => !(e.fromId == src && e.to == dst)}
    let isMissing := fun (f : Finding) =>
      f.kind == "missingSuccessor" && f.id == src ++ " → " ++ dst && f.status == "ERROR" && f.steps == some 310
    unless !(missingObserved p c #[ch] db).any isMissing && (missingObserved p c #[removed] db).any isMissing do
      throw (IO.userError "deleting the declared prologue choice did not expose the saved counterexample")

end Clannad.Checks
