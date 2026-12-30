/**
 * Smoke test: the built app against the mock Subsonic server.
 *
 * It covers what unit tests cannot: the main process, IPC, the navi:// scheme,
 * and the parts that depend on Webamp internals (gapless and ReplayGain), which
 * switch themselves off without an error when Webamp changes.
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page
} from '@playwright/test'

// The mock server's only account (scripts/mock-navidrome.mjs).
const MOCK_USER = 'dev'
const MOCK_PASSWORD = 'dev'

let mock: ChildProcess
let serverUrl: string
let userData: string
let app: ElectronApplication
let page: Page
const pageErrors: string[] = []

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address()
      probe.close(() =>
        typeof address === 'object' && address
          ? resolve(address.port)
          : reject(new Error('no port'))
      )
    })
  })
}

function startMock(port: number): Promise<ChildProcess> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['scripts/mock-navidrome.mjs', String(port)])
    child.once('error', reject)
    child.once('exit', (code) => reject(new Error(`mock server exited with ${code}`)))
    child.stdout.on('data', (chunk: Buffer) => {
      if (chunk.toString().includes('Mock Navidrome')) resolve(child)
    })
  })
}

/** The app's own diagnostics log: what it played, streamed and could not set up. */
function diagnostics(): string {
  const file = join(userData, 'logs', 'skinamp.log')
  return existsSync(file) ? readFileSync(file, 'utf8') : ''
}

test.beforeAll(async () => {
  const port = await freePort()
  mock = await startMock(port)
  serverUrl = `http://127.0.0.1:${port}`

  // A fresh profile, so the test never touches a real one. The settings file
  // has no schema version, like one written by Skinamp 0.1.0.
  userData = mkdtempSync(join(tmpdir(), 'skinamp-e2e-'))
  mkdirSync(userData, { recursive: true })
  writeFileSync(
    join(userData, 'settings.json'),
    JSON.stringify({ notifications: false, replayGain: 'track' })
  )

  app = await electron.launch({ args: ['.', `--user-data-dir=${userData}`, '--mute-audio'] })
  page = await app.firstWindow()
  page.on('pageerror', (err) => pageErrors.push(err.message))
})

test.afterAll(async () => {
  await app?.close()
  mock?.kill()
  // Retries: on Windows the app can hold its files for a moment after it exits.
  if (userData) rmSync(userData, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
})

test('logs in, plays an album and skips to the next track', async () => {
  await test.step('Webamp and the Media Library render', async () => {
    await expect(page.locator('#main-window')).toBeVisible()
    await expect(page.getByText('Connect to Navidrome')).toBeVisible()
  })

  await test.step('log in to the mock server', async () => {
    await page.getByLabel('Server URL').fill(serverUrl)
    await page.getByLabel('Username').fill(MOCK_USER)
    await page.getByLabel('Password').fill(MOCK_PASSWORD)
    await page.getByRole('button', { name: 'Connect' }).click()
    // A fresh profile opens on Preferences, which now shows the account.
    await expect(page.getByText(`${MOCK_USER} @ ${serverUrl}`)).toBeVisible()
  })

  await test.step('double-click an album to play it', async () => {
    await page.locator('.ml-tree-item', { hasText: 'Audio' }).click()
    await page.getByText('Sine Wave Orchestra').first().click()
    await page.getByText('Pure Tones').first().dblclick()
    await expect.poll(diagnostics).toMatch(/\[player\] PLAYING s1 /)
    await expect.poll(diagnostics).toMatch(/\[stream\] stream s1.* -> 20[06] /)
  })

  await test.step('gapless and ReplayGain attached to Webamp', () => {
    const log = diagnostics()
    expect(log).not.toContain('gapless unavailable')
    expect(log).not.toContain('replay gain unavailable')
    // Track 1 is tagged -6 dB in the mock library.
    expect(log).toMatch(/replay gain x0\.50/)
  })

  await test.step('a transport command from the main process skips ahead', async () => {
    await app.evaluate(({ BrowserWindow }) => {
      for (const win of BrowserWindow.getAllWindows()) {
        win.webContents.send('player:command', { type: 'transport', action: 'next' })
      }
    })
    await expect.poll(diagnostics).toMatch(/\[player\] PLAYING s2 /)
  })

  await test.step('a genre lists all its songs, past the 500-song request limit', async () => {
    await page.locator('.ml-tree-item', { hasText: 'Genres' }).click()
    await page.locator('.ml-row', { hasText: 'Electronic' }).click()
    await expect(page.locator('.ml-status')).toHaveText(/^4 items/)

    // The mock answers each Drone page slowly. Until the last one is in, the
    // list must not keep showing (or playing) the genre picked before.
    await page.locator('.ml-row', { hasText: 'Drone' }).click()
    await expect(page.locator('.ml-status')).toHaveText(/^0 items/)
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeDisabled()

    await expect(page.locator('.ml-status')).toHaveText(/^1203 items/)
  })

  await test.step('a genre tagged on albums only lists the songs of those albums', async () => {
    await page.locator('.ml-row', { hasText: 'Big Beat' }).click()
    await expect(page.locator('.ml-status')).toHaveText(/^4 items/)
    await expect(page.locator('.ml-row', { hasText: 'Llama Whipping' })).toHaveCount(4)
    await expect
      .poll(diagnostics)
      .toMatch(/genre "Big Beat": read 4 songs from 1 albums with no tagged song/)
  })

  await test.step('a genre that fails to load shows the error, not an empty list', async () => {
    await page.locator('.ml-row', { hasText: 'Static' }).click()
    await expect(page.getByText('Genre unavailable')).toBeVisible()
    await expect(page.getByText('No songs')).toHaveCount(0)
    // Not the songs of the genre picked before it, either.
    await expect(page.locator('.ml-status')).toHaveText(/^0 items/)
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeDisabled()
  })

  await test.step('adding a song a playlist already has asks first', async () => {
    const added = async (): Promise<string[]> => {
      const log = (await (await fetch(`${serverUrl}/rest/__log`)).json()) as {
        endpoint: string
        params: { songIdToAdd?: string }
      }[]
      return log.flatMap((e) =>
        e.endpoint === 'updatePlaylist' && e.params.songIdToAdd ? [e.params.songIdToAdd] : []
      )
    }
    const addToTestMix = async (title: string): Promise<void> => {
      await page.locator('.ml-row', { hasText: title }).click({ button: 'right' })
      await page.getByRole('menuitem', { name: 'Add to playlist' }).hover()
      await page.getByRole('menuitem', { name: 'Test Mix' }).click()
    }

    // The mock's Test Mix playlist holds s1 (Tone 220 Hz) and s5.
    await page.locator('.ml-tree-item', { hasText: 'Audio' }).click()
    // Scoped to the library: Webamp's own playlist now shows the artist too.
    const library = page.locator('#ml-window')
    await library.getByText('Sine Wave Orchestra', { exact: true }).first().click()
    await library.getByText('Pure Tones', { exact: true }).first().click()

    await addToTestMix('Tone 220 Hz')
    await expect(page.getByText('“Tone 220 Hz” is already in Test Mix.')).toBeVisible()
    await page.getByRole('button', { name: 'Cancel' }).click()
    await expect(page.locator('.ml-dialog')).toHaveCount(0)
    expect(await added()).toEqual([])

    await addToTestMix('Tone 220 Hz')
    await page.getByRole('button', { name: 'Add anyway' }).click()
    await expect.poll(added).toEqual(['s1'])

    // A song the playlist does not have is added without a question.
    await addToTestMix('Tone 440 Hz')
    await expect.poll(added).toEqual(['s1', 's2'])
    await expect(page.locator('.ml-dialog')).toHaveCount(0)
  })

  await test.step('nothing failed along the way', () => {
    expect(pageErrors).toEqual([])
    const log = diagnostics()
    expect(log).not.toMatch(/\[renderer\] (uncaught|unhandled rejection)/)
    expect(log).not.toMatch(/\[store\] /)
  })

  await test.step('the settings file is saved with a schema version', async () => {
    await app.evaluate(({ app: electronApp }) => electronApp.emit('before-quit'))
    const saved = JSON.parse(readFileSync(join(userData, 'settings.json'), 'utf8')) as {
      schemaVersion?: number
      replayGain?: string
    }
    expect(saved).toMatchObject({ schemaVersion: 1, replayGain: 'track' })
  })
})
