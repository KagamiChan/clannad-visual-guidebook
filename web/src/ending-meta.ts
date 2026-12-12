import type { Lang, LangKey } from './language'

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
      safeTag: '4/23 · 春原的新点子',
      spoilerNote: '赞同春原的提议，进入禁断路线结局。',
    },
    en: {
      safeTag: 'Apr 23 · Sunohara’s idea',
      spoilerNote: 'Go along with Sunohara’s idea to reach the Forbidden Route Ending.',
    },
    ja: {
      safeTag: '4/23・春原の思いつき',
      spoilerNote: '春原の提案に乗ると禁断ルートエンドへ。',
    },
  },
  apr26_0140: {
    zh: {
      safeTag: '4/18 · 转身离开',
      spoilerNote: '4月18日见风子雕刻时选「转身离开」，4月24日面对渚选「保持这样」。4月26日无法进入风子线，进入渚 Bad Ending。',
    },
    en: {
      safeTag: 'Apr 18 · Leave',
      spoilerNote: 'Choose “Leave” as Fuko carves on April 18 and “Stay like this” with Nagisa on April 24. On April 26 you miss Fuko’s route and reach Nagisa’s Bad Ending.',
    },
    ja: {
      safeTag: '4/18・立ち去る',
      spoilerNote: '4月18日に風子の彫刻を見て「立ち去る」、4月24日に渚に「そのままでいる」。4月26日に風子ルートに入れず、渚バッドエンドへ。',
    },
  },
  apr26_0220: {
    zh: {
      safeTag: '4/26 · 幽灵传闻',
      spoilerNote: '4月18日看风子雕刻时选「再看一下」，4月24日面对渚选「保持这样」，4月26日选「没兴趣」。错过风子线，进入渚 Bad Ending。',
    },
    en: {
      safeTag: 'Apr 26 · Ghost rumor',
      spoilerNote: "Choose “I'll watch her just a bit more” with Fuko on April 18, “Stay like this” with Nagisa on April 24 and “I'm not interested” on April 26. You miss Fuko’s route and reach Nagisa’s Bad Ending.",
    },
    ja: {
      safeTag: '4/26・幽霊の噂',
      spoilerNote: '4月18日に風子の彫刻を「もう少し見ている」、4月24日に渚に「そのままでいる」、4月26日に「興味ない」。風子ルートに入れず、渚バッドエンドへ。',
    },
  },
  fujibayashi_0670: {
    zh: {
      safeTag: '5/7 · 中庭',
      spoilerNote: '若走到5月7日，选「转身离开」，或选「冲出去」但未通过4月28日的发型偏好、5月3日的建议、4日的宝石或5日的吻中任一判定，5月13日进入公共 Bad Ending 1。',
    },
    en: {
      safeTag: 'May 7 · Courtyard',
      spoilerNote: 'If you reach May 7, “Walk away” leads to Common Bad Ending 1 on May 13. So does “Run out” if you miss any check on April 28 (hair), May 3 (suggestion), May 4 (gem) or May 5 (kiss).',
    },
    ja: {
      safeTag: '5/7・中庭',
      spoilerNote: '5月7日まで進んで「立ち去る」と5月13日に共通バッドエンド1。「飛び出す」でも4月28日の髪型、5月3日の提案、4日の誕生石、5日のキスの条件を一つでも外すと同じ結末に。',
    },
  },
  fujibayashi_0140: {
    zh: {
      safeTag: '4/26 · 椋的提问',
      spoilerNote: '拒绝椋的告白，进入公共 Bad Ending 2。',
    },
    en: {
      safeTag: 'Apr 26 · Ryou’s question',
      spoilerNote: 'Turn down Ryou’s confession to reach Common Bad Ending 2.',
    },
    ja: {
      safeTag: '4/26・椋への返事',
      spoilerNote: '椋の告白を断ると共通バッドエンド2へ。',
    },
  },
  fujibayashi_0060: {
    zh: {
      safeTag: '4/25 · 校门口的约定',
      spoilerNote: '放学后找地方消磨时间，进入公共 Bad Ending 3。',
    },
    en: {
      safeTag: 'Apr 25 · School gate',
      spoilerNote: 'Choose “Kill time somewhere” after school to reach Common Bad Ending 3.',
    },
    ja: {
      safeTag: '4/25・校門の約束',
      spoilerNote: '放課後にどこかで暇をつぶすと共通バッドエンド3へ。',
    },
  },
  fujibayashi_0490: {
    zh: {
      safeTag: '5/5 · 椋的分支',
      spoilerNote: '选短发、坦桑石和亲吻椋，可在5月7日前达成椋 Good Ending。',
    },
    en: {
      safeTag: 'May 5 · Ryou’s choice',
      spoilerNote: 'Short hair, Tanzanite and kissing Ryou lead to Ryou’s Good Ending before May 7.',
    },
    ja: {
      safeTag: '5/5・椋の分岐',
      spoilerNote: 'ショートヘア、タンザナイト、椋とのキスの条件を満たすと5月7日を待たずに椋グッドエンドへ。',
    },
  },
  fujibayashi_0680: {
    zh: {
      safeTag: '5/7 · 杏的分支',
      spoilerNote: '选「冲出去」并通过此前四项判定，获得杏的光玉。',
    },
    en: {
      safeTag: 'May 7 · Kyou’s choice',
      spoilerNote: 'Choose “Run out” and pass all four earlier checks to earn Kyou’s Light Orb.',
    },
    ja: {
      safeTag: '5/7・杏の分岐',
      spoilerNote: '「飛び出す」を選び、それまでの条件を四つとも満たすと杏の光の玉を入手。',
    },
  },
  gunfight_0470: {
    zh: {
      safeTag: '4/24 · 便当 A',
      spoilerNote: '没有拒绝杏下次再做便当的提议，进入公共 Bad Ending 1。',
    },
    en: {
      safeTag: 'Apr 24 · Lunch A',
      spoilerNote: 'You didn’t decline Kyou’s offer to make another lunch. This leads to Common Bad Ending 1.',
    },
    ja: {
      safeTag: '4/24・弁当A',
      spoilerNote: '杏がまた弁当を作るという申し出を断っていなければ共通バッドエンド1へ。',
    },
  },
  gunfight_0450: {
    zh: {
      safeTag: '4/24 · 便当 B',
      spoilerNote: '拒绝杏下次再做便当的提议，进入有杏出场的公共 Bad Ending 2。',
    },
    en: {
      safeTag: 'Apr 24 · Lunch B',
      spoilerNote: 'Decline Kyou’s offer to make another lunch to see her scene in Common Bad Ending 2.',
    },
    ja: {
      safeTag: '4/24・弁当B',
      spoilerNote: '杏がまた弁当を作るという申し出を断ると、杏が登場する共通バッドエンド2へ。',
    },
  },
  gunfight_0760: {
    zh: {
      safeTag: '4/28 · 两项招募',
      spoilerNote: '4月28日阻止春原强拉风子入队，并演戏邀请芳野，4月29日赢得业余棒球赛。',
    },
    en: {
      safeTag: 'Apr 28 · Both recruits',
      spoilerNote: 'Stop Sunohara from pressuring Fuko and put on an act to recruit Yoshino on April 28 to win on April 29.',
    },
    ja: {
      safeTag: '4/28・勧誘二つ',
      spoilerNote: '4月28日に春原が風子を無理に誘うのを止め、芝居を打って芳野を誘うと4月29日の試合に勝利。',
    },
  },
  gunfight_0770: {
    zh: {
      safeTag: '4/28 · 春原的选择',
      spoilerNote: '只满足阻止春原的条件，4月29日输 1 分。4月18日转身离开或不邀请风子，4月28日就不会出现阻止春原的选项。4月20日拒绝帮忙则无法邀请芳野。',
    },
    en: {
      safeTag: 'Apr 28 · Sunohara’s choice',
      spoilerNote: 'Only the check for stopping Sunohara passes. You lose by one run on April 29. On April 28 the Sunohara choice is skipped if you chose “Leave” on April 18 or declined Fuko. “Refuse” on April 20 skips Yoshino’s invitation.',
    },
    ja: {
      safeTag: '4/28・春原の分岐',
      spoilerNote: '春原を止める条件だけを満たすと4月29日に1点差で敗れる。4月18日に「立ち去る」を選ぶか風子を誘わなければ、4月28日に春原を止める選択肢は出ない。4月20日に手伝いを断ると芳野を誘えない。',
    },
  },
  gunfight_0780: {
    zh: {
      safeTag: '4/28 · 芳野分支',
      spoilerNote: '只满足邀请芳野的条件，4月29日输 2 分。4月18日转身离开或不邀请风子，4月28日就不会出现阻止春原的选项。4月20日拒绝帮忙则无法邀请芳野。',
    },
    en: {
      safeTag: 'Apr 28 · Yoshino’s choice',
      spoilerNote: 'Only the Yoshino recruitment check passes. You lose by two runs on April 29. On April 28 the Sunohara choice is skipped if you chose “Leave” on April 18 or declined Fuko. “Refuse” on April 20 skips Yoshino’s invitation.',
    },
    ja: {
      safeTag: '4/28・芳野の分岐',
      spoilerNote: '芳野を誘う条件だけを満たすと4月29日に2点差で敗れる。4月18日に「立ち去る」を選ぶか風子を誘わなければ、4月28日に春原を止める選択肢は出ない。4月20日に手伝いを断ると芳野を誘えない。',
    },
  },
  gunfight_0830: {
    zh: {
      safeTag: '4/15 · 没去中庭',
      spoilerNote: '4月15日没去中庭，4月28日两项条件均未满足，4月29日比赛中断（版本 1）。4月18日转身离开或不邀请风子，4月28日就不会出现阻止春原的选项。4月20日拒绝帮忙则无法邀请芳野。',
    },
    en: {
      safeTag: 'Apr 15 · Skipped courtyard',
      spoilerNote: 'If you skipped the courtyard on April 15 and neither April 28 check passes, the April 29 game is called off (version 1). On April 28 the Sunohara choice is skipped if you chose “Leave” on April 18 or declined Fuko. “Refuse” on April 20 skips Yoshino’s invitation.',
    },
    ja: {
      safeTag: '4/15・中庭に行かない',
      spoilerNote: '4月15日に中庭へ行かず、4月28日の条件をどちらも満たさないと4月29日に試合中断（1）。4月18日に「立ち去る」を選ぶか風子を誘わなければ、4月28日に春原を止める選択肢は出ない。4月20日に手伝いを断ると芳野を誘えない。',
    },
  },
  gunfight_0810: {
    zh: {
      safeTag: '4/15 · 去了中庭',
      spoilerNote: '4月15日去了中庭，4月28日两项条件均未满足，4月29日比赛中断（版本 2）。4月18日转身离开或不邀请风子，4月28日就不会出现阻止春原的选项。4月20日拒绝帮忙则无法邀请芳野。',
    },
    en: {
      safeTag: 'Apr 15 · Visited courtyard',
      spoilerNote: 'If you went to the courtyard on April 15 and neither April 28 check passes, the April 29 game is called off (version 2). On April 28 the Sunohara choice is skipped if you chose “Leave” on April 18 or declined Fuko. “Refuse” on April 20 skips Yoshino’s invitation.',
    },
    ja: {
      safeTag: '4/15・中庭に行く',
      spoilerNote: '4月15日に中庭へ行き、4月28日の条件をどちらも満たさないと4月29日に試合中断（2）。4月18日に「立ち去る」を選ぶか風子を誘わなければ、4月28日に春原を止める選択肢は出ない。4月20日に手伝いを断ると芳野を誘えない。',
    },
  },
  kappei_0250: {
    zh: {
      safeTag: '4/20 · 芳野的请求',
      spoilerNote: '没有帮芳野干活，进入公共 Bad Ending 1。',
    },
    en: {
      safeTag: 'Apr 20 · Yoshino’s request',
      spoilerNote: 'Without helping Yoshino on April 20, you reach Common Bad Ending 1.',
    },
    ja: {
      safeTag: '4/20・芳野の頼み',
      spoilerNote: '4月20日に芳野を手伝わないと共通バッドエンド1へ。',
    },
  },
  kappei_0260: {
    zh: {
      safeTag: '分支 2 · 住处',
      spoilerNote: '放弃帮胜平找住处，进入公共 Bad Ending 2。',
    },
    en: {
      safeTag: 'Branch 2 · Lodging',
      spoilerNote: 'You give up on finding Kappei a place to stay and reach Common Bad Ending 2.',
    },
    ja: {
      safeTag: '分岐2・宿探し',
      spoilerNote: '勝平の宿探しを諦めると共通バッドエンド2へ。',
    },
  },
  kappei_0270: {
    zh: {
      safeTag: '芳野与住处',
      spoilerNote: '4月20日帮助芳野，再帮胜平找住处。',
    },
    en: {
      safeTag: 'Yoshino and lodging',
      spoilerNote: 'Help Yoshino on April 20 and find Kappei a place to stay.',
    },
    ja: {
      safeTag: '芳野と宿探し',
      spoilerNote: '4月20日に芳野を手伝い、勝平の泊まる場所を探す。',
    },
  },
  kotomi_0890: {
    zh: {
      safeTag: '4/30 · 看看情况',
      spoilerNote: '5月4日先检查4月30日的选择，再看5月3日。「看看情况」在第一项就进入 Bad Ending 1。',
    },
    en: {
      safeTag: 'Apr 30 · Keep watching',
      spoilerNote: 'On May 4 the game checks April 30 before May 3. “Keep watching” on April 30 leads to Bad Ending 1 at the first check.',
    },
    ja: {
      safeTag: '4/30・様子を見る',
      spoilerNote: '5月4日に4月30日、5月3日の順に判定。4月30日に「様子を見る」を選んでいると最初の判定でバッドエンド1へ。',
    },
  },
  kotomi_0900: {
    zh: {
      safeTag: '5/3 · 绅士的提问',
      spoilerNote: '5月4日通过4月30日的判定后，若5月3日回答「只是普通朋友」，进入 Bad Ending 2。',
    },
    en: {
      safeTag: 'May 3 · The gentleman’s question',
      spoilerNote: "On May 4, after the April 30 check passes, “She's just a friend” on May 3 leads to Bad Ending 2.",
    },
    ja: {
      safeTag: '5/3・紳士の質問',
      spoilerNote: '5月4日に4月30日の条件を満たし、5月3日に「ただの友人です」と答えているとバッドエンド2へ。',
    },
  },
  kotomi_0910: {
    zh: {
      safeTag: '分支 3 · 约会',
      spoilerNote: '杏等人出现后坚持两人单独约会，进入 Bad Ending 3。',
    },
    en: {
      safeTag: 'Branch 3 · Date',
      spoilerNote: 'Insist on a date for two when Kyou and the others arrive to reach Bad Ending 3.',
    },
    ja: {
      safeTag: '分岐3・デート',
      spoilerNote: '杏たちが来ても二人きりのデートにこだわるとバッドエンド3へ。',
    },
  },
  kotomi_0920: {
    zh: {
      safeTag: '分支 4 · 绅士的嘱托',
      spoilerNote: '选「还是算了」，或选「向她告白」后好感度 +1 仍不超过 5，绅士就会提出嘱托。把他的话告诉琴美，进入 Bad Ending 4。',
    },
    en: {
      safeTag: 'Branch 4 · The request',
      spoilerNote: "“Don't do it” always opens the gentleman’s request. “Confess” adds 1 first and opens it only at 5 or less. Tell Kotomi what he said to reach Bad Ending 4.",
    },
    ja: {
      safeTag: '分岐4・紳士の頼み',
      spoilerNote: '「やめておく」か、「告白する」で好感度が1上がっても5以下なら紳士の頼みが発生。ことみに伝えるとバッドエンド4へ。',
    },
  },
  kotomi_0930: {
    zh: {
      safeTag: '分支 5 · 庭院（1）',
      spoilerNote: '第一次整理庭院时选「停手」，进入 Bad Ending 5。',
    },
    en: {
      safeTag: 'Branch 5 · Garden (1)',
      spoilerNote: 'The first “Quit” in the garden leads to Bad Ending 5.',
    },
    ja: {
      safeTag: '分岐5・庭（1）',
      spoilerNote: '庭の手入れで最初の「やめる」を選ぶとバッドエンド5へ。',
    },
  },
  kotomi_0940: {
    zh: {
      safeTag: '分支 6 · 庭院（2）',
      spoilerNote: '选“告诉她「只能放弃了」”或稍后在深夜选「停手」，进入 Bad Ending 6。',
    },
    en: {
      safeTag: 'Branch 6 · Garden (2)',
      spoilerNote: 'Choose “Tell them they have to give up” or the later “Quit” at night to reach Bad Ending 6.',
    },
    ja: {
      safeTag: '分岐6・庭（2）',
      spoilerNote: '「あきらめるしかない」と言うか、深夜に「やめる」を選ぶとバッドエンド6へ。',
    },
  },
  kotomi_0950: {
    zh: {
      safeTag: '庭院 · 继续',
      spoilerNote: '坚持整理庭院，达成琴美 Good Ending 并获得光玉。',
    },
    en: {
      safeTag: 'Garden · Continue',
      spoilerNote: 'Finish the garden sequence for Kotomi’s Good Ending and her Light Orb.',
    },
    ja: {
      safeTag: '庭・続行',
      spoilerNote: '庭の手入れを最後まで続けるとことみグッドエンドで光の玉を入手。',
    },
  },
  nagisa_1330: {
    zh: {
      safeTag: '4/29 · 渚独自去见芽衣',
      spoilerNote: '4月26日让渚独自去见芽衣，4月28日练习时选「想想办法」。4月29日许愿还须已达成风子 Good 或 True Ending、持有至少 1 颗光玉且此前未许过愿。',
    },
    en: {
      safeTag: 'Apr 29 · Nagisa goes alone',
      spoilerNote: 'Send Nagisa to see Mei alone on April 26. Choose “Figure out a way around it” at practice on April 28. The April 29 wish also requires Fuko’s Good or True Ending, at least 1 Light Orb held and no previous wish for Fuko.',
    },
    ja: {
      safeTag: '4/29・渚が一人で行く',
      spoilerNote: '4月26日に渚を一人で芽衣に会いに行かせ、4月28日の練習で「対策を練る」。4月29日に願うには風子グッドエンドかトゥルーエンド達成済み、光の玉を1個以上所持、風子のためにまだ願っていないことが必要。',
    },
  },
  nagisa_1360: {
    zh: {
      safeTag: '4/29 · 陪渚去见芽衣',
      spoilerNote: '4月26日陪渚去见芽衣，4月27日帮忙看店，4月28日让渚陪芽衣玩。4月29日许愿还须已达成风子 Good 或 True Ending、持有至少 1 颗光玉且此前未许过愿。',
    },
    en: {
      safeTag: 'Apr 29 · Accompany Nagisa',
      spoilerNote: 'Go with Nagisa to see Mei on April 26. Help at the bakery on April 27 and have Nagisa play with Mei on April 28. The April 29 wish also requires Fuko’s Good or True Ending, at least 1 Light Orb held and no previous wish for Fuko.',
    },
    ja: {
      safeTag: '4/29・渚と一緒に行く',
      spoilerNote: '4月26日に渚と芽衣に会いに行き、4月27日に店を手伝い、4月28日に渚に芽衣と遊んでもらう。4月29日に願うには風子グッドエンドかトゥルーエンド達成済み、光の玉を1個以上所持、風子のためにまだ願っていないことが必要。',
    },
  },
  nagisa_1700: {
    zh: {
      safeTag: '4/29 · 面包店 A',
      spoilerNote: '4月29日下午没在古河面包店前遇见公子，4月30日输掉3对3篮球赛，进入渚 Bad Ending 1。',
    },
    en: {
      safeTag: 'Apr 29 · Bakery A',
      spoilerNote: 'Miss Kouko outside Furukawa Bakery on the afternoon of April 29 and lose the 3-on-3 basketball game on April 30 to reach Nagisa’s Bad Ending 1.',
    },
    ja: {
      safeTag: '4/29・パン屋A',
      spoilerNote: '4月29日午後に古河パンの前で公子に会わず、4月30日の3対3バスケに負けると渚バッドエンド1へ。',
    },
  },
  nagisa_1710: {
    zh: {
      safeTag: '4/29 · 面包店 B',
      spoilerNote: '4月29日下午在古河面包店前遇见公子，4月30日输掉3对3篮球赛，进入幸村 Good Ending。',
    },
    en: {
      safeTag: 'Apr 29 · Bakery B',
      spoilerNote: 'Meet Kouko outside Furukawa Bakery on the afternoon of April 29 and lose the 3-on-3 basketball game on April 30 to reach Koumura’s Good Ending.',
    },
    ja: {
      safeTag: '4/29・パン屋B',
      spoilerNote: '4月29日午後に古河パンの前で公子に会い、4月30日の3対3バスケに負けると幸村グッドエンドへ。',
    },
  },
  nagisa_1990: {
    zh: {
      safeTag: '分支 2 · 回答秋生',
      spoilerNote: '对秋生说「你是个不称职的父亲」，进入渚 Bad Ending 2。',
    },
    en: {
      safeTag: 'Branch 2 · Reply to Akio',
      spoilerNote: "Tell Akio “You're a failure as a father” to reach Nagisa’s Bad Ending 2.",
    },
    ja: {
      safeTag: '分岐2・秋生への返事',
      spoilerNote: '秋生に「あんたは父親としては失格だ」と言うと渚バッドエンド2へ。',
    },
  },
  nagisa_2000: {
    zh: {
      safeTag: '分支 3 · 学园祭',
      spoilerNote: '渚在舞台上哭泣时选「静静看着」，进入渚 Bad Ending 3。',
    },
    en: {
      safeTag: 'Branch 3 · School festival',
      spoilerNote: 'Choose “Watch silently” when Nagisa cries on stage to reach Nagisa’s Bad Ending 3.',
    },
    ja: {
      safeTag: '分岐3・学園祭',
      spoilerNote: '舞台で泣く渚を「黙って見ている」と渚バッドエンド3へ。',
    },
  },
  nagisa_2010: {
    zh: {
      safeTag: '学园祭 · 大喊',
      spoilerNote: '渚在舞台上哭泣时选「大喊」，进入渚 Good Ending。',
    },
    en: {
      safeTag: 'Festival · Yell',
      spoilerNote: 'Choose “Yell” when Nagisa cries on stage to reach Nagisa’s Good Ending.',
    },
    ja: {
      safeTag: '学園祭・叫ぶ',
      spoilerNote: '舞台で泣く渚に「叫ぶ」を選ぶと渚グッドエンドへ。',
    },
  },
  yukine_0600: {
    zh: {
      safeTag: '分支 1 · 消除疲劳的咒语',
      spoilerNote: '在消除疲劳的咒语中叫醒有纪宁，或稍后回答「不是」，进入公共 Bad Ending 1。',
    },
    en: {
      safeTag: 'Branch 1 · Fatigue spell',
      spoilerNote: "Wake Yukine during the fatigue spell or answer “It's not all right” later to reach Common Bad Ending 1.",
    },
    ja: {
      safeTag: '分岐1・疲れを取るおまじない',
      spoilerNote: 'おまじない中に有紀寧を起こすか、その後「よくない」と答えると共通バッドエンド1へ。',
    },
  },
  yukine_0610: {
    zh: {
      safeTag: '分支 2 · 复杂的心情',
      spoilerNote: '在「复杂的心情」叫醒有纪宁，进入公共 Bad Ending 2。',
    },
    en: {
      safeTag: 'Branch 2 · Mixed feelings',
      spoilerNote: 'Wake Yukine during “Mixed feelings” to reach Common Bad Ending 2.',
    },
    ja: {
      safeTag: '分岐2・複雑な気持ち',
      spoilerNote: '「複雑な気持ち」で有紀寧を起こすと共通バッドエンド2へ。',
    },
  },
  yukine_0620: {
    zh: {
      safeTag: '复杂的心情 · 继续睡',
      spoilerNote: '让有纪宁继续睡，进入有纪宁 Good Ending。',
    },
    en: {
      safeTag: 'Mixed feelings · Let her sleep',
      spoilerNote: 'Let Yukine sleep during “Mixed feelings” to reach her Good Ending.',
    },
    ja: {
      safeTag: '複雑な気持ち・寝かせる',
      spoilerNote: '「複雑な気持ち」で有紀寧を寝かせておくとグッドエンドへ。',
    },
  },
  fuuko_0140: {
    zh: {
      safeTag: '4/26 · 是否帮助风子',
      spoilerNote: '决定不帮风子，进入公共 Bad Ending。',
    },
    en: {
      safeTag: 'Apr 26 · Helping Fuko',
      spoilerNote: 'Choose “Not help her” to reach the Common Bad Ending on Fuko’s route.',
    },
    ja: {
      safeTag: '4/26・風子の手伝い',
      spoilerNote: '風子を手伝わないと共通バッドエンドへ。',
    },
  },
  fuuko_1700: {
    zh: {
      safeTag: '夜晚的宿舍（1）· 亲吻',
      spoilerNote: '4月23日、24日或25日至少在走廊叫住风子一次，4月24日对渚选「保持这样」。5月11日选「接替他背」，再在宿舍亲吻风子。',
    },
    en: {
      safeTag: 'Dorm (1) · Kiss',
      spoilerNote: 'Call out to Fuko in the hall on April 23, 24 or 25. Choose “Stay like this” with Nagisa on April 24, then “Be THE man” on May 11 and kiss Fuko at the dorm.',
    },
    ja: {
      safeTag: '夜の寮（1）・キス',
      spoilerNote: '4月23日・24日・25日のいずれかに廊下で風子に声をかけ、4月24日に渚に「そのままでいる」。5月11日に「代わる」を選び、寮で風子にキスする。',
    },
  },
  fuuko_1850: {
    zh: {
      safeTag: '5/11 · 背风子与宿舍选项',
      spoilerNote: '没在走廊叫住过风子、5月11日选「交给大叔」或在宿舍选「快从我身上下来」，都会进入风子 Bad Ending。',
    },
    en: {
      safeTag: 'May 11 · Carry and dorm choices',
      spoilerNote: 'Missing every hallway call, choosing “Leave it to the old man” on May 11 or choosing “Just get off me already” at the dorm leads to Fuko’s Bad Ending.',
    },
    ja: {
      safeTag: '5/11・おんぶと寮の選択',
      spoilerNote: '廊下で一度も声をかけない、5月11日に「オッサンに任せておく」、寮で「とっととどいてくれ」のいずれかで風子バッドエンドへ。',
    },
  },
  fuuko_1860: {
    zh: {
      safeTag: '4/24 · 保持这样',
      spoilerNote: '4月23日、24日或25日至少在走廊叫住风子一次。4月24日对渚选「保持这样」，5月11日选「接替他背」，再在宿舍（1）选「可以保持这样吗？」。',
    },
    en: {
      safeTag: 'Apr 24 · Stay like this',
      spoilerNote: 'Call out to Fuko in the hall at least once on April 23, 24 or 25. Choose “Stay like this” with Nagisa on April 24, “Be THE man” on May 11 and “Can we stay like this?” at the dorm (1).',
    },
    ja: {
      safeTag: '4/24・そのままでいる',
      spoilerNote: '4月23日・24日・25日のいずれかに廊下で風子に声をかける。4月24日に渚に「そのままでいる」、5月11日に「代わる」、夜の寮（1）で「このままでいてもいいか？」を選ぶ。',
    },
  },
  fuuko_1870: {
    zh: {
      safeTag: '4/24 · 抱住她',
      spoilerNote: '4月23日或24日至少在走廊叫住风子一次。4月24日对渚选「抱住她」，5月11日选「接替他背」，再在宿舍（2）选「可以保持这样吗？」。',
    },
    en: {
      safeTag: 'Apr 24 · Embrace her',
      spoilerNote: 'Call out to Fuko in the hall at least once on April 23 or 24. Choose “Embrace her” with Nagisa on April 24, “Be THE man” on May 11 and “Can we stay like this?” at the dorm (2).',
    },
    ja: {
      safeTag: '4/24・抱きしめる',
      spoilerNote: '4月23日か24日に廊下で風子に声をかける。4月24日に渚に「抱きしめる」、5月11日に「代わる」、夜の寮（2）で「このままでいてもいいか？」を選ぶ。',
    },
  },
  misae_0140: {
    zh: {
      safeTag: '4/21 · 三次回答',
      spoilerNote: '三次都答对即可通关。美佐枝的光玉要在之后的智代线中获得。',
    },
    en: {
      safeTag: 'Apr 21 · Three answers',
      spoilerNote: 'Get all three answers right to clear Misae’s route. Collect her Light Orb later on Tomoyo’s route.',
    },
    ja: {
      safeTag: '4/21・三つの答え',
      spoilerNote: '三つとも正しく答えると美佐枝ルートクリア。光の玉は後で智代ルートで入手する。',
    },
  },
  misae_0150: {
    zh: {
      safeTag: '4/21 · 第三次回答后',
      spoilerNote: '三次回答中只要有一次答错，第三次回答后就进入公共 Bad Ending。',
    },
    en: {
      safeTag: 'Apr 21 · After answer three',
      spoilerNote: 'Any wrong answer leads to the Common Bad Ending after the third response on Misae’s route.',
    },
    ja: {
      safeTag: '4/21・三つ目の回答後',
      spoilerNote: '美佐枝への答えを一つでも間違えると、三つ目の回答後に共通バッドエンドへ。',
    },
  },
  sunohara_0560: {
    zh: {
      safeTag: '首次通关春原兄妹线',
      spoilerNote: '首次通关进入 Good Ending 1，获得春原兄妹的光玉。',
    },
    en: {
      safeTag: 'First Sunohara clear',
      spoilerNote: 'Your first clear gives Good Ending 1 and the Sunohara siblings’ Light Orb.',
    },
    ja: {
      safeTag: '春原兄妹ルートの初回クリア',
      spoilerNote: '初回はグッドエンド1で春原兄妹の光の玉を入手。',
    },
  },
  sunohara_0570: {
    zh: {
      safeTag: '再次通关春原兄妹线',
      spoilerNote: '再次通关春原兄妹线时进入 Good Ending 2，不再获得光玉。',
    },
    en: {
      safeTag: 'Repeat Sunohara clear',
      spoilerNote: 'Each subsequent clear gives Good Ending 2 without another Light Orb.',
    },
    ja: {
      safeTag: '春原兄妹ルートの2回目以降のクリア',
      spoilerNote: '2回目以降はグッドエンド2になり、光の玉は増えない。',
    },
  },
  tomoyo_0470: {
    zh: {
      safeTag: '5/5 · 回答与请求',
      spoilerNote: '5月5日的回答或代替春原答应请求，都可能进入智代 Bad Ending。',
    },
    en: {
      safeTag: 'May 5 · Answer and request',
      spoilerNote: 'Tomoyo’s Bad Ending can follow the May 5 answer or accepting the request on Sunohara’s behalf.',
    },
    ja: {
      safeTag: '5/5・返事と頼み',
      spoilerNote: '5月5日の返事、または春原に代わって頼みを引き受けることで智代バッドエンドに分岐する。',
    },
  },
  tomoyo_0950: {
    zh: {
      safeTag: '智代线 · 终盘',
      spoilerNote: '即使没获得美佐枝的光玉，也能通关智代线。',
    },
    en: {
      safeTag: 'Tomoyo · Late route',
      spoilerNote: 'You can clear Tomoyo’s route without collecting Misae’s Light Orb.',
    },
    ja: {
      safeTag: '智代ルート終盤',
      spoilerNote: '美佐枝の光の玉を入手しなくても智代ルートはクリアできる。',
    },
  },
  after_story_0590: {
    zh: {
      safeTag: '至少持有 11 颗光玉',
      spoilerNote: '秋生线要求当前持有至少 11 颗光玉。',
    },
    en: {
      safeTag: 'At least 11 Light Orbs held',
      spoilerNote: 'Akio’s route requires you to hold at least 11 Light Orbs at the bakery check.',
    },
    ja: {
      safeTag: '光の玉の所持数11個以上',
      spoilerNote: '秋生ルートに進むには店番の分岐で光の玉を11個以上持っている必要がある。',
    },
  },
  after_story_1180: {
    zh: {
      safeTag: '同栖篇 · 探望父亲',
      spoilerNote: '不去探望父亲，或探望时选「打上去」，把怒气发泄在墙或窗玻璃上，都会进入 AFTER STORY Bad Ending。',
    },
    en: {
      safeTag: 'Living Together · Visiting Father',
      spoilerNote: 'Skip the visit to Naoyuki or choose “Hit something” during the visit to reach AFTER STORY Bad Ending.',
    },
    ja: {
      safeTag: '同棲編・父親を訪ねる',
      spoilerNote: '父親を訪ねない場合や、訪ねたときに「殴りつける」を選んで壁や窓ガラスに怒りをぶつけた場合は、AFTER STORYのバッドエンドへ。',
    },
  },
  after_story_1740: {
    zh: {
      safeTag: '需持有 13 颗光玉',
      spoilerNote: '诞生篇判定时正好持有 13 颗光玉且未达成过渚的真结局，直接进入「小镇的奇迹」。再次游玩时须选「呼唤」，选「不呼唤」则进入汐结局。',
    },
    en: {
      safeTag: '13 Light Orbs required',
      spoilerNote: 'Hold exactly 13 Light Orbs at the Birth check. If you haven’t seen Nagisa’s True Ending, “The town’s miracle” follows automatically. On replay choose “Call out” for that ending. “Say nothing” leads to Ushio Ending.',
    },
    ja: {
      safeTag: '光の玉13個が必要',
      spoilerNote: '誕生編で光の玉をちょうど13個持ち、渚トゥルーエンド未達ならそのまま「町の奇跡」へ。達成後は「呼ぶ」で再びトゥルーエンド、「呼ばない」で汐エンドへ。',
    },
  },
  after_story_1860: {
    zh: {
      safeTag: '终盘 · 光玉判定',
      spoilerNote: '诞生篇判定时持有不足 13 颗光玉，进入汐结局。达成渚的真结局后再次游玩，即使正好持有 13 颗，选「不呼唤」也会进入汐结局。',
    },
    en: {
      safeTag: 'Late game · Orb check',
      spoilerNote: 'Holding fewer than 13 Light Orbs at the Birth check leads to Ushio Ending. After Nagisa’s True Ending, choosing “Say nothing” on replay leads to Ushio Ending even with exactly 13 Light Orbs.',
    },
    ja: {
      safeTag: '終盤・光の玉の判定',
      spoilerNote: '誕生編で光の玉の所持数が13個未満なら汐エンドへ。渚トゥルーエンド達成後は、ちょうど13個持っていても「呼ばない」を選ぶと汐エンドへ。',
    },
  },
}

/** Nodes whose titles reveal late AFTER STORY spoilers when Spoiler Shield is ON. */
const SPOILER_MASKED_NODES: Record<string, Record<LangKey, string>> = {
  after_story_1610: { zh: '终盘篇章', en: 'Late Arc', ja: '終盤エピソード' },
  after_story_1750: { zh: '终盘分支', en: 'Late Branch', ja: '終盤分岐' },
  after_story_1860: { zh: 'AFTER STORY 隐藏结局', en: 'Hidden Ending', ja: '隠しエンド' },
  after_story_1751: { zh: '尚未获得后段光玉 A', en: 'Late Orb A not yet collected', ja: '後半の光の玉 A が未取得か' },
  after_story_1811: { zh: '尚未获得后段光玉 B', en: 'Late Orb B not yet collected', ja: '後半の光の玉 B が未取得か' },
  after_story_1831: { zh: '尚未获得后段光玉 C', en: 'Late Orb C not yet collected', ja: '後半の光の玉 C が未取得か' },
  after_story_1760: { zh: '后段光玉 A', en: 'Late Orb A', ja: '後半の光の玉 A' },
  after_story_1830: { zh: '后段光玉 B', en: 'Late Orb B', ja: '後半の光の玉 B' },
  after_story_1840: { zh: '后段光玉 C', en: 'Late Orb C', ja: '後半の光の玉 C' },
}

function localeKey(lang: Lang): LangKey {
  return lang === 'zh-CN' ? 'zh' : lang
}

export function getEndingMeta(nodeId: string, lang: Lang): EndingMetaEntry | undefined {
  return ENDING_META[nodeId]?.[localeKey(lang)]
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
  return SPOILER_MASKED_NODES[nodeId][localeKey(lang)]
}
