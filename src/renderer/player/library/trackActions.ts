import { useEffect, useRef, useState } from 'react'
import type { Playlist, Song } from '@shared/subsonic-types'
import { api, errorMessage } from './api'
import { useLibrary } from './context'
import { duplicateWarning, splitDuplicates, uniqueById } from './dupes'
import type { MenuItem } from './Menu'
import { usePrompt } from './Prompt'
import { rateMenu } from './Rating'

interface Options {
  /** Where messages go; the library's status line unless given. */
  flash?: (msg: string) => void
  /** Called after a star or unstar reached the server. */
  onFavorites?: () => void
}

export interface TrackActions {
  isStarred: (song: Song) => boolean
  ratingOf: (song: Song) => number
  /** Resolves to false when the server refused; the error is already shown. */
  star: (list: Song[], on: boolean) => Promise<boolean>
  rate: (list: Song[], value: number) => Promise<void>
  /**
   * Add to playlist, favorites, rate and download for these songs. Offline or
   * logged out, only what works without the server is left.
   */
  menuItems: (selected: Song[]) => MenuItem[]
}

/**
 * What can be done to tracks, shared by the Media Library's track lists and the
 * player's own menus. Dialogs open in the nearest PromptProvider.
 */
export function useTrackActions(options: Options = {}): TrackActions {
  const library = useLibrary()
  const { downloads, playlistsChanged, playlistsVersion, session, settings } = library
  const { starred, ratings, markStarred, markRated } = library
  const { ask, choose } = usePrompt()
  const flash = options.flash ?? library.flash
  const { onFavorites } = options
  const online = !!session?.loggedIn && !settings.offlineMode
  const [playlists, setPlaylists] = useState<Playlist[]>([])

  useEffect(() => {
    if (!online) return setPlaylists([])
    api.getPlaylists().then(setPlaylists, () => setPlaylists([]))
  }, [online, playlistsVersion])

  const isStarred = (s: Song): boolean => starred[s.id] ?? !!s.starred
  const ratingOf = (s: Song): number => ratings[s.id] ?? s.userRating ?? 0

  /** What the server refused, with the error to show; empty when everything was saved. */
  const refused = (list: Song[], results: PromiseSettledResult<unknown>[]): Song[] => {
    const failed = list.filter((_, i) => results[i]?.status === 'rejected')
    const first = results.find((r) => r.status === 'rejected')
    if (first) flash(errorMessage(first.reason))
    return failed
  }

  const star = async (list: Song[], on: boolean): Promise<boolean> => {
    const before = new Map(list.map((s) => [s.id, isStarred(s)]))
    markStarred(
      list.map((s) => s.id),
      on
    )
    const results = await Promise.allSettled(
      list.map((s) => (on ? api.star({ id: s.id }) : api.unstar({ id: s.id })))
    )
    // Every window shows these values, so take back the ones that were not saved.
    const failed = refused(list, results)
    for (const was of [true, false]) {
      const ids = failed.filter((s) => before.get(s.id) === was).map((s) => s.id)
      if (ids.length) markStarred(ids, was)
    }
    if (failed.length < list.length) onFavorites?.()
    return !failed.length
  }

  /** "Add to favorites" from the menu: skips songs that are already favorites and says so. */
  const addToFavorites = async (list: Song[]): Promise<void> => {
    const { fresh, dupes } = splitDuplicates(
      list,
      list.filter(isStarred).map((s) => s.id)
    )
    const saved = await star(fresh, true)
    if (saved && dupes.length)
      flash(`Added ${fresh.length} to favorites, ${dupes.length} already there`)
  }

  const rate = async (list: Song[], value: number): Promise<void> => {
    const before = new Map(list.map((s) => [s.id, ratingOf(s)]))
    markRated(
      list.map((s) => s.id),
      value
    )
    const results = await Promise.allSettled(list.map((s) => api.setRating(s.id, value)))
    for (const s of refused(list, results)) markRated([s.id], before.get(s.id) ?? 0)
  }

  // One add at a time: a second one would replace the first one's dialog.
  const addingToPlaylist = useRef(false)

  const addToPlaylist = async (list: Song[], playlist: Playlist | null): Promise<void> => {
    if (addingToPlaylist.current) return flash('Still adding to a playlist')
    addingToPlaylist.current = true
    try {
      if (playlist) {
        // If the playlist cannot be read, add without the duplicate check.
        const current = await api.getPlaylist(playlist.id).then(
          (p) => p.entry ?? [],
          () => []
        )
        const { fresh, dupes } = splitDuplicates(
          list,
          current.map((s) => s.id)
        )
        let adding = list
        if (dupes.length) {
          const choice = await choose(
            duplicateWarning(dupes, list.length, playlist.name),
            fresh.length ? ['Add all', 'Skip duplicates'] : ['Add anyway']
          )
          if (!choice) return
          if (choice === 'Skip duplicates') adding = uniqueById(fresh)
        }
        await api.updatePlaylist(playlist.id, { songIdToAdd: adding.map((s) => s.id) })
        flash(`Added ${adding.length} to ${playlist.name}`)
      } else {
        const name = await ask('New playlist name:')
        if (!name) return
        await api.createPlaylist(
          name,
          list.map((s) => s.id)
        )
        flash(`Created ${name}`)
      }
      playlistsChanged()
    } catch (e) {
      flash(errorMessage(e))
    } finally {
      addingToPlaylist.current = false
    }
  }

  const menuItems = (selected: Song[]): MenuItem[] => {
    const allDownloaded = selected.every((s) => downloads.get(s.id)?.status === 'done')
    const removeDownload: MenuItem = {
      label: 'Remove download',
      onClick: () => void window.skinamp.downloads.remove(selected.map((s) => s.id))
    }
    if (!online) return allDownloaded ? [removeDownload] : []
    const allStarred = selected.every(isStarred)
    return [
      {
        label: 'Add to playlist',
        submenu: [
          { label: 'New playlist…', onClick: () => void addToPlaylist(selected, null) },
          ...(playlists.length ? [{ separator: true }] : []),
          ...playlists.map((p) => ({
            label: p.name,
            onClick: () => void addToPlaylist(selected, p)
          }))
        ]
      },
      {
        label: allStarred ? 'Remove from favorites' : 'Add to favorites',
        onClick: () => void (allStarred ? star(selected, false) : addToFavorites(selected))
      },
      rateMenu(
        selected.length === 1 ? ratingOf(selected[0]!) : null,
        (n) => void rate(selected, n)
      ),
      allDownloaded
        ? removeDownload
        : {
            label: 'Download for offline',
            onClick: () => {
              void window.skinamp.downloads.add(selected)
              flash(`Downloading ${selected.length} track${selected.length === 1 ? '' : 's'}`)
            }
          }
    ]
  }

  return { isStarred, ratingOf, star, rate, menuItems }
}
