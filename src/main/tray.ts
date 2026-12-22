import { join } from 'node:path'
import { Menu, Tray, app, nativeImage } from 'electron'
import type { NowPlaying, Settings, TransportAction } from '@shared/ipc'

export interface TrayActions {
  togglePlayer: () => void
  showLibrary: () => void
  transport: (action: TransportAction) => void
  setSettings: (patch: Partial<Settings>) => void
  quit: () => void
}

function resourcesPath(file: string): string {
  return app.isPackaged
    ? join(process.resourcesPath, file)
    : join(app.getAppPath(), 'resources', file)
}

export class AppTray {
  private tray: Tray

  constructor(private readonly actions: TrayActions) {
    const icon =
      process.platform === 'darwin'
        ? nativeImage.createFromPath(resourcesPath('trayTemplate.png'))
        : nativeImage.createFromPath(resourcesPath('icon.png')).resize({ width: 16, height: 16 })
    if (process.platform === 'darwin') icon.setTemplateImage(true)
    this.tray = new Tray(icon)
    this.tray.setToolTip('Skinamp')
    if (process.platform !== 'darwin') this.tray.on('click', () => actions.togglePlayer())
  }

  update(np: NowPlaying, settings: Settings): void {
    const a = this.actions
    const song = np.song
    const label = song ? `${song.artist ?? 'Unknown'} — ${song.title}` : 'Nothing playing'
    this.tray.setToolTip(song ? `Skinamp: ${label}` : 'Skinamp')
    const menu = Menu.buildFromTemplate([
      { label: label.length > 60 ? `${label.slice(0, 57)}…` : label, enabled: false },
      { type: 'separator' },
      {
        label: np.status === 'PLAYING' ? 'Pause' : 'Play',
        click: () => a.transport('playPause')
      },
      { label: 'Next', click: () => a.transport('next') },
      { label: 'Previous', click: () => a.transport('previous') },
      { label: 'Stop', click: () => a.transport('stop') },
      { type: 'separator' },
      { label: 'Show/Hide Player', click: a.togglePlayer },
      { label: 'Media Library', click: () => a.showLibrary() },
      { type: 'separator' },
      {
        label: 'Always on Top',
        type: 'checkbox',
        checked: settings.alwaysOnTop,
        click: (item) => a.setSettings({ alwaysOnTop: item.checked })
      },
      {
        label: 'Track Notifications',
        type: 'checkbox',
        checked: settings.notifications,
        click: (item) => a.setSettings({ notifications: item.checked })
      },
      {
        label: 'Offline Mode',
        type: 'checkbox',
        checked: settings.offlineMode,
        click: (item) => a.setSettings({ offlineMode: item.checked })
      },
      { type: 'separator' },
      { label: 'Quit Skinamp', click: a.quit }
    ])
    this.tray.setContextMenu(menu)
  }
}
