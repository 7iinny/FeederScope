import type { Grid, NodeFlow, Timeline } from './types.ts'
import type { Day } from './core/study.ts'
import rawSite from '../examples/campus.json'
import rawStudio from '../examples/studio.json'
import rawShared from '../examples/shared.json'
import rawOriginal from '../examples/original.json'
import dispatch from '../examples/dispatch.json'
import { readExperiment } from './core/study.ts'
export const website = 'https://7iinny.github.io/FeederScope/'
export const repo = 'https://github.com/7iinny/FeederScope'
export const curriculum = 'https://bksy.zju.edu.cn/2026/0823/c94272a3196448/page.htm'
export const fileBase = repo + '/releases/latest/download/FeederScope'
export const seed = {
  campus: readExperiment(rawSite),
  studio: readExperiment(rawStudio),
  shared: readExperiment(rawShared),
  original: readExperiment(rawOriginal),
}
seed.studio.timeline.context = dispatch
seed.campus.timeline.context = dispatch
export const presets = ['campus', 'original', 'studio', 'shared'] as const
export type Preset = (typeof presets)[number]
export const pages = ['flow', 'network', 'experiments', 'ledger', 'guide'] as const
export type Page = (typeof pages)[number]
export const labs = ['split', 'site', 'shock', 'solver'] as const
export type Lab = (typeof labs)[number]
export type Locale = 'zh' | 'en'
export type T = (zh: string, en: string) => string
export const translate =
  (lang: Locale): T =>
  (zh, en) =>
    lang === 'zh' ? zh : en
export const round = (x: number, d = 2) => Number(x.toFixed(d))
export const fmt = (x: number | undefined | null, d = 2) =>
  x == null || !Number.isFinite(x) ? '—' : (Math.abs(x) < 0.5 * 10 ** -d ? 0 : x).toFixed(d)
export const pad = (x: number) => String(x).padStart(2, '0')
export function time(min: number, sec = false) {
  const s = Math.round(min * 60)
  return (
    pad(Math.floor(s / 3600)) +
    ':' +
    pad(Math.floor(s / 60) % 60) +
    (sec || s % 60 ? ':' + pad(s % 60) : '')
  )
}
export function boundary(m: number) {
  const millis = Math.round(m * 60000)
  if (millis % 1000 === 0) return time(m)
  return time(Math.floor(millis / 1000) / 60, true) + '.' + String(millis % 1000).padStart(3, '0')
}
export const lastMinute = 1440 - 1 / 60000
export function clockTime(min: number) {
  const result = boundary(min)
  if (result.includes('.')) return result
  return time(min, true)
}
export function duration(min: number, t: T) {
  if (!min) return '0 ' + t('分钟', 'min')
  const sec = Math.round(min * 60)
  if (!sec) return t('<1 秒', '<1 s')
  return [
    sec >= 3600 ? Math.floor(sec / 3600) + t(' 小时', ' h') : '',
    sec % 3600 >= 60 ? (Math.floor(sec / 60) % 60) + t(' 分钟', ' min') : '',
    sec % 60 ? (sec % 60) + t(' 秒', ' s') : '',
  ]
    .filter(Boolean)
    .join(' ')
}
export const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))
export const planName = (p: Preset, t: T) =>
  ({
    campus: t('光储算力园区', 'Solar compute park'),
    original: t('原计划回放', 'Clipped replay'),
    studio: t('重排后', 'Replanned'),
    shared: t('分三小时放电', 'Three-hour split'),
  })[p]
export function campus(g: Grid) {
  return (
    g.nodes.length === 4 &&
    ['grid', 'B1', 'B1', 'B3'].every(
      (p, i) => g.nodes.find((b) => b.id === 'B' + (i + 1))?.parent === p,
    )
  )
}
export function nodeName(id: string, g: Grid, t: T) {
  if (id === 'grid') return t('电网', 'Grid')
  if (g.nodes.length === 1 && id === 'B1') return t('算力园区', 'Compute park')
  if (!campus(g)) return id
  const names: Record<string, string> = {
    B1: t('配电站', 'Substation'),
    B2: t('光伏区', 'Solar field'),
    B3: t('算力楼', 'Compute hall'),
    B4: t('办公楼', 'Offices'),
  }
  return Object.hasOwn(names, id) ? names[id] : id
}
export const originName = (tl: Timeline, t: T) =>
  ({
    lab: 'EnergyStorageLab',
    wattshift: 'WattShift',
    packreplay: 'PackReplay',
    demo: t('合成算例', 'Synthetic case'),
  })[tl.source]
export const busStatus = (b: NodeFlow | undefined, t: T) => {
  if (!b) return t('未收敛', 'No solution')
  return (
    [
      b.low ? t('电压偏低', 'Low voltage') : '',
      b.high ? t('电压偏高', 'High voltage') : '',
      b.overloaded ? t('过载', 'Overload') : '',
    ]
      .filter(Boolean)
      .join(' · ') || t('范围内', 'In range')
  )
}
export const issue = (b?: NodeFlow) => !b || b.low || b.high || b.overloaded
export function dayStatus(d: Day, t: T) {
  if (d.failedMinutes) return t('含未收敛时段', 'Incomplete')
  if (d.flaggedMinutes) return duration(d.flaggedMinutes, t) + t(' 越限', ' flagged')
  return t('全天在范围内', 'All within limits')
}
export const getStorage = (key: string) => {
  try {
    return localStorage.getItem('fs1-' + key)
  } catch {
    return null
  }
}
export const setStorage = (key: string, val: string) => {
  try {
    localStorage.setItem('fs1-' + key, val)
  } catch {
    /* optional preferences */
  }
}
export function download(name: string, content: string, mime = 'application/json') {
  const href = URL.createObjectURL(new Blob([content], { type: mime + ';charset=utf-8' }))
  const anchor = document.createElement('a')
  anchor.download = name
  anchor.href = href
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(href), 30_000)
}
export const json = (v: unknown) => JSON.stringify(v, null, 2) + '\n'
export function errorText(err: unknown, t: T) {
  return err instanceof Error
    ? t(
        err.message,
        /^[\x20-\x7E]+$/.test(err.message)
          ? err.message
          : 'Invalid data. Check the source file, units and network settings.',
      )
    : t('数据无效。', 'Invalid data.')
}
export type Work = { grid: Grid; timeline: Timeline; preset: Preset | null }
export function initial(key: Preset): Work {
  return { ...seed[key], preset: key }
}
export function changeGrid(work: Work, grid: Grid): Work {
  let preset = work.preset
  if (preset === 'campus' || preset === 'studio')
    preset = grid.nodes.length === 1 ? 'studio' : 'campus'
  return { ...work, grid, preset }
}
export type SelectPoint = (minute: number, id?: string) => void
export type Apply = (work: Work, minute?: number, id?: string) => void
