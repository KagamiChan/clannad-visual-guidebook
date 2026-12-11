import { useState } from 'react'
import { AlertCircle, CheckCircle2, FileUp, Minus, Plus, Sparkles } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { coreValue, m, type Lang } from './i18n'
import { EventIcon } from './icons'
import { OfflineGuide } from './offline-guide'
import type { SaveFactKey, SaveReport } from './save'

export type LoadedSaveReport = SaveReport & { fileName: string }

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
  lang,
  visitedCount,
  orbCount,
  onOrbCountChange,
  marks,
  checkedKeys,
  onToggleEvent,
  saveBusy,
  saveError,
  saveReport,
  onImportSave,
}: {
  lang: Lang
  visitedCount: number
  orbCount: number
  onOrbCountChange: (next: number) => void
  marks: string[]
  checkedKeys: string[]
  onToggleEvent: (mark: string) => void
  saveBusy: boolean
  saveError: boolean
  saveReport: LoadedSaveReport | null
  onImportSave: (file: File) => void | Promise<void>
}) {
  const [dragging, setDragging] = useState(false)
  const lookup = (id: string, fallback: string) => coreValue(lang, id, fallback)

  return (
    <div className="flex flex-col">
      <div className="pr-10">
        <small className="text-xs font-medium tracking-[0.03em] text-muted-foreground">
          {m.ui_progress({}, { locale: lang })}
        </small>
        <h2 className="mt-1 mb-2 text-[1.24rem] font-semibold leading-tight tracking-[-0.015em] text-[var(--ink-primary)]">
          {m.ui_progress_title({}, { locale: lang })}
        </h2>
        <p className="mb-0 inline-block rounded-full border border-[var(--accent-sky-border)]/70 bg-[var(--accent-sky-soft)] px-2.5 py-0.5 text-xs font-medium text-[var(--accent-sky-deep)]">
          {m.ui_progress_count({ count: visitedCount }, { locale: lang })}
        </p>
      </div>

      <section
        className={cn(
          'save-import mt-4 rounded-xl border-[1.5px] border-dashed p-3.5 transition-colors',
          dragging
            ? 'border-[var(--accent-gold)] bg-[#fffbf0]'
            : 'border-[#c3d3e2] bg-[#f8fbfe]',
        )}
        onDragOver={(event) => {
          event.preventDefault()
          if (!saveBusy) setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault()
          setDragging(false)
          if (saveBusy) return
          const file = event.dataTransfer.files?.[0]
          if (file) void onImportSave(file)
        }}
      >
        <div>
          <h3 className="m-0 mb-1 text-[0.84rem] font-semibold text-foreground">
            {m.ui_save_import_title({}, { locale: lang })}
          </h3>
          <p className="m-0 mb-2.5 text-xs leading-relaxed text-muted-foreground">
            {m.ui_save_import_hint({}, { locale: lang })}
          </p>
        </div>
        <label
          className={cn(
            'relative inline-flex h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-white px-3 text-[0.84rem] font-medium text-foreground shadow-xs transition-colors hover:border-[var(--accent-sky)] hover:bg-[var(--accent-sky-soft)]/70 hover:text-[var(--accent-sky-deep)] focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring',
            saveBusy && 'pointer-events-none opacity-55',
          )}
        >
          <FileUp size={15} strokeWidth={2} aria-hidden="true" />
          <span>{m.ui_save_import_button({}, { locale: lang })}</span>
          <input
            type="file"
            accept=".sav"
            className="sr-only"
            aria-label={m.ui_save_import_button({}, { locale: lang })}
            disabled={saveBusy}
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) void onImportSave(file)
            }}
          />
        </label>
        {saveBusy && (
          <p className="mt-2 mb-0 text-xs text-muted-foreground" role="status">
            {m.ui_save_import_reading({}, { locale: lang })}
          </p>
        )}
        {saveError && (
          <p
            className="save-error mt-2.5 mb-0 flex items-start gap-1.5 rounded-lg border border-[#efc4cf] bg-[#fff3f6] px-2.5 py-2 text-xs leading-snug text-[#9c2a46]"
            role="alert"
          >
            <AlertCircle size={14} strokeWidth={2} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>{m.ui_save_import_error({}, { locale: lang })}</span>
          </p>
        )}
        {saveReport && (
          <div
            className="save-result mt-3 rounded-lg border border-[var(--border-soft)] bg-white p-3 shadow-xs"
            data-kind={saveReport.kind}
            data-file={saveReport.fileName}
          >
            <div className="flex items-center justify-between gap-2">
              <h4 className="m-0 text-[0.86rem] font-semibold text-foreground">
                {m.ui_save_import_result({}, { locale: lang })}
              </h4>
              <Badge variant={saveReport.kind === 'global' ? 'enter' : 'secondary'}>
                {saveReport.kind === 'global'
                  ? m.ui_save_import_kind_global({}, { locale: lang })
                  : m.ui_save_import_kind_slot({}, { locale: lang })}
              </Badge>
            </div>
            <p className="mt-1.5 mb-0 break-words text-xs text-muted-foreground">
              {m.ui_save_import_file({}, { locale: lang })}:{' '}
              <code className="rounded bg-muted px-1.5 py-px text-[0.74rem] text-foreground">
                {saveReport.fileName}
              </code>
            </p>
            <dl className="save-facts my-2.5 grid grid-cols-2 gap-x-2.5 gap-y-1.5 rounded-lg border border-[#e5edf5] bg-[#f8fbfe] px-2.5 py-2 text-xs">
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
              <h5 className="mt-2.5 mb-1.5 text-xs font-semibold text-muted-foreground">
                {m.ui_save_import_applied({}, { locale: lang })}
              </h5>
              {saveReport.import.inspectOnly ? (
                <p className="m-0 text-xs leading-relaxed text-muted-foreground">
                  {m.ui_save_import_inspect_only({}, { locale: lang })}
                </p>
              ) : (
                <>
                  <div className="flex flex-wrap gap-1.5">
                    {saveReport.import.orbs !== undefined && (
                      <Badge variant="enter" className="rounded-md py-1 text-left whitespace-normal">
                        <CheckCircle2 size={12} strokeWidth={2.2} aria-hidden="true" />
                        <span>
                          {m.ui_save_import_applied_orbs(
                            { count: saveReport.import.orbs },
                            { locale: lang },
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
                            { locale: lang },
                          )}
                        </span>
                      </Badge>
                    ))}
                  </div>
                  {saveReport.import.orbs === undefined &&
                    saveReport.import.events.length === 0 && !saveReport.import.clears?.length && (
                      <p className="mt-2 mb-0 text-xs text-muted-foreground">
                        {m.ui_save_import_none({}, { locale: lang })}
                      </p>
                    )}
                  {saveReport.import.clears?.length ? (
                    <p className="mt-2 mb-0 text-xs text-muted-foreground">{m.ui_plan_save_clears({}, { locale: lang })}</p>
                  ) : null}
                  <p className="mt-2 mb-0 text-[0.74rem] leading-relaxed text-muted-foreground">
                    {m.ui_save_import_merge_note({}, { locale: lang })}
                  </p>
                </>
              )}
            </div>
          </div>
        )}
      </section>

      <OfflineGuide key={lang} lang={lang} />

      <section className="mt-5 border-t border-[var(--border-soft)] pt-4">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 className="m-0 inline-flex items-center gap-1.5 text-[0.84rem] font-semibold text-[var(--ink-primary)]">
            <Sparkles size={14} strokeWidth={2} className="text-[var(--accent-gold)]" aria-hidden="true" />
            <span>{m.ui_light_orbs({}, { locale: lang })}</span>
          </h3>
          <span className="text-xs font-semibold tabular-nums text-[var(--accent-gold)]" aria-hidden="true">
            {orbCount} / 13
          </span>
        </div>
        <label className="orb-count flex items-center justify-between gap-2.5 rounded-xl border border-border bg-[#fffdf7] px-3 py-2 text-[0.82rem] text-foreground">
          <span>{m.ui_light_orbs_count_label({}, { locale: lang })}</span>
          <span className="inline-flex items-center gap-1.5">
            <Button
              variant="outline"
              size="icon"
              className="h-7 w-7 rounded-md p-0"
              disabled={orbCount <= 0}
              aria-label="-1"
              onClick={() => onOrbCountChange(Math.max(0, orbCount - 1))}
            >
              <Minus size={13} strokeWidth={2.2} aria-hidden="true" />
            </Button>
            <input
              type="number"
              inputMode="numeric"
              min={0}
              max={13}
              step={1}
              value={orbCount}
              className="h-7 w-14 rounded-md border border-border bg-white px-1.5 text-center font-semibold tabular-nums text-foreground [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
              aria-label={m.ui_light_orbs_count_label({}, { locale: lang })}
              aria-describedby="orb-count-hint"
              onChange={(event) => {
                const next = Number(event.currentTarget.value)
                if (Number.isFinite(next)) onOrbCountChange(next)
              }}
            />
            <Button
              variant="outline"
              size="icon"
              className="h-7 w-7 rounded-md p-0"
              disabled={orbCount >= 13}
              aria-label="+1"
              onClick={() => onOrbCountChange(Math.min(13, orbCount + 1))}
            >
              <Plus size={13} strokeWidth={2.2} aria-hidden="true" />
            </Button>
          </span>
        </label>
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
        <p className="m-0 text-[0.74rem] leading-relaxed text-muted-foreground" id="orb-count-hint">
          {m.ui_light_orbs_count_hint({}, { locale: lang })}
        </p>
      </section>

      <section className="mt-5 border-t border-[var(--border-soft)] pt-4">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 className="m-0 text-[0.84rem] font-semibold text-[var(--ink-primary)]">
            {m.ui_special_events({}, { locale: lang })}
          </h3>
          <span className="text-xs font-semibold tabular-nums text-muted-foreground" aria-hidden="true">
            {marks.filter((mark) => checkedKeys.includes(mark)).length} / {marks.length}
          </span>
        </div>
        <div className="grid grid-cols-1 gap-1.5">
          {marks.map((mark) => {
            const active = checkedKeys.includes(mark)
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
                  onChange={() => onToggleEvent(mark)}
                />
                <EventIcon mark={mark} active={active} size={19} />
                <span>{lookup('event.' + mark + '.label', mark)}</span>
              </label>
            )
          })}
        </div>
      </section>
    </div>
  )
}
