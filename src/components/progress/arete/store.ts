import { create } from 'zustand'

/** 0.22: one tab per area; Progress, Goals and Activity live inside the area they're about. */
export type Page = 'week' | 'habits' | 'training' | 'food' | 'body' | 'sleep' | 'reading' | 'settings'
export type TrainingTab = 'log' | 'strength' | 'cardio' | 'plan'

interface UiState {
  page: Page
  trainingTab: TrainingTab
  setPage: (page: Page) => void
  setTrainingTab: (tab: TrainingTab) => void
  /** Open Training at one of its sections. */
  openTraining: (tab: TrainingTab) => void
}

export const useUi = create<UiState>((set) => ({
  page: 'week',
  trainingTab: 'log',
  setPage: (page) => set({ page }),
  setTrainingTab: (trainingTab) => set({ trainingTab }),
  openTraining: (trainingTab) => set({ page: 'training', trainingTab })
}))
