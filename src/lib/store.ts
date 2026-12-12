import { reactive, watch } from 'vue'
import type { Recipe } from './types'
import type { SyncData } from './sync/merge'

const KEY = 'filling-meals-recipes-v1'
const FAV_KEY = 'filling-meals-favorites-v1'
const META_KEY = 'filling-meals-sync-meta-v1'

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

function writeJson(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

const loadedRecipes = readJson<unknown>(KEY, [])
const loadedFavs = readJson<unknown>(FAV_KEY, [])
const loadedMeta = readJson<Partial<Pick<SyncData, 'deleted' | 'favorites'>>>(META_KEY, {})

const favIds = Array.isArray(loadedFavs) ? loadedFavs.filter((x): x is string => typeof x === 'string') : []
// Favorites saved before sync existed have no timestamp yet: give them the oldest possible one.
const favMeta: SyncData['favorites'] = { ...(loadedMeta.favorites ?? {}) }
for (const id of favIds) favMeta[id] ??= { on: true, ts: 1 }

export const store = reactive({
  recipes: (Array.isArray(loadedRecipes) ? loadedRecipes : []) as Recipe[],
  favorites: favIds,
  /** Sync bookkeeping: when recipes were deleted and when favorites changed. */
  deleted: (loadedMeta.deleted ?? {}) as Record<string, number>,
  favMeta,
  /** Bumped on every change made on this device (not on changes that came from sync). */
  localRevision: 0,
  saveError: '',
})

const SAVE_ERROR = 'Could not save to this browser (storage full or blocked). Export a backup to keep your changes.'
watch(
  () => [store.recipes, store.favorites, store.deleted, store.favMeta],
  () => {
    const ok =
      writeJson(KEY, store.recipes) &&
      writeJson(FAV_KEY, store.favorites) &&
      writeJson(META_KEY, { deleted: store.deleted, favorites: store.favMeta })
    store.saveError = ok ? '' : SAVE_ERROR
  },
  { deep: true },
)

const changed = () => store.localRevision++

export const isFavorite = (id: string) => store.favorites.includes(id)

export function toggleFavorite(id: string) {
  const on = !isFavorite(id)
  store.favorites = on ? [...store.favorites, id] : store.favorites.filter((x) => x !== id)
  store.favMeta[id] = { on, ts: Date.now() }
  changed()
}

export const newId = () => `mine-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`

export function upsert(r: Recipe) {
  const stamped = { ...r, updatedAt: Date.now() }
  const i = store.recipes.findIndex((x) => x.id === r.id)
  if (i >= 0) store.recipes[i] = stamped
  else store.recipes.unshift(stamped)
  delete store.deleted[r.id]
  changed()
}

export function remove(id: string) {
  store.recipes = store.recipes.filter((r) => r.id !== id)
  if (isFavorite(id)) {
    store.favorites = store.favorites.filter((x) => x !== id)
    store.favMeta[id] = { on: false, ts: Date.now() }
  }
  store.deleted[id] = Date.now()
  changed()
}

/** Replace the book recipes, keeping the user's own ones and any book recipe the user edited. */
export function setBookRecipes(book: Recipe[]) {
  const now = Date.now()
  const existing = new Map(store.recipes.map((r) => [r.id, r]))
  const merged = book.map((r) => {
    const old = existing.get(r.id)
    if (old && (old.updatedAt ?? 0) > 1) return old // edited by you (e.g. a picture added): keep your version
    // Freshly parsed recipes get the oldest timestamp, so any edit on another device wins over them.
    // A recipe you had deleted comes back, so it needs a timestamp newer than the deletion.
    return { ...r, updatedAt: r.id in store.deleted ? now : 1 }
  })
  for (const r of book) delete store.deleted[r.id]
  store.recipes = [...store.recipes.filter((r) => r.source !== 'book'), ...merged]
  changed()
}

/** Only allow web links (http/https) as picture sources. */
export function cleanImageUrl(url: unknown): string {
  if (typeof url !== 'string') return ''
  const u = url.trim()
  try {
    const parsed = new URL(u)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? u : ''
  } catch {
    return ''
  }
}

/** Accept a recipe from a file (backup or Drive), filling in anything missing. */
export function sanitizeRecipe(x: Partial<Recipe>): Recipe | null {
  if (!x || typeof x.title !== 'string') return null
  const str = (v: unknown) => (typeof v === 'string' ? v : '')
  return {
    id: typeof x.id === 'string' && x.id ? x.id : newId(),
    title: x.title,
    category: str(x.category),
    servings: str(x.servings),
    time: str(x.time),
    intro: str(x.intro),
    ingredients: Array.isArray(x.ingredients) ? x.ingredients.map(String) : [],
    method: str(x.method),
    tip: str(x.tip),
    image: cleanImageUrl(x.image) || undefined,
    updatedAt: typeof x.updatedAt === 'number' ? x.updatedAt : 1,
    source: x.source === 'book' ? 'book' : 'mine',
  }
}

// ---- sync helpers ----

export function getSyncData(): SyncData {
  return JSON.parse(JSON.stringify({ recipes: store.recipes, deleted: store.deleted, favorites: store.favMeta }))
}

/** Put merged data from sync into the store. Does not count as a local change. */
export function applySyncData(d: SyncData) {
  store.recipes = d.recipes
  store.deleted = d.deleted
  store.favMeta = d.favorites
  const recipeIds = new Set(d.recipes.map((r) => r.id))
  store.favorites = Object.entries(d.favorites)
    .filter(([id, f]) => f.on && recipeIds.has(id))
    .map(([id]) => id)
}

/** Read the synced file format (also accepts older backups). */
export function parseSyncFile(text: string): SyncData {
  const data = JSON.parse(text)
  const list: unknown = Array.isArray(data) ? data : data?.recipes
  if (!Array.isArray(list)) throw new Error('This file does not contain recipes.')
  const recipes = (list as Partial<Recipe>[]).map(sanitizeRecipe).filter((r): r is Recipe => r !== null)
  const deleted: SyncData['deleted'] = {}
  for (const [id, ts] of Object.entries(data?.deleted ?? {})) if (typeof ts === 'number') deleted[id] = ts
  const favorites: SyncData['favorites'] = {}
  if (data?.favoriteChanges && typeof data.favoriteChanges === 'object') {
    for (const [id, f] of Object.entries(data.favoriteChanges as Record<string, unknown>)) {
      const v = f as { on?: unknown; ts?: unknown }
      if (typeof v?.on === 'boolean' && typeof v?.ts === 'number') favorites[id] = { on: v.on, ts: v.ts }
    }
  } else if (Array.isArray(data?.favorites)) {
    // older backups: just a list of favorite ids
    for (const id of data.favorites) if (typeof id === 'string') favorites[id] = { on: true, ts: 1 }
  }
  return { recipes, deleted, favorites }
}

export function serializeSyncData(d: SyncData): string {
  return JSON.stringify({ app: 'filling-meals', version: 2, recipes: d.recipes, deleted: d.deleted, favoriteChanges: d.favorites })
}

// ---- backup files ----

export function exportJson(): string {
  const d = getSyncData()
  return JSON.stringify(
    {
      app: 'filling-meals',
      version: 2,
      recipes: d.recipes,
      favorites: store.favorites,
      deleted: d.deleted,
      favoriteChanges: d.favorites,
    },
    null,
    2,
  )
}

/** Restore a backup: its recipes are added or updated here (and synced if Drive sync is on). */
export function importJson(text: string): number {
  const data = JSON.parse(text)
  const list: unknown = Array.isArray(data) ? data : data?.recipes
  if (!Array.isArray(list)) throw new Error('This file does not contain recipes.')
  let n = 0
  for (const x of list as Partial<Recipe>[]) {
    const r = sanitizeRecipe(x)
    if (!r) continue
    upsert(r)
    n++
  }
  if (Array.isArray(data?.favorites)) {
    for (const id of data.favorites) if (typeof id === 'string' && !isFavorite(id)) toggleFavorite(id)
  }
  return n
}
