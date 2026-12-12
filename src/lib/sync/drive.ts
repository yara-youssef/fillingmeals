// Google Drive access straight from the browser, using Google Identity Services for sign-in.
// Scope "drive.file" only lets this app see files it created itself - not the rest of your Drive.

const SCOPE = 'https://www.googleapis.com/auth/drive.file'
const FILE_NAME = 'Filling Meals recipes.json'
const API = 'https://www.googleapis.com/drive/v3/files'
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files'
const TOKEN_KEY = 'filling-meals-drive-token'

interface TokenResponse {
  access_token?: string
  expires_in?: number | string
  error?: string
  error_description?: string
}
interface TokenClient {
  requestAccessToken(opts?: { prompt?: string }): void
}
interface GoogleOAuth2 {
  initTokenClient(cfg: {
    client_id: string
    scope: string
    callback: (r: TokenResponse) => void
    error_callback?: (e: { type?: string; message?: string }) => void
  }): TokenClient
  revoke(token: string, done?: () => void): void
}
declare global {
  interface Window {
    google?: { accounts?: { oauth2?: GoogleOAuth2 } }
  }
}

export class DriveAuthError extends Error {}

let gisLoading: Promise<GoogleOAuth2> | null = null
function loadGis(): Promise<GoogleOAuth2> {
  if (window.google?.accounts?.oauth2) return Promise.resolve(window.google.accounts.oauth2)
  gisLoading ??= new Promise((resolve, reject) => {
    const s = document.createElement('script')
    s.src = 'https://accounts.google.com/gsi/client'
    s.async = true
    s.onload = () =>
      window.google?.accounts?.oauth2 ? resolve(window.google.accounts.oauth2) : reject(new Error('Google sign-in did not load.'))
    s.onerror = () => {
      gisLoading = null
      reject(new Error('Could not load Google sign-in. Check your internet connection.'))
    }
    document.head.appendChild(s)
  })
  return gisLoading
}

/** Start loading Google's sign-in script early, so the sign-in popup can open straight from a tap. */
export const preloadGoogle = () => loadGis().catch(() => {})

// ---- access token (lasts about an hour; kept in this browser until it expires) ----

interface StoredToken {
  token: string
  expires: number
}
function readToken(): StoredToken | null {
  try {
    const t = JSON.parse(localStorage.getItem(TOKEN_KEY) ?? 'null') as StoredToken | null
    return t && t.expires > Date.now() + 60_000 ? t : null
  } catch {
    return null
  }
}
export const hasValidToken = () => readToken() !== null
export function forgetToken() {
  try {
    localStorage.removeItem(TOKEN_KEY)
  } catch {
    /* ignore */
  }
}

/**
 * Ask Google for an access token. Must be called from a tap/click, because it opens Google's popup.
 * The first time it asks for permission; after that it usually closes again by itself.
 */
export async function signIn(clientId: string, firstTime: boolean): Promise<void> {
  const oauth2 = await loadGis()
  await new Promise<void>((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: clientId,
      scope: SCOPE,
      callback: (r) => {
        if (r.error || !r.access_token) {
          reject(new DriveAuthError(r.error_description || r.error || 'Google sign-in failed.'))
          return
        }
        const t: StoredToken = { token: r.access_token, expires: Date.now() + Number(r.expires_in ?? 3600) * 1000 }
        try {
          localStorage.setItem(TOKEN_KEY, JSON.stringify(t))
        } catch {
          /* still usable for this page */
        }
        memoryToken = t
        resolve()
      },
      error_callback: (e) =>
        reject(
          new DriveAuthError(
            e?.type === 'popup_closed' ? 'The Google window was closed before finishing.' : e?.type === 'popup_failed_to_open' ? 'The browser blocked the Google window. Allow pop-ups for this site and try again.' : e?.message || 'Google sign-in failed.',
          ),
        ),
    })
    client.requestAccessToken({ prompt: firstTime ? 'consent' : '' })
  })
}

let memoryToken: StoredToken | null = null
function token(): string {
  const t = readToken() ?? (memoryToken && memoryToken.expires > Date.now() + 60_000 ? memoryToken : null)
  if (!t) throw new DriveAuthError('Google sign-in has expired.')
  return t.token
}

export async function signOut() {
  const t = readToken()
  forgetToken()
  memoryToken = null
  if (t && window.google?.accounts?.oauth2) window.google.accounts.oauth2.revoke(t.token)
}

// ---- Drive file ----

async function call(url: string, init: RequestInit = {}): Promise<Response> {
  const res = await fetch(url, { ...init, headers: { ...(init.headers ?? {}), Authorization: `Bearer ${token()}` } })
  if (res.status === 401) {
    forgetToken()
    memoryToken = null
    throw new DriveAuthError('Google sign-in has expired.')
  }
  if (!res.ok) {
    let detail = ''
    try {
      detail = (await res.json())?.error?.message ?? ''
    } catch {
      /* ignore */
    }
    throw new Error(`Google Drive error ${res.status}${detail ? `: ${detail}` : ''}`)
  }
  return res
}

/** Find the app's file in Drive (the most recently changed one, if there are several). */
export async function findFile(): Promise<string | null> {
  const q = encodeURIComponent(`name = '${FILE_NAME}' and trashed = false`)
  const res = await call(`${API}?q=${q}&spaces=drive&orderBy=modifiedTime desc&fields=files(id)&pageSize=10`)
  const data = (await res.json()) as { files?: { id: string }[] }
  return data.files?.[0]?.id ?? null
}

export async function readFile(id: string): Promise<string> {
  return (await call(`${API}/${encodeURIComponent(id)}?alt=media`, { cache: 'no-store' })).text()
}

export async function createFile(content: string): Promise<string> {
  const boundary = `fm${Math.random().toString(36).slice(2)}`
  const body =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n` +
    JSON.stringify({ name: FILE_NAME, mimeType: 'application/json', description: 'Recipes synced by the Filling Meals app.' }) +
    `\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${content}\r\n--${boundary}--`
  const res = await call(`${UPLOAD}?uploadType=multipart&fields=id`, {
    method: 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body,
  })
  return ((await res.json()) as { id: string }).id
}

export async function writeFile(id: string, content: string): Promise<void> {
  await call(`${UPLOAD}/${encodeURIComponent(id)}?uploadType=media&fields=id`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: content,
  })
}

export const DRIVE_FILE_NAME = FILE_NAME
