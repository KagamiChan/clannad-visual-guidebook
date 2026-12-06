import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import aboutEn from './content/about.en.md?raw'
import aboutJa from './content/about.ja.md?raw'
import aboutZh from './content/about.zh-CN.md?raw'
import { m, type Lang } from './i18n'
import { manifest } from './manifest'

const ABOUT_MD: Record<Lang, string> = {
  'zh-CN': aboutZh,
  en: aboutEn,
  ja: aboutJa,
}

const miscLogos = import.meta.glob('./assets/guidebook/Ori/Misc/Misc_Logo_*.png', {
  query: '?url',
  import: 'default',
  eager: true,
}) as Record<string, string>

const creditLogos = (manifest.assets?.creditLogos ?? []).map((logo) => ({
  key: logo.key,
  src: miscLogos['./assets/guidebook/Ori/' + logo.file],
}))

export function AboutPage({ lang }: { lang: Lang }) {
  const creditLogoAlt = {
    kami: m.ui_credits_logos_kami({}, { locale: lang }),
    keyfc: m.ui_credits_logos_keyfc({}, { locale: lang }),
    clannad: m.ui_credits_logos_clannad({}, { locale: lang }),
  }

  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <article className="about mx-auto max-w-3xl px-[clamp(1.25rem,5vw,3.5rem)] pt-8 pb-14 text-[0.94rem] leading-[1.75] text-[var(--ink-primary)]">
        <Markdown
          remarkPlugins={[remarkGfm]}
          components={{
            h1: ({ children }) => (
              <h1
                id="entry-about"
                className="mt-0 mb-6 text-[1.75rem] font-bold tracking-[-0.02em] text-[#1a332b]"
              >
                {children}
              </h1>
            ),
            h2: ({ children }) => (
              <h2 className="mt-8 mb-3 border-b border-[var(--border-soft)] pb-1.5 text-[1.12rem] font-semibold text-[#1f3d33]">
                {children}
              </h2>
            ),
            h3: ({ children }) => (
              <h3 className="mt-5 mb-2 text-[0.98rem] font-semibold text-[#2d5044]">{children}</h3>
            ),
            p: ({ children }) => <p className="my-3 text-[0.93rem] leading-[1.75]">{children}</p>,
            a: ({ href, children }) => (
              <a
                href={href}
                target="_blank"
                rel="noreferrer"
                className="break-words text-[#265f82] underline decoration-[#265f82]/40 underline-offset-2 transition-colors hover:decoration-[#265f82]"
              >
                {children}
              </a>
            ),
            ul: ({ children }) => (
              <ul className="my-3 list-disc space-y-1.5 pl-5">{children}</ul>
            ),
            ol: ({ children }) => (
              <ol className="my-3 list-decimal space-y-1.5 pl-5">{children}</ol>
            ),
            blockquote: ({ children }) => (
              <blockquote className="my-4 rounded-r-lg border-l-[3px] border-[#c8a962] bg-[#faf7ec] px-4 py-2.5 text-[0.88rem] text-[#554a30] [&>p]:my-1">
                {children}
              </blockquote>
            ),
            code: ({ children }) => (
              <code className="rounded bg-[#edf0e4] px-1.5 py-0.5 font-mono text-[0.84em] text-[#284237]">
                {children}
              </code>
            ),
            table: ({ children }) => (
              <div className="my-4 overflow-x-auto rounded-xl border border-[#dfe5d7] bg-card">
                <table className="w-full border-collapse text-left text-[0.88rem]">{children}</table>
              </div>
            ),
            thead: ({ children }) => (
              <thead className="border-b border-[#dfe5d7] bg-[#f4f6ee] text-[0.78rem] font-semibold text-muted-foreground">
                {children}
              </thead>
            ),
            th: ({ children }) => <th className="px-4 py-2.5 font-semibold">{children}</th>,
            td: ({ children }) => (
              <td className="border-t border-[#ecefe5] px-4 py-2.5 align-top first:w-32 first:font-medium first:text-muted-foreground">
                {children}
              </td>
            ),
            hr: () => <hr className="my-6 border-0 border-t border-[var(--border-soft)]" />,
          }}
        >
          {ABOUT_MD[lang]}
        </Markdown>

        {creditLogos.length > 0 && (
          <div className="credit-logos mt-8 flex flex-wrap items-center gap-3 border-t border-[var(--border-soft)] pt-5">
            {creditLogos.map((logo) => (
              <img
                key={logo.key}
                className="h-7 w-auto"
                src={logo.src}
                alt={creditLogoAlt[logo.key as keyof typeof creditLogoAlt]}
              />
            ))}
          </div>
        )}
      </article>
    </div>
  )
}
