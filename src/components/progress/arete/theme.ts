// The chart colours for Arete's screens, and which set (light or dark) is showing.
import { create } from 'zustand'
import type { Phase } from '@shared/sun'

export type ThemeName = Phase

interface ThemeState {
  name: ThemeName
  set: (name: ThemeName) => void
}

export const useTheme = create<ThemeState>((set) => ({
  name: 'night',
  set: (name) => set({ name })
}))

/** Chart colours, matching Praxis's tokens in src/styles.css. */
export interface ChartPalette {
  text: string
  grid: string
  accent: string
  primary: string
  muted: string
  ok: string
  tooltipBg: string
  tooltipBorder: string
  tooltipText: string
}

// In Praxis the charts are drawn in Praxis's colours (the tokens at the top of src/styles.css): one light set and one
// dark set, whichever the canvas is showing. The five times of day only choose between the two.
const LIGHT: ChartPalette = {
  tooltipBg: '#ffffff',
  tooltipBorder: '#dce0e7',
  tooltipText: '#1f232b',
  text: '#4f5562',
  grid: 'rgba(31, 35, 43, 0.09)',
  accent: '#c4821a',
  primary: '#5b5fd8',
  muted: 'rgba(91, 95, 216, 0.32)',
  ok: '#2f8a55'
}
const DARK: ChartPalette = {
  tooltipBg: '#222731',
  tooltipBorder: '#2b303a',
  tooltipText: '#e4e0d8',
  text: '#a9a69f',
  grid: 'rgba(228, 224, 216, 0.12)',
  accent: '#f0b75a',
  primary: '#9aa0ff',
  muted: 'rgba(154, 160, 255, 0.35)',
  ok: '#86c79b'
}

export const CHART_PALETTES: Record<ThemeName, ChartPalette> = { night: DARK, dusk: DARK, dawn: LIGHT, day: LIGHT, golden: LIGHT }

export function useChartPalette(): ChartPalette {
  const name = useTheme((s) => s.name)
  return CHART_PALETTES[name]
}
