import { reactive, watch } from 'vue'
import { store, getSyncData, applySyncData, parseSyncFile, serializeSyncData } from '../store'
import { merge, fingerprint, type SyncData } from './merge'
import * as drive from './drive'

/** OAuth client id from Google Cloud (public, not a secret). */
const DEFAULT_CLIENT_ID = '965287328823-4c98leatpoclmbdnci241hgp3haauahu.apps.googleusercontent.com'
/** VITE_GOOGLE_CLIENT_ID (e.g. the GOOGLE_CLIENT_ID repository variable) overrides the default; see README. */
export const GOOGLE_CLIENT_ID: string =
  (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim() || DEFAULT_CLIENT_ID

const ON_KEY = 'filling-meals-drive-sync'
const FILE_KEY = 'filling-meals-drive-file'

const ls = {
  get: (k: string) => {
    try {
      return localStorage.getItem(k)
    } catch {
      return null
    }
  },
  set: (k: string, v: string | null) => {
    try {
      if (v === null) localStorage.removeItem(k)
      else localStorage.setItem(k, v)
    } catch {
      /* ignore */
    }
  },
}

export type SyncStatus = 'unavailable' | 'off' | 'signin' | 'syncing' | 'synced' | 'error'

export const sync = reactive({
  enabled: ls.get(ON_KEY) === '1',
  status: 'off' as SyncStatus,
  lastSynced: 0,
  message: '',
  fileName: drive.DRIVE_FILE_NAME,
})

const emptyData = (): SyncData => ({ recipes: [], deleted: {}, favorites: {} })

let running = false
let again = false

/** Pull the Drive copy, merge it with this device's data, and push the result back. */
export async function syncNow(): Promise<void> {
  if (!sync.enabled || !GOOGLE_CLIENT_ID) return
  if (!drive.hasValidToken()) {
    sync.status = 'signin'
    return
  }
  if (running) {
    again = true
    return
  }
  running = true
  sync.status = 'syncing'
  sync.message = ''
  try {
    let id = ls.get(FILE_KEY)
    let remoteText: string | null = null
    if (id) {
      try {
        remoteText = await drive.readFile(id)
      } catch (e) {
        if (e instanceof drive.DriveAuthError) throw e
        id = null // file was deleted or is no longer reachable: look it up again
      }
    }
    if (!id) {
      id = await drive.findFile()
      remoteText = id ? await drive.readFile(id) : null
    }
    const remote = remoteText ? parseSyncFile(remoteText) : emptyData()

    // Merge with this device's data as it is right now (it may have changed while we were downloading).
    const local = getSyncData()
    const merged = merge(local, remote)
    const mergedPrint = fingerprint(merged)
    if (mergedPrint !== fingerprint(local)) applySyncData(merged)

    const content = serializeSyncData(merged)
    if (!id) id = await drive.createFile(content)
    else if (!remoteText || mergedPrint !== fingerprint(remote)) await drive.writeFile(id, content)
    ls.set(FILE_KEY, id)

    sync.status = 'synced'
    sync.lastSynced = Date.now()
  } catch (e) {
    if (e instanceof drive.DriveAuthError) {
      sync.status = 'signin'
    } else {
      sync.status = 'error'
      sync.message = (e as Error).message || 'Sync failed.'
    }
  } finally {
    running = false
    if (again) {
      again = false
      void syncNow()
    }
  }
}

/** First connection on this device: opens Google's permission window. Call from a tap. */
export async function connect() {
  sync.message = ''
  try {
    await drive.signIn(GOOGLE_CLIENT_ID, true)
    sync.enabled = true
    ls.set(ON_KEY, '1')
    await syncNow()
  } catch (e) {
    sync.status = sync.enabled ? 'signin' : 'off'
    sync.message = (e as Error).message
  }
}

/** Sign in again after Google's hour-long sign-in ran out. Call from a tap. */
export async function resume() {
  sync.message = ''
  try {
    await drive.signIn(GOOGLE_CLIENT_ID, false)
    await syncNow()
  } catch (e) {
    sync.status = 'signin'
    sync.message = (e as Error).message
  }
}

/** Stop syncing on this device. The file in Drive and the recipes on this device both stay. */
export async function disconnect() {
  await drive.signOut()
  sync.enabled = false
  sync.status = 'off'
  sync.message = ''
  ls.set(ON_KEY, null)
  ls.set(FILE_KEY, null)
}

// ---- automatic syncing ----

let timer: ReturnType<typeof setTimeout> | undefined
function soon(delay = 1500) {
  clearTimeout(timer)
  timer = setTimeout(() => void syncNow(), delay)
}

export function startAutoSync() {
  if (!GOOGLE_CLIENT_ID) {
    sync.status = 'unavailable'
    return
  }
  sync.status = sync.enabled ? (drive.hasValidToken() ? 'syncing' : 'signin') : 'off'
  if (sync.enabled) drive.preloadGoogle()
  // Push changes made on this device shortly after they happen.
  watch(
    () => store.localRevision,
    () => sync.enabled && soon(),
  )
  // Pick up changes from other devices when you come back to the app, and every few minutes while it is open.
  const pull = () => document.visibilityState === 'visible' && sync.enabled && soon(200)
  document.addEventListener('visibilitychange', pull)
  window.addEventListener('focus', pull)
  window.addEventListener('online', pull)
  setInterval(pull, 3 * 60_000)
  if (sync.enabled) void syncNow()
}
