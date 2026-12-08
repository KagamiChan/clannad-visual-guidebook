import Compiler.Source

namespace Compiler

def predicateValue (letters surname given : String) (key : String) : Bool :=
  match key.splitOn "/" with
  | [kind] => has kind "一文字すら合っていない" &&
      !(surname++given).toList.any letters.contains
  | [kind,word] =>
    let name := if has kind "苗字" then surname else given
    if has kind "検索" then has name word else name == word
  | [_,family,first] => surname == family && given == first
  | _ => false

def profileMask (keys : Array String) (letters family given : String) : Nat := Id.run do
  let mut mask := 0
  for i in [:keys.size] do
    if predicateValue letters family given keys[i]! then mask := mask + 2^i
  return mask

/-- Representatives for the finite observational quotient. Exact words represent themselves.
For a nonexact name, copy each positive substring separated by a fresh character.
One further character witnesses the intersection test. No negative test becomes positive. -/
def nameProfiles (keys : Array String) (letters : String) : Array Nat := Id.run do
  let mut words := #[]
  let mut needles := #[]
  for key in keys do
    let args := (key.splitOn "/").drop 1
    words := words ++ args.toArray
    if has key "検索" then needles := needles ++ args.toArray
  let sep := String.singleton (Char.ofNat 1)
  let mut samples := #[sep]
  for word in needles.toList.eraseDups do
    samples := samples ++ samples.map (· ++ word ++ sep)
  let representatives := words.toList.eraseDups ++ (samples.toList.flatMap fun s =>
    s :: letters.toList.map (fun c => s.push c))
  let mut profiles : Std.HashSet Nat := {}
  for family in representatives do
    for first in representatives do
      profiles := profiles.insert (profileMask keys letters family first)
  return profiles.toArray.qsort (· < ·)

end Compiler
