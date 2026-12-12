import type { Meta, StoryObj } from '@storybook/react-vite'
import { createMemoryHistory, createRootRoute, createRouter, RouterContextProvider } from '@tanstack/react-router'
import { loadChapter } from '../chapter-content'
import { loadNodeIndex, loadSteamMenus } from '../data'
import type { Lang } from '../i18n'
import { jumpTargetTitle, NodeDetailPanel } from '../node-detail-panel'
import { storyLocale } from './story-locale'

const examples = {
  LiveChoiceWithNote: 'apr19_0120',
  OptionWithEventBadges: 'apr19_0150',
  ConditionWithStructuredRules: 'kotomi_0650',
  ConditionBranchWithSource: 'kotomi_0200',
  RetryMenuOption: 'fuuko_0410',
  MultiStepChoicePath: 'nagisa_0300',
  EndingCard: 'after_story_1860',
  TransitionJumpCard: 'apr14_0110',
}
type Example = keyof typeof examples

// Comment paths use the same router links as the live drawer.
const router = createRouter({ routeTree: createRootRoute(), history: createMemoryHistory() })

async function loadExample(name: Example, lang: Lang) {
  const id = examples[name]
  const nodeIndex = await loadNodeIndex(lang)
  const sectionId = nodeIndex.get(id)!.sectionId
  const [chapter, steamMenus] = await Promise.all([loadChapter(sectionId, lang), loadSteamMenus(id, lang)])
  if (!chapter) throw new Error('Missing chapter ' + sectionId)
  return {
    name,
    props: {
      data: chapter.section, chapter: chapter.content, chapterHeading: jumpTargetTitle(sectionId, lang),
      node: chapter.section.nodes.find(node => node.id === id)!, lang, steamMenus, nodeIndex,
    },
  }
}

const meta = {
  title: 'Guide/NodeDetailPanel',
  component: NodeDetailPanel,
  parameters: { controls: { disable: true } },
} satisfies Meta<typeof NodeDetailPanel>
export default meta

function gallery(...names: Example[]): StoryObj {
  return {
    loaders: [async ({ globals }) => ({
      panels: await Promise.all(names.map(name => loadExample(name, storyLocale(globals)))),
    })],
    render: (_, { loaded }) => {
      const panels: Awaited<ReturnType<typeof loadExample>>[] = loaded.panels
      return (
        <RouterContextProvider router={router}>
          <div className="flex flex-wrap items-start gap-5">
            {panels.flatMap(({ name, props }) =>
              (name === 'EndingCard' ? [true, false] : [true]).map(shield => (
                <section key={name + shield} className="w-[min(372px,100%)]">
                  <h3 className="mb-2 text-sm font-semibold">
                    {name}{name === 'EndingCard' && (shield ? ' · Shield on' : ' · Shield off')}
                  </h3>
                  <div className="drawer rounded-xl border bg-white p-5">
                    <NodeDetailPanel {...props} spoilerShield={shield}
                      navigateNode={() => {}} jumpToNode={() => {}}
                      planFromHere={name === 'LiveChoiceWithNote' ? () => {} : undefined} />
                  </div>
                </section>
              )))}
          </div>
        </RouterContextProvider>
      )
    },
  }
}

export const Catalog = gallery(...Object.keys(examples) as Example[])
export const LiveChoiceWithNote = gallery('LiveChoiceWithNote')
export const OptionWithEventBadges = gallery('OptionWithEventBadges')
export const ConditionWithStructuredRules = gallery('ConditionWithStructuredRules')
export const ConditionBranchWithSource = gallery('ConditionBranchWithSource')
export const RetryMenuOption = gallery('RetryMenuOption')
export const MultiStepChoicePath = gallery('MultiStepChoicePath')
export const EndingCard = gallery('EndingCard')
export const TransitionJumpCard = gallery('TransitionJumpCard')
