// Minimal Subsonic-compatible server for local development and tests.
// Usage: node scripts/mock-navidrome.mjs [port]   (user: dev / password: dev)
import { createServer } from 'node:http'
import { createHash } from 'node:crypto'

const PORT = Number(process.argv[2] ?? 4533)
const USER = 'dev'
const PASS = 'dev'
const log = []

const artists = [
  { id: 'ar1', name: 'Sine Wave Orchestra' },
  { id: 'ar2', name: 'The Square Waves' }
]
const albums = [
  {
    id: 'al1',
    name: 'Pure Tones',
    artist: 'Sine Wave Orchestra',
    artistId: 'ar1',
    year: 1997,
    genre: 'Electronic',
    coverArt: 'al1'
  },
  {
    id: 'al2',
    name: 'Llama Whipping',
    artist: 'The Square Waves',
    artistId: 'ar2',
    year: 1999,
    genre: 'Rock',
    // Tagged on the album only: no song carries this genre.
    albumOnlyGenre: 'Big Beat',
    coverArt: 'al2'
  }
]
const songs = []
let n = 0
for (const al of albums) {
  for (let t = 1; t <= 4; t++) {
    n++
    songs.push({
      id: `s${n}`,
      title: `Tone ${220 * t} Hz`,
      album: al.name,
      albumId: al.id,
      artist: al.artist,
      artistId: al.artistId,
      track: t,
      year: al.year,
      genre: al.genre,
      coverArt: al.coverArt,
      duration: 40,
      suffix: 'wav',
      contentType: 'audio/wav',
      freq: 220 * t + (al.id === 'al2' ? 110 : 0),
      // Odd tracks are tagged quieter, even ones louder, to test ReplayGain.
      replayGain: {
        trackGain: t % 2 ? -6 : 3,
        albumGain: -2,
        trackPeak: t % 2 ? 0.9 : 0.5,
        albumPeak: 0.9
      }
    })
  }
}
// A genre bigger than one getSongsByGenre page (500), on no album.
const DRONE_SONGS = 1203
const DRONE_PAGE_DELAY_MS = 300
for (let i = 1; i <= DRONE_SONGS; i++) {
  songs.push({
    id: `d${i}`,
    title: `Drone ${i}`,
    artist: 'Long Tail',
    genre: 'Drone',
    duration: 40,
    suffix: 'wav',
    contentType: 'audio/wav',
    freq: 110
  })
}
for (const al of albums) {
  const s = songs.filter((x) => x.albumId === al.id)
  al.songCount = s.length
  al.duration = s.reduce((a, b) => a + b.duration, 0)
}
for (const ar of artists) ar.albumCount = albums.filter((a) => a.artistId === ar.id).length
const playlists = [{ id: 'pl1', name: 'Test Mix', songIds: ['s1', 's5'] }]
const starred = new Set()
const ratings = new Map()

const pub = (s) => {
  const { freq, ...rest } = s
  return {
    ...rest,
    starred: starred.has(s.id) ? '2026-01-01T00:00:00Z' : undefined,
    userRating: ratings.get(s.id)
  }
}

const pubAlbum = (a) => ({
  ...a,
  starred: starred.has(a.id) ? '2026-01-01T00:00:00Z' : undefined,
  userRating: ratings.get(a.id)
})

function wav(freq, seconds) {
  const rate = 8000,
    len = rate * seconds,
    buf = Buffer.alloc(44 + len * 2)
  buf.write('RIFF', 0)
  buf.writeUInt32LE(36 + len * 2, 4)
  buf.write('WAVE', 8)
  buf.write('fmt ', 12)
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20)
  buf.writeUInt16LE(1, 22)
  buf.writeUInt32LE(rate, 24)
  buf.writeUInt32LE(rate * 2, 28)
  buf.writeUInt16LE(2, 32)
  buf.writeUInt16LE(16, 34)
  buf.write('data', 36)
  buf.writeUInt32LE(len * 2, 40)
  for (let i = 0; i < len; i++)
    buf.writeInt16LE(Math.round(Math.sin((2 * Math.PI * freq * i) / rate) * 8000), 44 + i * 2)
  return buf
}

function png(color) {
  // 1x1 PNG of the given RGB color
  const zlib = require_zlib()
  const raw = Buffer.from([0, ...color])
  const chunk = (t, d) => {
    const b = Buffer.alloc(8 + d.length + 4)
    b.writeUInt32BE(d.length, 0)
    b.write(t, 4)
    d.copy(b, 8)
    b.writeUInt32BE(crc(Buffer.concat([Buffer.from(t), d])), 8 + d.length)
    return b
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(1, 0)
  ihdr.writeUInt32BE(1, 4)
  ihdr[8] = 8
  ihdr[9] = 2
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0))
  ])
}
import * as zlibMod from 'node:zlib'
function require_zlib() {
  return zlibMod
}
function crc(buf) {
  let c = ~0
  for (const b of buf) {
    c ^= b
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1
  }
  return ~c >>> 0
}

const ok = (extra = {}) => ({
  'subsonic-response': {
    status: 'ok',
    version: '1.16.1',
    type: 'navidrome',
    serverVersion: 'mock',
    openSubsonic: true,
    ...extra
  }
})
const err = (code, message) => ({
  'subsonic-response': { status: 'failed', version: '1.16.1', error: { code, message } }
})

// MOCK_SLOW_KBPS=256 streams audio at that rate, like a remote server, so
// tests can see what happens to requests the player abandons mid-stream.
const SLOW_KBPS = Number(process.env.MOCK_SLOW_KBPS || 0)
function sendBody(res, data) {
  if (!SLOW_KBPS) return res.end(data)
  const chunk = Math.max(1, Math.round((SLOW_KBPS * 1024) / 10))
  let offset = 0
  const timer = setInterval(() => {
    if (res.destroyed) return clearInterval(timer)
    res.write(data.subarray(offset, offset + chunk))
    offset += chunk
    if (offset >= data.length) {
      clearInterval(timer)
      res.end()
    }
  }, 100)
  res.on('close', () => clearInterval(timer))
}

createServer((req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`)
  const q = url.searchParams
  const endpoint = url.pathname.replace(/^\/rest\//, '').replace(/\.view$/, '')
  const json = (body) => {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(body))
  }

  if (endpoint === '__log') return json(log)
  const token = createHash('md5')
    .update(PASS + q.get('s'))
    .digest('hex')
  if (q.get('u') !== USER || q.get('t') !== token)
    return json(err(40, 'Wrong username or password'))
  log.push({
    endpoint,
    params: Object.fromEntries([...q].filter(([k]) => !['u', 't', 's', 'v', 'c', 'f'].includes(k)))
  })

  const id = q.get('id')
  switch (endpoint) {
    case 'ping':
      return json(ok())
    case 'getArtists':
      return json(
        ok({
          artists: {
            index: [
              { name: 'S', artist: artists },
              { name: 'T', artist: [] }
            ].filter((i) => i.artist.length)
          }
        })
      )
    case 'getArtist': {
      const a = artists.find((x) => x.id === id)
      return json(
        a
          ? ok({ artist: { ...a, album: albums.filter((al) => al.artistId === id).map(pubAlbum) } })
          : err(70, 'Not found')
      )
    }
    case 'getAlbum': {
      const a = albums.find((x) => x.id === id)
      return json(
        a
          ? ok({ album: { ...pubAlbum(a), song: songs.filter((s) => s.albumId === id).map(pub) } })
          : err(70, 'Not found')
      )
    }
    case 'getAlbumList2': {
      const g = q.get('genre')
      let list = albums.filter((a) => !g || a.genre === g || a.albumOnlyGenre === g).map(pubAlbum)
      // Like Navidrome: only rated albums, best first.
      if (q.get('type') === 'highest') {
        list = list.filter((a) => a.userRating > 0).sort((a, b) => b.userRating - a.userRating)
      }
      return json(ok({ albumList2: { album: Number(q.get('offset') ?? 0) > 0 ? [] : list } }))
    }
    case 'getGenres':
      return json(
        ok({
          genres: {
            genre: [
              // Like a real server: no song is tagged Big Beat, so it counts none.
              { value: 'Big Beat', songCount: 0, albumCount: 1 },
              { value: 'Drone', songCount: DRONE_SONGS, albumCount: 0 },
              { value: 'Electronic', songCount: 4, albumCount: 1 },
              { value: 'Rock', songCount: 4, albumCount: 1 },
              { value: 'Static', songCount: 1, albumCount: 0 }
            ]
          }
        })
      )
    case 'getRandomSongs': {
      const shuffled = [...songs].sort(() => Math.random() - 0.5)
      return json(
        ok({ randomSongs: { song: shuffled.slice(0, Number(q.get('size') ?? 10)).map(pub) } })
      )
    }
    case 'getSongsByGenre': {
      // Like Subsonic: 10 by default, never more than 500 in one answer.
      const count = Math.min(Number(q.get('count') ?? 10), 500)
      const offset = Number(q.get('offset') ?? 0)
      // A genre the server cannot read, so a test can see the error.
      if (q.get('genre') === 'Static') return json(err(0, 'Genre unavailable'))
      const inGenre = songs.filter((s) => s.genre === q.get('genre'))
      const page = ok({ songsByGenre: { song: inGenre.slice(offset, offset + count).map(pub) } })
      // The big genre answers slowly, so a test can see the list while it loads.
      if (q.get('genre') === 'Drone') return void setTimeout(() => json(page), DRONE_PAGE_DELAY_MS)
      return json(page)
    }
    case 'search3': {
      const t = (q.get('query') ?? '').toLowerCase()
      return json(
        ok({
          searchResult3: {
            artist: artists.filter((a) => a.name.toLowerCase().includes(t)),
            album: albums.filter((a) => a.name.toLowerCase().includes(t)).map(pubAlbum),
            song: songs.filter((s) => s.title.toLowerCase().includes(t)).map(pub)
          }
        })
      )
    }
    case 'getStarred2':
      return json(
        ok({
          starred2: {
            song: songs.filter((s) => starred.has(s.id)).map(pub),
            album: albums.filter((a) => starred.has(a.id)).map(pubAlbum),
            artist: artists.filter((a) => starred.has(a.id))
          }
        })
      )
    case 'star':
    case 'unstar':
      for (const k of ['id', 'albumId', 'artistId'])
        for (const v of q.getAll(k)) endpoint === 'star' ? starred.add(v) : starred.delete(v)
      return json(ok())
    case 'setRating':
      // One song the server will not rate, so a test can see a refused change undone.
      if (id === 's1') return json(err(0, 'Rating refused'))
      ratings.set(id, Number(q.get('rating')))
      return json(ok())
    case 'scrobble':
      return json(ok())
    case 'getPlaylists':
      return json(
        ok({
          playlists: {
            playlist: playlists.map((p) => ({
              id: p.id,
              name: p.name,
              songCount: p.songIds.length,
              duration: p.songIds.length * 40,
              coverArt: 'al1'
            }))
          }
        })
      )
    case 'getPlaylist': {
      const p = playlists.find((x) => x.id === id)
      return json(
        p
          ? ok({
              playlist: {
                id: p.id,
                name: p.name,
                songCount: p.songIds.length,
                entry: p.songIds.map((sid) => pub(songs.find((s) => s.id === sid)))
              }
            })
          : err(70, 'Not found')
      )
    }
    case 'createPlaylist': {
      const p = {
        id: `pl${playlists.length + 1}`,
        name: q.get('name'),
        songIds: q.getAll('songId')
      }
      playlists.push(p)
      return json(ok({ playlist: { id: p.id, name: p.name, entry: [] } }))
    }
    case 'updatePlaylist': {
      const p = playlists.find((x) => x.id === q.get('playlistId'))
      if (!p) return json(err(70, 'Not found'))
      if (q.get('name')) p.name = q.get('name')
      const rm = new Set(q.getAll('songIndexToRemove').map(Number))
      p.songIds = p.songIds.filter((_, i) => !rm.has(i)).concat(q.getAll('songIdToAdd'))
      return json(ok())
    }
    case 'deletePlaylist': {
      const i = playlists.findIndex((x) => x.id === id)
      if (i >= 0) playlists.splice(i, 1)
      return json(ok())
    }
    case 'stream':
    case 'download': {
      if (endpoint === 'stream') {
        const extra = ['maxBitRate', 'format', 'estimateContentLength']
          .filter((k) => q.has(k))
          .map((k) => `${k}=${q.get(k)}`)
        console.log(`stream ${id} ${extra.join(' ') || 'original'}`)
      }
      const s = songs.find((x) => x.id === id)
      if (!s) {
        res.writeHead(404)
        return res.end()
      }
      const data = wav(s.freq, s.duration)
      const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range ?? '')
      if (range && endpoint === 'stream') {
        const start = Number(range[1] || 0),
          end = range[2] ? Number(range[2]) : data.length - 1
        res.writeHead(206, {
          'Content-Type': 'audio/wav',
          'Accept-Ranges': 'bytes',
          'Content-Range': `bytes ${start}-${end}/${data.length}`,
          'Content-Length': end - start + 1
        })
        return sendBody(res, data.subarray(start, end + 1))
      }
      res.writeHead(200, {
        'Content-Type': 'audio/wav',
        'Accept-Ranges': 'bytes',
        'Content-Length': data.length
      })
      return sendBody(res, data)
    }
    case 'getLyricsBySongId': {
      // s1 has synced lyrics, s2 plain ones, the rest none.
      const line = Array.from({ length: 12 }, (_, i) => ({
        ...(id === 's1' ? { start: i * 2000 } : {}),
        value: `Line ${i + 1} of the sine wave song`
      }))
      const structuredLyrics =
        id === 's1' || id === 's2' ? [{ lang: 'eng', synced: id === 's1', line }] : []
      return json(ok({ lyricsList: { structuredLyrics } }))
    }
    case 'getCoverArt':
      res.writeHead(200, { 'Content-Type': 'image/png' })
      return res.end(png(id === 'al2' ? [200, 60, 40] : [40, 90, 200]))
    default:
      return json(err(0, `Not implemented: ${endpoint}`))
  }
}).listen(PORT, '127.0.0.1', () =>
  console.log(`Mock Navidrome on http://127.0.0.1:${PORT} (dev/dev)`)
)
