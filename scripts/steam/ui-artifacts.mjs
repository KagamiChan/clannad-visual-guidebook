import fs from 'node:fs'
import path from 'node:path'
import { readGeneratedPages, writeJson } from './lib.mjs'

function translated(entries, source) {
  if (!source) return null
  const value = entries[source.trim()]
  if (!value || (!value.en && !value.ja)) return null
  return { en: value.en || '', ja: value.ja || '' }
}

// Rebuild the compact frontend files from the committed persistent sources:
// generated/steam/bindings.json (node/menu/serial/witness mapping) and
// generated/steam/editorial.json (author translations). No private Steam
// extraction is required.
export function writeUiArtifacts({ root, bindings, editorial, generated }) {
  const pages = generated || readGeneratedPages(root)
  const entries = editorial?.entries || {}
  const generatedNodeById = new Map()
  for (const page of pages.pages) {
    for (const node of [...(page.metadataNodes || []), ...(page.nodes || [])]) {
      generatedNodeById.set(node.id, node)
    }
  }
  const i18nByNode = new Map()
  for (const page of pages.pages) {
    for (const node of [...(page.metadataNodes || []), ...(page.nodes || [])]) {
      const text = translated(entries, node.text)
      const comment = node.comment
      const selectText = comment
        ? translated(entries, comment.selectTokens.map((token) => token.text).join(''))
        : null
      const data = {
        text,
        comment: comment
          ? {
              title: translated(entries, comment.title),
              summary: translated(entries, comment.summary),
              caution: translated(entries, comment.caution),
              eventNote: translated(entries, comment.eventNote),
              selectText,
            }
          : null,
      }
      if (
        text ||
        data.comment?.title ||
        data.comment?.summary ||
        data.comment?.caution ||
        data.comment?.eventNote ||
        selectText
      )
        i18nByNode.set(node.id, data)
    }
  }

  const uiNodes = Object.fromEntries(
    Object.entries(bindings.nodes).map(([id, node]) => [
      id,
      {
        guide: node.guide,
        zh: node.zh,
        ja: node.ja,
        en: node.en,
        status: node.status,
        role: node.role,
        page: node.page,
        scene: node.scene || null,
        line: node.line ?? null,
        serial: node.serial || null,
        index: node.index ?? null,
        parentId: node.parentId || null,
        menuId: node.menuId || null,
        witnesses: node.witnesses || null,
        menuRefs: node.menuRefs || null,
        scriptNote: generatedNodeById.get(id)?.scriptNote || null,
        asideNotes: generatedNodeById.get(id)?.asideNotes || null,
        i18n: i18nByNode.get(id) || null,
      },
    ]),
  )

  const uiMenus = bindings.menus.map((menu) => ({
    id: menu.id,
    scriptMenuId: menu.scriptMenuId,
    page: menu.page,
    parentId: menu.parentId,
    scene: menu.scene,
    menuLine: menu.menuLine,
    role: menu.role,
    note: menu.note || null,
    variants: menu.variants || null,
    variantNote: menu.variantNote || null,
    choices: menu.choices.map((choice) => ({
      nodeId: choice.nodeId,
      guide: choice.guide,
      serial: choice.serial,
      index: choice.index,
      zh: choice.zh,
      ja: choice.ja,
      en: choice.en,
      extra: !!choice.extra,
      outcome: choice.outcome || null,
    })),
  }))

  const uiDir = path.join(root, 'generated', 'steam', 'ui')
  fs.rmSync(uiDir, { recursive: true, force: true })
  writeJson(path.join(uiDir, 'meta.json'), {
    schemaVersion: 1,
    edition: bindings.edition,
    coverage: {
      pages: bindings.coverage.pages,
      menus: bindings.coverage.menus,
      nodes: bindings.coverage.nodes,
      choices: bindings.coverage.choices,
      english: bindings.coverage.english,
    },
  })

  for (const page of pages.pages.filter((item) => item.page > 0)) {
    const pageNodes = Object.fromEntries(
      Object.entries(uiNodes).filter(([, node]) => node.page === page.page),
    )
    const refs = new Set(Object.values(pageNodes).flatMap((node) => node.menuRefs || []))
    writeJson(path.join(uiDir, 'pages', page.page + '.json'), {
      page: page.page,
      nodes: pageNodes,
      menus: uiMenus.filter((menu) => menu.page === page.page),
      referencedMenus: uiMenus.filter((menu) => refs.has(menu.scriptMenuId)),
    })
  }

  writeJson(
    path.join(uiDir, 'search.json'),
    Object.fromEntries(
      Object.entries(uiNodes)
        .filter(([, node]) => node.en || node.ja || node.zh || node.i18n)
        .map(([id, node]) => [
          id,
          {
            en: [
              node.en,
              node.i18n?.text?.en,
              node.i18n?.comment?.title?.en,
              node.i18n?.comment?.summary?.en,
              node.i18n?.comment?.selectText?.en,
              node.i18n?.comment?.eventNote?.en,
            ]
              .filter(Boolean)
              .join(' '),
            ja: [
              node.ja,
              node.i18n?.text?.ja,
              node.i18n?.comment?.title?.ja,
              node.i18n?.comment?.summary?.ja,
              node.i18n?.comment?.selectText?.ja,
              node.i18n?.comment?.eventNote?.ja,
            ]
              .filter(Boolean)
              .join(' '),
            zh: node.zh || '',
          },
        ]),
    ),
  )

  return { pages: pages.pages.length - 1, menus: uiMenus.length, nodes: Object.keys(uiNodes).length }
}
