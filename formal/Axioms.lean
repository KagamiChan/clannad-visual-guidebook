import Clannad
import Clannad.Report
import Clannad.Certificate
import Clannad.AfterStory
import Lean.Util.CollectAxioms
import Lean.Elab.Command

open Lean Elab Command in
run_cmd do
  let env ← getEnv
  let roots := [
    ``Clannad.checkWitness_sound,
    ``Clannad.replay_sound,
    ``Clannad.replayTrace_sound,
    ``Clannad.checkCertificate_sound,
    ``Clannad.checkMapped_sound,
    ``Clannad.checkFork_sound,
    ``Clannad.ArmExclusion.excludes_sound,
    ``Clannad.ReadFlow.check_sound,
    ``Clannad.checkDirect_sound,
    ``Clannad.Ending.checkEndingCard_sound,
    ``Clannad.Verify.checkRun_sound,
    ``Clannad.Verify.carryCheck_sound,
    ``Clannad.Verify.TrackedHistory.run_sound,
    ``Clannad.Verify.guardFrame_sound,
    ``Clannad.Verify.GuardHistory.run_sound,
    ``Clannad.Verify.checkChoiceGuardHistory_sound,
    ``Clannad.Verify.savedVisit_sound,
    ``Clannad.Verify.siblingChoiceCheck_sound,
    ``Clannad.Verify.siblingSkipCheck_sound,
    ``Clannad.Ending.all_presentations,
    ``Clannad.Ending.every_presentation_reachable,
    ``Clannad.Ending.afterStory_reached,
    ``Clannad.Mutation.blocked_afterStory]
  for root in roots do
    let some _ := env.find? root | throwError "missing audited root {root}"
    logInfo m!"{root}: axioms {← collectAxioms root}"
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
