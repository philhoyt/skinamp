/** The most songs a Subsonic server returns in one request. */
export const PAGE_SIZE = 500

/**
 * Collects every item of a paged list, one request at a time.
 *
 * It stops at the first page that brings nothing new. A short page is not a
 * stop signal: a server may cap its pages below the size asked for. Stopping on
 * "nothing new" also ends the loop on a server that ignores the offset.
 */
export async function allPages<T extends { id: string }>(
  fetchPage: (count: number, offset: number) => Promise<T[]>,
  pageSize = PAGE_SIZE
): Promise<T[]> {
  const all: T[] = []
  const seen = new Set<string>()
  let offset = 0
  for (;;) {
    const page = await fetchPage(pageSize, offset)
    const fresh = page.filter((item) => !seen.has(item.id))
    if (!fresh.length) return all
    for (const item of fresh) seen.add(item.id)
    all.push(...fresh)
    offset += page.length
  }
}
