import type { AreteApi } from '../../shared/types'

// Arete's screens call `window.arete`. Inside Praxis it is made of the engine's operations
// (src/components/progress/areteWindow.ts in the Praxis repo).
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
