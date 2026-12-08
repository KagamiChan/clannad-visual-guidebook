import Clannad
import Clannad.Report
import Clannad.Certificate
import Clannad.AfterStory
import Lean.Util.CollectAxioms
import Lean.Elab.Command

#print axioms Clannad.checkWitness_sound
#print axioms Clannad.replay_sound
#print axioms Clannad.replayTrace_sound
#print axioms Clannad.checkCertificate_sound
#print axioms Clannad.checkMapped_sound
#print axioms Clannad.checkFork_sound
#print axioms Clannad.ArmExclusion.excludes_sound
#print axioms Clannad.ReadFlow.check_sound
#print axioms Clannad.checkDirect_sound
#print axioms Clannad.checkPrior_sound
#print axioms Clannad.Ending.all_presentations
#print axioms Clannad.Ending.every_presentation_reachable
#print axioms Clannad.Ending.afterStory_reached
#print axioms Clannad.Mutation.blocked_afterStory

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
