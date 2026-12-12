export interface Recipe {
  id: string
  title: string
  category: string
  servings: string
  time: string
  intro: string
  ingredients: string[]
  method: string
  tip: string
  /** Optional link to a photo of the dish. */
  image?: string
  /** When this recipe was last changed (ms since 1970). Used to merge changes across devices. */
  updatedAt?: number
  source: 'book' | 'mine'
}
