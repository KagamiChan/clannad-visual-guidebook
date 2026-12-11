import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, Search, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { m, type Lang } from './i18n'
import { loadDocs, resultLimit, searchDocs, type SearchDoc } from './search'

export function SearchPalette({ lang, onSelect, shortcutEnabled = true }: {
  lang: Lang
  onSelect: (sectionId: string, nodeId: string) => void
  shortcutEnabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [apple, setApple] = useState(false)
  const locale = { locale: lang }
  const label = m.ui_search_label({}, locale)

  useEffect(() => {
    setApple(/Mac|iPhone|iPad/.test(navigator.platform))
  }, [])

  useEffect(() => {
    if (!shortcutEnabled) return
    function onShortcut(event: KeyboardEvent) {
      if (
        event.defaultPrevented || event.isComposing || event.altKey ||
        !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'k'
      ) return
      event.preventDefault()
      setOpen(true)
    }
    window.addEventListener('keydown', onShortcut)
    return () => window.removeEventListener('keydown', onShortcut)
  }, [shortcutEnabled])

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          className="search-trigger ml-auto h-10 rounded-full border-border bg-secondary/75 px-2.5 text-muted-foreground shadow-none hover:border-[var(--border-strong)] hover:bg-muted/85 hover:text-foreground sm:h-9 sm:min-w-48 sm:justify-start sm:px-3"
          aria-keyshortcuts="Meta+K Control+K"
          aria-label={label}
          title={label}
        >
          <Search size={15} className="text-primary/80" aria-hidden="true" />
          <span className="max-sm:sr-only">{label}</span>
          <kbd className="ml-auto hidden rounded-md border border-border bg-card px-1.5 py-0.5 font-sans text-[0.65rem] font-medium text-muted-foreground shadow-2xs min-[800px]:inline-block">
            {apple ? '⌘ K' : 'Ctrl K'}
          </kbd>
        </Button>
      </DialogTrigger>
      {open && <SearchDialog key={lang} lang={lang} onSelect={(result) => {
        setOpen(false)
        onSelect(result.sectionId, result.nodeId)
      }} />}
    </Dialog>
  )
}

function SearchDialog({ lang, onSelect }: { lang: Lang; onSelect: (result: SearchDoc) => void }) {
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const [docs, setDocs] = useState<SearchDoc[] | null>(null)
  const [failed, setFailed] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const activeOption = useRef<HTMLLIElement>(null)
  const listId = useId()
  const locale = { locale: lang }
  const hasQuery = query.trim().length > 0
  const needsDocs = hasQuery && !docs

  useEffect(() => {
    if (!needsDocs) return
    let live = true
    loadDocs(lang).then(
      (loaded) => { if (live) setDocs(loaded) },
      () => { if (live) setFailed(true) },
    )
    return () => { live = false }
  }, [lang, needsDocs])

  const matched = useMemo(() => docs && hasQuery ? searchDocs(docs, query) : [], [docs, hasQuery, query])
  const results = matched.slice(0, resultLimit)

  useEffect(() => {
    activeOption.current?.scrollIntoView({ block: 'nearest' })
  }, [index])

  function changeQuery(next: string) {
    setQuery(next)
    setIndex(0)
    if (!next.trim()) setFailed(false)
  }

  return (
    <DialogContent
      className="search-dialog top-[max(1rem,12dvh)] max-h-[min(72dvh,36rem)] w-[min(36rem,calc(100%-1.25rem))] translate-y-0"
      lang={lang}
      closeLabel={m.ui_close({}, locale)}
      aria-describedby={undefined}
      onOpenAutoFocus={(event) => {
        event.preventDefault()
        input.current?.focus()
      }}
    >
      <DialogHeader className="bg-transparent">
        <DialogTitle>{m.ui_search_label({}, locale)}</DialogTitle>
      </DialogHeader>
      <div className="relative mx-4 mt-4 mb-2 flex items-center rounded-lg border border-border bg-background text-primary focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-ring">
        <Search className="pointer-events-none absolute left-3" size={17} aria-hidden="true" />
        <input
          ref={input}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={results.length > 0}
          aria-controls={results.length ? listId : undefined}
          aria-activedescendant={results.length ? listId + '-' + index : undefined}
          aria-label={m.ui_search_label({}, locale)}
          placeholder={m.ui_search_placeholder({}, locale)}
          className="w-full rounded-lg py-2.5 pr-11 pl-10 text-base text-foreground placeholder:text-muted-foreground focus-visible:outline-none"
          value={query}
          onChange={(event) => changeQuery(event.target.value)}
          onKeyDown={(event) => {
            if (!results.length || event.nativeEvent.isComposing) return
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault()
              const delta = event.key === 'ArrowDown' ? 1 : -1
              setIndex((current) => (current + delta + results.length) % results.length)
            } else if (event.key === 'Enter') {
              event.preventDefault()
              onSelect(results[index])
            }
          }}
        />
        {query && (
          <Button
            variant="ghost"
            size="icon"
            className="absolute right-1.5"
            aria-label={m.ui_clear_search({}, locale)}
            onClick={() => {
              changeQuery('')
              input.current?.focus()
            }}
          >
            <X size={14} aria-hidden="true" />
          </Button>
        )}
      </div>
      {hasQuery && (
        <div className="results flex min-h-0 flex-col">
          {docs ? (
            <p className="search-count mx-5 my-1 text-xs text-muted-foreground" role="status">
              {m.ui_results_count({ count: matched.length }, locale)}
              {matched.length > results.length && m.ui_results_cap({ count: results.length }, locale)}
            </p>
          ) : failed ? (
            <p className="search-error px-5 py-3 text-sm text-destructive" role="alert">
              {m.ui_search_index_error({}, locale)}
            </p>
          ) : (
            <p className="search-status px-5 py-3 text-sm text-muted-foreground" role="status">
              {m.ui_search_index_loading({}, locale)}
            </p>
          )}
          {docs && !results.length && (
            <p className="empty px-5 py-3 text-sm text-muted-foreground">{m.ui_no_results({}, locale)}</p>
          )}
          {results.length > 0 && (
            <ul id={listId} role="listbox" aria-label={m.ui_search_label({}, locale)} className="min-h-0 overflow-auto overscroll-contain px-3 pt-1 pb-3">
              {results.map((result, position) => (
                <li
                  key={result.sectionId + '/' + result.nodeId}
                  id={listId + '-' + position}
                  ref={position === index ? activeOption : undefined}
                  role="option"
                  aria-selected={position === index}
                  className="grid cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-lg border border-transparent px-3 py-2 text-sm transition-colors hover:bg-secondary/70 aria-selected:border-[#c3dceb] aria-selected:bg-[#eaf5fb]"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => onSelect(result)}
                >
                  <span className="min-w-0">
                    <span className="result-text block font-semibold [overflow-wrap:anywhere]">{result.text}</span>
                    <small className="mt-0.5 block text-xs text-muted-foreground">
                      {result.routeLabel === result.sectionTitle
                        ? result.sectionTitle
                        : result.routeLabel + ' · ' + result.sectionTitle}
                    </small>
                  </span>
                  <ArrowUpRight size={15} className="text-primary" aria-hidden="true" />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </DialogContent>
  )
}
