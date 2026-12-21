/// <reference types="vite/client" />
import type { SkinampBridge } from '@shared/bridge'

declare global {
  interface Window {
    skinamp: SkinampBridge
  }
}
