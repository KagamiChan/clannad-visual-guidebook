import Clannad
import Clannad.Report
import Clannad.Certificate
import Clannad.AfterStory
import Lean.Util.FoldConsts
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
    ``Clannad.Verify.TrackedHistory.observe_sound,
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
  let mut seen : NameSet := {}
  for root in roots do
    let mut todo := [root]
    while !todo.isEmpty do
      let name :: rest := todo | break
      todo := rest
      if seen.contains name then continue
      seen := seen.insert name
      let some info := env.find? name | continue
      if let some idx := env.getModuleIdxFor? name then
        if `Clannad.Generated.Reachability |>.isPrefixOf env.header.moduleNames[idx.toNat]! then
          throwError "{root} transitively depends on legacy constant {name}"
      todo := info.getUsedConstantsAsSet.toList ++ todo
    logInfo m!"{root}: 0 legacy reachability constants; axioms {← collectAxioms root}"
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
