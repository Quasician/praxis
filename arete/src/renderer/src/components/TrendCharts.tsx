import { useMemo } from 'react'
import { MORNING_BEFORE_HOUR, formatPace, readingHour } from '@shared/logic'
import type { Activity, Units, WeightEntry } from '@shared/types'
import type { Night } from '@shared/readiness'
import { hm } from '@shared/readiness'
import { sleepTrend } from '@shared/sleep'
import { clockText, goalLine, nightHours, type WeightGoal } from '@shared/targets'
import type { MorningPoint, Point } from '@shared/logic'
import { weightFromKg } from '../format'
import { Chart, baseOption } from './Chart'
import { useChartPalette } from '../theme'

export const TREND_DAYS = 7

export function WeightChart({
  entries,
  daily,
  trend,
  units,
  height = 300,
  compact = false,
  goal = null,
  today
}: {
  entries: WeightEntry[]
  daily: MorningPoint[]
  trend: Point[]
  units: Units
  height?: number
  compact?: boolean
  /** Where you should be: a dashed line from your trend weight when you set the goal to the target on its date. */
  goal?: WeightGoal | null
  today?: string
}) {
  const chartTheme = useChartPalette()
  const option = useMemo(() => {
    const conv = (kg: number) => Number(weightFromKg(kg, units).toFixed(1))
    return {
      ...baseOption(chartTheme),
      legend: compact ? undefined : { top: 0, right: 0, textStyle: { color: chartTheme.text } },
      grid: compact ? { left: 40, right: 8, top: 12, bottom: 24 } : (baseOption(chartTheme).grid as object),
      xAxis: { type: 'time', axisLine: { lineStyle: { color: chartTheme.grid } } },
      yAxis: {
        type: 'value',
        scale: true,
        name: compact ? undefined : units,
        splitLine: { lineStyle: { color: chartTheme.grid } }
      },
      series: [
        {
          name: 'Morning',
          type: 'scatter',
          data: daily.filter((p) => !p.estimated).map((p) => [p.date, conv(p.value)]),
          symbolSize: compact ? 4 : 6,
          itemStyle: { color: chartTheme.primary, opacity: 0.75 }
        },
        {
          name: 'Evening',
          type: 'scatter',
          data: entries
            .filter((e) => readingHour(e.measuredAt) >= MORNING_BEFORE_HOUR)
            .map((e) => [e.date, conv(e.kg)]),
          symbolSize: compact ? 3 : 5,
          itemStyle: { color: chartTheme.text, opacity: 0.25 }
        },
        {
          name: 'Morning, estimated',
          type: 'scatter',
          data: daily.filter((p) => p.estimated).map((p) => [p.date, conv(p.value)]),
          symbolSize: compact ? 4 : 6,
          itemStyle: { color: 'transparent', borderColor: chartTheme.primary, borderWidth: 1.5 }
        },
        ...(goal && trend.length
          ? [
              {
                name: 'Goal',
                type: 'line',
                data: goalLine(goal, trend[0].date, today ?? trend.at(-1)!.date).map((p) => [p.date, conv(p.kg)]),
                showSymbol: false,
                lineStyle: { color: chartTheme.ok, width: 2, type: 'dashed' },
                itemStyle: { color: chartTheme.ok },
                z: 1
              }
            ]
          : []),
        {
          name: `${TREND_DAYS}-day trend`,
          type: 'line',
          data: trend.map((p) => [p.date, conv(p.value)]),
          showSymbol: false,
          smooth: true,
          lineStyle: { color: chartTheme.accent, width: compact ? 2 : 3 },
          itemStyle: { color: chartTheme.accent }
        }
      ]
    }
  }, [entries, daily, trend, units, compact, chartTheme, goal, today])
  return <Chart option={option} height={height} />
}

export function PaceChart({ rows, height = 240 }: { rows: Activity[]; height?: number }) {
  const chartTheme = useChartPalette()
  const option = useMemo(() => {
    const sorted = [...rows].sort((a, b) => a.date.localeCompare(b.date))
    return {
      ...baseOption(chartTheme),
      xAxis: {
        type: 'category',
        data: sorted.map((r) => r.date.slice(5)),
        axisLine: { lineStyle: { color: chartTheme.grid } }
      },
      yAxis: {
        type: 'value',
        inverse: true,
        scale: true,
        splitLine: { lineStyle: { color: chartTheme.grid } },
        axisLabel: { formatter: (v: number) => formatPace(v).replace(' /500m', '') }
      },
      tooltip: {
        ...(baseOption(chartTheme).tooltip as object),
        valueFormatter: (v: number) => formatPace(v)
      },
      series: [
        {
          type: 'line',
          data: sorted.map((r) => r.detail.paceSecPer500),
          symbolSize: 7,
          lineStyle: { color: chartTheme.primary, width: 2 },
          itemStyle: { color: chartTheme.primary }
        }
      ]
    }
  }, [rows, chartTheme])
  return <Chart option={option} height={height} />
}

/**
 * Time asleep night by night, like the weight chart: a dot per night and a 7-night average line, on a steady 5-9 hour
 * frame (wider only if a night falls outside it), so one short night doesn't look like a collapse.
 */
export function SleepNightsChart({ nights, goalMinutes, height = 200 }: { nights: Night[]; goalMinutes?: number; height?: number }) {
  const chartTheme = useChartPalette()
  const option = useMemo(() => {
    const asleep = nights.filter((n) => n.minutes != null)
    const trend = sleepTrend(nights)
    const h = (m: number) => Math.round((m / 60) * 100) / 100
    const byDate = new Map(asleep.map((n) => [n.date, n.minutes!]))
    const avgBy = new Map(trend.map((p) => [p.date, p.minutes]))
    return {
      ...baseOption(chartTheme),
      grid: { left: 36, right: 8, top: 12, bottom: 24 },
      tooltip: {
        ...(baseOption(chartTheme).tooltip as object),
        formatter: (params: { value: [string, number] }[]) => {
          const date = params[0].value[0]
          const night = byDate.get(date), avg = avgBy.get(date)
          const day = new Date(`${date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
          return `${day}<br/>${night != null ? `${hm(night)} asleep` : 'No sleep recorded'}${avg != null ? `<br/>7-night average ${hm(avg)}` : ''}`
        }
      },
      xAxis: { type: 'time', axisLine: { lineStyle: { color: chartTheme.grid } } },
      yAxis: {
        type: 'value',
        min: (v: { min: number }) => Math.min(5, Math.floor(v.min)),
        max: (v: { max: number }) => Math.max(9, Math.ceil(v.max)),
        interval: 1,
        axisLabel: { formatter: (v: number) => `${v} h` },
        splitLine: { lineStyle: { color: chartTheme.grid } }
      },
      series: [
        {
          name: 'Night',
          type: 'scatter',
          data: asleep.map((n) => [n.date, h(n.minutes!)]),
          symbolSize: 6,
          itemStyle: { color: chartTheme.primary, opacity: 0.75 }
        },
        {
          name: '7-night average',
          type: 'line',
          data: trend.map((p) => [p.date, h(p.minutes)]),
          showSymbol: false,
          smooth: true,
          lineStyle: { color: chartTheme.accent, width: 2 },
          itemStyle: { color: chartTheme.accent },
          markLine: goalMinutes
            ? {
                silent: true,
                symbol: 'none',
                lineStyle: { color: chartTheme.ok, type: 'dashed', width: 2 },
                label: goalLabelStyle(chartTheme, `Goal ${hm(goalMinutes)}`),
                data: [{ yAxis: h(goalMinutes) }]
              }
            : undefined
        }
      ]
    }
  }, [nights, chartTheme, goalMinutes])
  return <Chart option={option} height={height} />
}

/**
 * One clock time each night (when you fell asleep, or when you woke up, from your watch) against its goal. The frame
 * hugs the usual range, an hour at a time, so a half-hour drift shows; later is higher.
 */
export function ClockChart({
  nights,
  which,
  goal,
  goalLabel,
  frame,
  height = 160
}: {
  nights: Night[]
  which: 'start' | 'end'
  goal: string
  goalLabel: string
  /** The hours always shown, as hours after noon: [21 → 9 pm .. 13 → 1 am] for bedtimes. */
  frame: [number, number]
  height?: number
}) {
  const chartTheme = useChartPalette()
  const option = useMemo(() => {
    const points = nights.filter((n) => n[which]).map((n) => [n.date, nightHours(n[which]!)] as [string, number])
    const g = nightHours(goal)
    const color = which === 'start' ? chartTheme.primary : chartTheme.accent
    return {
      ...baseOption(chartTheme),
      grid: { left: 56, right: 8, top: 10, bottom: 24 },
      tooltip: {
        ...(baseOption(chartTheme).tooltip as object),
        trigger: 'item',
        formatter: (p: { value: [string, number] }) => {
          const day = new Date(`${p.value[0]}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
          return `${day}<br/>${which === 'start' ? 'Fell asleep' : 'Woke up'} ${clockText(p.value[1])}`
        }
      },
      xAxis: { type: 'time', axisLine: { lineStyle: { color: chartTheme.grid } } },
      yAxis: {
        type: 'value',
        min: (v: { min: number }) => Math.min(frame[0], g, Math.floor(v.min)),
        max: (v: { max: number }) => Math.max(frame[1], g, Math.ceil(v.max)),
        interval: 1,
        axisLabel: { formatter: (v: number) => clockText(v) },
        splitLine: { lineStyle: { color: chartTheme.grid } }
      },
      series: [
        {
          name: which === 'start' ? 'Fell asleep' : 'Woke up',
          type: 'scatter',
          data: points,
          symbolSize: 8,
          itemStyle: { color },
          markLine: {
            silent: true,
            symbol: 'none',
            lineStyle: { color: chartTheme.ok, type: 'dashed', width: 2 },
            label: goalLabelStyle(chartTheme, `${goalLabel} ${clockText(g)}`),
            data: [{ yAxis: g }]
          }
        }
      ]
    }
  }, [nights, which, goal, goalLabel, frame, chartTheme])
  return <Chart option={option} height={height} />
}

/** A goal line's label, on a small backing so it stays readable over the dots. */
export function goalLabelStyle(chartTheme: ReturnType<typeof useChartPalette>, text: string, position = 'insideEndTop') {
  return {
    color: chartTheme.ok,
    position,
    formatter: text,
    backgroundColor: chartTheme.tooltipBg,
    padding: [2, 5],
    borderRadius: 3
  }
}
