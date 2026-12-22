import { createReadStream, existsSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'
import { Readable } from 'node:stream'
import { net, protocol } from 'electron'
import type { DownloadManager } from './cache/downloads'
import type { SubsonicClient } from './subsonic/client'
import { errorText, log, tapBody } from './log'
import { transcodeParams } from '@shared/replaygain'
import { parseRange } from './range'

export const SCHEME = 'navi'

/** Must run before app 'ready'. */
export function registerNaviScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        stream: true,
        corsEnabled: true
      }
    }
  ])
}

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': '*' }

const MIME: Record<string, string> = {
  mp3: 'audio/mpeg',
  flac: 'audio/flac',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/ogg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  wav: 'audio/wav',
  wsz: 'application/zip',
  zip: 'application/zip'
}

/** Serves a local file with HTTP Range support so the audio element can seek. */
export function serveFile(path: string, rangeHeader: string | null, contentType: string): Response {
  const size = statSync(path).size
  const range = parseRange(rangeHeader, size)
  const headers: Record<string, string> = {
    ...CORS,
    'Content-Type': contentType,
    'Accept-Ranges': 'bytes'
  }
  if (range) {
    const stream = createReadStream(path, { start: range.start, end: range.end })
    return new Response(Readable.toWeb(stream) as ReadableStream, {
      status: 206,
      headers: {
        ...headers,
        'Content-Length': String(range.end - range.start + 1),
        'Content-Range': `bytes ${range.start}-${range.end}/${size}`
      }
    })
  }
  return new Response(Readable.toWeb(createReadStream(path)) as ReadableStream, {
    status: 200,
    headers: { ...headers, 'Content-Length': String(size) }
  })
}

function withCors(res: Response): Response {
  const headers = new Headers(res.headers)
  for (const [k, v] of Object.entries(CORS)) headers.set(k, v)
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers })
}

const fail = (status: number, msg: string): Response =>
  new Response(msg, { status, headers: { ...CORS, 'Content-Type': 'text/plain' } })

export interface ProtocolDeps {
  client: () => SubsonicClient | null
  downloads: DownloadManager
  skinsDir: string
  offlineMode: () => boolean
  /** Streaming bitrate cap in kbps; 0 for the original file. */
  maxBitrate: () => number
  /** Called when the player fetches a skin file, i.e. the user switched skins. */
  onSkinServed?: (file: string) => void
}

export function handleNaviProtocol(deps: ProtocolDeps): void {
  protocol.handle(SCHEME, async (request) => {
    const url = new URL(request.url)
    const id = decodeURIComponent(url.pathname.replace(/^\//, ''))
    const range = request.headers.get('range')

    try {
      switch (url.host) {
        case 'stream': {
          const cached = deps.downloads.lookup(id)
          if (cached) {
            const ext = cached.entry.song.suffix ?? ''
            const type = cached.entry.song.contentType ?? MIME[ext] ?? 'application/octet-stream'
            return serveFile(cached.path, range, type)
          }
          if (deps.offlineMode()) return fail(503, 'Offline: track not downloaded')
          const client = deps.client()
          if (!client) return fail(401, 'Not logged in')
          const headers: Record<string, string> = {}
          if (range) headers.Range = range
          const t0 = Date.now()
          const tag = `stream ${id}${range ? ` ${range}` : ''}`
          // Abort the upstream download when the player drops the stream (a skip).
          // Cancelling the body alone leaves it running: on an HTTP/2 server a few
          // of those fill the shared connection and every later request hangs.
          const upstream = new AbortController()
          request.signal?.addEventListener('abort', () => upstream.abort())
          let res: Response
          try {
            const params = { id, ...transcodeParams(deps.maxBitrate()) }
            res = await net.fetch(client.buildUrl('stream', params), {
              headers,
              signal: upstream.signal
            })
          } catch (err) {
            log('stream', `${tag} failed after ${Date.now() - t0} ms: ${errorText(err)}`)
            throw err
          }
          log('stream', `${tag} -> ${res.status} in ${Date.now() - t0} ms`)
          if (!res.ok || !res.body) return withCors(res)
          const body = tapBody(res.body, (outcome, bytes) => {
            log('stream', `${tag} ${outcome} after ${bytes} bytes, ${Date.now() - t0} ms`)
            if (outcome !== 'done') upstream.abort()
          })
          return withCors(new Response(body, res))
        }
        case 'cover': {
          const client = deps.client()
          if (!client || deps.offlineMode()) return fail(404, 'No cover')
          const size = url.searchParams.get('size') ?? '300'
          const res = await net.fetch(client.buildUrl('getCoverArt', { id, size }))
          const out = withCors(res)
          out.headers.set('Cache-Control', 'max-age=604800')
          return out
        }
        case 'skin': {
          const file = join(deps.skinsDir, basename(id))
          if (!existsSync(file)) return fail(404, 'Skin not found')
          deps.onSkinServed?.(basename(id))
          return serveFile(file, range, 'application/zip')
        }
        default:
          return fail(404, 'Unknown resource')
      }
    } catch (err) {
      log('protocol', `${url.host} ${id} failed: ${errorText(err)}`)
      return fail(502, err instanceof Error ? err.message : 'Upstream error')
    }
  })
}
