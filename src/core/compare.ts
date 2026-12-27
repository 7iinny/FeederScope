import type { Grid, NodeFlow } from '../types.ts'
import type { Day, Observation } from './study.ts'

export type Measure = 'peak' | 'minV' | 'maxV'
export type Cell = {
  row: Observation
  flow: NodeFlow | undefined
  value: number | undefined
  duration: number
  flag: boolean
}

/** Every cell represents a complete clock hour. A missing segment takes
 * precedence over an apparently valid extremum. The ledger keeps all cuts. */
export function gridHours(day: Day, grid: Grid, metric: Measure): Cell[][] {
  const hours = Array.from({ length: 24 }, () => [] as Observation[])
  for (const row of day.rows) hours[Math.floor(row.segment.start / 60)].push(row)
  const take = (node: NodeFlow) => (metric === 'peak' ? node.loadingPct : node.voltageV)
  const outside = (node: NodeFlow) =>
    metric === 'peak' ? node.overloaded : metric === 'minV' ? node.low : node.high
  return grid.nodes.map((bus) =>
    hours.map((rows) => {
      let cell: Cell | undefined
      let duration = 0
      for (const row of rows) {
        const flow = row.flow?.nodes.find((n) => n.id === bus.id)
        if (!flow) return { row, flow, value: undefined, duration: 0, flag: false }
        const value = take(flow)
        if (outside(flow)) duration += row.segment.end - row.segment.start
        if (!cell || (metric === 'minV' ? value < cell.value! : value > cell.value!)) {
          cell = { row, flow, value, flag: outside(flow), duration: 0 }
        }
      }
      if (!cell) throw Error('Missing hour')
      return { ...cell, duration }
    }),
  )
}

export type Change = { id: string; low: boolean; high: boolean; overloaded: boolean }
export function additionalIssues(before: Observation, after: Observation): Change[] | null {
  if (
    !before.flow ||
    !after.flow ||
    before.flow.nodes.length !== after.flow.nodes.length ||
    before.segment.start !== after.segment.start ||
    before.segment.end !== after.segment.end
  )
    return null
  const newIssues: Change[] = []
  for (const node of after.flow.nodes) {
    const base = before.flow.nodes.find((b) => b.id === node.id)
    if (!base) return null
    const low = node.low && !base.low,
      high = node.high && !base.high,
      overloaded = node.overloaded && !base.overloaded
    if (low || high || overloaded) newIssues.push({ id: node.id, low, high, overloaded })
  }
  return newIssues
}

export function firstAdditional(before: Day, after: Day) {
  if (
    before.rows.length !== after.rows.length ||
    before.rows.some(
      (r, i) =>
        r.segment.start !== after.rows[i].segment.start ||
        r.segment.end !== after.rows[i].segment.end,
    )
  )
    throw Error('Comparison needs matching intervals')
  let incomplete = false
  for (let i = 0; i < before.rows.length; i++) {
    const a = before.rows[i],
      b = after.rows[i]
    const issues = additionalIssues(a, b)
    if (!issues) incomplete = true
    else if (issues.length) return { minute: b.segment.start, issues, incomplete }
  }
  return { minute: null, issues: [], incomplete }
}
