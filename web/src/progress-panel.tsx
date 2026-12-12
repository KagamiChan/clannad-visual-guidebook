import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { useAtomValue } from 'jotai'
import {
  AlertCircle, ArrowRight, Check, CheckCircle2, Compass, FileUp, FolderOpen, ListChecks,
  Minus, Plus, LockKeyhole, RotateCcw, Sparkles, Target, Trash2,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { coreValue, m, type Lang } from './i18n'
import { EventIcon } from './icons'
import { OfflineGuide } from './offline-guide'
import { droppedSaves, inputFolder, pickFolder, type SaveSource } from './save-files'
import { slotSectionId, AFTER_STORY_CLEAR_FLAGS, plannerClearKey, isFreshSave, type SaveFactKey } from './save'
import { lastSaveSyncAtom, type CompanionTab } from './state'
import type { LoadedSaveReport } from './companion-panel'

const SAVE_SYNCED_EVENTS = new Set(['Master', '64HIT'])

function saveFactLabel(lang: Lang, key: SaveFactKey): string {
  if (key === 'orbs') return m.ui_save_fact_orbs({}, { locale: lang })
  if (key === 'master') return m.ui_save_fact_master({}, { locale: lang })
  if (key === 'hit64') return m.ui_save_fact_hit64({}, { locale: lang })
  if (key === 'savedAt') return m.ui_save_fact_saved_at({}, { locale: lang })
  if (key === 'title') return m.ui_save_fact_title({}, { locale: lang })
  return m.ui_save_fact_scene({}, { locale: lang })
}

function saveFactValue(lang: Lang, key: SaveFactKey, value: string): string {
  if ((key === 'master' || key === 'hit64') && (value === 'true' || value === 'false')) {
    return value === 'true'
      ? m.ui_save_yes({}, { locale: lang })
      : m.ui_save_no({}, { locale: lang })
  }
  return value
}

export function ProgressPanel({
  lang, tab, onTabChange, target, progress, orbCount, onOrbCountChange,
  marks, onToggle, onResetProgress, saveBusy, saveError, saveReport, onImportSave,
  children, planStatus, targetLabel, slotJump, onNext, orbControls, milestones,
}: {
  lang: Lang
  tab: CompanionTab
  onTabChange: (next: CompanionTab) => void
  target?: string
  progress: string[]
  orbCount: number
  onOrbCountChange: (next: number) => void
  marks: string[]
  onToggle: (key: string) => void
  onResetProgress: () => void
  saveBusy: boolean
  saveError: boolean
  saveReport: LoadedSaveReport | null
  onImportSave: (source: SaveSource) => void | Promise<void>
  children: ReactNode
  planStatus?: string
  targetLabel?: (id: string) => string
  slotJump?: (section?: string) => ReactNode
  onNext?: () => void
  orbControls?: ReactNode
  milestones?: ReactNode
}) {
  const locale = { locale: lang }
  const colon = lang === 'en' ? ': ' : '：'
  const lastSync = useAtomValue(lastSaveSyncAtom)
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    panel.current?.parentElement?.scrollTo(0, 0)
  }, [target, tab])
  const [draft, setDraft] = useState<string>()
  const orbInputId = useId()
  const tabListId = useId()
  const planTabRef = useRef<HTMLButtonElement>(null)
  const progressTabRef = useRef<HTMLButtonElement>(null)
  const [dragging, setDragging] = useState(false)
  const [confirmReset, setConfirmReset] = useState(false)
  useEffect(() => {
    setConfirmReset(false)
  }, [tab, saveReport])
  const lookup = (id: string, fallback: string) => coreValue(lang, id, fallback)
  const schoolClearsCount = AFTER_STORY_CLEAR_FLAGS.filter((flag) =>
    progress.includes(plannerClearKey(flag)),
  ).length
  const afterStoryUnlocked = schoolClearsCount >= AFTER_STORY_CLEAR_FLAGS.length

  const folderInput = useRef<HTMLInputElement>(null)
  const folder = saveReport?.folder

  return (
    <div
      ref={panel}
      className={cn(
        'companion-panel flex min-h-full min-w-0 flex-col gap-2 pt-2 text-[0.84rem] guide-mobile:gap-1 guide-mobile:pt-0 transition-colors',
        dragging && 'rounded-xl ring-2 ring-[var(--accent-gold)] ring-offset-2',
      )}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        setDragging(true)
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false)
      }}
      onDrop={(event) => {
        event.preventDefault()
        setDragging(false)
        if (!event.dataTransfer.types.includes('Files')) return
        onTabChange('progress')
        void onImportSave(droppedSaves(event.dataTransfer))
      }}
    >
      {dragging && tab === 'plan' && (
        <p className="sticky top-0 z-10 bg-amber-50 p-2 text-xs text-amber-950">
          {m.ui_save_import_hint({}, locale)} {m.ui_save_import_merge_note({}, locale)}
        </p>
      )}
      {!(target && tab === 'plan') && (
        <div className="companion-summary flex min-h-10 items-center justify-between gap-2 rounded-xl border border-[var(--border-soft)] bg-[linear-gradient(135deg,#fffef9_0%,#f4f9fe_100%)] px-3 py-2">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <span
              className="inline-flex items-center gap-1 text-[0.8rem] font-semibold tabular-nums text-[#9c6510]"
              data-summary-orbs={orbCount}
            >
              <Sparkles size={13} strokeWidth={2.2} aria-hidden="true" />
              <span>{orbCount}/13</span>
            </span>
            <span className="text-[var(--border-strong)]" aria-hidden="true">
              ·
            </span>
            {afterStoryUnlocked ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-[#e7cb85] bg-[#fdf3d7] px-2 py-0.5 text-[0.72rem] font-semibold text-[#8a580e]">
                <Check size={11} strokeWidth={2.6} aria-hidden="true" />
                <span>{m.ui_companion_after_unlocked({}, locale)}</span>
              </span>
            ) : (
              <span className="text-[0.78rem] font-medium tabular-nums text-[var(--ink-secondary)]">
                {m.ui_companion_school_progress({ count: schoolClearsCount }, locale)}
              </span>
            )}
          </div>
          {tab === 'plan' && (
            <Button size="sm" variant="outline" onClick={() => onTabChange('progress')}>
              <FileUp size={13} aria-hidden="true" />
              {m.ui_companion_import_save({}, locale)}
            </Button>
          )}
        </div>
      )}

      {/* Two primary tabs */}
      <div className="sticky top-0 z-[2] -mx-5 bg-white px-5 py-1 guide-mobile:-mx-3 guide-mobile:px-3">
        <div
          role="tablist"
          aria-label={m.ui_companion_title({}, locale)}
          className="grid grid-cols-2 gap-1 rounded-xl border border-[var(--border-soft)] bg-[#f1f6fb] p-1"
          onKeyDown={(event) => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
            event.preventDefault()
            const next: CompanionTab =
              event.key === 'Home'
                ? 'plan'
                : event.key === 'End'
                  ? 'progress'
                  : tab === 'plan'
                    ? 'progress'
                    : 'plan'
            onTabChange(next)
            ;(next === 'plan' ? planTabRef : progressTabRef).current?.focus()
          }}
        >
          <button
            ref={planTabRef}
            id={`${tabListId}-tab-plan`}
            type="button"
            role="tab"
            aria-selected={tab === 'plan'}
            aria-controls={`${tabListId}-panel-plan`}
            tabIndex={tab === 'plan' ? 0 : -1}
            data-companion-tab="plan"
            className={cn(
              'inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[0.8rem] font-semibold transition-colors duration-100 motion-reduce:transition-none',
              tab === 'plan'
                ? 'bg-white text-[var(--accent-sky-deep)] shadow-xs'
                : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]',
            )}
            onClick={() => onTabChange('plan')}
          >
            <Compass size={14} strokeWidth={2} aria-hidden="true" />
            <span>{m.ui_companion_tab_plan({}, locale)}</span>
          </button>
          <button
            ref={progressTabRef}
            id={`${tabListId}-tab-progress`}
            type="button"
            role="tab"
            aria-selected={tab === 'progress'}
            aria-controls={`${tabListId}-panel-progress`}
            tabIndex={tab === 'progress' ? 0 : -1}
            data-companion-tab="progress"
            className={cn(
              'inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[0.8rem] font-semibold transition-colors duration-100 motion-reduce:transition-none',
              tab === 'progress'
                ? 'bg-white text-[var(--accent-sky-deep)] shadow-xs'
                : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]',
            )}
            onClick={() => onTabChange('progress')}
          >
            <ListChecks size={14} strokeWidth={2} aria-hidden="true" />
            <span>{m.ui_companion_tab_progress({}, locale)}</span>
          </button>
        </div>
      </div>

      {tab === 'plan' ? (
        <div
          role="tabpanel"
          id={`${tabListId}-panel-plan`}
          aria-labelledby={`${tabListId}-tab-plan`}
          className="planner-panel min-w-0 space-y-2 guide-mobile:space-y-1"
          data-active-target={target}
          data-plan-status={planStatus ?? 'idle'}
        >
          {children}
        </div>
      ) : (
        /* TAB 2: MY PROGRESS */
        <div
          role="tabpanel"
          id={`${tabListId}-panel-progress`}
          aria-labelledby={`${tabListId}-tab-progress`}
          className="progress-panel flex min-w-0 flex-col gap-4"
        >
          {/* Save Import */}
          <section
            className={cn(
              'save-import rounded-xl border-[1.5px] border-dashed p-3.5 transition-colors',
              dragging
                ? 'border-[var(--accent-gold)] bg-[#fffbf0]'
                : 'border-[#c3d3e2] bg-[#f8fbfe]',
            )}
          >
            <h3 className="m-0 mb-1 text-[0.84rem] font-semibold text-foreground">
              {m.ui_save_import_title({}, locale)}
            </h3>
            <p className="m-0 mb-2.5 text-xs leading-relaxed text-muted-foreground">
              {m.ui_save_import_hint({}, locale)}
            </p>
            <p className="mb-2 text-xs leading-relaxed text-amber-950" data-save-warning>
              {m.ui_save_import_merge_note({}, locale)}
            </p>
            <details className="mb-2 text-xs">
              <summary className="cursor-pointer font-semibold text-sky-900">
                {m.ui_save_location({}, locale)}
              </summary>
              <code className="block py-1 [overflow-wrap:anywhere]">
                Windows · steamapps/common/CLANNAD/savedata/global.sav
              </code>
              {m.ui_save_deck({}, locale)}
            </details>
            {lastSync && !saveReport && (
              <p className="mb-2 text-xs text-emerald-900 [overflow-wrap:anywhere]" data-last-sync>
                {m.ui_save_last(
                  {
                    file: lastSync.fileName,
                    date: new Date(lastSync.syncedAt).toLocaleString(lang),
                  },
                  locale,
                )}
                <br />
                {m.ui_companion_save_summary(
                  { orbs: lastSync.orbs, school: lastSync.schoolClears },
                  locale,
                )}
              </p>
            )}
            <Button
              type="button"
              variant="default"
              className="mb-2 w-full gap-1.5"
              disabled={saveBusy}
              onClick={() => {
                if (typeof window.showDirectoryPicker === 'function') void onImportSave(pickFolder())
                else folderInput.current?.click()
              }}
            >
              <FolderOpen size={16} aria-hidden="true" />
              {m.ui_save_folder({}, locale)}
            </Button>
            <input
              ref={folderInput}
              hidden
              type="file"
              multiple
              {...{ webkitdirectory: '' }}
              onChange={event => {
                const files = Array.from(event.target.files ?? [])
                event.target.value = ''
                if (files.length) void onImportSave(inputFolder(files))
              }}
            />
            <label
              className={cn(
                'relative inline-flex h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-white px-3 text-[0.84rem] font-medium text-foreground shadow-xs transition-colors hover:border-[var(--accent-sky)] hover:bg-[var(--accent-sky-soft)]/70 hover:text-[var(--accent-sky-deep)] focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring',
                saveBusy && 'pointer-events-none opacity-55',
              )}
            >
              <FileUp size={15} strokeWidth={2} aria-hidden="true" />
              <span>{m.ui_save_import_button({}, locale)}</span>
              <input
                type="file"
                accept=".sav"
                className="sr-only"
                aria-label={m.ui_save_import_button({}, locale)}
                disabled={saveBusy}
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  event.target.value = ''
                  if (file) void onImportSave(file)
                }}
              />
            </label>
            <p className="mt-1.5 mb-0 flex items-center gap-1 text-[0.72rem] text-muted-foreground">
              <LockKeyhole size={11} className="shrink-0" aria-hidden="true" />
              <span>{m.ui_companion_save_privacy({}, locale)}</span>
            </p>

            {saveBusy && (
              <p className="mt-2 mb-0 text-xs text-muted-foreground" role="status">
                {m.ui_save_import_reading({}, locale)}
              </p>
            )}
            {saveError && (
              <p
                className="save-error mt-2.5 mb-0 flex items-start gap-1.5 rounded-lg border border-[#efc4cf] bg-[#fff3f6] px-2.5 py-2 text-xs leading-snug text-[#9c2a46]"
                role="alert"
              >
                <AlertCircle
                  size={14}
                  strokeWidth={2}
                  className="mt-0.5 shrink-0"
                  aria-hidden="true"
                />
                <span>{m.ui_save_import_error({}, locale)}</span>
              </p>
            )}
            {saveReport && (
              <div
                className="save-result mt-3 rounded-lg border border-[var(--border-soft)] bg-white p-3 shadow-xs"
                data-kind={saveReport.kind}
                data-file={saveReport.fileName}
              >
                <div className="flex items-center justify-between gap-2">
                  <h4 className="m-0 text-[0.84rem] font-semibold text-foreground">
                    {m.ui_save_import_result({}, locale)}
                  </h4>
                  <Badge variant={saveReport.kind === 'global' ? 'enter' : 'secondary'}>
                    {saveReport.kind === 'global'
                      ? m.ui_save_import_kind_global({}, locale)
                      : m.ui_save_import_kind_slot({}, locale)}
                  </Badge>
                </div>
                <p className="mt-1.5 mb-0 break-words text-xs text-muted-foreground">
                  {folder ? m.ui_save_scanned({ count: folder.count }, locale) : m.ui_save_import_file({}, locale)}
                  {colon}
                  <code className="rounded bg-muted px-1.5 py-px text-[0.74rem] text-foreground">
                    {folder ? folder.name || m.ui_save_selection({}, locale) : saveReport.fileName}
                  </code>
                </p>
                <dl className="save-facts empty:hidden my-2.5 grid grid-cols-2 gap-x-2.5 gap-y-1.5 rounded-lg border border-[#e5edf5] bg-[#f8fbfe] px-2.5 py-2 text-xs">
                  {saveReport.facts.map((fact) => (
                    <div
                      key={fact.key}
                      data-fact={fact.key}
                      data-value={fact.value}
                      className="flex flex-col gap-0.5"
                    >
                      <dt className="text-[0.7rem] font-medium text-muted-foreground">
                        {saveFactLabel(lang, fact.key)}
                      </dt>
                      <dd className="m-0 break-words font-semibold text-foreground">
                        {saveFactValue(lang, fact.key, fact.value)}
                      </dd>
                    </div>
                  ))}
                </dl>
                <div>
                  <h5 className="mt-2 mb-1.5 text-xs font-semibold text-muted-foreground">
                    {m.ui_save_import_applied({}, locale)}
                  </h5>
                  {saveReport.import.inspectOnly ? (
                    <p className="m-0 text-xs leading-relaxed text-muted-foreground">
                      {m.ui_save_import_inspect_only({}, locale)}{' '}
                      {!folder && slotJump?.(slotSectionId(saveReport.facts.find(f => f.key === 'scene')?.value ?? ''))}
                    </p>
                  ) : (
                    (() => {
                      const sync = saveReport.sync
                      const isBlankGlobal = isFreshSave(saveReport)
                      const clearsUpdated = sync?.clearsChanged
                      return (
                        <>
                          {isBlankGlobal ? (
                            <p
                              className="m-0 rounded-lg border border-[var(--border-soft)] bg-[#f8fbfe] px-2.5 py-2 text-xs text-[var(--ink-secondary)]"
                              data-save-blank="true"
                            >
                              {m.ui_companion_save_blank({}, locale)}
                            </p>
                          ) : (
                            <>
                              {sync?.orbsAfter === undefined ||
                              sync.schoolClearsCount === undefined ||
                              sync.clearedTotal === undefined ? (
                                <p className="text-xs text-amber-900">
                                  {m.ui_save_partial({}, locale)}
                                </p>
                              ) : (
                                <p className="mt-0 mb-2 flex items-start gap-1.5 rounded-lg border border-[#b4dfc5] bg-[#effaf3] px-2.5 py-1.5 text-xs font-medium text-[#1b4f34]">
                                  <CheckCircle2
                                    size={14}
                                    className="mt-0.5 shrink-0"
                                    aria-hidden="true"
                                  />
                                  <span>
                                    {m.ui_companion_save_summary(
                                      {
                                        orbs: sync.orbsAfter,
                                        school: sync.schoolClearsCount,
                                      },
                                      locale,
                                    )}
                                  </span>
                                </p>
                              )}
                              <div className="flex flex-wrap gap-1.5">
                                {sync?.schoolClearsCount === undefined && saveReport.import.orbs !== undefined && (
                                  <Badge
                                    variant="enter"
                                    className="rounded-md py-1 text-left whitespace-normal"
                                  >
                                    <CheckCircle2 size={12} strokeWidth={2.2} aria-hidden="true" />
                                    <span>
                                      {m.ui_save_import_applied_orbs(
                                        { count: saveReport.import.orbs },
                                        locale,
                                      )}
                                    </span>
                                  </Badge>
                                )}
                                {saveReport.import.events.map((event) => (
                                  <Badge
                                    variant="enter"
                                    key={event}
                                    className="rounded-md py-1 text-left whitespace-normal"
                                  >
                                    <CheckCircle2 size={12} strokeWidth={2.2} aria-hidden="true" />
                                    <span>
                                      {m.ui_save_import_applied_event(
                                        { event: lookup('event.' + event + '.label', event) },
                                        locale,
                                      )}
                                    </span>
                                  </Badge>
                                ))}
                              </div>
                              {clearsUpdated && (
                                <p className="mt-2 mb-0 text-xs text-muted-foreground">
                                  {m.ui_plan_save_clears({}, locale)}
                                </p>
                              )}
                            </>
                          )}
                          {sync && sync.verifiedTargets > 0 && (
                            <div className="mt-2 text-xs leading-relaxed">
                              {m.ui_save_targets({ count: sync.verifiedTargets }, locale)}
                              <div className="mt-1 flex flex-wrap gap-1">
                                {saveReport.import.targets?.filter(t => t.cleared).map(({ id }) => (
                                  <Badge key={id} variant="secondary" className="whitespace-normal" data-save-target={id}>{targetLabel?.(id) ?? id}</Badge>
                                ))}
                              </div>
                            </div>
                          )}
                          {saveReport.import.schoolHistory && (
                            <p data-save-school className="mt-2 mb-0 rounded-md bg-emerald-50 px-2 py-1.5 text-xs font-medium text-emerald-900">
                              {m.ui_save_school({}, locale)}
                            </p>
                          )}
                          {onNext && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="mt-2.5 w-full justify-center gap-1.5 text-xs"
                              onClick={onNext}
                            >
                              <Target size={13} aria-hidden="true" />
                              <span>{m.ui_companion_save_cta_next({}, locale)}</span>
                              <ArrowRight size={13} aria-hidden="true" />
                            </Button>
                          )}
                        </>
                      )
                    })()
                  )}
                </div>
                {folder && folder.slots.length > 0 && (
                  <section className="mt-3 text-xs">
                    <h5 className="mb-1 font-semibold">{m.ui_save_recent({}, locale)}</h5>
                    {folder.slots.slice(0, 3).map((slot, i) => (
                      <div key={i} data-save-slot={slot.fileName} className="border-t border-border py-2 [overflow-wrap:anywhere]">
                        <div className="flex flex-wrap justify-between gap-1 font-medium tabular-nums">
                          <span>{slot.savedAt} · {slot.fileName}</span>
                          {slotJump?.(slot.slotSectionId)}
                        </div>
                        <div className="mt-1 text-muted-foreground">{slot.title} · {slot.scene}</div>
                      </div>
                    ))}
                  </section>
                )}
                {folder?.hasReadSav && <p className="mt-1 mb-0 text-xs text-muted-foreground">{m.ui_save_read({}, locale)}</p>}
              </div>
            )}
          </section>

          {/* Light Orbs */}
          <section className="border-t border-[var(--border-soft)] pt-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="m-0 inline-flex items-center gap-1.5 text-[0.84rem] font-semibold text-[var(--ink-primary)]">
                <Sparkles
                  size={14}
                  strokeWidth={2}
                  className="text-[var(--accent-gold)]"
                  aria-hidden="true"
                />
                <span>{m.ui_light_orbs({}, locale)}</span>
              </h3>
              <span
                className="text-xs font-semibold tabular-nums text-[#9c6510]"
                aria-hidden="true"
              >
                {orbCount} / 13
              </span>
            </div>
            <div className="orb-count flex items-center justify-between gap-2.5 rounded-xl border border-border bg-[#fffdf7] px-3 py-2 text-[0.82rem] text-foreground">
              <label htmlFor={orbInputId}>{m.ui_light_orbs_count_label({}, locale)}</label>
              <span className="inline-flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="h-7 w-7 rounded-md p-0"
                  disabled={orbCount <= 0}
                  aria-label={m.ui_light_orbs_dec({}, locale)}
                  onClick={() => onOrbCountChange(Math.max(0, orbCount - 1))}
                >
                  <Minus size={13} strokeWidth={2.2} aria-hidden="true" />
                </Button>
                <input
                  id={orbInputId}
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={13}
                  step={1}
                  value={draft ?? String(orbCount)}
                  onBlur={() => setDraft(undefined)}
                  className="h-7 w-14 rounded-md border border-border bg-white px-1.5 text-center font-semibold tabular-nums text-foreground [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                  aria-label={m.ui_light_orbs_count_label({}, locale)}
                  aria-describedby="orb-count-hint"
                  onChange={(event) => {
                    const value = event.currentTarget.value
                    const next = Number(value)
                    if (value && Number.isInteger(next) && next >= 0 && next <= 13) {
                      setDraft(undefined)
                      onOrbCountChange(next)
                    } else setDraft(value)
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="h-7 w-7 rounded-md p-0"
                  disabled={orbCount >= 13}
                  aria-label={m.ui_light_orbs_inc({}, locale)}
                  onClick={() => onOrbCountChange(Math.min(13, orbCount + 1))}
                >
                  <Plus size={13} strokeWidth={2.2} aria-hidden="true" />
                </Button>
              </span>
            </div>
            <div className="my-2.5 grid grid-cols-13 gap-1" aria-hidden="true">
              {Array.from({ length: 13 }, (_, i) => (
                <span
                  key={i}
                  className={cn(
                    'h-2 rounded-full transition-all duration-150',
                    i < orbCount
                      ? 'bg-[linear-gradient(90deg,#e09c2b,#f4ca62)] shadow-[0_0_8px_rgba(224,156,43,0.48)]'
                      : 'bg-[#e5edf5]',
                  )}
                />
              ))}
            </div>
            <p
              className="m-0 text-[0.74rem] leading-relaxed text-muted-foreground"
              id="orb-count-hint"
            >
              {m.ui_light_orbs_count_hint({}, locale)}
            </p>
            {orbControls}
          </section>
          {milestones}

          {/* Special Events */}
          <section className="border-t border-[var(--border-soft)] pt-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="m-0 text-[0.84rem] font-semibold text-[var(--ink-primary)]">
                {m.ui_special_events({}, locale)}
              </h3>
              <span
                className="text-xs font-semibold tabular-nums text-muted-foreground"
                aria-hidden="true"
              >
                {marks.filter((mark) => progress.includes(mark)).length} / {marks.length}
              </span>
            </div>
            <div className="grid grid-cols-1 gap-1.5">
              {marks.map((mark) => {
                const active = progress.includes(mark)
                const synced = SAVE_SYNCED_EVENTS.has(mark)
                return (
                  <label
                    key={mark}
                    className={cn(
                      'check m-0 flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 text-[0.82rem] transition-colors',
                      active
                        ? 'border-[#9ed0b3] bg-[#effaf3] font-medium text-[#1b4f34]'
                        : 'border-[var(--border-soft)] bg-white hover:border-[var(--accent-sky-border)] hover:bg-[#f8fbfe]',
                    )}
                  >
                    <input
                      type="checkbox"
                      className="h-[15px] w-[15px] shrink-0 accent-[var(--accent-sky)]"
                      checked={active}
                      onChange={() => onToggle(mark)}
                    />
                    <EventIcon mark={mark} active={active} size={19} />
                    <span className="min-w-0 flex-1">
                      {lookup('event.' + mark + '.label', mark)}
                    </span>
                    {synced && (
                      <span className="shrink-0 rounded-full border border-[var(--accent-sky-border)]/70 bg-[var(--accent-sky-soft)] px-1.5 py-px text-[10px] font-medium text-[var(--accent-sky-deep)]">
                        {m.ui_companion_save_synced_badge({}, locale)}
                      </span>
                    )}
                  </label>
                )
              })}
            </div>
          </section>

          {/* Reset with confirmation */}
          <section className="space-y-2 border-t border-[var(--border-soft)] pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              {!confirmReset && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-[#9c2a46]"
                  onClick={() => setConfirmReset(true)}
                >
                  <RotateCcw size={12} aria-hidden="true" />
                  <span>{m.ui_companion_reset_progress({}, locale)}</span>
                </Button>
              )}
            </div>
            {confirmReset && (
              <div className="rounded-xl border border-[#efc4cf] bg-[#fff5f7] p-2.5 text-xs text-[#7c2238]">
                <p className="mt-0 mb-2 font-medium">
                  {m.ui_companion_reset_confirm_msg({}, locale)}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 border-[#e29aad] bg-white text-xs text-[#9c2a46] hover:bg-[#ffe8ee]"
                    onClick={() => {
                      onResetProgress()
                      setConfirmReset(false)
                    }}
                  >
                    <Trash2 size={12} aria-hidden="true" />
                    <span>{m.ui_companion_reset_confirm_btn({}, locale)}</span>
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 text-xs"
                    onClick={() => setConfirmReset(false)}
                  >
                    {m.ui_companion_reset_cancel({}, locale)}
                  </Button>
                </div>
              </div>
            )}
          </section>

          {/* Offline PWA Guide cleanly integrated at bottom of Tab 2 */}
          <OfflineGuide lang={lang} />
        </div>
      )}
    </div>
  )
}
