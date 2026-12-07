// Explicit, structural witnesses for the Phase 1 verifier.
//
// These are deliberately tiny and text-free. A condition witness states that a
// specific guide node represents the branch decision at a specific script IF,
// including the literal scene each arm transfers to and the guide node that
// represents that transfer. No dialogue is involved.
//
// Build 6751983 P67 witness:
//   seen6801.ss:5055  IF(<orb> == 13) { JUMP(seen6803) }
//   false path continues and ends with JUMP(seen6802)
// The guide represents the two outcomes as p67_box_2_0 / p67_box_2_1.

export const CONDITION_WITNESSES = [
  {
    sectionId: 'after-story/62',
    nodeId: 'p67_box_1_0',
    scene: 'seen6801.ss',
    line: 5055,
    branches: [
      { arm: 'then', targetScene: 'seen6803.ss', guideTarget: 'p67_box_2_0' },
      { arm: 'else', targetScene: 'seen6802.ss', guideTarget: 'p67_box_2_1' },
    ],
  },
]

// No explicit terminal outcome witnesses exist in the canonical data for Build
// 6751983. Merged/split ending checks therefore report evidence gaps rather
// than asserting equivalence. Fixtures exercise the witness machinery.
export const OUTCOME_WITNESSES = {}

// One genuine Rule 3 pilot from Build 6751983, verified structurally:
// seen1503.ss writes three mutually exclusive teacher-role flags at lines
// 1094/1170/1371 and consumes them at 1475/1485/1503. Each entry below follows
// a live guide choice to the write and checks that the same variable is read.
export const OUTCOME_PILOT = {
  id: 'p47-teacher-roles',
  sectionId: 'events/47',
  scene: 'seen1503.ss',
  writeLines: [1094, 1170, 1371],
  branches: [
    {
      id: 'nagisa',
      menuId: '47:p47_box_0_1:1503:1063',
      choiceIndex: 0,
      writeLine: 1094,
      readLine: 1475,
      terminalNode: 'p47_box_12_0',
    },
    {
      id: 'tomoya',
      menuId: '47:p47_box_2_0:1503:1124',
      choiceIndex: 0,
      writeLine: 1170,
      readLine: 1485,
      terminalNode: 'p47_box_20_1',
    },
    {
      id: 'sunohara',
      menuId: '47:p47_box_12_2:1503:1315',
      choiceIndex: 0,
      writeLine: 1371,
      readLine: 1503,
      terminalNode: 'p47_box_20_0',
    },
  ],
}
