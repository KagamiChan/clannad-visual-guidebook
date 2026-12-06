import fallbackData from './locales/editorial-fallback.json'

export type Lang = 'zh-CN' | 'en' | 'ja'
export type LangKey = 'zh' | 'en' | 'ja'
export type AuthorEntry = { en: string; ja: string }
export type Editorial = Record<string, AuthorEntry>
export type ChoiceRef = {
  guide?: string | null
  zh?: string | null
  en?: string | null
  ja?: string | null
  nodeId?: string | null
  role?: string | null
}
export type ChoiceLookup = {
  byGuide: Map<string, ChoiceRef[]>
  byNode: Map<string, ChoiceRef>
  byZh: Map<string, ChoiceRef[]>
}

export const LANGS: Lang[] = ['zh-CN', 'en', 'ja']
export const LANG_LABEL: Record<Lang, string> = {
  'zh-CN': '中文',
  en: 'English',
  ja: '日本語',
}
export const LANG_KEY: Record<Lang, LangKey> = { 'zh-CN': 'zh', en: 'en', ja: 'ja' }

const fallback = (fallbackData as { entries: Editorial }).entries

export type Copy = {
  brandSubtitle: string
  menu: string
  searchLabel: string
  searchPlaceholder: string
  progress: string
  language: string
  skip: string
  routes: string
  manualLink: string
  manualTitle: string
  legendKeyLabel: string
  badgeEnter: string
  badgeExit: string
  badgeUntrigger: string
  badgeEnterDesc: string
  badgeExitDesc: string
  badgeUntriggerDesc: string
  arrowsDesc: string
  boardDesc: string
  eventLegendLabel: string
  legendExample: string
  originalContents: string
  credits: string
  pageSuffix: string
  back: string
  routeHighlight: string
  all: string
  jumpBlock: string
  jumpBlockAria: string
  loadingSection: string
  notFound: string
  loadFailed: string
  loadingLayout: string
  chartAria: string
  zoomIn: string
  zoomOut: string
  fit: string
  close: string
  details: string
  progressTitle: string
  progressCount: (count: number) => string
  lightOrbs: string
  specialEvents: string
  eventFlagsLabel: string
  eventActive: string
  eventInactive: string
  walkedNode: string
  locateAttached: string
  goTo: (text: string, page: number) => string
  pageLabel: (page: number) => string
  noteLabel: (number: string) => string
  gameMenuTitle: string
  gameMenuSource: string
  gameMenuOrder: string
  currentMenuTag: string
  scriptNoteTitle: string
  scriptNoteSource: string
  referencedMenuTitle: string
  referencedMenuHint: string
  referencedMenuSource: string
  referencedMenuMissing: string
  historicalMenuTitle: string
  historicalMenuHint: string
  choiceExtra: string
  choiceExit: string
  choiceRetry: string
  choiceConditional: string
  conditionalRetry: string
  menuNoTarget: string
  continueChapter: string
  retryMenu: string
  choiceTarget: string
  menuScene: (scene: string, line: number) => string
  variantsTitle: string
  variantActive: string
  variantReference: string
  resultsCount: (count: number) => string
  resultsCap: (count: number) => string
  noResults: string
  searchIndexLoading: string
  searchIndexError: string
  manualInResults: string
  untranslated: string
  editorialNotice: string
  officialChoice: string
  authorNote: string
  closeLegacy: string
  legacyOpened: (label: string) => string
  loadingPage: string
  kinds: Record<string, string>
  enter: string
  exit: string
  untrigger: string
  blockLabel: string
  visited: string
  noteShort: string
  openComment: string
  jumpToPage: (page: number) => string
  drawerLabel: string
  progressLabel: string
  legendHeader: string
  creditsLogos: Record<string, string>
}

export const UI: Record<Lang, Copy> = {
  'zh-CN': {
    brandSubtitle: '攻略手册',
    menu: '目录',
    searchLabel: '搜索攻略',
    searchPlaceholder: '搜索剧情、选项或注释…',
    progress: '游玩记录',
    language: '语言',
    skip: '跳到正文',
    routes: '路线目录',
    manualLink: '使用指南与原版目录',
    manualTitle: '使用指南',
    legendKeyLabel: '角标与箭头图例',
    badgeEnter: '进入',
    badgeExit: '退出',
    badgeUntrigger: '未触发',
    badgeEnterDesc: '必选，进入该路线',
    badgeExitDesc: '选择后退出该路线',
    badgeUntriggerDesc: '未触发该路线',
    arrowsDesc: '选项箭头按原稿位图显示：→ / ↓（两者均为有效选项）',
    boardDesc: '褐色虚线：Board 入口 / 事件标题关联；旁注直接显示在卡片内',
    eventLegendLabel: '特殊事件亮灰图标图例',
    legendExample: '图例示例注释',
    originalContents: '原版目录',
    credits: '制作人员与版权',
    pageSuffix: '页',
    back: '← 返回上一处',
    routeHighlight: '路线高亮',
    all: '全部',
    jumpBlock: '页内区块',
    jumpBlockAria: '跳转到区块',
    loadingSection: '正在载入章节…',
    notFound: '找不到这个章节',
    loadFailed: '载入失败',
    loadingLayout: '正在排列流程图…',
    chartAria: '章节流程图',
    zoomIn: '放大',
    zoomOut: '缩小',
    fit: '全图',
    close: '关闭详情',
    details: '节点详情',
    progressTitle: '我的进度',
    progressCount: (count) => `已走过 ${count} 个节点`,
    lightOrbs: '光玉',
    specialEvents: '特殊事件',
    eventFlagsLabel: '特殊事件标志',
    eventActive: '已点亮',
    eventInactive: '未点亮',
    walkedNode: '已走过这个节点',
    locateAttached: '定位关联节点',
    goTo: (text, page) => `前往 ${text} · P${page} →`,
    pageLabel: (page) => `P${page}`,
    noteLabel: (number) => `注释 ${number}`,
    gameMenuTitle: '当前实选菜单',
    gameMenuSource: '游戏文本 · Steam',
    gameMenuOrder: '按游戏内顺序',
    currentMenuTag: '当前实选',
    scriptNoteTitle: '剧本校订说明',
    scriptNoteSource: '基于 Steam 脚本',
    referencedMenuTitle: '引用的条件菜单',
    referencedMenuHint: '原稿图未展开的补充证据，不是当前节点当场实选。',
    referencedMenuSource: '引用菜单 · Steam',
    referencedMenuMissing: '此节点引用了条件菜单，但本页数据未附带该菜单。',
    historicalMenuTitle: '历史菜单参考',
    historicalMenuHint: '原稿记录的历史条件，不是当前可选项。',
    choiceExtra: '原稿图未单列',
    choiceExit: '离开菜单',
    choiceRetry: '返回本菜单重试',
    choiceConditional: '条件性返回',
    conditionalRetry: '条件性重试：返回本菜单',
    menuNoTarget: '原稿无对应节点',
    continueChapter: '关闭菜单，继续本章',
    retryMenu: '重试：返回本菜单',
    choiceTarget: '前往该选项节点',
    menuScene: (scene, line) => `场景 ${scene} · 行 ${line}`,
    variantsTitle: '其他参赛伙伴的文案变体',
    variantActive: '当前攻略图',
    variantReference: '同一菜单会随参赛伙伴改变官方文案。',
    resultsCount: (count) => `${count} 条结果`,
    resultsCap: (count) => `（显示前 ${count} 条，请继续输入缩小范围）`,
    noResults: '没有找到匹配的剧情、选项或注释',
    searchIndexLoading: '正在建立检索索引…',
    searchIndexError: '检索索引建立失败',
    manualInResults: '使用指南',
    untranslated: '此条暂无译文，显示中文原文',
    editorialNotice:
      '作者文案的英日译文为编辑翻译，不是官方游戏文本；可玩选项采用 Steam 校准文本。',
    officialChoice: '游戏文本',
    authorNote: '原稿注释',
    closeLegacy: '关闭旧链接提示',
    legacyOpened: (label) => `旧链接「${label}」对应多条路线，已打开第一条：`,
    loadingPage: '正在载入页面…',
    kinds: {
      date: '日期',
      selection: '剧情分支',
      condition: '条件',
      option: '选项',
      block: '区块',
      quit: '终点',
      jump: '跳转',
      title_badge: '事件',
    },
    enter: '进入',
    exit: '退出',
    untrigger: '未触发',
    blockLabel: '区块',
    visited: '✓ 已走过',
    noteShort: '注',
    openComment: '打开注释',
    jumpToPage: (page) => `跳转到第${page}页`,
    drawerLabel: '节点详情',
    progressLabel: '游玩记录',
    legendHeader: '',
    creditsLogos: {
      kami: '神创工程组标志',
      keyfc: 'Key Fans Club 标志',
      clannad: 'CLANNAD 中文化标志',
    },
  },
  en: {
    brandSubtitle: 'Guidebook',
    menu: 'Contents',
    searchLabel: 'Search the guide',
    searchPlaceholder: 'Search scenes, choices or notes…',
    progress: 'Progress',
    language: 'Language',
    skip: 'Skip to content',
    routes: 'Routes',
    manualLink: 'How to use & original contents',
    manualTitle: 'How to Use This Guide',
    legendKeyLabel: 'Badge and arrow legend',
    badgeEnter: 'Enter',
    badgeExit: 'Exit',
    badgeUntrigger: 'Not triggered',
    badgeEnterDesc: 'Required to enter this route',
    badgeExitDesc: 'Choosing it exits this route',
    badgeUntriggerDesc: 'This route was not triggered',
    arrowsDesc: 'Choice arrows follow the original bitmaps: → / ↓ (both are valid choices)',
    boardDesc:
      'Brown dashed line: board entry / event-title link; side notes appear inside the card',
    eventLegendLabel: 'Special-event bright/gray icon legend',
    legendExample: 'Legend example note',
    originalContents: 'Original Contents',
    credits: 'Credits & Copyright',
    pageSuffix: 'p.',
    back: '← Back',
    routeHighlight: 'Highlight route',
    all: 'All',
    jumpBlock: 'Jump to block',
    jumpBlockAria: 'Jump to a block',
    loadingSection: 'Loading chapter…',
    notFound: 'Chapter not found',
    loadFailed: 'Could not load the chapter',
    loadingLayout: 'Laying out the chart…',
    chartAria: 'Chapter flow chart',
    zoomIn: 'Zoom in',
    zoomOut: 'Zoom out',
    fit: 'Fit',
    close: 'Close details',
    details: 'Node details',
    progressTitle: 'My progress',
    progressCount: (count) => `${count} nodes visited`,
    lightOrbs: 'Orbs of light',
    specialEvents: 'Special events',
    eventFlagsLabel: 'Special event flags',
    eventActive: 'lit',
    eventInactive: 'not lit',
    walkedNode: 'Visited this node',
    locateAttached: 'Locate linked node',
    goTo: (text, page) => `Go to ${text} · p.${page} →`,
    pageLabel: (page) => `p.${page}`,
    noteLabel: (number) => `Note ${number}`,
    gameMenuTitle: 'Current live menu',
    gameMenuSource: 'Game text · Steam',
    gameMenuOrder: 'In game order',
    currentMenuTag: 'Current',
    scriptNoteTitle: 'Script correction note',
    scriptNoteSource: 'Based on the Steam script',
    referencedMenuTitle: 'Referenced conditional menu',
    referencedMenuHint:
      'Supplementary evidence for a menu not expanded in the guide; not a live choice at this node.',
    referencedMenuSource: 'Referenced menu · Steam',
    referencedMenuMissing:
      'This node references a conditional menu, but this page payload does not include it.',
    historicalMenuTitle: 'Historical menu reference',
    historicalMenuHint:
      'A historical condition recorded in the manuscript; not a current choice.',
    choiceExtra: 'Not drawn as a separate card',
    choiceExit: 'Leaves the menu',
    choiceRetry: 'Returns to this menu',
    choiceConditional: 'Conditional return',
    conditionalRetry: 'Conditional retry: return to this menu',
    menuNoTarget: 'No matching manuscript node',
    continueChapter: 'Close the menu and continue',
    retryMenu: 'Retry: return to this menu',
    choiceTarget: 'Go to this choice node',
    menuScene: (scene, line) => `Scene ${scene} · line ${line}`,
    variantsTitle: 'Other teammate variants',
    variantActive: 'Drawn in this guide',
    variantReference: 'The official wording changes with the invited teammate.',
    resultsCount: (count) => `${count} results`,
    resultsCap: (count) => ` (showing first ${count}; keep typing to narrow)`,
    noResults: 'No matching scenes, choices or notes',
    searchIndexLoading: 'Building search index…',
    searchIndexError: 'Could not build the search index',
    manualInResults: 'How to use this guide',
    untranslated: 'No translation yet; showing the Chinese original',
    editorialNotice:
      'English and Japanese translations of author copy are editorial, not official game text. Playable choices use calibrated Steam text.',
    officialChoice: 'Game text',
    authorNote: 'Manuscript note',
    closeLegacy: 'Close retired-link notice',
    legacyOpened: (label) => `The retired link “${label}” matches several routes; opened the first:`,
    loadingPage: 'Loading page…',
    kinds: {
      date: 'Date',
      selection: 'Branch',
      condition: 'Condition',
      option: 'Choice',
      block: 'Block',
      quit: 'End',
      jump: 'Jump',
      title_badge: 'Event',
    },
    enter: 'Enter',
    exit: 'Exit',
    untrigger: 'Not triggered',
    blockLabel: 'Block',
    visited: '✓ Visited',
    noteShort: 'Note',
    openComment: 'Open note',
    jumpToPage: (page) => `Jump to page ${page}`,
    drawerLabel: 'Node details',
    progressLabel: 'Progress',
    legendHeader: '',
    creditsLogos: {
      kami: 'KamiKey logo',
      keyfc: 'Key Fans Club logo',
      clannad: 'CLANNAD Chinese localization logo',
    },
  },
  ja: {
    brandSubtitle: '攻略ガイド',
    menu: '目次',
    searchLabel: '攻略を検索',
    searchPlaceholder: '場面・選択肢・注釈を検索…',
    progress: 'プレイ記録',
    language: '言語',
    skip: '本文へ',
    routes: 'ルート',
    manualLink: '使い方・原版目次',
    manualTitle: '本書の使い方',
    legendKeyLabel: '角標と矢印の凡例',
    badgeEnter: '進入',
    badgeExit: '退出',
    badgeUntrigger: '未発生',
    badgeEnterDesc: 'このルートに入る必須選択',
    badgeExitDesc: '選ぶとこのルートから外れる',
    badgeUntriggerDesc: 'このルートは未発生',
    arrowsDesc: '選択肢の矢印は原稿のビットマップどおり：→ / ↓（どちらも有効な選択）',
    boardDesc: '茶色の破線：ボード入口／イベント見出しの関連。傍注はカード内に表示',
    eventLegendLabel: '特殊イベントの明暗アイコン凡例',
    legendExample: '凡例の注釈例',
    originalContents: '原版目次',
    credits: '制作スタッフ・著作権',
    pageSuffix: '頁',
    back: '← 前に戻る',
    routeHighlight: 'ルート強調',
    all: 'すべて',
    jumpBlock: 'ページ内ブロック',
    jumpBlockAria: 'ブロックへ移動',
    loadingSection: '章を読み込み中…',
    notFound: 'この章が見つかりません',
    loadFailed: '読み込みに失敗しました',
    loadingLayout: 'フローチャートを配置中…',
    chartAria: '章のフローチャート',
    zoomIn: '拡大',
    zoomOut: '縮小',
    fit: '全体',
    close: '詳細を閉じる',
    details: 'ノード詳細',
    progressTitle: '進行状況',
    progressCount: (count) => `${count} ノード訪問済み`,
    lightOrbs: '光の玉',
    specialEvents: '特殊イベント',
    eventFlagsLabel: '特殊イベントのフラグ',
    eventActive: '点灯',
    eventInactive: '消灯',
    walkedNode: 'このノードを訪問済み',
    locateAttached: '関連ノードへ',
    goTo: (text, page) => `${text}・P${page} へ →`,
    pageLabel: (page) => `P${page}`,
    noteLabel: (number) => `注 ${number}`,
    gameMenuTitle: '現在の実選択メニュー',
    gameMenuSource: 'ゲームテキスト · Steam',
    gameMenuOrder: 'ゲーム内の順序',
    currentMenuTag: '現在の実選択',
    scriptNoteTitle: 'スクリプト校訂メモ',
    scriptNoteSource: 'Steamスクリプトに基づく',
    referencedMenuTitle: '参照された条件メニュー',
    referencedMenuHint:
      '攻略図で展開されていない補足証拠。現在のノードでの実選択ではありません。',
    referencedMenuSource: '参照メニュー · Steam',
    referencedMenuMissing:
      'このノードは条件メニューを参照していますが、このページのデータには含まれていません。',
    historicalMenuTitle: '過去メニューの参考',
    historicalMenuHint: '原稿に記録された過去の条件で、現在の選択肢ではありません。',
    choiceExtra: '原稿図では独立カードなし',
    choiceExit: 'メニューを離れる',
    choiceRetry: 'このメニューに戻る',
    choiceConditional: '条件付きで戻る',
    conditionalRetry: '条件付き再試行：このメニューに戻る',
    menuNoTarget: '対応する原稿ノードなし',
    continueChapter: 'メニューを閉じて続ける',
    retryMenu: '再試行：このメニューに戻る',
    choiceTarget: 'この選択肢ノードへ',
    menuScene: (scene, line) => `シーン ${scene}・行 ${line}`,
    variantsTitle: '他の参加パートナーでの文言',
    variantActive: 'この攻略図の分岐',
    variantReference: '招待したパートナーによって公式文言が変わります。',
    resultsCount: (count) => `${count} 件`,
    resultsCap: (count) => `（先頭 ${count} 件を表示。入力を続けて絞り込んでください）`,
    noResults: '一致する場面・選択肢・注釈はありません',
    searchIndexLoading: '検索索引を作成中…',
    searchIndexError: '検索索引を作成できませんでした',
    manualInResults: '本書の使い方',
    untranslated: '未翻訳のため中国語原文を表示',
    editorialNotice:
      '作者文の英日訳は編集翻訳であり、公式ゲームテキストではありません。プレイ可能な選択肢はSteamの校正済みテキストを使用します。',
    officialChoice: 'ゲームテキスト',
    authorNote: '原稿注釈',
    closeLegacy: '旧リンクの案内を閉じる',
    legacyOpened: (label) => `旧リンク「${label}」は複数ルートに該当するため、最初のルートを開きました：`,
    loadingPage: 'ページを読み込み中…',
    kinds: {
      date: '日付',
      selection: '分岐',
      condition: '条件',
      option: '選択肢',
      block: 'ブロック',
      quit: '終点',
      jump: 'ジャンプ',
      title_badge: 'イベント',
    },
    enter: '進入',
    exit: '退出',
    untrigger: '未発生',
    blockLabel: 'ブロック',
    visited: '✓ 訪問済み',
    noteShort: '注',
    openComment: '注釈を開く',
    jumpToPage: (page) => `${page}ページへ`,
    drawerLabel: 'ノード詳細',
    progressLabel: 'プレイ記録',
    legendHeader: '',
    creditsLogos: {
      kami: '神創工程組のロゴ',
      keyfc: 'Key Fans Club のロゴ',
      clannad: 'CLANNAD 中国語化のロゴ',
    },
  },
}

export function langKey(lang: Lang): LangKey {
  return LANG_KEY[lang]
}

export function isLang(value: string | null | undefined): value is Lang {
  return value === 'zh-CN' || value === 'en' || value === 'ja'
}

function cleanKey(value: string): string {
  return value.trim().replace(/\s+/g, ' ')
}

function relaxedKey(value: string): string {
  return cleanKey(value)
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[．。]/g, '.')
    .replace(/[，、]/g, ',')
    .replace(/[：]/g, ':')
}

export function translation(
  text: string,
  lang: Lang,
  editorial: Editorial,
): string | undefined {
  if (lang === 'zh-CN') return text
  const key: 'en' | 'ja' = lang === 'en' ? 'en' : 'ja'
  const exact = editorial[text] ?? fallback[text]
  if (exact?.[key]) return exact[key]
  const cleaned = cleanKey(text)
  const trimmed = editorial[cleaned] ?? fallback[cleaned]
  if (trimmed?.[key]) return trimmed[key]
  const relaxed = relaxedKey(text)
  for (const [source, value] of Object.entries(editorial))
    if (relaxedKey(source) === relaxed && value[key]) return value[key]
  for (const [source, value] of Object.entries(fallback))
    if (relaxedKey(source) === relaxed && value[key]) return value[key]
  return undefined
}

export function tr(text: string, lang: Lang, editorial: Editorial): string {
  if (!text) return ''
  return translation(text, lang, editorial) ?? text
}

export function isTranslated(text: string, lang: Lang, editorial: Editorial): boolean {
  return lang === 'zh-CN' || translation(text, lang, editorial) !== undefined
}

export function localizeNodeText(
  node: { text: string; kind: string },
  lang: Lang,
  editorial: Editorial,
  steamNode?: ChoiceRef | null,
): string {
  if (steamNode) {
    const value = steamNode[langKey(lang)]
    if (value) return value
  }
  return tr(node.text, lang, editorial)
}

export function buildChoiceLookup(
  menus: { role?: string; choices: ChoiceRef[] }[],
  nodes: Record<string, ChoiceRef>,
): ChoiceLookup {
  const byGuide = new Map<string, ChoiceRef[]>()
  const byNode = new Map<string, ChoiceRef>()
  const byZh = new Map<string, ChoiceRef[]>()
  for (const [id, node] of Object.entries(nodes)) byNode.set(id, node)
  for (const menu of menus) {
    for (const choice of menu.choices) {
      const enriched = { ...choice, role: menu.role }
      if (choice.guide) {
        if (!byGuide.has(choice.guide)) byGuide.set(choice.guide, [])
        byGuide.get(choice.guide)!.push(enriched)
      }
      if (choice.zh) {
        if (!byZh.has(choice.zh)) byZh.set(choice.zh, [])
        byZh.get(choice.zh)!.push(enriched)
      }
    }
  }
  return { byGuide, byNode, byZh }
}

function uniqueChoice(choices: ChoiceRef[] | undefined, lang: Lang): string | undefined {
  if (!choices?.length) return undefined
  const key = langKey(lang)
  const values = [...new Set(choices.map((choice) => choice[key]).filter(Boolean))] as string[]
  return values.length === 1 ? values[0] : undefined
}

const ALIASES: Record<string, string> = {
  找别人来装扮自己: '找人来装扮自己',
  找别人装扮自己: '找人来装扮自己',
  给风子吃早苗的面包: '给她吃早苗的面包',
  问问看他们: '问问看他们',
  不感兴趣: '不感兴趣',
}

export function officialChoiceText(
  text: string,
  lang: Lang,
  editorial: Editorial,
  contextChoices: ChoiceRef[],
  lookup?: ChoiceLookup | null,
): string {
  if (!text) return ''
  const key = langKey(lang)
  const direct = contextChoices.find(
    (choice) => choice.guide === text || choice[key] === text || choice.zh === text,
  )
  if (direct?.[key]) return direct[key]
  const alias = ALIASES[text]
  if (alias) {
    const aliased = contextChoices.find(
      (choice) => choice.guide === alias || choice[key] === alias || choice.zh === alias,
    )
    if (aliased?.[key]) return aliased[key]
  }
  if (lookup) {
    const candidates = lookup.byGuide.get(text) ?? lookup.byZh.get(text)
    const unique = uniqueChoice(candidates, lang)
    if (unique) return unique
    if (alias) {
      const aliased = uniqueChoice(
        lookup.byGuide.get(alias) ?? lookup.byZh.get(alias),
        lang,
      )
      if (aliased) return aliased
    }
  }
  return tr(text, lang, editorial)
}

export function buildSectionChoiceMap(
  nodes: {
    text: string
    kind: string
    steam?: ChoiceRef | null
  }[],
): Map<string, ChoiceRef> {
  const map = new Map<string, ChoiceRef>()
  const ambiguous = new Set<string>()
  for (const node of nodes) {
    if (node.kind !== 'option' || !node.steam?.zh) continue
    if (map.has(node.text) && map.get(node.text)!.zh !== node.steam.zh) {
      ambiguous.add(node.text)
      continue
    }
    map.set(node.text, node.steam)
  }
  for (const key of ambiguous) map.delete(key)
  return map
}

export function officialSummaryChoice(
  text: string,
  lang: Lang,
  editorial: Editorial,
  contextChoices: ChoiceRef[],
  sectionMap: Map<string, ChoiceRef>,
  lookup?: ChoiceLookup | null,
): string {
  const key = langKey(lang)
  const direct = contextChoices.find(
    (choice) => choice.guide === text || choice[key] === text || choice.zh === text,
  )
  if (direct?.[key]) return direct[key]
  const section = sectionMap.get(text)
  if (section?.[key]) return section[key]
  return officialChoiceText(text, lang, editorial, contextChoices, lookup)
}

// Some comments quote a manuscript choice label inside a longer sentence.
// Replace only quoted occurrences, so prose is not rewritten wholesale.
export function buildChoicePairs(
  lang: Lang,
  editorial: Editorial,
  contextChoices: ChoiceRef[],
  sectionMap: Map<string, ChoiceRef>,
  lookup?: ChoiceLookup | null,
): Map<string, string> {
  const key = langKey(lang)
  const pairs = new Map<string, string>()
  for (const choice of contextChoices) {
    if (!choice.guide || !choice[key]) continue
    pairs.set(choice.guide, choice[key])
    const oldLocalized = tr(choice.guide, lang, editorial)
    if (oldLocalized !== choice.guide) pairs.set(oldLocalized, choice[key])
  }
  for (const [guide, choice] of sectionMap) {
    if (!choice[key]) continue
    pairs.set(guide, choice[key])
    const oldLocalized = tr(guide, lang, editorial)
    if (oldLocalized !== guide) pairs.set(oldLocalized, choice[key])
  }
  if (lookup) {
    for (const [guide, choices] of lookup.byGuide) {
      const unique = uniqueChoice(choices, lang)
      if (!unique) continue
      pairs.set(guide, unique)
      const oldLocalized = tr(guide, lang, editorial)
      if (oldLocalized !== guide) pairs.set(oldLocalized, unique)
    }
  }
  return pairs
}

export function localizeProse(
  text: string,
  lang: Lang,
  editorial: Editorial,
  pairs?: Map<string, string>,
): string {
  let result = tr(text, lang, editorial)
  if (!pairs) return result
  for (const [oldText, newText] of pairs) {
    if (!oldText || oldText === newText) continue
    for (const [open, close] of [
      ['“', '”'],
      ['「', '」'],
      ['『', '』'],
    ]) {
      result = result.split(open + oldText + close).join(open + newText + close)
    }
  }
  return result
}

// Comments are assembled from colour-coded spans. Editorial English often
// starts or ends with a space, while the Chinese source does not. Normalise
// the boundaries so English never loses a space or repeats punctuation.
export function normalizeEnglishTokens(parts: string[]): string[] {
  const out = parts.map((part) => part.trim())
  for (let i = 0; i < out.length; i++) {
    const current = out[i]
    if (!current) continue
    if (i > 0) {
      const previous = out[i - 1]
      if (!previous) continue
      if (/[,.;:!?]$/.test(previous) && /^[,.;:!?]/.test(current)) {
        out[i] = current.replace(/^[,.;:!?]+/, '')
        continue
      }
      const needsSpace =
        (/[A-Za-z0-9)”’]$/.test(previous) && /^[A-Za-z0-9“”([]/.test(current)) ||
        (/[,.;:!?]$/.test(previous) && /^[A-Za-z0-9“”([]/.test(current))
      if (needsSpace) out[i] = ' ' + out[i]
    }
  }
  return out
}
