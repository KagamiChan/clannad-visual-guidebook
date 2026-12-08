import Clannad
import Lean.Util.CollectAxioms
import Lean.Elab.Command

#print axioms Clannad.checkWitness_sound
#print axioms Clannad.replay_sound

open Lean Elab Command in
run_cmd do
  let env ← getEnv
  let allowed := #[``propext, ``Quot.sound, ``Classical.choice]
  let mut audited := 0
  for (name, info) in env.constants.toList do
    let some modIdx := env.getModuleIdxFor? name | continue
    unless `Clannad |>.isPrefixOf env.header.moduleNames[modIdx.toNat]! do continue
    if info.isTheorem then
      let deps ← collectAxioms name
      unless deps.all allowed.contains do throwError "{name}: forbidden axiom in {deps}"
      audited := audited + 1
  logInfo m!"Audited {audited} CLANNAD theorems."
