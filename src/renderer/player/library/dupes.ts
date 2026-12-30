interface Named {
  id: string
  title: string
}

/** Splits the songs being added into ones the list already has and ones it does not. */
export function splitDuplicates<T extends { id: string }>(
  adding: T[],
  existingIds: Iterable<string>
): { fresh: T[]; dupes: T[] } {
  const existing = new Set(existingIds)
  const fresh: T[] = []
  const dupes: T[] = []
  for (const s of adding) (existing.has(s.id) ? dupes : fresh).push(s)
  return { fresh, dupes }
}

/** Drops repeats of the same song, keeping the first of each. */
export function uniqueById<T extends { id: string }>(list: T[]): T[] {
  const seen = new Set<string>()
  return list.filter((s) => !seen.has(s.id) && seen.add(s.id))
}

/** The warning shown before adding songs that are already in `where`. */
export function duplicateWarning(dupes: Named[], total: number, where: string): string {
  if (total === 1) return `“${dupes[0]!.title}” is already in ${where}.`
  if (dupes.length === total) return `All ${total} tracks are already in ${where}.`
  return `${dupes.length} of ${total} tracks are already in ${where}.`
}
