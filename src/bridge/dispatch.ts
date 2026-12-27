import type { Segment, Timeline } from '../types.ts'
import { parseContext } from './context.ts'
import { frame } from './lab.ts'
import { agrees, array, parseDispatch, parseResult, record } from './plan.ts'
import type { Dispatch, ReplayContext } from './types.ts'

/** Reconstruct site load once from the base and the original job placements.
 * A duplicate simulation.load was already reconciled, never sum both. */
function demand(plan: Dispatch, h: number) {
  const { jobs, scenario } = plan.study
  const { load, pv } = scenario.hours[h]
  const jobsKW = jobs.reduce(
    (sum, job, i) =>
      sum + (plan.starts[i] <= h && h < plan.starts[i] + job.duration ? job.power : 0),
    0,
  )
  return { load: load + jobsKW, pv }
}

export function planned(plan: Dispatch): Segment[] {
  return plan.hours.map(({ hour, charge, discharge }) => {
    const { load, pv } = demand(plan, hour)
    return { start: hour * 60, end: (hour + 1) * 60, ...frame(load, pv, charge, discharge) }
  })
}

export function joint(raw: unknown): Timeline {
  const context = parseResult(raw)
  return {
    source: 'wattshift',
    label: 'WattShift · joint',
    capacityKWh: context.study.scenario.battery.capacity,
    context,
    segments: planned(context),
  }
}

type Check = { rows: unknown[]; events: unknown[]; totals: Record<string, unknown> }

/** With a fixed 3.6 V reference per series group all groups share a single
 * Ah increment. Intersect their available intervals, then account for each
 * command up to the first physical stop. No hourly averaging or redispatch. */
export function delivered(plan: Dispatch, check?: Check): Segment[] {
  const c = plan.study.packReplay
  if (!c) throw Error('实际回放缺少单组初态。')
  const { groups, pack, minSoc, maxSoc } = c
  const lo = groups.map((g) => (minSoc - g.initialSoc) * g.capacityAh)
  const hi = groups.map((g) => (maxSoc - g.initialSoc) * g.capacityAh)
  const floor = Math.max(...lo),
    ceil = Math.min(...hi)
  const eta = Math.sqrt(plan.study.scenario.battery.efficiency)
  const kWhPerAh = (3.6 * pack.series) / 1000
  const precision = Math.min(1e-10, 1e-12 * Math.min(...groups.map((g) => g.capacityAh)))
  let state = 0,
    eventIndex = 0,
    totalIn = 0,
    totalOut = 0
  const segments: Segment[] = []
  for (const { hour, charge, discharge } of plan.hours) {
    const { load, pv } = demand(plan, hour)
    const start = hour * 60,
      end = start + 60
    const change = (charge * eta - discharge / eta) / kWhPerAh
    if (!Number.isFinite(change) || (change === 0 && (charge > 0 || discharge > 0)))
      throw Error('回放指令超出可核验范围。')
    const room = change > 0 ? ceil - state : state - floor
    const required = Math.abs(change)
    const tolerance =
      64 * Number.EPSILON * Math.max(Math.abs(state), required, room) +
      Math.min(precision, required * 1e-8)
    const clipped = required - room > tolerance
    const stop = clipped ? Math.max(start, Math.min(end, 60 * (hour + room / required))) : end
    const next = Math.min(ceil, Math.max(floor, state + change))
    const fraction = clipped ? Math.max(0, Math.min(1, (next - state) / change)) : 1
    state = next
    const actualCharge = charge * fraction,
      actualDischarge = discharge * fraction
    totalIn += actualCharge
    totalOut += actualDischarge
    if (check) {
      const r = record(check.rows[hour])
      if (r.hour !== hour || r.charge !== charge || r.discharge !== discharge)
        throw Error('实际回放与原指令不符。')
      for (const [key, expected] of Object.entries({
        actualCharge,
        actualDischarge,
        missedCharge: charge - actualCharge,
        missedDischarge: discharge - actualDischarge,
        actualAh: state,
      }))
        agrees(r[key], expected, '实际回放 ' + key)
      if (clipped) {
        const direction = change > 0 ? 'charge' : 'discharge'
        const bound = change > 0 ? ceil : floor
        const indices = (change > 0 ? hi : lo).flatMap((v, i) =>
          Math.abs(v - bound) <= 64 * Number.EPSILON * Math.max(Math.abs(v), Math.abs(bound))
            ? [i]
            : [],
        )
        for (const event of [record(r.limit), record(check.events[eventIndex])]) {
          agrees(event.minute, stop, '截断分钟')
          if (
            event.direction !== direction ||
            event.hour !== hour ||
            event.soc !== (change > 0 ? maxSoc : minSoc) ||
            event.group !== indices[0] ||
            array(event.groups, indices.length, '截断组').some((v, i) => v !== indices[i])
          )
            throw Error('截断记录与电池包条件不符。')
        }
      } else if (r.limit !== null) throw Error('回放含有多余的截断事件。')
    }
    if (clipped) eventIndex++
    if (stop > start) segments.push({ start, end: stop, ...frame(load, pv, charge, discharge) })
    if (stop < end) segments.push({ start: stop, end, clipped: true, ...frame(load, pv, 0, 0) })
  }
  if (check) {
    if (eventIndex !== check.events.length) throw Error('截断事件数不一致。')
    agrees(check.totals.actualCharge, totalIn, '实际充电量')
    agrees(check.totals.actualDischarge, totalOut, '实际放电量')
  }
  return segments
}

/** The archive may contain a newer physical pack than the original plan.
 * Preserve that exact pack for the next solve, independent of dispatch SOC. */
export function archive(raw: unknown): Timeline {
  const saved = record(raw)
  if (saved.kind !== 'PackReplay') throw Error('请使用 PackReplay 完整回放 JSON。')
  const input = record(saved.input),
    result = record(saved.result)
  const context = parseDispatch(saved.plan)
  if (
    'importCaps' in saved ||
    'importCaps' in input ||
    saved.version !== (context.study.importCaps ? 2 : 1)
  )
    throw Error('回放版本与净购电上限不匹配。含限额时需要 PackReplay v2 完整实验。')
  const { study, hours, minSoc, maxSoc } = context
  const battery = study.scenario.battery
  const physical: ReplayContext = parseContext(
    { version: 1, pack: saved.pack, groups: input.groups, minSoc, maxSoc },
    battery,
  )
  const { series, parallel, capacityKWh } = physical.pack
  for (const [key, expected] of Object.entries({
    series,
    parallel,
    capacityKWh,
    minSoc,
    maxSoc,
    efficiency: battery.efficiency,
  }))
    if (input[key] !== expected) throw Error('回放条件与电池包不一致。')
  array(input.hours, 24, '回放指令').forEach((value, h) => {
    const r = record(value)
    if (r.hour !== h || r.charge !== hours[h].charge || r.discharge !== hours[h].discharge)
      throw Error('计划与回放指令不一致。')
  })
  study.packReplay = physical
  context.pack = physical.pack
  context.groups = physical.groups
  if (!Array.isArray(result.limits) || result.limits.length > 24) throw Error('缺少有效截断记录。')
  const segments = delivered(context, {
    rows: array(result.hours, 24, '实际回放'),
    events: result.limits,
    totals: record(result.totals),
  })
  return {
    source: 'packreplay',
    label: 'PackReplay · AC',
    capacityKWh: battery.capacity,
    segments,
    context,
  }
}
