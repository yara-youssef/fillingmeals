import type { Recipe } from '../types'

/** Everything that gets synced between devices. */
export interface SyncData {
  recipes: Recipe[]
  /** id -> time the recipe was deleted, so a deletion on one device reaches the others. */
  deleted: Record<string, number>
  /** id -> whether it is a favorite, and when that was last changed. */
  favorites: Record<string, { on: boolean; ts: number }>
}

const stamp = (r: Recipe) => r.updatedAt ?? 0

/**
 * Combine two copies item by item: for each recipe (and each favorite) the most recent change wins,
 * so edits made on different devices to different recipes are all kept.
 */
export function merge(a: SyncData, b: SyncData): SyncData {
  const deleted: Record<string, number> = { ...a.deleted }
  for (const [id, ts] of Object.entries(b.deleted)) deleted[id] = Math.max(ts, deleted[id] ?? 0)

  const byId = new Map<string, Recipe>()
  const order: string[] = []
  for (const r of [...a.recipes, ...b.recipes]) {
    const cur = byId.get(r.id)
    if (!cur) order.push(r.id)
    if (!cur || stamp(r) > stamp(cur)) byId.set(r.id, r)
  }
  const recipes: Recipe[] = []
  for (const id of order) {
    const r = byId.get(id)!
    if ((deleted[id] ?? -1) >= stamp(r)) continue // deleted after its last edit
    recipes.push(r)
    // Re-created or edited after a deletion: the deletion no longer applies.
    if (id in deleted) delete deleted[id]
  }

  const favorites: SyncData['favorites'] = { ...a.favorites }
  for (const [id, f] of Object.entries(b.favorites)) {
    if (!favorites[id] || f.ts > favorites[id]!.ts) favorites[id] = f
  }
  return { recipes, deleted, favorites }
}

/** Stable text form, used to tell whether two copies really differ. */
export function fingerprint(d: SyncData): string {
  const recipes = [...d.recipes].sort((x, y) => x.id.localeCompare(y.id))
  const sortObj = <T>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).sort(([x], [y]) => x.localeCompare(y)))
  return JSON.stringify({ recipes, deleted: sortObj(d.deleted), favorites: sortObj(d.favorites) })
}
