import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron'
import type { SkinampBridge } from '@shared/bridge'

function on<T>(channel: string, cb: (payload: T) => void): () => void {
  const listener = (_e: IpcRendererEvent, payload: T): void => cb(payload)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

const invoke = ipcRenderer.invoke.bind(ipcRenderer)

const bridge: SkinampBridge = {
  platform: process.platform,
  log: (area, message) => invoke('log:write', area, message),
  session: {
    get: () => invoke('session:get'),
    login: (req) => invoke('session:login', req),
    logout: () => invoke('session:logout'),
    onChange: (cb) => on('session:changed', cb)
  },
  api: {
    call: (method, ...args) => invoke('api:call', method, args)
  },
  player: {
    onCommand: (cb) => on('player:command', cb),
    init: () => invoke('player:init'),
    ready: () => invoke('player:ready'),
    persist: (state) => invoke('player:persist', state),
    reportNowPlaying: (np) => invoke('player:now-playing', np),
    scrobble: (id, time) => invoke('player:scrobble', id, time),
    reportDefaultSkin: () => invoke('skins:default-selected'),
    setHitRects: (rects) => invoke('player:hit-rects', rects),
    hide: () => invoke('player:hide'),
    minimize: () => invoke('player:minimize'),
    fit: (dx, dy, width, height) => invoke('player:fit', dx, dy, width, height),
    expand: () => invoke('player:expand'),
    dragStart: () => invoke('player:drag-start'),
    dragEnd: () => invoke('player:drag-end')
  },
  skins: {
    list: () => invoke('skins:list'),
    importDialog: () => invoke('skins:import-dialog'),
    importFiles: (files) =>
      invoke('skins:import-paths', files.map((f) => webUtils.getPathForFile(f)).filter(Boolean)),
    remove: (id) => invoke('skins:delete', id),
    apply: (id) => invoke('skins:apply', id),
    onChange: (cb) => on('skins:changed', cb)
  },
  downloads: {
    list: () => invoke('downloads:list'),
    add: (songs) => invoke('downloads:add', songs),
    remove: (ids) => invoke('downloads:remove', ids),
    clear: () => invoke('downloads:clear'),
    usage: () => invoke('downloads:usage'),
    onChange: (cb) => on('downloads:changed', cb)
  },
  settings: {
    get: () => invoke('settings:get'),
    set: (patch) => invoke('settings:set', patch),
    onChange: (cb) => on('settings:changed', cb)
  }
}

contextBridge.exposeInMainWorld('skinamp', bridge)
