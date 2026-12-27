import type { Grid } from '../types.ts'
import { demand, type Day, type Observation } from './study.ts'

type Field = number | string | undefined
export function csvCell(v: Field): string {
  if (v == null) return ''
  if (typeof v === 'number') return String(v)
  const safe = /^[\s]*[=+@-]/.test(v) ? "'" + v : v
  return '"' + safe.replaceAll('"', '""') + '"'
}
export function csv(headers: string, rows: Field[][]) {
  return (
    '\uFEFF' +
    headers +
    '\r\n' +
    rows.map((row) => row.map(csvCell).join(',')).join('\r\n') +
    '\r\n'
  )
}

export type Trial = { name: string; grid: Grid; day: Day }
export function compareCSV(trials: Trial[]) {
  const header =
    'case,storage_at,source_voltage_v,single_line_r_ohm,start_min,end_min,load_kw,pv_used_kw,charge_kw,discharge_kw,net_kw,source_kw,loss_kw,min_v,min_bus,max_v,max_bus,peak_loading_pct,busiest_bus,low,high,overload,converged'
  return csv(
    header,
    trials.flatMap(({ name, grid: g, day }) =>
      day.rows.map(({ segment: s, flow: f }) => {
        const n = f?.nodes
        return [
          name,
          g.batteryNode,
          g.voltageV,
          g.nodes.length === 1 ? g.nodes[0].rOhm : undefined,
          s.start,
          s.end,
          s.load,
          s.pv,
          s.charge,
          s.discharge,
          demand(s),
          f?.sourceKW,
          f?.lossKW,
          f?.minV,
          n?.find((v) => v.voltageV === f?.minV)?.id,
          f?.maxV,
          n?.find((v) => v.voltageV === f?.maxV)?.id,
          f?.maxLoadingPct,
          n?.find((v) => v.loadingPct === f?.maxLoadingPct)?.id,
          n ? +n.some((v) => v.low) : undefined,
          n ? +n.some((v) => v.high) : undefined,
          n ? +n.some((v) => v.overloaded) : undefined,
          Number(!!f),
        ]
      }),
    ),
  )
}
export function iterationCSV(row: Observation, scale: number) {
  const values = row.flow?.residuals ?? row.failure ?? []
  return csv(
    'start_min,end_min,impedance_pct,sweep,max_voltage_change_v,case_converged',
    values.map((v, i) => [row.segment.start, row.segment.end, scale, i + 1, v, Number(!!row.flow)]),
  )
}
