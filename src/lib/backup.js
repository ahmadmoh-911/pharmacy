import { Capacitor } from '@capacitor/core'
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'
import { db } from '../db'
import { toDayKey } from './format'

const AUTO_EVERY_MS = 4 * 3600 * 1000
const RETRY_AFTER_MS = 10 * 60 * 1000
const KEEP_FILES = 7
const REMIND_AFTER_DAYS = 7
const FOLDER = 'saydalitak-backup'
const AUTO_NAME = /^pharmapro-auto-\d{4}-\d{2}-\d{2}\.json$/

const autoName = () => `pharmapro-auto-${toDayKey(new Date())}.json`

export const isNative = () => Capacitor.isNativePlatform()

/**
 * Browsers that can save into a folder the user picked (Chrome and Edge).
 */
export const canPickFolder = () => !isNative() && 'showDirectoryPicker' in window

const getState = async () => (await db.settings.get('backup-state')) || { key: 'backup-state' }

const patchState = async (patch) => db.settings.put({ ...(await getState()), ...patch })

const getFolder = async () => (await db.settings.get('backup-folder'))?.handle || null

async function hasData() {
  return (await db.products.count()) + (await db.sales.count()) > 0
}

async function backupJson() {
  return JSON.stringify(await db.exportAllData())
}

/**
 * The oldest automatic files beyond the ones to keep.
 */
const expiredNames = (names) =>
  names
    .filter((name) => AUTO_NAME.test(name))
    .sort()
    .slice(0, -KEEP_FILES)

async function writeToDevice(json) {
  // Documents outlives the app if it's uninstalled; Data is the fallback without permission.
  for (const directory of [Directory.Documents, Directory.Data]) {
    try {
      await Filesystem.writeFile({
        path: `${FOLDER}/${autoName()}`,
        data: json,
        directory,
        encoding: Encoding.UTF8,
        recursive: true,
      })
    } catch (err) {
      if (directory === Directory.Data) {
        throw err
      }
      continue
    }

    try {
      const { files } = await Filesystem.readdir({ path: FOLDER, directory })
      for (const name of expiredNames(files.map((f) => f.name))) {
        await Filesystem.deleteFile({ path: `${FOLDER}/${name}`, directory })
      }
    } catch (err) {
      console.warn('[backup] could not remove old copies', err)
    }

    return directory === Directory.Documents ? 'documents' : 'app'
  }
}

async function writeToFolder(folder, json) {
  const file = await folder.getFileHandle(autoName(), { create: true })
  const writable = await file.createWritable()
  await writable.write(json)
  await writable.close()

  const names = []
  for await (const name of folder.keys()) {
    names.push(name)
  }
  for (const name of expiredNames(names)) {
    await folder.removeEntry(name)
  }

  return 'folder'
}

let running = false
let failedAt = 0

/**
 * Saves an automatic copy when the last one is over four hours old. One file per day is
 * kept, for the last seven days. In a browser it needs a folder the user has picked.
 */
export async function runAutoBackup({ force = false } = {}) {
  if (running) {
    return
  }

  running = true

  try {
    const state = await getState()

    if (!state.since) {
      await patchState({ since: new Date().toISOString() })
    }

    const now = Date.now()

    if (
      !force &&
      (now - new Date(state.auto_at || 0) < AUTO_EVERY_MS || now - failedAt < RETRY_AFTER_MS)
    ) {
      return
    }

    if (!(await hasData())) {
      return
    }

    let place

    if (isNative()) {
      place = await writeToDevice(await backupJson())
    } else {
      const folder = await getFolder()

      if (!folder || (await folder.queryPermission({ mode: 'readwrite' })) !== 'granted') {
        return
      }

      place = await writeToFolder(folder, await backupJson())
    }

    await patchState({ auto_at: new Date().toISOString(), auto_place: place, auto_error: null })
  } catch (err) {
    failedAt = Date.now()
    await patchState({ auto_error: err?.message || String(err) })
    throw err
  } finally {
    running = false
  }
}

/**
 * Lets the user pick the backup folder, or allow the saved one again, then saves a copy.
 */
export async function connectFolder({ pickNew = false } = {}) {
  let folder = pickNew ? null : await getFolder()

  if (folder) {
    if ((await folder.requestPermission({ mode: 'readwrite' })) !== 'granted') {
      return false
    }
  } else {
    folder = await window.showDirectoryPicker({ mode: 'readwrite', id: FOLDER })
    await db.settings.put({ key: 'backup-folder', handle: folder })
  }

  await runAutoBackup({ force: true })
  return true
}

/**
 * Hands the user a copy to keep off this device: the share sheet on Android, a download in
 * a browser. Returns the file name, or null if they closed the share sheet.
 */
export async function shareBackup() {
  const filename = `pharmapro-backup-${toDayKey(new Date())}.json`
  const json = await backupJson()

  if (isNative()) {
    const { uri } = await Filesystem.writeFile({
      path: filename,
      data: json,
      directory: Directory.Cache,
      encoding: Encoding.UTF8,
    })

    try {
      await Share.share({ title: filename, url: uri })
    } catch (err) {
      if (/cancel/i.test(err?.message || '')) {
        return null
      }
      throw err
    }
  } else {
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 4000)
  }

  await patchState({ copy_at: new Date().toISOString() })
  return filename
}

/**
 * What the backup card and the reminder show.
 */
export async function getBackupStatus() {
  const state = await getState()
  const folder = isNative() ? null : await getFolder()
  const allowed = folder && (await folder.queryPermission({ mode: 'readwrite' })) === 'granted'
  const lastCopy = state.copy_at || state.since
  const days = lastCopy ? Math.floor((Date.now() - new Date(lastCopy)) / 86400000) : 0

  return {
    ...state,
    folderName: folder?.name || null,
    needsPermission: !!folder && !allowed,
    remind: days >= REMIND_AFTER_DAYS && !allowed && (await hasData()),
  }
}
