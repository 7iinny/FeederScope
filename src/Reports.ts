import { csv } from './core/csv.ts'
import type { Grid } from './types.ts'
import type { Day, Observation } from './core/study.ts'
import { demand } from './core/study.ts'
import {
  type Work,
  type T,
  boundary,
  fmt,
  duration,
  dayStatus,
  busStatus,
  originName,
} from './base.ts'
export function ledgerRows(day: Day) {
  return day.rows.map(({ segment: s, flow: f }) => [
    s.start,
    s.end,
    s.load,
    s.pv,
    s.charge,
    s.discharge,
    Number(!!s.clipped),
    demand(s),
    f?.sourceKW,
    f?.sourceKvar,
    f?.lossKW,
    f?.minV,
    f?.maxV,
    f?.maxLoadingPct,
    f?.iterations,
    f?.balanceKW,
    Number(!!f),
  ])
}
export function ledgerCSV(day: Day) {
  return csv(
    'start_min,end_min,load_kw,pv_used_kw,charge_kw,discharge_kw,clipped,net_kw,source_kw,source_kvar,line_loss_kw,min_v,max_v,max_loading_pct,iterations,balance_kw,converged',
    ledgerRows(day),
  )
}
export function branchCSV(day: Day, grid: Grid) {
  return csv(
    'start_min,end_min,from_bus,to_bus,u_v,angle_deg,current_a,loading_pct,send_kw,send_kvar,receive_kw,receive_kvar,loss_kw,low,high,overload,converged',
    day.rows.flatMap(({ segment: s, flow: f }) =>
      grid.nodes.map((k) => {
        const b = f?.nodes.find((n) => n.id === k.id)
        return [
          s.start,
          s.end,
          k.parent,
          k.id,
          b?.voltageV,
          b?.angleDeg,
          b?.currentA,
          b?.loadingPct,
          b?.sendKW,
          b?.sendKvar,
          b?.receiveKW,
          b?.receiveKvar,
          b?.lossKW,
          b ? +b.low : undefined,
          b ? +b.high : undefined,
          b ? +b.overloaded : undefined,
          Number(!!b),
        ]
      }),
    ),
  )
}
const esc = (s: string) =>
  s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
export function rowStatus({ flow }: Observation, t: T) {
  if (!flow) return t('未收敛', 'No solution')
  return (
    flow.nodes
      .filter((b) => b.low || b.high || b.overloaded)
      .map((b) => b.id + ' ' + busStatus(b, t))
      .join(' / ') || t('范围内', 'Within')
  )
}
export function report(work: Work, day: Day, t: T) {
  const { grid: g, timeline: tl } = work
  const dt = t('配电网实验报告', 'Feeder study report')
  const table = (header: string[], body: string[][]) =>
    '<div class="scroll"><table><thead><tr>' +
    header.map((v) => '<th>' + esc(v) + '</th>').join('') +
    '</tr></thead><tbody>' +
    body
      .map((row) => '<tr>' + row.map((v) => '<td>' + esc(v) + '</td>').join('') + '</tr>')
      .join('') +
    '</tbody></table></div>'
  const lines = table(
    [t('支路', 'Line'), 'R (Ω)', 'X (Ω)', 'A', t('负荷 %', 'Load %'), t('光伏 %', 'PV %'), 'PF'],
    g.nodes.map((b) => [
      b.parent + ' → ' + b.id,
      String(b.rOhm),
      String(b.xOhm),
      String(b.limitA),
      fmt(b.loadShare * 100, 4),
      fmt(b.pvShare * 100, 4),
      String(b.pf),
    ]),
  )
  const rows = table(
    [
      t('时段', 'Time'),
      t('净需求 kW', 'Net kW'),
      t('电源 kW', 'Source kW'),
      t('线损 kW', 'Loss kW'),
      t('最低 V', 'Min V'),
      t('最高 V', 'Max V'),
      t('峰值 %', 'Peak %'),
      t('判断', 'Flags'),
    ],
    day.rows.map((row) => {
      const { flow: f, segment: s } = row
      return [
        boundary(s.start) + ' – ' + boundary(s.end),
        fmt(demand(s), 3),
        fmt(f?.sourceKW, 3),
        fmt(f?.lossKW, 3),
        fmt(f?.minV, 3),
        fmt(f?.maxV, 3),
        fmt(f?.maxLoadingPct, 2),
        rowStatus(row, t),
      ]
    }),
  )
  return `<!doctype html><html lang="${t('zh-CN', 'en')}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline'">
 <title>FeederScope · ${dt}</title><style>
 body{font:15px/1.65 system-ui,sans-serif;margin:36px auto;max-width:1024px;padding:0 20px;color:#18314c}header{color:#284be0;font-size:18px;font-weight:bold;border-top:4px solid;padding-top:14px}
 h1{font-size:29px;margin:8px 0}h2{font-size:18px;margin-top:30px}table{border-collapse:collapse;text-align:right;width:100%;font-size:13px;font-variant-numeric:tabular-nums}th{background:#eff4fc}th,td{padding:7px;border-bottom:1px solid #dae0ee;white-space:nowrap}td:last-child{white-space:normal}td:first-child,th:first-child{text-align:left}.scroll{overflow:auto}footer{margin-top:24px;font-size:12px}strong{color:#183e9d}
 @page{size:A4 landscape;margin:12mm}@media print{body{margin:0;font-size:11px}td,th{font-size:10px;padding:4px}tr{break-inside:avoid}h2{break-after:avoid}.scroll{overflow:visible}}
 </style></head><body><header>FeederScope</header>
 <h1>${dt}</h1><p>${esc(originName(tl, t))} · ${esc(tl.label)} · ${g.voltageV} V · ${t('参考电压范围', 'Voltage range')} ${g.floorPct}–${g.ceilPct}% · ${t('储能接入', 'Battery at')} ${esc(g.batteryNode)}</p>
 <p><strong>${dayStatus(day, t)}</strong> · ${t('越限时长', 'Flagged')} ${duration(day.flaggedMinutes, t)} · ${t('未收敛', 'Unresolved')} ${duration(day.failedMinutes, t)} · ${t('全天线损', 'Line losses')} ${fmt(day.lossKWh, 4)} kWh · ${t('电源净供电', 'Net supply')} ${fmt(day.sourceKWh, 4)} kWh</p>
 <h2>${t('线路与分配', 'Branches and shares')}</h2>${lines}
 <h2>${t('分段功率账本', 'Interval ledger')}</h2>${rows}
 <footer>${t('平衡三相辐射网，恒功率负荷，电压为线电压，阻抗按每相计。限值为实验输入。未收敛时段的判断未知。仅作教学，不用于设备控制、接入审批或保护整定。', 'Balanced radial three-phase model with constant power loads, line voltages and per-phase impedances. Limits are experimental inputs. Failed intervals are indeterminate. For education only.')}</footer></body></html>`
}
