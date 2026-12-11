import { LANG_KEY, type Lang } from './i18n'
import type { LangKey } from './language'

export type EndingMetaEntry = {
  /** Spoiler-free trigger/branch distinction shown in Target Picker & Node Drawer. */
  safeTag: string
  /** Story/scene uniqueness masked when Spoiler Shield is ON. */
  spoilerNote?: string
}

type LocalizedEndingMeta = Record<LangKey, EndingMetaEntry>

const ENDING_META: Record<string, LocalizedEndingMeta> = {
  apr23_0560: {
    zh: {
      safeTag: '4/23 · 春原的新点子分支',
      spoilerNote: '附和春原的恶作剧提议，直接走向搞笑的「禁断路线」特殊结局。',
    },
    en: {
      safeTag: 'Apr 23 · Sunohara’s new idea branch',
      spoilerNote: 'Going along with Sunohara’s joke proposal triggers the comedic Forbidden Route gag ending.',
    },
    ja: {
      safeTag: '4/23・春原の思いつき分岐',
      spoilerNote: '春原の思いつきに同調すると、ギャグ展開の「禁断ルート」特殊エンドへ直行する。',
    },
  },
  apr26_0140: {
    zh: {
      safeTag: '4/24 保持距离 · 4/18 独自雕刻的风子选「离开」',
      spoilerNote: '4月24日对哭泣的渚选择「保持这样」，且此前在4月18日「独自雕刻的风子」选择了「离开」，于26日错失风子线而止步。',
    },
    en: {
      safeTag: 'Apr 24 Keep distance · Apr 18 Fuko carving alone (Leave)',
      spoilerNote: 'After keeping distance with Nagisa on April 24 (“Stay like this”) and having previously left Fuko carving alone on April 18 (“Leave”), her route closes on April 26.',
    },
    ja: {
      safeTag: '4/24 距離を置く・4/18 一人で彫刻する風子（立ち去る）',
      spoilerNote: '4月24日に渚へ「このまま」を選び、さらに4月18日の「一人で彫刻する風子」で「立ち去る」を選んでいた場合、26日に風子ルートへ入れず終了する。',
    },
  },
  apr26_0220: {
    zh: {
      safeTag: '4/26 · 男生幽灵话题（二）分支（没兴趣）',
      spoilerNote: '24日未与渚深入交往且在26日对幽灵传闻表示没兴趣，直接错失风子线与渚线。',
    },
    en: {
      safeTag: 'Apr 26 · Boys’ ghost rumor (2) branch (Not interested)',
      spoilerNote: 'After stepping back from Nagisa on April 24 and ignoring the ghost rumor on April 26, both routes close.',
    },
    ja: {
      safeTag: '4/26・幽霊の噂（二）分岐（興味ない）',
      spoilerNote: '24日に渚と距離を置き、26日に幽霊の噂にも興味を示さないと両ルートを逃して終了する。',
    },
  },
  fujibayashi_0670: {
    zh: {
      safeTag: '分支 1 · 5月杏线关键抉择失败',
      spoilerNote: '进入5月后的杏线剧情中，在告白、发长、建议、宝石或亲吻等任一关键节点选错，13日迎来平淡收场。',
    },
    en: {
      safeTag: 'Branch 1 · Missed a May Kyou route check',
      spoilerNote: 'Failing any of the May Kyou checks (confession, hair length, Kyou’s suggestion, stone memory, or kiss) ends quietly on May 13.',
    },
    ja: {
      safeTag: '分岐1・5月の杏ルート重要選択に失敗',
      spoilerNote: '5月の杏ルートで告白・髪の好み・提案・誕生石・キス等のいずれかを外すと、13日に日常へ戻り終了する。',
    },
  },
  fujibayashi_0140: {
    zh: {
      safeTag: '分支 2 · 拒绝椋的主动告白',
      spoilerNote: '在椋鼓起勇气向朋也告白时选择婉拒，故事停留在未能牵手的遗憾日常。',
    },
    en: {
      safeTag: 'Branch 2 · Turned down Ryou’s confession',
      spoilerNote: 'Declining Ryou when she confesses closes the Fujibayashi sister arc early.',
    },
    ja: {
      safeTag: '分岐2・椋の告白を断る',
      spoilerNote: '椋からの告白を断ることで、藤林姉妹ルートが中途で終了する。',
    },
  },
  fujibayashi_0060: {
    zh: {
      safeTag: '分支 3 · 校门口约定选择消磨时间',
      spoilerNote: '4月25日放学后在校门口选择找地方消磨时间，未赴约而错失藤林姐妹后续剧情。',
    },
    en: {
      safeTag: 'Branch 3 · Killed time instead of waiting at the gate',
      spoilerNote: 'Choosing to kill time instead of honoring the school-gate meeting skips the Fujibayashi arc.',
    },
    ja: {
      safeTag: '分岐3・校門の約束で暇をつぶす',
      spoilerNote: '校門での約束を待たずに暇をつぶす選択をすると、そのまま共通バッドエンドになる。',
    },
  },
  gunfight_0470: {
    zh: {
      safeTag: '枪战分支 1 · 24日未拒绝杏的便当',
      spoilerNote: '未触发杏便当退线分支时的公共收尾，日常停留在平静的午后。',
    },
    en: {
      safeTag: 'Gunfight Branch 1 · Did not refuse Kyou’s bento on Apr 24',
      spoilerNote: 'The standard common-route wind-down when you did not refuse Kyou’s bento on April 24.',
    },
    ja: {
      safeTag: '銃撃戦分岐1・4/24に杏の弁当を断っていない',
      spoilerNote: '4月24日に杏の弁当を断っていない場合の通常の共通バッドエンド。',
    },
  },
  gunfight_0450: {
    zh: {
      safeTag: '枪战分支 2 · 24日曾拒绝杏的便当',
      spoilerNote: '4月24日拒绝过杏的便当后进入的另一版公共收尾（带杏的专属收尾演出）。',
    },
    en: {
      safeTag: 'Gunfight Branch 2 · Refused Kyou’s bento on Apr 24',
      spoilerNote: 'An alternate common-route ending scene featuring Kyou after refusing her bento on April 24.',
    },
    ja: {
      safeTag: '銃撃戦分岐2・4/24に杏の弁当を断った',
      spoilerNote: '4月24日に杏の弁当を断った後に分岐する、杏との演出付き共通バッドエンド。',
    },
  },
  gunfight_0770: {
    zh: {
      safeTag: '4/28 · 阻止春原但未邀芳野（看着他离去）',
      spoilerNote: '4月28日阻止了春原强迫风子，但未演戏邀请芳野，业余棒球赛最终以 1 分惜败告终。',
    },
    en: {
      safeTag: 'Apr 28 · Stopped Sunohara, let Yoshino leave',
      spoilerNote: 'After stopping Sunohara from forcing Fuko onto the team but letting Yoshino leave, the amateur baseball match ends in a 1-run defeat.',
    },
    ja: {
      safeTag: '4/28・春原を止めたが芳野を見送る',
      spoilerNote: '風子への強要は止めたものの芳野を仲間にできずに試合へ臨み、1点差で惜敗して終わる。',
    },
  },
  gunfight_0780: {
    zh: {
      safeTag: '4/28 · 放任春原强迫风子（随他去吧）但已邀芳野',
      spoilerNote: '4月28日放任春原强迫风子入队（选「随他去吧」），即便随后演戏成功邀请芳野加入，业余棒球赛仍以 2 分落败。',
    },
    en: {
      safeTag: 'Apr 28 · Let Sunohara force Fuko onto the team (with Yoshino)',
      spoilerNote: 'Letting Sunohara force Fuko onto the team on April 28 leaves the lineup weakened even after successfully putting on an act to recruit Yoshino, ending in a 2-run defeat.',
    },
    ja: {
      safeTag: '4/28・風子の強要を放置（放っておく）＋芳野を勧誘',
      spoilerNote: '4月28日に春原が風子を無理やり誘うのを放置した場合、芝居を打って芳野を仲間にできても試合は2点差の敗北で終わる。',
    },
  },
  gunfight_0830: {
    zh: {
      safeTag: '4/28 两项均失利 · 4/15 未前往中庭（比赛中断 1）',
      spoilerNote: '4月28日同时放任春原（随他去吧）且未邀芳野（看着他离去）导致业余棒球赛中断；4月15日午休未前往中庭时播放此版本尾声。',
    },
    en: {
      safeTag: 'Apr 28 Both checks missed · Apr 15 Skipped courtyard (Called off 1)',
      spoilerNote: 'Failing both April 28 checks (letting Sunohara force Fuko and letting Yoshino leave) causes the amateur baseball game to be called off; skipping the April 15 courtyard encounter plays this epilogue.',
    },
    ja: {
      safeTag: '4/28 両条件未達・4/15 中庭へ行かなかった（中断1）',
      spoilerNote: '4月28日に「放っておく」かつ芳野を見送ると試合が中断となり、4月15日昼休みに中庭へ行かなかった場合はこの結末になる。',
    },
  },
  gunfight_0810: {
    zh: {
      safeTag: '4/28 两项均失利 · 4/15 曾前往中庭（比赛中断 2）',
      spoilerNote: '4月28日同时放任春原（随他去吧）且未邀芳野（看着他离去）导致业余棒球赛中断；4月15日午休曾前往中庭时播放此另一段尾声。',
    },
    en: {
      safeTag: 'Apr 28 Both checks missed · Apr 15 Visited courtyard (Called off 2)',
      spoilerNote: 'Failing both April 28 checks (letting Sunohara force Fuko and letting Yoshino leave) causes the amateur baseball game to be called off; visiting the April 15 courtyard encounter plays this alternate epilogue.',
    },
    ja: {
      safeTag: '4/28 両条件未達・4/15 中庭へ行った（中断2）',
      spoilerNote: '4月28日に「放っておく」かつ芳野を見送ると試合が中断となり、4月15日昼休みに中庭へ行っていた場合は別バージョンの結末になる。',
    },
  },
  kappei_0250: {
    zh: {
      safeTag: '分支 1 · 4/20 拒绝帮助芳野',
      spoilerNote: '4月20日未帮芳野干活导致胜平线后段无法拿到关键助力，最终走向带胜平演出的公共 Bad Ending。',
    },
    en: {
      safeTag: 'Branch 1 · Refused to help Yoshino on Apr 20',
      spoilerNote: 'Refusing to help Yoshino on April 20 blocks Kappei’s Good Ending and leads to Kappei’s Bad Ending.',
    },
    ja: {
      safeTag: '分岐1・4/20に芳野の手伝いを断った',
      spoilerNote: '4月20日に芳野を手伝わなかったため勝平グッドエンドの条件を満たせず、勝平側のバッドエンドへ至る。',
    },
  },
  kappei_0260: {
    zh: {
      safeTag: '分支 2 · 未收留无处可归的胜平',
      spoilerNote: '面对无处可归的胜平选择放弃帮忙，止步于公共路线夕阳收尾。',
    },
    en: {
      safeTag: 'Branch 2 · Let Kappei leave with nowhere to stay',
      spoilerNote: 'Resigning yourself when Kappei has nowhere to stay ends the route prematurely.',
    },
    ja: {
      safeTag: '分岐2・行き場のない勝平を諦める',
      spoilerNote: '行き場のない勝平に対して仕方がないと諦めると、共通バッドエンドへ直行する。',
    },
  },
  kotomi_0890: {
    zh: {
      safeTag: '4/30 · 危机时选择「看看情况」',
      spoilerNote: '在琴美陷入慌乱与危机时袖手旁观，未能伸出援手而导致关系戛然而止。',
    },
    en: {
      safeTag: 'Apr 30 · Chose “Watch what happens” in Kotomi’s crisis',
      spoilerNote: 'Standing back instead of helping Kotomi during her April 30 crisis ends her route immediately.',
    },
    ja: {
      safeTag: '4/30・ことみの危機で「様子を見る」',
      spoilerNote: '4月30日に危機に陥ったことみを助けず様子を見ると、そのままバッドエンドになる。',
    },
  },
  kotomi_0900: {
    zh: {
      safeTag: '5/3 · 对绅士回答「只是普通朋友」',
      spoilerNote: '面对绅士的询问否认了与琴美的深厚羁绊，错失进一步了解琴美过去的机会。',
    },
    en: {
      safeTag: 'May 3 · Told the gentleman “Just ordinary friends”',
      spoilerNote: 'Downplaying your bond with Kotomi when questioned by the gentleman closes her story early.',
    },
    ja: {
      safeTag: '5/3・紳士に「ただの友達」と答える',
      spoilerNote: '紳士の問いにただの友達と答えることで、ことみの過去へ踏み込めず終了する。',
    },
  },
  kotomi_0910: {
    zh: {
      safeTag: '分支 3 · 坚持要两个人约会',
      spoilerNote: '面对杏一行人突然出现时坚持只要两人独处，未能让琴美融入大家而偏离好结局。',
    },
    en: {
      safeTag: 'Branch 3 · Insisted on a date for just the two of you',
      spoilerNote: 'Insisting on excluding Kyou and the others keeps Kotomi isolated and leads to Bad Ending 3.',
    },
    ja: {
      safeTag: '分岐3・二人きりのデートにこだわる',
      spoilerNote: '杏たちが現れた際に二人きりにこだわると、ことみが仲間と打ち解けられず終了する。',
    },
  },
  kotomi_0920: {
    zh: {
      safeTag: '分支 4 · 将绅士的话直接告诉琴美',
      spoilerNote: '低好感或未顾及琴美承受力时把绅士的话直接转告，触及创伤导致琴美封闭内心。',
    },
    en: {
      safeTag: 'Branch 4 · Told Kotomi what the gentleman said',
      spoilerNote: 'Passing on the gentleman’s words directly overwhelms Kotomi and causes her to shut herself away.',
    },
    ja: {
      safeTag: '分岐4・紳士の言葉をそのまま伝える',
      spoilerNote: '紳士の言葉をそのまま伝えた結果、ことみが心を閉ざしてバッドエンドになる。',
    },
  },
  kotomi_0930: {
    zh: {
      safeTag: '分支 5 · 庭院整修中途选择「停手」',
      spoilerNote: '在一之濑家荒废庭院中半途放弃整理，未能向琴美证明守护她的决心。',
    },
    en: {
      safeTag: 'Branch 5 · Stopped working on the garden midway',
      spoilerNote: 'Giving up on clearing Kotomi’s overgrown garden breaks the emotional turning point of her route.',
    },
    ja: {
      safeTag: '分岐5・庭の手入れを途中でやめる',
      spoilerNote: '荒れた庭の手入れを途中で諦めてしまい、ことみへの想いが届かず終了する。',
    },
  },
  kotomi_0940: {
    zh: {
      safeTag: '分支 6 · 告知放弃或深夜停手',
      spoilerNote: '面对伙伴忙碌时说出「只能放弃了」或在深夜执着时停手，未能把琴美带出封闭的家门。',
    },
    en: {
      safeTag: 'Branch 6 · Said “We have to give up” or stopped late at night',
      spoilerNote: 'Telling Kotomi to give up—or stopping your late-night effort—prevents the birthday reconciliation.',
    },
    ja: {
      safeTag: '分岐6・「諦めるしかない」と告げる／深夜に手を止める',
      spoilerNote: '諦めるしかないと告げるか深夜に作業を止めると、最後までことみを救えず終了する。',
    },
  },
  nagisa_1330: {
    zh: {
      safeTag: '4/29 · 26日让渚独自见芽衣分支（28日练习「想想办法」）',
    },
    en: {
      safeTag: 'Apr 29 · Sent Nagisa alone on Apr 26 (Apr 28 “Figure out a way around it”)',
    },
    ja: {
      safeTag: '4/29・26日に渚を一人で行かせた分岐（28日練習「対策を練る」）',
    },
  },
  nagisa_1360: {
    zh: {
      safeTag: '4/29 · 26日与渚同行见芽衣分支（27日帮忙店铺＋28日陪芽衣玩）',
    },
    en: {
      safeTag: 'Apr 29 · Accompanied Nagisa on Apr 26 (Apr 27 bakery + Apr 28 play with Mei)',
    },
    ja: {
      safeTag: '4/29・26日に渚と同行した分岐（27日店を手伝う＋28日芽衣と遊ぶ）',
    },
  },
  nagisa_1700: {
    zh: {
      safeTag: '3on3 篮球赛落败 · 4/29 未在古河面包店前遇见公子',
      spoilerNote: '在 3on3 篮球赛中落败转入幸村分支后，未满足 4月29日在古河面包店前遇见公子的条件，于渚线中段收束为 Bad Ending 1。',
    },
    en: {
      safeTag: 'Lost 3on3 basketball · Apr 29 Missed Kouko at Furukawa Bakery',
      spoilerNote: 'After losing the 3-on-3 basketball match (entering the Koumura split) and not meeting Kouko in front of Furukawa Bakery on April 29, the route ends in Bad Ending 1.',
    },
    ja: {
      safeTag: '3on3バスケ敗北・4/29 古河パン前で公子に出会わない',
      spoilerNote: '3on3バスケに敗れて幸村分岐へ進んだ後、4月29日に古河パン前で公子に出会う条件を満たさないとバッドエンド1となる。',
    },
  },
  nagisa_1990: {
    zh: {
      safeTag: '分支 2 · 指责秋生「你是个不称职的父亲」',
      spoilerNote: '在真相揭露、秋生动摇时出言指责他，撕裂了与古河家的信任而走向 Bad Ending 2。',
    },
    en: {
      safeTag: 'Branch 2 · Told Akio he is an unfit father',
      spoilerNote: 'Blaming Akio when he is shaken shatters trust with the Furukawa family and ends in Bad Ending 2.',
    },
    ja: {
      safeTag: '分岐2・秋生を「父親失格」と責める',
      spoilerNote: '動揺する秋生を責める選択をすると、古河家との絆が壊れてバッドエンド2になる。',
    },
  },
  nagisa_2000: {
    zh: {
      safeTag: '分支 3 · 舞台上对哭泣的渚选择「静静看着」',
      spoilerNote: '学园祭舞台上渚陷入崩溃时没有上前鼓舞，未能陪伴她完成演出。',
    },
    en: {
      safeTag: 'Branch 3 · Quietly watched Nagisa crying on stage',
      spoilerNote: 'Staying silent while Nagisa breaks down on stage leaves the drama club performance unfinished.',
    },
    ja: {
      safeTag: '分岐3・舞台で泣く渚を「黙って見守る」',
      spoilerNote: '学園祭の舞台で泣き崩れる渚に声をかけずに見守ると、演劇をやり遂げられず終了する。',
    },
  },
  yukine_0600: {
    zh: {
      safeTag: '分支 1 · 消除疲劳咒语叫醒她 / 回答「不是」',
      spoilerNote: '在资料室咒语场景叫醒有纪宁，或在谈及依靠场所时否定，进入较早的公共 Bad Ending 1。',
    },
    en: {
      safeTag: 'Branch 1 · Woke her during the fatigue spell / answered “No”',
      spoilerNote: 'Waking Yukine during the fatigue spell or answering “No” about a place to rely on leads to Bad Ending 1.',
    },
    ja: {
      safeTag: '分岐1・疲れを取るおまじないで起こす／「違う」と答える',
      spoilerNote: 'おまじない中に起こすか、頼れる場所の問いに否定すると共通バッドエンド1になる。',
    },
  },
  yukine_0610: {
    zh: {
      safeTag: '分支 2 · 复杂心情分支选择「叫醒她」',
      spoilerNote: '在有纪宁表露复杂心绪的后段场景选择叫醒她，进入另一段收尾的公共 Bad Ending 2。',
    },
    en: {
      safeTag: 'Branch 2 · Woke her during “Complicated feelings”',
      spoilerNote: 'Waking Yukine during the later “Complicated feelings” scene leads to Bad Ending 2.',
    },
    ja: {
      safeTag: '分岐2・「複雑な気持ち」で彼女を起こす',
      spoilerNote: '後半の「複雑な気持ち」の場面で有紀寧を起こすと、共通バッドエンド2へ分岐する。',
    },
  },
  fuuko_1860: {
    zh: {
      safeTag: '好结局 1 · 未与渚交往分支（夜晚的宿舍（一）未亲吻）',
      spoilerNote: '4月24日选择「保持这样」（未与渚交往）进入「夜晚的宿舍（一）」，选择「可以保持这样吗？」（未亲吻风子）后在走廊叫住风子，迎来风子 Good Ending 1。',
    },
    en: {
      safeTag: 'Good Ending 1 · Not dating Nagisa (Dorm at Night 1, no kiss)',
      spoilerNote: 'After choosing “Stay like this” on April 24 (not dating Nagisa), choosing “Can we stay like this?” in Dorm at Night (1) instead of kissing Fuko and calling out in the hall leads to Good Ending 1.',
    },
    ja: {
      safeTag: 'グッドエンド1・渚と非交際分岐（夜の寮（一）でキスしない）',
      spoilerNote: '4月24日に「このまま」を選んで「夜の寮（一）」へ進み、「このままでもいいか？」を選んで廊下で声をかけるとグッドエンド1になる。',
    },
  },
  fuuko_1870: {
    zh: {
      safeTag: '好结局 2 · 与渚交往分支（夜晚的宿舍（二））',
      spoilerNote: '4月24日选择「抱住她」（与渚交往）进入「夜晚的宿舍（二）」，选择「可以保持这样吗？」并在4月23日或24日走廊叫住风子，迎来风子 Good Ending 2。',
    },
    en: {
      safeTag: 'Good Ending 2 · Dating Nagisa (Dorm at Night 2)',
      spoilerNote: 'After choosing “Embrace her” on April 24 (dating Nagisa), choosing “Can we stay like this?” in Dorm at Night (2) and calling out on April 23 or 24 yields Good Ending 2.',
    },
    ja: {
      safeTag: 'グッドエンド2・渚と交際分岐（夜の寮（二））',
      spoilerNote: '4月24日に「抱きしめる」を選んで「夜の寮（二）」へ進み、4月23日または24日に廊下で声をかけるとグッドエンド2になる。',
    },
  },
  sunohara_0560: {
    zh: {
      safeTag: '可获得春原兄妹光玉',
      spoilerNote: '首次完成春原兄妹线时固定进入 Good Ending 1，并解锁春原兄妹光玉。',
    },
    en: {
      safeTag: 'Awards Sunohara Siblings Light Orb',
      spoilerNote: 'Your first clear of the Sunohara Siblings route always reaches Good Ending 1 and awards their Light Orb.',
    },
    ja: {
      safeTag: '春原兄妹の光の玉を入手',
      spoilerNote: '春原兄妹ルート初回クリア時は必ずグッドエンド1となり、光の玉を入手できる。',
    },
  },
  sunohara_0570: {
    zh: {
      safeTag: '二周目专属尾声 · 无新增光玉',
      spoilerNote: '已拿到春原兄妹光玉后再次游玩该线时，尾声切换为二周目专属的 Good Ending 2。',
    },
    en: {
      safeTag: 'Alternate epilogue · No extra Light Orb',
      spoilerNote: 'Replaying after earning the Sunohara Light Orb unlocks the repeat-clear Good Ending 2 epilogue.',
    },
    ja: {
      safeTag: '2周目以降の別エピローグ（光の玉なし）',
      spoilerNote: '春原兄妹の光の玉を取得した後に再度クリアすると、2周目専用のグッドエンド2へ変化する。',
    },
  },
  after_story_1180: {
    zh: {
      safeTag: '同栖篇 · 探望父亲分支未化解心结',
      spoilerNote: '在同栖篇拒绝探望父亲或在冲突时挥拳相向，无法跨越父子心结而进入 AFTER STORY Bad Ending。',
    },
    en: {
      safeTag: 'Cohabitation arc · Father visit branch unresolved',
      spoilerNote: 'Skipping the visit to Naoyuki or striking him leaves the rift unresolved and triggers AFTER STORY Bad Ending.',
    },
    ja: {
      safeTag: '同棲編・父親を訪ねる分岐で和解失敗',
      spoilerNote: '父親を訪ねないか殴りかかる選択をすると、父子の確執が残ったままバッドエンドになる。',
    },
  },
  after_story_1740: {
    zh: {
      safeTag: '集齐 13 颗光玉 · 终章真结局',
      spoilerNote: '集齐全部 13 颗光玉后触发「小镇的奇迹」，跨越悲剧重回坡道与渚、汐重逢的真正大结局。',
    },
    en: {
      safeTag: 'Requires 13 Light Orbs · Grand True Ending',
      spoilerNote: 'Collecting all 13 Light Orbs triggers the Miracle of the Town, rewriting tragedy into the true reunion with Nagisa and Ushio.',
    },
    ja: {
      safeTag: '光の玉13個必須・グランドトゥルーエンド',
      spoilerNote: '光の玉を13個すべて集めることで「町の奇跡」が起こり、渚と汐と再び歩み出す真の結末へ至る。',
    },
  },
  after_story_1860: {
    zh: {
      safeTag: 'AFTER STORY 后段隐藏终章分支',
      spoilerNote: '「汐 Ending」：在未集齐 13 颗光玉的常规一周目 AFTER STORY 末尾，朋也与女儿汐相依为命后在雪地中迎来的泪目结局，亦是通往真结局的前置必经篇章。',
    },
    en: {
      safeTag: 'AFTER STORY late-game hidden ending branch',
      spoilerNote: '“Ushio Ending”: The heartbreaking first-clear AFTER STORY ending with Tomoya and his daughter Ushio in the snow—a pivotal step before collecting all 13 Light Orbs for the True Ending.',
    },
    ja: {
      safeTag: 'AFTER STORY 終盤の隠しエンディング分岐',
      spoilerNote: '「汐エンド」：光の玉13個未達の通常 AFTER STORY 終盤、朋也と娘・汐の旅路の果てに迎える切ない結末であり、トゥルーエンドへの重要な通過点。',
    },
  },
}

/** Nodes whose titles reveal late AFTER STORY spoilers when Spoiler Shield is ON. */
const SPOILER_MASKED_NODES: Record<string, Record<LangKey, string>> = {
  after_story_1750: {
    zh: '终盘分支',
    en: 'Late Branch',
    ja: '終盤分岐',
  },
  after_story_1860: {
    zh: 'AFTER STORY 隐藏结局（剧透已保护）',
    en: 'AFTER STORY Hidden Ending (Spoiler Protected)',
    ja: 'AFTER STORY 隠しエンド（ネタバレ保護中）',
  },
  after_story_1760: {
    zh: 'AFTER STORY 隐藏光玉（剧透已保护）',
    en: 'AFTER STORY Hidden Light Orb (Spoiler Protected)',
    ja: 'AFTER STORY 隠し光の玉（ネタバレ保護中）',
  },
  after_story_1830: {
    zh: 'AFTER STORY 后段光玉 A（剧透已保护）',
    en: 'AFTER STORY Late Light Orb A (Spoiler Protected)',
    ja: 'AFTER STORY 終盤の光の玉 A（ネタバレ保護中）',
  },
  after_story_1840: {
    zh: 'AFTER STORY 后段光玉 B（剧透已保护）',
    en: 'AFTER STORY Late Light Orb B (Spoiler Protected)',
    ja: 'AFTER STORY 終盤の光の玉 B（ネタバレ保護中）',
  },
}

export function getEndingMeta(nodeId: string, lang: Lang): EndingMetaEntry | undefined {
  return ENDING_META[nodeId]?.[LANG_KEY[lang]]
}

export function isSpoilerMaskedTitle(nodeId: string, spoilerShield: boolean, revealed?: ReadonlySet<string>): boolean {
  if (!spoilerShield) return false
  if (revealed?.has(nodeId)) return false
  return Boolean(SPOILER_MASKED_NODES[nodeId])
}

export function maskNodeTitle(
  nodeId: string,
  originalTitle: string,
  lang: Lang,
  spoilerShield: boolean,
  revealed?: ReadonlySet<string>,
): string {
  if (!isSpoilerMaskedTitle(nodeId, spoilerShield, revealed)) return originalTitle
  return SPOILER_MASKED_NODES[nodeId][LANG_KEY[lang]]
}
