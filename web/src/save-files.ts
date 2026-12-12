import { describeSave, isSaveFileName, parseSaveBuffer, parseSaveFolder, type SaveReport } from './save'

type Folder = { name: string; files: File[] }
export type SaveSource = File | Promise<Folder>

// Only expose the read operations used by the picker.
type Directory = {
  kind: 'directory'
  name: string
  values(): AsyncIterable<Directory | { kind: 'file'; name: string; getFile(): Promise<File> }>
}

declare global {
  interface Window {
    showDirectoryPicker?: (options: { mode: 'read' }) => Promise<Directory>
  }
}

export async function pickFolder(): Promise<Folder> {
  const root = await window.showDirectoryPicker!({ mode: 'read' })
  const files: File[] = []
  async function scan(dir: Directory) {
    for await (const entry of dir.values()) {
      if (entry.kind === 'file') {
        if (isSaveFileName(entry.name)) files.push(await entry.getFile())
      } else if (dir === root && entry.name.toLowerCase() === 'savedata') await scan(entry)
    }
  }
  await scan(root)
  return { name: root.name, files }
}

export async function inputFolder(selection: File[]): Promise<Folder> {
  const files = selection.filter(file => !file.webkitRelativePath || /^[^/]+\/(?:savedata\/)?[^/]+$/i.test(file.webkitRelativePath))
  return { name: selection[0]?.webkitRelativePath.split('/')[0] ?? '', files }
}

export function droppedSaves(data: DataTransfer): SaveSource {
  // Capture entries synchronously while the drag data store is accessible.
  const entries = Array.from(data.items, item => item.webkitGetAsEntry?.()).filter(entry => entry != null)
  const files = Array.from(data.files)
  if (!entries.some(entry => entry.isDirectory)) return files.length === 1 ? files[0] : inputFolder(files)
  return readEntries(entries)
}

async function readEntries(entries: FileSystemEntry[]): Promise<Folder> {
  const files: File[] = []
  async function scan(entry: FileSystemEntry, depth: number) {
    if (entry.isFile) {
      if (isSaveFileName(entry.name)) {
        files.push(await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject)))
      }
    } else if (!depth || (depth === 1 && entry.name.toLowerCase() === 'savedata')) {
      const reader = (entry as FileSystemDirectoryEntry).createReader()
      while (true) {
        const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject))
        if (!batch.length) break
        for (const child of batch) await scan(child, depth + 1)
      }
    }
  }
  for (const entry of entries) await scan(entry, 0)
  return { name: entries.length === 1 ? entries[0].name : '', files }
}

export async function readSaves(source: SaveSource) {
  if (source instanceof File) {
    if (!isSaveFileName(source.name)) throw new Error('Unsupported extension')
    return { report: describeSave(parseSaveBuffer(new Uint8Array(await source.arrayBuffer()))), fileName: source.name }
  }
  const { name, files } = await source
  const saves = []
  for (const file of files) {
    if (!isSaveFileName(file.name)) continue
    const bytes = file.name.toLowerCase() === 'read.sav' ? new Uint8Array() : new Uint8Array(await file.arrayBuffer())
    saves.push({ name: file.name, bytes })
  }
  const { global, globalName, ...folder } = parseSaveFolder(saves)
  const report: SaveReport = global ?? { kind: 'slot', facts: [], import: { inspectOnly: true, events: [] } }
  return { report, fileName: globalName ?? folder.slots[0].fileName, folder: { ...folder, name } }
}
