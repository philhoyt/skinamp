import { app } from 'electron'
import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from 'node:fs'
import { join } from 'node:path'

/**
 * A small diagnostics log in <userData>/logs/skinamp.log, for problems that
 * only show up on a real server (Help › Show Diagnostics Log).
 *
 * Never log request URLs: Subsonic URLs carry the auth token and salt.
 */

const MAX_BYTES = 1_000_000
let file: string | null = null

export function logPath(): string {
  if (!file) {
    const dir = join(app.getPath('userData'), 'logs')
    mkdirSync(dir, { recursive: true })
    file = join(dir, 'skinamp.log')
  }
  return file
}

/** Appends one line; keeps one older file. Never throws: logging must not break playback. */
export function log(area: string, message: string): void {
  try {
    const path = logPath()
    if (existsSync(path) && statSync(path).size > MAX_BYTES) renameSync(path, `${path}.1`)
    appendFileSync(path, `${new Date().toISOString()} [${area}] ${message}\n`)
  } catch {
    // Disk full or read-only: drop the line.
  }
}

export function errorText(err: unknown): string {
  if (err instanceof Error) {
    const cause = (err as { cause?: unknown }).cause
    return cause
      ? `${err.name}: ${err.message} (cause: ${errorText(cause)})`
      : `${err.name}: ${err.message}`
  }
  return String(err)
}

/**
 * Passes a response body through unchanged and logs how it ended: finished,
 * cancelled by the player, or failed mid-stream (a dropped connection).
 */
export function tapBody(
  body: ReadableStream<Uint8Array>,
  onEnd: (outcome: string, bytes: number) => void
): ReadableStream<Uint8Array> {
  const reader = body.getReader()
  let bytes = 0
  let ended = false
  const end = (outcome: string): void => {
    if (ended) return
    ended = true
    onEnd(outcome, bytes)
  }
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      let chunk: Awaited<ReturnType<typeof reader.read>>
      try {
        chunk = await reader.read()
      } catch (err) {
        if (ended) return
        end(`error ${errorText(err)}`)
        controller.error(err)
        return
      }
      // The player may have cancelled while this read was in flight.
      if (ended) return
      if (chunk.done) {
        end('done')
        controller.close()
        return
      }
      bytes += chunk.value.byteLength
      controller.enqueue(chunk.value)
    },
    cancel(reason) {
      end('cancelled by player')
      return reader.cancel(reason)
    }
  })
}
