import type { AreteApi } from '@shared/types'

// Arete's screens call `window.arete`. Inside Praxis it is made of the engine's operations
// (../areteWindow.ts).
declare global {
  interface Window {
    arete: AreteApi
  }
}

declare module '*.png' {
  const src: string
  export default src
}

export {}
