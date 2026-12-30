/**
 * How many songs each genre really lists, kept for as long as the app runs.
 *
 * The server counts only songs tagged with the genre, so its number is low for
 * a genre that is also tagged on albums. The counts live outside the Genres
 * view so they are still there when the view is opened again. They belong to
 * one login (`scope`) and are dropped when another one asks.
 */
let current = ''
let counts: ReadonlyMap<string, number> = new Map()

export function genreScope(session: { serverUrl?: string; username?: string } | null): string {
  return `${session?.username ?? ''}@${session?.serverUrl ?? ''}`
}

export function genreCounts(scope: string): ReadonlyMap<string, number> {
  if (scope !== current) {
    current = scope
    counts = new Map()
  }
  return counts
}

/** Stores a count and returns the counts for `scope`: a new map when it changed. */
export function rememberGenreCount(
  scope: string,
  genre: string,
  count: number
): ReadonlyMap<string, number> {
  const known = genreCounts(scope)
  if (known.get(genre) === count) return known
  counts = new Map(known).set(genre, count)
  return counts
}
