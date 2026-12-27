import type { Experiment, Frame, Timeline, Segment, Flow, Grid, Bus } from '../types.ts'
import { FlowError, solve, validateGrid } from './flow.ts'

export type Observation = { segment: Segment; flow: Flow | null; failure?: number[] }
export type Reading = { value: number; id: string; minute: number }
export type Day = {
  rows: Observation[]
  lowest: Reading | null
  highest: Reading | null
  busiest: Reading | null
  lowMinutes: number
  highMinutes: number
  ampMinutes: number
  flaggedMinutes: number
  failedMinutes: number
  lossKWh: number | null
  sourceKWh: number | null
  receivedKWh: number
  chargeKWh: number
  dischargeKWh: number
  firstEvent: number | null
  maxErrorKW: number
}

function number(v: unknown, max = 1e7): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max
}
function object(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('需要对象格式的数据。')
  return v as Record<string, unknown>
}
function checkIds(value: unknown) {
  if (
    typeof value !== 'string' ||
    value.length > 100 ||
    !value.trim() ||
    /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(value)
  )
    throw Error('名称过长或含有不可显示字符。')
  return value
}

/** Timelines keep sub-hour events. No implicit gap filling, overlap or downsampling. */
export function readTimeline(value: unknown): Timeline {
  const { source, label, segments, capacityKWh, context } = object(value)
  if (source !== 'lab' && source !== 'wattshift' && source !== 'packreplay' && source !== 'demo')
    throw Error('未知的曲线来源。')
  if (!Array.isArray(segments) || segments.length < 24 || segments.length > 288)
    throw Error('需要 24–288 段有效的全天功率曲线。')
  if (capacityKWh !== undefined && !number(capacityKWh, 1e8)) throw Error('储能容量无效。')
  let prev = 0
  const checked = Array.from(segments, (s, i): Segment => {
    const { start, end, load, pv, availablePv, charge, discharge, clipped } = object(s)
    if (
      !number(start, 1440) ||
      !number(end, 1440) ||
      start !== prev ||
      end <= start ||
      end > 60 * (Math.floor(start / 60) + 1)
    )
      throw Error('第 ' + (i + 1) + ' 段时间不连续或跨越整点。')
    if (
      !number(load) ||
      !number(pv) ||
      !number(charge) ||
      !number(discharge) ||
      (charge > 0 && discharge > 0)
    )
      throw Error('第 ' + (i + 1) + ' 段功率无效。')
    if (availablePv !== undefined && (!number(availablePv) || availablePv + 1e-8 < pv))
      throw Error('可用光伏小于已消纳光伏。')
    if (clipped !== undefined && typeof clipped !== 'boolean') throw Error('时段截断标记无效。')
    prev = end
    return {
      start,
      end,
      load,
      pv,
      charge,
      discharge,
      ...(availablePv === undefined ? {} : { availablePv }),
      ...(clipped ? { clipped: true } : {}),
    }
  })
  if (prev !== 1440) throw Error('缺少全天末尾的功率记录。')
  return {
    label: checkIds(label),
    source,
    segments: checked,
    ...(capacityKWh === undefined ? {} : { capacityKWh }),
    ...(context === undefined ? {} : { context }),
  }
}

export function readGrid(value: unknown): Grid {
  const g = object(value)
  if (!Array.isArray(g.nodes) || g.nodes.length > 32) throw Error('需要 1–32 个节点。')
  const grid: Grid = {
    voltageV: g.voltageV as number,
    floorPct: g.floorPct as number,
    ceilPct: g.ceilPct as number,
    batteryNode: checkIds(g.batteryNode),
    nodes: Array.from(g.nodes, (v) => {
      const { id, parent, rOhm, xOhm, limitA, loadShare, pvShare, pf } = object(v)
      return {
        id: checkIds(id),
        parent: checkIds(parent),
        rOhm,
        xOhm,
        limitA,
        loadShare,
        pvShare,
        pf,
      } as Bus
    }),
  }
  validateGrid(grid)
  return grid
}
/** Receivers must verify a scheduler context with the bridge before returning constraints. */
export function readExperiment(value: unknown): Experiment {
  const e = object(value)
  if (e.kind !== 'FeederScope' || e.version !== 1) throw Error('请使用 FeederScope v1 实验存档。')
  return {
    kind: 'FeederScope',
    version: 1,
    grid: readGrid(e.grid),
    timeline: readTimeline(e.timeline),
  }
}
export function experiment(grid: Grid, timeline: Timeline): Experiment {
  return { kind: 'FeederScope', version: 1, grid, timeline }
}
export function demand(frame: Frame) {
  return frame.load - frame.pv + frame.charge - frame.discharge
}
export function observe(grid: Grid, segment: Segment): Observation {
  try {
    return { segment, flow: solve(grid, segment) }
  } catch (e) {
    if (e instanceof FlowError && e.code === 'NON_CONVERGENCE')
      return { segment, flow: null, failure: e.history }
    throw e
  }
}
export const flagged = (f: Flow) => f.nodes.some((b) => b.low || b.high || b.overloaded)
export function runDay(grid: Grid, timeline: Timeline): Day {
  validateGrid(grid)
  const rows = readTimeline(timeline).segments.map((s) => observe(grid, s))
  let lowest: Reading | null = null,
    highest: Reading | null = null,
    busiest: Reading | null = null
  let lowMinutes = 0,
    highMinutes = 0,
    ampMinutes = 0,
    flaggedMinutes = 0,
    failedMinutes = 0
  let loss = 0,
    source = 0,
    receivedKWh = 0,
    chargeKWh = 0,
    dischargeKWh = 0,
    maxErrorKW = 0,
    firstEvent: number | null = null
  for (const { segment: s, flow: f } of rows) {
    const m = s.end - s.start,
      dt = m / 60
    receivedKWh += demand(s) * dt
    chargeKWh += s.charge * dt
    dischargeKWh += s.discharge * dt
    if (!f) {
      failedMinutes += m
      firstEvent ??= s.start
      continue
    }
    for (const b of f.nodes) {
      const v = { value: b.voltageV, id: b.id, minute: s.start }
      if (!lowest || v.value < lowest.value) lowest = v
      if (!highest || v.value > highest.value) highest = v
      if (!busiest || b.loadingPct > busiest.value) busiest = { ...v, value: b.loadingPct }
    }
    if (f.nodes.some((b) => b.low)) lowMinutes += m
    if (f.nodes.some((b) => b.high)) highMinutes += m
    if (f.nodes.some((b) => b.overloaded)) ampMinutes += m
    if (flagged(f)) {
      flaggedMinutes += m
      firstEvent ??= s.start
    }
    loss += dt * f.lossKW
    source += dt * f.sourceKW
    maxErrorKW = Math.max(maxErrorKW, Math.abs(f.balanceKW))
  }
  return {
    rows,
    lowest,
    highest,
    busiest,
    lowMinutes,
    highMinutes,
    ampMinutes,
    flaggedMinutes,
    failedMinutes,
    firstEvent,
    lossKWh: failedMinutes ? null : loss,
    sourceKWh: failedMinutes ? null : source,
    receivedKWh,
    chargeKWh,
    dischargeKWh,
    maxErrorKW,
  }
}
export function at(day: Day, minute: number) {
  return day.rows.find((r) => r.segment.end > minute) ?? day.rows[day.rows.length - 1]
}

/** Exact high-voltage branch of the balanced two-bus equation.
 * V is line-to-line and P is total received real power. The grid meter
 * used by the scheduler is downstream of this educational series impedance. */
export function importLimit(
  grid: Grid,
): { kw: number; exact: number; binding: 'voltage' | 'current' } | null {
  validateGrid(grid)
  const n = grid.nodes[0]
  if (
    grid.nodes.length !== 1 ||
    grid.batteryNode !== n.id ||
    n.pf !== 1 ||
    n.loadShare !== 1 ||
    n.pvShare !== 1
  )
    return null
  const { voltageV: v } = grid
  const floor = (v * grid.floorPct) / 100
  if (grid.floorPct === 100 && (n.rOhm > 0 || n.xOhm > 0))
    return { kw: 0, exact: 0, binding: 'voltage' }
  const upper = Math.sqrt(3) * n.limitA * v
  const check = (p: number) => {
    const a = v * v - 2 * p * n.rOhm
    const d = a * a - 4 * (n.rOhm ** 2 + n.xOhm ** 2) * p * p
    if (d < 0 || a <= 0) return 'voltage'
    const u = Math.sqrt((a + Math.sqrt(d)) / 2)
    if (u < floor) return 'voltage'
    if (p > Math.sqrt(3) * u * n.limitA) return 'current'
    return 'ok'
  }
  let lo = 0,
    hi = upper
  for (let k = 0; k < 70; k++) {
    const mid = (hi + lo) / 2
    if (check(mid) === 'ok') lo = mid
    else hi = mid
  }
  const binding = check(hi * (1 + 1e-8) + 1e-8) === 'voltage' ? 'voltage' : 'current'
  return { kw: Math.floor(lo) / 1000, exact: lo / 1000, binding }
}
export type Shock = {
  kind: 'cloud' | 'load' | 'battery'
  hour: number
  duration: number
  percent: number
}
export function stress(base: Timeline, shock: Shock): Timeline {
  const segments = base.segments.map((s) => {
    if (s.start < shock.hour * 60 || s.start >= (shock.hour + shock.duration) * 60) return { ...s }
    const scale = shock.percent / 100
    if (shock.kind === 'cloud')
      return { ...s, pv: s.pv * (1 - scale), availablePv: (s.availablePv ?? s.pv) * (1 - scale) }
    if (shock.kind === 'load') return { ...s, load: s.load * (1 + scale) }
    return { ...s, charge: 0, discharge: 0 }
  })
  return readTimeline({
    segments,
    source: 'demo',
    label: 'Stress / ' + shock.kind,
    capacityKWh: base.capacityKWh,
  })
}
export function placements(grid: Grid, timeline: Timeline) {
  return ['grid', ...grid.nodes.map((b) => b.id)]
    .map((id) => ({ id, day: runDay({ ...grid, batteryNode: id }, timeline) }))
    .sort(
      (a, b) =>
        a.day.failedMinutes - b.day.failedMinutes ||
        a.day.flaggedMinutes - b.day.flaggedMinutes ||
        (a.day.lossKWh ?? Infinity) - (b.day.lossKWh ?? Infinity),
    )
}
