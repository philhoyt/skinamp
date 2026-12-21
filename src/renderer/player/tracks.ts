import { naviUrl } from '@shared/ipc'
import type { Song } from '@shared/subsonic-types'
import type { URLTrack } from 'webamp'

export function songToTrack(song: Song): URLTrack {
  return {
    url: naviUrl.stream(song.id),
    duration: song.duration,
    defaultName: [song.artist, song.title].filter(Boolean).join(' - '),
    metaData: {
      artist: song.artist ?? 'Unknown Artist',
      title: song.title,
      album: song.album,
      albumArtUrl: song.coverArt ? naviUrl.cover(song.coverArt, 512) : undefined
    }
  }
}
