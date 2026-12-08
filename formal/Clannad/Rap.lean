import Clannad.Certificate
import Clannad.Generated.Program

namespace Clannad.Rap
open Generated

def choices : List Observation :=
  [⟨⟨414,276⟩,some (.choose 0),none,none,0⟩,⟨⟨414,288⟩,some (.choose 1),none,none,0⟩]

def certificate : Certificate where
  history := [.enter 0] ++ List.replicate 308 .advance ++ [.choose 0] ++
    List.replicate 135 .advance ++ [.choose 0] ++ List.replicate 116 .advance ++
    [.interrupt,.enter 0] ++ List.replicate 306 .advance
  actions := [.choose 0] ++ List.replicate 11 .advance ++ [.choose 1]
  target := { cursor := some ⟨414,289⟩, regs := [
    (⟨.f,1089⟩,1),(⟨.f,1111⟩,1),(⟨.f,1110⟩,14),(⟨.f,1109⟩,4),
    (⟨.g,20⟩,1),(⟨.g,123⟩,1),(⟨.g,101⟩,1)] }

set_option maxRecDepth 200000 in
set_option maxHeartbeats 0 in
theorem checked : checkCertificate program choices certificate = true := by decide +kernel

end Clannad.Rap
