import assert from 'node:assert/strict'

// Script-audit corrections (Steam build 6751983). These are not 2008
// proofreading errata: they are modern-layer corrections established by the
// independent script audit. The original manuscript is untouched and every
// change is recorded under page.scriptCorrections with its script anchor.

const rules = [
  {
    id: 'S01',
    page: 11,
    node: 'p11_box_11_2',
    expect: '去资料室',
    setText: '回家',
    evidence: 'seen0419.ss:399–407,498–516; page11.js:37,90',
    reason:
      'On the branch that met Yukine but did not speak with her, the third script option is 00034120 帰る. The manuscript repeats “去资料室”; its own prose already says 回家.',
  },
  {
    id: 'S02',
    page: 49,
    node: 'p49_box_21_1',
    expect: '“找人来装扮自己”升级/达成',
    setText: '“替换聊天对象”返回本菜单（未完成）',
    evidence: 'seen1006.ss:52–57,549–565; seen1426.ss:1942; page49.js:150–165',
    reason:
      'The visible outcome says upgrade/complete, but this prank returns to the 4/26 menu; it cannot complete there. Use the official option wording 17001040 “替换聊天对象”.',
  },
  {
    id: 'S04',
    page: 49,
    node: 'p49_box_22_1',
    expect: '“偷换掉风子怀里的雕刻”升级/达成',
    setText: '“替换怀中雕刻”返回本菜单（未完成）',
    evidence: 'seen1006.ss:52–57,568–583; seen1426.ss:1942; page49.js:150–165',
    reason:
      'The visible outcome says upgrade/complete, but this prank returns to the 4/26 menu; it cannot complete there. Use the official option wording 17001050 “替换怀中雕刻”.',
  },
  {
    id: 'S05',
    page: 50,
    node: 'p50_box_12_0',
    expect: '24日，风子陷入幻想（四）',
    setText: '4月28日是否进入恶作剧选项菜单',
    evidence: 'seen1428.ss:3217–3241; seen1008.ss:17; seen1009.ss:15–19; page50.js:110',
    reason:
      'The April 29 bread shortcut tests entry into the April 28 prank menu; the April 24 Daydream choice cannot distinguish players who declined on April 28.',
  },
  {
    id: 'S06',
    page: 50,
    node: 'p50_box_14_0',
    edits: [
      { path: 'comment.selectTokens[4].text', from: '，完成一次即可达到“登峰造极”。若24日在分支', to: '，完成一次即可达到“登峰造极”。若4月28日未进入' },
      { path: 'comment.selectTokens[5].text', from: '风子陷入幻想（四）', to: '恶作剧选项菜单' },
      { path: 'comment.selectTokens[6].text', from: '选择', to: '' },
      { path: 'comment.selectTokens[7].text', from: '不去管她', to: '' },
      { path: 'comment.selectTokens[8].text', from: '或者未触发这个分支，直接进入', to: '，则直接进入' },
    ],
    evidence: 'seen1428.ss:3217–3241; seen1008.ss:17; seen1009.ss:15–19; page50.js:124',
    reason:
      'The bread shortcut depends on entering the April 28 prank menu, not on the April 24 Daydream choice.',
  },
  {
    id: 'S07',
    page: 50,
    node: 'p50_box_20_1',
    replace: [
      { find: '4项常规恶作剧全部达成', replace: '已获得“风子使”且4月27日捏过鼻子', count: 2 },
      {
        find: '，全部达到“登峰造极”（MAX等级）后（即成为“风子大师”），30日在分支',
        replace: '，全部达到“登峰造极”（MAX等级）后获得称号“风子使”；再满足4月27日鼻子恶作剧、4月30日实际选择“揉鼻子”并持有“风子使”称号，才会升格为“风子大师”。30日在分支',
        count: 1,
      },
    ],
    evidence:
      'seen1009.ss:570–579 (04018190); seen1427.ss:484–486,515; seen1430.ss:1722–1725,1802–1819 (04061820); page50.js:179,184',
    reason:
      'The four-prank title is 风子使, not 风子大师; the hidden promotion also requires the April 27 nose prank and the April 30 nose choice.',
  },
  {
    id: 'S20',
    page: 50,
    node: 'p50_box_14_0',
    replace: [
      {
        find: '如果4项常规恶作剧全部达成，则成为“风子大师”。',
        replace: '如果4项常规恶作剧全部达成，则获得称号“风子使”。',
        count: 1,
      },
    ],
    evidence: 'seen1009.ss:570–579; seen1427.ss:484–486,515; page50.js:124',
    reason: 'Four regular pranks yield 风子使; 风子大师 requires the later nose-prank promotion.',
  },
  {
    id: 'S21',
    page: 50,
    node: 'p50_box_20_1',
    replace: [
      {
        find: '，触发最后的隐藏恶作剧剧情，成为“风子召唤使”。',
        replace: '，触发最后的隐藏恶作剧剧情，成为“风子大师”。',
        count: 1,
      },
    ],
    evidence: 'seen1430.ss:1722–1725,1802–1819 (04061820); page50.js:179',
    reason: 'The final title is 风子大师, not 风子召唤使.',
  },
  {
    id: 'S22',
    page: 50,
    node: 'p50_box_22_0',
    expect: '“风子召唤使”达成',
    setText: '“风子大师”达成',
    evidence: 'seen1430.ss:1722–1725,1802–1819; page50.js:196',
    reason: 'The final terminal label must use the verified title 风子大师.',
  },
  {
    id: 'S08',
    page: 61,
    node: 'p61_box_17_1',
    expect: '2分败北（业余棒球 BAD ENDING）',
    setText: '1分败北（业余棒球 BAD ENDING）',
    evidence: 'seen0428.ss:918,1362,1601–1639; seen0429.ss:924–1073,4257–4436,4495–4510,4780–4835',
    reason: 'The manuscript reverses the two defeat margins; this branch loses by one run.',
  },
  {
    id: 'S09',
    page: 61,
    node: 'p61_box_17_2',
    expect: '1分败北（业余棒球 BAD ENDING）',
    setText: '2分败北（业余棒球 BAD ENDING）',
    evidence: 'seen0428.ss:918,1362,1601–1639; seen0429.ss:924–1073,4257–4436,4495–4510,4780–4835',
    reason: 'The manuscript reverses the two defeat margins; this branch loses by two runs.',
  },
  {
    id: 'S10',
    page: 58,
    node: 'p58_box_3_0',
    expect: '说明',
    setText: '拜托她',
    evidence: 'seen6428.ss:3670–3673; page58.js',
    reason: 'The actual option asks Yukine for help (18079750 頼む), not “explain”.',
  },
  {
    id: 'S11',
    page: 64,
    node: 'p64_box_3_0',
    expect: '“光”获得数大于11',
    setText: '“光”获得数大于等于11',
    evidence: 'seen6800.ss:10667,10724–10728; page64.js:24',
    reason: 'The script uses ＠光>10, i.e. at least 11; the manuscript’s “greater than 11” excludes exactly 11.',
  },
  {
    id: 'S12',
    page: 65,
    node: 'p65_box_1_1',
    expect: '不去管她',
    setText: '不对',
    evidence: 'seen6800.ss:11028–11031; page65.js:17',
    reason: 'The option verbally disagrees with Nagisa (19040840 違う); it does not mean ignoring her.',
  },
  {
    id: 'S13',
    page: 65,
    node: 'p65_box_19_0',
    expect: '6月5日,独自打发闲暇时间',
    setText: '5月12日,独自打发闲暇时间',
    evidence: 'seen6800.ss:6470–6476,6560–6564; page65.js:132',
    reason: 'The television/cupboard choice is on May 12, not June 5.',
  },
  {
    id: 'S14',
    page: 68,
    node: 'p68_box_19_1',
    expect: '让渚一起去',
    setText: '让渚一个人去',
    evidence: 'seen7100.ss:2729–2732; page68.js:126; page64.js:168',
    reason: 'The option sends Nagisa alone (14010590 渚ひとりに行かせる); the manuscript reverses the meaning.',
  },
  {
    id: 'S15',
    page: 25,
    node: 'p25_box_9_1',
    expect: '24日，有智代的陪同',
    setText: '21日与智代共进午餐（24日判定）',
    evidence: 'seen0424.ss:205; page25.js:99',
    reason: 'The April 24 predicate reads the April 21 lunch flag; the guide dates the lunch itself to April 24.',
  },
  {
    id: 'S16',
    page: 25,
    nodes: ['p25_box_10_0', 'p25_box_10_1'],
    note: {
      zh: '这是4月21日午餐菜单的历史回顾：场景 seen2421.ss:346，选项 05015470「确实是」/05015480「是吗？」。4月24日只读取4月21日的午餐标记（seen0424.ss:205），不是新的实时菜单。',
      en: 'This is a historical reference to the April 21 lunch menu: seen2421.ss:346, serials 05015470 “I guess so” / 05015480 “Is that so”. April 24 only reads the April 21 lunch flag (seen0424.ss:205); it is not a new live menu.',
      ja: '4月21日の昼食メニューの歴史的参照です。scene は seen2421.ss:346、serial は 05015470「そうだな」／05015480「そうか？」。4月24日は4月21日の昼食フラグを読むだけで（seen0424.ss:205）、新しい実行メニューではありません。',
    },
    evidence: 'seen2421.ss:346; seen0424.ss:205; page25.js:104,106',
    reason:
      'Confirmed historical-reference binding: the two options are 05015470/05015480 at seen2421.ss:346. Only the April 24 predicate date is corrected; no ambiguity is retained.',
  },
  {
    id: 'S17',
    page: 29,
    node: 'p29_box_13_0',
    expect: '16日，宿舍走廊遇见美佐枝',
    setText: '18日，美佐枝的猫事件入口',
    evidence: 'seen0420.ss:142–145; seen0418.ss:636; seen2511.ss:1445; page29.js:100',
    reason: 'The April 16 hallway date is a compressed reference; the cat event is gated by April 18 advice.',
  },
  {
    id: 'S18',
    page: 29,
    nodes: ['p29_box_14_0', 'p29_box_14_1'],
    note: {
      zh: '这是4月18日宿舍走廊菜单的历史回顾：场景 seen0418.ss:636，选项 00031770「上前搭话」/00031780「目送离开」。与美佐枝搭话会设置4月18日的建议标记；猫事件还需要4月20日的宿舍访问（seen0420.ss:142–145）。攻略的4月16日是压缩日期。',
      en: 'This is a historical reference to the April 18 dormitory-hallway menu: seen0418.ss:636, serials 00031770 “Talk to her” / 00031780 “Watch as she leaves”. Talking to Misae sets the April 18 advice flag; the cat event also needs the April 20 dorm visit (seen0420.ss:142–145). The guide’s April 16 is a compressed date.',
      ja: '4月18日の寮の廊下メニューの歴史的参照です。scene は seen0418.ss:636、serial は 00031770「話しかける」／00031780「見送る」。美佐枝に話しかけると4月18日の助言フラグが立ち、猫の事件にはさらに4月20日の寮訪問が必要です（seen0420.ss:142–145）。攻略の4月16日は圧縮された日付です。',
    },
    evidence: 'seen0418.ss:604,636; seen0420.ss:142–145; seen0417.ss:1996; page29.js:106,108',
    reason:
      'Confirmed historical-reference binding: the two options are 00031770/00031780 at seen0418.ss:636. The date correction remains; no ambiguity or withheld serial remains.',
  },
  {
    id: 'S26',
    page: 12,
    node: 'p12_box_7_0',
    tokens: [
      { text: '4月20日选择' },
      { text: '跟他过去', color: 'red' },
      { text: '，会去见' },
      { text: '芳野', color: 'blue' },
      { text: '；4月21日发生车祸，只有' },
      { text: '归还简历', color: 'red' },
      { text: '才能继续柊胜平支线。' },
      { text: '帮助芳野', color: 'red' },
      { text: '是柊胜平 GOOD ENDING 的前提，不是进入支线的条件。\n攻略渚线时，在第三个分支' },
      { text: '芳野寻求帮手', color: 'blue' },
      { text: '中选择' },
      { text: '帮忙', color: 'red' },
      { text: '，则进入 AFTER STORY 后，才有可能得到芳野的“光”。' },
    ],
    note: {
      zh: '4月20日“跟他过去”是去见芳野；4月21日车祸后归还简历才可继续胜平支线；4月20日帮助芳野是胜平 GOOD ENDING 的前提。',
      en: 'On April 20, “Follow him” goes to meet Yoshino. After the April 21 accident, returning the resume is what allows the Kappei branch to continue. Helping Yoshino on April 20 is a prerequisite for Kappei’s GOOD ENDING.',
      ja: '4月20日の「ついていく」は芳野に会いに行く選択です。4月21日の事故後に履歴書を返すことで勝平の支線を続けられます。4月20日に芳野を助けることは、勝平のGOOD ENDINGの前提です。',
    },
    evidence: 'seen7600.ss:235–272,7563,7855–7857; seen2421.ss; page12.js:70',
    reason:
      'The manuscript chains “Follow him / Watch a little longer” into Kappei route entry and misstates the Yoshino help. The script makes the resume choice the continuation gate and the Yoshino help a good-ending prerequisite.',
  },
  {
    id: 'S27',
    page: 19,
    nodes: ['p19_box_7_0', 'p19_box_13_0'],
    note: {
      zh: '咒语本身不保证恢复渚的伪女友候选：必须在咒语中实际遇见渚。若智代抢先出现，渚的候选不会恢复。',
      en: 'The spell does not by itself restore Nagisa’s fake-girlfriend candidacy: you must actually meet Nagisa during the spell. If Tomoyo appears first, Nagisa’s candidacy is not restored.',
      ja: 'おまじないを試しただけでは渚の偽彼女候補は回復しません。おまじないの中で実際に渚と出会う必要があります。智代が先に現れた場合、渚の候補は回復しません。',
    },
    evidence: 'seen5423.ss:596–652,752; seen7400.ss:670–682; page19.js',
    reason:
      'Merely attempting the spell is not enough; the script requires actually meeting Nagisa, and Tomoyo can take the encounter first.',
  },
  {
    id: 'S31',
    page: 19,
    nodes: ['p19_box_2_0'],
    note: {
      zh: '4月17日“空教室休息”替代路线与4月16日答应戏剧部的条件不能同时成立；这条禁断关系线的条件要求已经答应帮助戏剧部，因此不能再走空教室替代线。',
      en: 'The April 17 “rest in the empty classroom” alternative cannot coexist with the April 16 promise to the drama club. This forbidden-route condition requires that you agreed to help the drama club, so the empty-classroom alternative is unavailable.',
      ja: '4月17日の「空き教室で休む」代替ルートと、4月16日に演劇部を手伝う約束は同時に成立しません。この禁断関係ルートの条件は演劇部を手伝うことを前提とするため、空き教室の代替ルートは選べません。',
    },
    evidence: 'seen0417.ss:1793–1885,1899–1932; seen0421.ss:405–407,469–484; page19.js',
    reason:
      'The manuscript lists both the empty-classroom path and the drama-club promise as compatible prerequisites; the script predicates cannot both hold.',
  },
  {
    id: 'S32',
    page: 19,
    node: 'p19_box_7_0',
    edits: [
      {
        path: 'comment.selectTokens[9].text',
        from: '或者未触发这个分支，则21日午后会触发另一端有分支的有纪宁剧情。如果20日的分支中选择了',
        to: '或者未触发这个分支，则21日午后会触发春原认识有纪宁的剧情；该次相遇没有选择分支，分支出现在22日。如果20日的分支中选择了',
      },
      {
        path: 'comment.selectTokens[15].text',
        from: '或者未触发这个分支，那么21日春原认识有纪宁的剧情会延迟到22日发生，22日本来的剧情被替代（参考公共线路22日注释4）；如果在分支',
        to: '或者未触发这个分支，那么21日的相遇会延迟到22日，22日的分支剧情取代原本剧情（参考公共线路22日注释4）；如果在分支',
      },
      {
        path: 'comment.selectTokens[19].text',
        from: '，则春原不会认识有纪宁。\n只要触发了这段春原认识了有纪宁的剧情，就符合是的条件',
        to: '，则春原不会认识有纪宁。\n只要触发了这段春原认识有纪宁的剧情，就符合“是”的条件。',
      },
    ],
    note: {
      zh: '4月21日的春原/有纪宁初遇没有选择分支；4月22日才出现分支。不要把21日的初遇写成有分支的剧情。',
      en: 'The first Sunohara/Yukine meeting on April 21 has no choice menu; the branch appears on April 22. Do not describe the April 21 meeting as branching.',
      ja: '4月21日の春原と有紀寧の初対面に選択肢はありません。分岐は4月22日に現れます。21日の初対面を分岐場面として扱わないでください。',
    },
    evidence: 'claims-audit-01-23 P19; seen5421.ss:675; seen5422.ss:49; page19.js',
    reason:
      'The manuscript calls the April 21 introduction a branching scene; the branch is on April 22.',
  },
  {
    id: 'S33',
    page: 21,
    node: 'p21_box_7_0',
    edits: [
      {
        path: 'comment.selectTokens[2].text',
        from: '，则完全进入智代线，坂上智代角色剧情攻略参见P27～P51。',
        to: '，则完全进入智代线，坂上智代角色剧情攻略参见P27～P29（P30为64HIT）。',
      },
    ],
    evidence: 'claims-audit-01-23 P21; page21.js',
    reason:
      'The Tomoyo route is P27–P29; P30 is the 64 HIT event, so P27–P51 is too broad.',
  },
  {
    id: 'S23',
    page: 26,
    node: 'p26_box_1_0',
    edits: [
      {
        path: 'comment.selectTokens[13].text',
        from: '喜欢美佐枝的理由（一）',
        to: '喜欢美佐枝的理由（二）',
      },
    ],
    evidence: 'page26.js:5; guidebook/Data/page26.js',
    reason: 'The prose names the second wrong-choice branch as (一) twice; it is the second branch (二).',
  },
  {
    id: 'S24',
    page: 42,
    nodes: ['p42_box_2_1', 'p42_box_3_0'],
    note: {
      zh: 'Steam 脚本：选择“告白”先使琴美好感度 +1，再判定当前好感度是否大于 5；告白本身计入好感度提升，不存在“告白不计点”的例外。选择“还是算了”直接进入绅士的嘱托。低好感度告白并不保证安全。',
      en: 'Steam script: “Confess” first adds 1 to Kotomi’s affection, then tests whether the current affection is greater than 5. The confession itself counts toward affection; there is no “confession does not count” exception. “Never mind” goes directly to the gentleman’s request. A low-affection confession is not guaranteed safe.',
      ja: 'Steam スクリプト：「告白する」はまず琴美の好感度を +1 してから、現在の好感度が 5 より大きいかを判定します。告白自体も好感度上昇に数えられ、「告白は加点なし」という例外はありません。「やめておく」は直接「紳士の頼み」へ進みます。好感度が低い状態での告白は安全とは限りません。',
    },
    evidence: 'seen4505.ss:184–186,300,753; page42.js:18–48',
    reason:
      'The modern graph must follow the script order: decline goes straight to the gentleman sequence; confession increments affection before the >5 test.',
  },
  {
    id: 'S19',
    page: 46,
    nodes: ['p46_box_10_0', 'p46_box_16_0', 'p46_box_16_3'],
    note: {
      zh: '4月23日的走廊相遇在公共线与渚线各有一处实现（seen0423.ss:795 与 seen6423.ss:1113）；选项文字相同但serial不同，两者都作为见证保留，不合并为唯一serial。',
      en: 'The April 23 hallway encounter is implemented twice, in the common route (seen0423.ss:795) and the Nagisa route (seen6423.ss:1113). The choice text is identical but the serials differ; both are retained as witnesses rather than collapsed to one serial.',
      ja: '4月23日の廊下の出会いは、共通ルート（seen0423.ss:795）と渚ルート（seen6423.ss:1113）の二箇所に実装されています。選択肢の文言は同じですがserialは異なるため、一つに統合せず両方を証拠として保持します。',
    },
    evidence: 'seen0423.ss:795–798; seen6423.ss:1113–1116; page46.js:87,127,133',
    reason: 'Multi-site synonymous options keep both witnesses; identical text is not evidence of a missing official translation.',
  },
  {
    id: 'S28',
    page: 39,
    node: 'p39_box_6_2',
    tokens: [
      { text: '如果21日在分支' },
      { text: '迟到后的午间', color: 'blue' },
      { text: '选择' },
      { text: '看看窗外', color: 'red' },
      { text: '，24日会先一步进入渚、风子的剧情；若选择' },
      { text: '赶去学生食堂', color: 'red' },
      { text: '，仍可在23日有纪宁的咒语中遇到渚，从而恢复渚的伪女友候选（seen6421.ss:238; seen5423.ss:694,752; seen7400.ss:670–682）。因此“不触发21日分支”并非唯一条件；接下来的分支' },
      { text: '考虑古河', color: 'blue' },
      { text: '仍会出现。' },
    ],
    note: {
      zh: '4月21日去学生食堂并不会永久失去渚的伪女友候选；4月23日有纪宁的咒语中若实际遇到渚，候选可以恢复。若智代抢先，则不会恢复。',
      en: 'Choosing the cafeteria on April 21 does not permanently remove Nagisa’s fake-girlfriend candidacy. If you actually meet Nagisa during Yukine’s April 23 spell, the candidacy can be restored. If Tomoyo appears first, it is not restored.',
      ja: '4月21日に学生食堂へ行っても、渚の偽彼女候補を永久に失うわけではありません。4月23日の有紀寧のおまじないで実際に渚と出会えば候補は回復します。智代が先に現れた場合は回復しません。',
    },
    evidence: 'seen6421.ss:238; seen5423.ss:694,752; seen7400.ss:670–682; page39.js:68',
    reason:
      'The manuscript says avoiding the April 21 branch is the only way to keep the Nagisa fake-girlfriend candidacy. The script can restore it through the April 23 spell if Nagisa is actually met.',
  },
  {
    id: 'S29',
    page: 43,
    nodes: ['p43_box_6_0', 'p43_box_6_1', 'p43_box_8_1', 'p43_box_10_0'],
    note: {
      zh: '4月24日或25日若实际做过恶作剧，4月26日会先出现“风子恶作剧（五）”菜单（seen1006）；若没有实际恶作剧，则直接前往4月27日。图中这三条非坏结局都只画到4月27日，未展开这个条件菜单；详情中的官方菜单为补充证据。',
      en: 'If an actual prank was performed on April 24 or 25, the April 26 “Fuko Prank (5)” menu (seen1006) appears first; if no actual prank was done, the path goes directly to April 27. The three non-bad branches in the guide are drawn only to April 27 and do not expand this conditional menu; the official menu in the detail panel is supplementary evidence.',
      ja: '4月24日または25日に実際に悪戯をしていれば、4月26日に「風子の悪戯（五）」メニュー（seen1006）が先に現れます。実際の悪戯がなければ4月27日へ直行します。図の三つの非バッド分岐は4月27日までしか描いておらず、この条件付きメニューを展開していません。詳細の公式メニューを補足証拠として示します。',
    },
    evidence: 'seen1426.ss:1396,1697,1942; seen1006.ss:7–52; page43.js',
    reason:
      'The graph omits the conditional April 26 prank menu on all three non-bad branches; the script enters seen1006 only after an actual April 24/25 prank.',
  },
  {
    id: 'S30',
    page: 46,
    node: 'p46_box_10_0',
    tokens: [
      { text: '如果在24日的分支' },
      { text: '朋也面对哭泣得渚', color: 'blue' },
      { text: '中选择' },
      { text: '紧紧抱住她', color: 'red' },
      { text: '（和渚成为恋人），就只能达成风子GOOD ENDING（参考公共线路24日注释4）。这种情况下，23日至24日只有2次在校舍走廊遇见风子（23日，' },
      { text: '走廊中看到风子', color: 'blue' },
      { text: '；24日，' },
      { text: '午后，走廊上又碰见风子', color: 'blue' },
      { text: '），2次中至少有一次选择' },
      { text: '叫住她', color: 'red' },
      { text: '，是达成风子GOOD ENDING的必要条件，如果一次也没有叫住她，则进入风子BAD ENDING。\n如果在24日的分支' },
      { text: '朋也面对哭泣得渚', color: 'blue' },
      { text: '中选择' },
      { text: '就这样注视着她', color: 'red' },
      { text: '（没有和渚成为恋人），则可以达成风子TRUE ENDING（在风子一章的分支' },
      { text: '夜晚的校舍（一）', color: 'blue' },
      { text: '选择' },
      { text: '可以接吻吗？', color: 'red' },
      { text: '）。这种情况下23日至25日最多可能3次在校舍走廊遇见风子（23日、24日、25日）。3次中至少有一次选择' },
      { text: '叫住她', color: 'red' },
      { text: '，才能达成风子TRUE ENDING/GOOD ENDING。' },
    ],
    note: {
      zh: '抱住渚后，4月25日的走廊相遇机会消失，只剩23日、24日两次；没有抱住渚时，23日至25日共有三次机会。原文把两边的次数写反了。',
      en: 'After embracing Nagisa, the April 25 hallway encounter disappears, leaving only the 23rd and 24th (two chances). If you do not embrace her, all three encounters from the 23rd to the 25th remain. The manuscript reverses the two counts.',
      ja: '渚を抱きしめると4月25日の廊下の出会いが消え、23日と24日の二回だけになります。抱きしめなければ23日から25日まで三回の機会があります。原文はこの回数を逆に書いています。',
    },
    evidence: 'seen6424.ss:195; seen6425.ss:668–1424,1102; page46.js:82',
    reason:
      'The manuscript reverses the number of April 23–25 hallway encounters between the embrace and non-embrace paths.',
  },
  {
    id: 'S34',
    page: 49,
    node: 'p49_box_21_0',
    edits: [
      {
        path: 'asideNotes[0]',
        from: '“找人来装扮自己”升级/达成',
        to: '“替换聊天对象”返回本菜单（未完成）',
      },
    ],
    evidence: 'seen1006.ss:549–565; page49.js:150–165',
    reason: 'The parent option carries a copied aside note; it must match the corrected aside node.',
  },
  {
    id: 'S35',
    page: 49,
    node: 'p49_box_22_0',
    edits: [
      {
        path: 'asideNotes[0]',
        from: '“偷换掉风子怀里的雕刻”升级/达成',
        to: '“替换怀中雕刻”返回本菜单（未完成）',
      },
    ],
    evidence: 'seen1006.ss:568–583; page49.js:150–165',
    reason: 'The parent option carries a copied aside note; it must match the corrected aside node.',
  },
  {
    id: 'S36',
    page: 50,
    node: 'p50_box_5_1',
    expect: '“让风子用鼻子喝果汁”升级/达成',
    setText: '“让风子用鼻子喝果汁”未达MAX时升级/达成；已达MAX时重新选择',
    evidence: 'seen1008.ss:31–39; page50.js',
    reason: 'The nose prank returns to the menu when already MAX; otherwise it advances. The card note was unconditional.',
  },
  {
    id: 'S37',
    page: 50,
    node: 'p50_box_8_1',
    expect: '“偷换掉风子怀里的雕刻”升级/达成',
    setText: '“偷换掉风子怀里的雕刻”未达MAX时升级/达成；已达MAX时重新选择',
    evidence: 'seen1008.ss:206–225; page50.js',
    reason:
      'Swapping the carving returns to the menu when it is already MAX; otherwise it advances. The card note was unconditional.',
  },
  {
    id: 'S38',
    page: 50,
    node: 'p50_box_5_0',
    edits: [
      {
        path: 'asideNotes[0]',
        from: '“让风子用鼻子喝果汁”升级/达成',
        to: '“让风子用鼻子喝果汁”未达MAX时升级/达成；已达MAX时重新选择',
      },
    ],
    evidence: 'seen1008.ss:31–39; page50.js',
    reason: 'Sync the parent option’s copied aside note with the conditional script behaviour.',
  },
  {
    id: 'S39',
    page: 50,
    node: 'p50_box_8_0',
    edits: [
      {
        path: 'asideNotes[0]',
        from: '“偷换掉风子怀里的雕刻”升级/达成',
        to: '“偷换掉风子怀里的雕刻”未达MAX时升级/达成；已达MAX时重新选择',
      },
    ],
    evidence: 'seen1008.ss:206–225; page50.js',
    reason: 'Sync the parent option’s copied aside note with the conditional script behaviour.',
  },
  {
    id: 'S40',
    page: 42,
    node: 'p42_box_3_0',
    edits: [
      {
        path: 'comment.selectTokens[28].text',
        from: '。\n此处实际参与判定的只有6次，即除了最后一次以外，抓住了所有提升好感度的机会的话，就不会出现下面可能导致BAD ENDING的分支。',
        to: '。\n此处判定的是告白使好感度+1后的当前数值；告白本身也计入这7次机会，不存在“告白不计点”的例外。',
      },
    ],
    evidence: 'seen4505.ss:300,753',
    reason:
      'The confession itself adds one affection point before the >5 test; the old “only six chances / confession does not count” residual hint is wrong.',
  },
  {
    id: 'S41',
    page: 13,
    node: 'p13_box_7_0',
    edits: [
      {
        path: 'comment.title',
        from: '风子大师 / 风子召唤使',
        to: '风子大师',
      },
    ],
    evidence: 'seen1430.ss:1722–1725,1802–1819',
    reason: 'The final title is 风子大师; 风子召唤使 is an obsolete label.',
  },
  {
    id: 'S42',
    page: 19,
    node: 'p19_box_2_0',
    edits: [
      {
        path: 'comment.selectTokens[21].text',
        from: '，或者同一天在分支',
        to: '；另有一条与本路线互斥的分支：',
      },
    ],
    evidence: 'seen0417.ss:1793–1932; claims-audit P19',
    reason:
      'The empty-classroom alternative is incompatible with the required April 16 drama-club promise; introduce it explicitly as an exclusive branch instead of listing it as a compatible path.',
  },
  {
    id: 'S43',
    page: 49,
    node: 'p49_box_19_1',
    expect: '“让风子用鼻子喝果汁”升级/达成',
    setText: '“让风子用鼻子喝果汁”未达MAX时升级/达成；已达MAX时重新选择',
    evidence: 'seen1006.ss:60–68,154–220',
    reason: 'The April 26 nose prank returns to the menu at MAX; the card note must be conditional.',
  },
  {
    id: 'S44',
    page: 49,
    node: 'p49_box_19_0',
    edits: [
      {
        path: 'asideNotes[0]',
        from: '“让风子用鼻子喝果汁”升级/达成',
        to: '“让风子用鼻子喝果汁”未达MAX时升级/达成；已达MAX时重新选择',
      },
    ],
    evidence: 'seen1006.ss:60–68,154–220',
    reason: 'Sync the parent option’s copied aside note with the conditional script behaviour.',
  },
  {
    id: 'S45',
    page: 49,
    node: 'p49_box_20_1',
    expect: '“把风子带到别处去”升级/达成',
    setText: '“把风子带到别处去”未满两次时升级/达成；已满两次时重新选择',
    evidence: 'seen1006.ss:226–548',
    reason:
      'The April 26 “take her elsewhere” branch returns to the menu after the second occurrence, not at a MAX level; the note must name the two-time condition.',
  },
  {
    id: 'S46',
    page: 49,
    node: 'p49_box_20_0',
    edits: [
      {
        path: 'asideNotes[0]',
        from: '“把风子带到别处去”升级/达成',
        to: '“把风子带到别处去”未满两次时升级/达成；已满两次时重新选择',
      },
    ],
    evidence: 'seen1006.ss:226–548',
    reason: 'Sync the parent option’s copied aside note with the two-time retry condition.',
  },
  {
    id: 'S47',
    page: 50,
    node: 'p50_box_15_1',
    expect: '“让风子用鼻子喝果汁”升级/达成',
    setText: '“让风子用鼻子喝果汁”未达MAX时升级/达成；已达MAX时重新选择',
    evidence: 'seen1009.ss:62–171',
    reason: 'The April 29 nose prank returns to the menu at MAX; the card note must be conditional.',
  },
  {
    id: 'S48',
    page: 50,
    node: 'p50_box_15_0',
    edits: [
      {
        path: 'asideNotes[0]',
        from: '“让风子用鼻子喝果汁”升级/达成',
        to: '“让风子用鼻子喝果汁”未达MAX时升级/达成；已达MAX时重新选择',
      },
    ],
    evidence: 'seen1009.ss:62–171',
    reason: 'Sync the parent option’s copied aside note with the conditional script behaviour.',
  },
  {
    id: 'S49',
    page: 50,
    node: 'p50_box_18_1',
    expect: '“偷换掉风子怀里的雕刻”升级/达成',
    setText: '“偷换掉风子怀里的雕刻”未达MAX时升级/达成；已达MAX时重新选择',
    evidence: 'seen1009.ss:333–431',
    reason: 'The April 29 carving swap returns to the menu at MAX; the card note must be conditional.',
  },
  {
    id: 'S50',
    page: 50,
    node: 'p50_box_18_0',
    edits: [
      {
        path: 'asideNotes[0]',
        from: '“偷换掉风子怀里的雕刻”升级/达成',
        to: '“偷换掉风子怀里的雕刻”未达MAX时升级/达成；已达MAX时重新选择',
      },
    ],
    evidence: 'seen1009.ss:333–431',
    reason: 'Sync the parent option’s copied aside note with the conditional script behaviour.',
  },
  {
    id: 'S51',
    page: 50,
    node: 'p50_box_16_1',
    expect: '“把风子带到别处去”升级/达成',
    setText: '“把风子带到别处去”前进/升级',
    evidence: 'seen1009.ss:173–324',
    reason: 'On April 29 the “take her elsewhere” branch advances; unlike April 26 it is not a retry.',
  },
  {
    id: 'S52',
    page: 50,
    node: 'p50_box_16_0',
    edits: [
      {
        path: 'asideNotes[0]',
        from: '“把风子带到别处去”升级/达成',
        to: '“把风子带到别处去”前进/升级',
      },
    ],
    evidence: 'seen1009.ss:173–324',
    reason: 'Sync the parent option’s copied aside note with the April 29 advance behaviour.',
  },
  {
    id: 'S53',
    page: 18,
    nodes: ['p18_box_14_0'],
    note: {
      zh: '进入与杏共处的体育仓库后：A（普通版）杏说怕黑，想靠近；B（特殊版）杏谈起椋，并试探“如果喜欢你的是我”。走 B 需次日拒绝杏的便当并继续仓库咒语；若逃跑、且没有发生这段谈话而仍遇到杏，则走 A。',
      en: 'Inside the gym storeroom with Kyou: A (ordinary) has Kyou saying she is afraid of the dark and wants to stay close; B (special) has her talk about Ryou and test “what if the one who liked you was me?”. B requires refusing Kyou’s bento the next day and continuing the storeroom spell; escaping, or reaching Kyou without that talk, gives A.',
      ja: '杏と体育倉庫に閉じ込められた後：A（通常版）は杏が暗闇を怖がり、近くにいたがる内容。B（特殊版）は杏が椋の話をし、「もし好きなのが私だったら」と試す内容。Bには翌日杏の弁当を断り、倉庫のおまじないを続ける必要がある。逃げた場合、またはその会話がなく杏と出会った場合はA。',
    },
    evidence: 'seen3423.ss:403,747; seen5424.ss:1887; page33.js:163–186',
    reason:
      'The P18/P33 graph already maps Escape→A and Follow→B; the flag writer confirms the variant gate. Both rows retain the Spell/warehouse bit.',
  },
]

const edgeRules = [
  {
    id: 'S25',
    page: 42,
    remove: ['p42_box_2_0-p42_box_3_0', 'p42_box_2_1-p42_box_8_0'],
    add: [
      { from: 'p42_box_2_0', to: 'p42_box_5_0' },
      { from: 'p42_box_2_1', to: 'p42_box_3_0' },
    ],
    evidence: 'seen4505.ss:184–186,300,753; page42.js:23–48',
    reason:
      'Declining the confession goes directly to the gentleman sequence; confessing adds affection before the >5 branch test.',
  },
]

function pathKeys(path) {
  return path.split('.').flatMap((segment) => segment.split(/[\[\]]/).filter(Boolean))
}

function resolvePath(object, path) {
  return pathKeys(path).reduce((value, key) => value?.[key], object)
}

function assignPath(object, path, value) {
  const keys = pathKeys(path)
  const target = keys.slice(0, -1).reduce((current, key) => current[key], object)
  target[keys.at(-1)] = value
}

function replaceStrings(value, rule, path, hits) {
  if (typeof value === 'string') {
    const count = value.split(rule.find).length - 1
    if (!count) return value
    hits.push({ path, original: rule.find, corrected: rule.replace, count })
    return value.split(rule.find).join(rule.replace)
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      value[index] = replaceStrings(item, rule, `${path}[${index}]`, hits)
    })
    return value
  }
  if (value && typeof value === 'object') {
    for (const key of Object.keys(value)) {
      value[key] = replaceStrings(value[key], rule, path ? `${path}.${key}` : key, hits)
    }
  }
  return value
}

export function applyScriptCorrections(page) {
  page.scriptCorrections = []
  for (const rule of rules.filter((item) => item.page === page.page)) {
    if (rule.tokens) {
      const node = [...page.metadataNodes, ...page.nodes].find((item) => item.id === rule.node)
      assert.ok(node?.comment, 'Script token target missing: ' + rule.id)
      const original = node.comment.selectTokens.map((token) => token.text).join('')
      node.comment.selectTokens = rule.tokens.map((token) => ({ ...token }))
      if (rule.note) node.scriptNote = rule.note
      page.scriptCorrections.push({
        id: rule.id,
        page: page.page,
        nodeId: node.id,
        path: 'comment.selectTokens',
        original,
        corrected: rule.tokens.map((token) => token.text).join(''),
        note: rule.note,
        evidence: rule.evidence,
        reason: rule.reason,
      })
      continue
    }
    if (rule.nodes) {
      for (const nodeId of rule.nodes) {
        const node = [...page.metadataNodes, ...page.nodes].find((item) => item.id === nodeId)
        assert.ok(node, 'Script note node missing: ' + rule.id + ' ' + nodeId)
        node.scriptNote = rule.note
        page.scriptCorrections.push({
          id: rule.id,
          page: page.page,
          nodeId,
          path: 'scriptNote',
          original: '',
          corrected: rule.note.zh,
          note: rule.note,
          evidence: rule.evidence,
          reason: rule.reason,
        })
      }
      continue
    }
    const node = [...page.metadataNodes, ...page.nodes].find((item) => item.id === rule.node)
    if (!node) {
      if (rule.optional) continue
      assert.fail('Script correction node missing: ' + rule.id)
    }
    if (rule.setText) {
      assert.equal(node.text, rule.expect, 'Script correction source text changed: ' + rule.id)
      node.text = rule.setText
      page.scriptCorrections.push({
        id: rule.id,
        page: page.page,
        nodeId: node.id,
        path: 'text',
        original: rule.expect,
        corrected: rule.setText,
        evidence: rule.evidence,
        reason: rule.reason,
      })
    }
    for (const edit of rule.edits || []) {
      const current = resolvePath(node, edit.path)
      assert.equal(current, edit.from, 'Script correction token changed: ' + rule.id + ' ' + edit.path)
      assignPath(node, edit.path, edit.to)
      page.scriptCorrections.push({
        id: rule.id,
        page: page.page,
        nodeId: node.id,
        path: edit.path,
        original: edit.from,
        corrected: edit.to,
        evidence: rule.evidence,
        reason: rule.reason,
      })
    }
    for (const replacement of rule.replace || []) {
      const hits = []
      replaceStrings(node, replacement, '', hits)
      const total = hits.reduce((sum, hit) => sum + hit.count, 0)
      assert.equal(total, replacement.count, 'Script correction count changed: ' + rule.id + ' ' + replacement.find)
      for (const hit of hits)
        page.scriptCorrections.push({
          id: rule.id,
          page: page.page,
          nodeId: node.id,
          path: hit.path,
          original: hit.original,
          corrected: hit.corrected,
          count: hit.count,
          evidence: rule.evidence,
          reason: rule.reason,
        })
    }
  }
  return page.scriptCorrections
}

export function applyScriptEdgeCorrections(page) {
  page.scriptCorrections ||= []
  for (const rule of edgeRules.filter((item) => item.page === page.page)) {
    for (const id of rule.remove) {
      const index = page.edges.findIndex((edge) => edge.id === id)
      assert.ok(index >= 0, 'Script edge correction source missing: ' + rule.id + ' ' + id)
      const [old] = page.edges.splice(index, 1)
      page.scriptCorrections.push({
        id: rule.id,
        page: page.page,
        nodeId: old.from,
        path: 'edges',
        original: id,
        corrected: null,
        evidence: rule.evidence,
        reason: rule.reason,
      })
    }
    for (const item of rule.add) {
      const from = [...page.metadataNodes, ...page.nodes].find((node) => node.id === item.from)
      const to = [...page.metadataNodes, ...page.nodes].find((node) => node.id === item.to)
      assert.ok(from && to, 'Script edge correction target missing: ' + rule.id)
      const start = from.legacyRect.lowercenter
      const end = to.legacyRect.upcenter
      const edge = {
        id: item.from + '-' + item.to,
        from: item.from,
        to: item.to,
        source: 'direct',
        adjudicated: true,
        correction: rule.reason,
        legacySegments: [start, { x: start.x, y: end.y }, end],
      }
      page.edges.push(edge)
      page.scriptCorrections.push({
        id: rule.id,
        page: page.page,
        nodeId: item.from,
        path: 'edges',
        original: null,
        corrected: item.from + '-' + item.to,
        evidence: rule.evidence,
        reason: rule.reason,
      })
    }
  }
  return page.scriptCorrections
}

export const scriptCorrectionIds = [
  ...rules.map((rule) => rule.id),
  ...edgeRules.map((rule) => rule.id),
]
