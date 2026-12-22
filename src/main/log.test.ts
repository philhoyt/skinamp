import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '/tmp' } }))

const { tapBody } = await import('./log')

function source(chunks: number): ReadableStream<Uint8Array> {
  let n = 0
  return new ReadableStream({
    pull(c) {
      if (n++ < chunks) c.enqueue(new Uint8Array(10))
      else c.close()
    }
  })
}

describe('tapBody', () => {
  it('reports done with the byte count', async () => {
    const outcomes: string[] = []
    const body = tapBody(source(3), (o, bytes) => outcomes.push(`${o} ${bytes}`))
    await new Response(body).arrayBuffer()
    expect(outcomes).toEqual(['done 30'])
  })

  it('reports a cancel once, even with a read in flight', async () => {
    const outcomes: string[] = []
    const body = tapBody(source(100), (o) => outcomes.push(o))
    const reader = body.getReader()
    await reader.read()
    await reader.cancel()
    await new Promise((r) => setTimeout(r, 10))
    expect(outcomes).toEqual(['cancelled by player'])
  })

  it('reports a mid-stream failure', async () => {
    const outcomes: string[] = []
    const failing = new ReadableStream<Uint8Array>({
      pull(c) {
        c.error(new TypeError('network reset'))
      }
    })
    const body = tapBody(failing, (o) => outcomes.push(o))
    await expect(new Response(body).arrayBuffer()).rejects.toThrow()
    expect(outcomes).toEqual(['error TypeError: network reset'])
  })
})
