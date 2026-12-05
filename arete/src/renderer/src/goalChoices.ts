// The choices for the sleep goals, shared by the Goals page (where they're set) and Settings.
export const SLEEP_CHOICES = Array.from({ length: 25 }, (_, i) => 300 + i * 15)
const quarterHours = (fromHour: number, count: number) =>
  Array.from({ length: count }, (_, i) => {
    const total = (fromHour * 60 + i * 15) % 1440
    return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
  })
export const BEDTIMES = quarterHours(20, 21) // 8 pm to 1 am
export const WAKE_TIMES = quarterHours(4, 21) // 4 am to 9 am
