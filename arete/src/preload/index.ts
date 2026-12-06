import { contextBridge, ipcRenderer } from 'electron'
import type { AreteApi, SyncReport, UpdateStatus } from '../shared/types.ts'
import type { IpcChannel } from '../shared/ipcArgs.ts'

const call =
  // Only channels with an argument schema in src/shared/ipcArgs.ts (the main process refuses any other).
  (channel: IpcChannel) =>
  (...args: unknown[]) =>
    ipcRenderer.invoke(`arete:${channel}`, ...args)

const api: AreteApi = {
  appInfo: call('appInfo'),
  praxisSeen: call('praxisSeen'),
  dayView: call('dayView'),
  weekReview: call('weekReview'),
  trainingHistory: call('trainingHistory'),
  tickHabitTask: call('tickHabitTask'),
  undoHabitTick: call('undoHabitTick'),
  syncIfStale: call('syncIfStale'),
  getSettings: call('getSettings'),
  updateSettings: call('updateSettings'),
  setSecret: call('setSecret'),
  connectWithings: call('connectWithings'),
  disconnectWithings: call('disconnectWithings'),
  getWeek: call('getWeek'),
  listActivities: call('listActivities'),
  addActivity: call('addActivity'),
  deleteActivity: call('deleteActivity'),
  listWeights: call('listWeights'),
  addWeight: call('addWeight'),
  deleteWeight: call('deleteWeight'),
  importWithings: call('importWithings'),
  listMeals: call('listMeals'),
  listMealsRange: call('listMealsRange'),
  estimateMeal: call('estimateMeal'),
  claudeStatus: call('claudeStatus'),
  listNights: call('listNights'),
  addMeal: call('addMeal'),
  plannedMeals: call('plannedMeals'),
  mealPlan: call('mealPlan'),
  mealFeedback: call('mealFeedback'),
  mealReason: call('mealReason'),
  readingPlan: call('readingPlan'),
  finishBook: call('finishBook'),
  keepLine: call('keepLine'),
  openBookNote: call('openBookNote'),
  editReading: call('editReading'),
  trackReading: call('trackReading'),
  deleteMeal: call('deleteMeal'),
  getUpdateStatus: call('getUpdateStatus'),
  checkForUpdates: call('checkForUpdates'),
  installUpdate: call('installUpdate'),
  onUpdateStatus(callback) {
    const listener = (_event: Electron.IpcRendererEvent, status: UpdateStatus) => callback(status)
    ipcRenderer.on('arete:update', listener)
    return () => ipcRenderer.removeListener('arete:update', listener)
  },
  logHabit: call('logHabit'),
  startHabit: call('startHabit'),
  keepHabit: call('keepHabit'),
  setSickDay: call('setSickDay'),
  previewProgression: call('previewProgression'),
  routineExercises: call('routineExercises'),
  copyDiagnostics: call('copyDiagnostics'),
  getBackups: call('getBackups'),
  setBackupFolder: call('setBackupFolder'),
  chooseBackupFolder: call('chooseBackupFolder'),
  backUpNow: call('backUpNow'),
  keepThisData: call('keepThisData'),
  ownerState: call('ownerState'),
  useAreteAgain: call('useAreteAgain'),
  restoreBackup: call('restoreBackup'),
  logWindowError: call('logWindowError'),
  applyProgression: call('applyProgression'),
  syncNow: call('syncNow'),
  onSynced(callback) {
    const listener = (_event: Electron.IpcRendererEvent, report: SyncReport) => callback(report)
    ipcRenderer.on('arete:synced', listener)
    return () => ipcRenderer.removeListener('arete:synced', listener)
  }
}

contextBridge.exposeInMainWorld('arete', api)
