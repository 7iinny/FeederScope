import type { Segment, Timeline } from '../types.ts'
import { agrees, array, integer, number, record } from './plan.ts'

const detailed =
  'hour,load_kw,pv_kw,price,grid_kw,charge_kw,discharge_kw,end_kwh,end_soc_fraction,curtailed_kw,loss_kwh,cost_cny'
const profiles = ['hour,load_kw,pv_kw,price', 'hour,load,pv,price', '小时,负荷,光伏,电价']
const plain = 'EnergyStorageLab · load + PV'
const active = 'EnergyStorageLab · AC'

/** These sites curtail excess generation. Preserve both the available PV
 * and the AC injection actually used after any cut in battery charging. */
export function frame(load: number, availablePv: number, charge: number, discharge: number) {
  return {
    load,
    availablePv,
    pv: Math.min(availablePv, Math.max(0, load + charge - discharge)),
    charge,
    discharge,
  }
}

function rowAt(
  raw: unknown,
  hour: number,
  dispatched: boolean,
  loadScale = 1,
  pvScale = 1,
): Segment {
  const row = record(raw)
  const load = number(row.load, 0, dispatched ? 3_005_000 : 1e6, '负荷') * loadScale
  const pv = number(row.pv, 0, dispatched ? 3e6 : 1e6, '光伏') * pvScale
  number(row.price, 0, 1000, '购电价')
  const charge = dispatched ? number(row.charge, 0, 5000, '充电功率') : 0
  const discharge = dispatched ? number(row.discharge, 0, 5000, '放电功率') : 0
  if (dispatched) {
    if (
      row.hour !== hour ||
      (charge > 0 && discharge > 0) ||
      discharge > Math.max(0, load - pv) + 1e-8
    )
      throw Error('请检查逐时顺序、充放电方向与净负荷。')
    agrees(row.grid, Math.max(0, load + charge - pv - discharge), '园区购电')
    agrees(row.curtailed, Math.max(0, pv - load - charge), '弃光')
    number(row.energy, 0, 1e4, '电量')
    number(row.soc, 0, 1, 'SOC')
    number(row.loss, 0, 1e4, '损耗')
    number(row.cost, 0, 4e9, '费用')
  }
  return { start: 60 * hour, end: 60 * (hour + 1), ...frame(load, pv, charge, discharge) }
}

export function labDispatch(raw: unknown): Timeline {
  const v = record(raw)
  if (v.version !== 1 || 'importCaps' in v || v.kind !== 'EnergyStorageLab-dispatch')
    throw Error('需要 EnergyStorageLab 的逐时结果。')
  const capacityKWh = integer(v.capacityKWh, 0, 1e4, '额定容量')
  const segments = array(v.rows, 24, '交流指令').map((r, h) => rowAt(r, h, true))
  return { source: 'lab', label: active, capacityKWh, segments }
}

/** Even a profile with a default strategy and a task window contains no
 * executed actions. Do not schedule the unplaced task or invent a dispatch. */
export function labProfile(raw: unknown): Timeline {
  const v = record(raw)
  const lab = record(v.lab),
    task = record(v.task),
    b = record(lab.battery)
  if (
    v.version !== 1 ||
    'importCaps' in v ||
    'importCaps' in lab ||
    'study' in v ||
    !['optimal', 'baseline', 'solar', 'tou'].some((s) => v.strategy === s)
  )
    throw Error('需要 EnergyStorageLab v1 场景。')
  const first = integer(task.earliest, 0, 23, '任务起点')
  const last = integer(task.deadline, first + 1, 24, '任务截止')
  integer(task.duration, 1, last - first, '任务时长')
  integer(task.power, 1, 5000, '任务功率')
  integer(lab.preset, 0, 4, '场景编号')
  const scale = (value: unknown, lo: number, hi: number, precision: number) => {
    const n = number(value, lo, hi, '参数')
    if (Math.abs(n * precision - Math.round(n * precision)) >= 1e-8)
      throw Error('实验室参数精度无效。')
    return n
  }
  const loadScale = scale(lab.loadScale, 0, 3, 100),
    pvScale = scale(lab.pvScale, 0, 3, 100)
  const capacityKWh = integer(b.capacity, 0, 1e4, '电池容量')
  integer(b.power, 0, 5000, '变流器功率')
  scale(b.maxSoc, scale(b.minSoc, 0, 1, 100), 1, 100)
  scale(b.efficiency, 0.5, 1, 1000)
  scale(b.wear, 0, 5, 100)
  return {
    source: 'lab',
    label: plain,
    capacityKWh,
    segments: array(lab.hours, 24, '逐时数据').map((r, h) =>
      rowAt(r, h, false, loadScale, pvScale),
    ),
  }
}

export function labCSV(content: string): Timeline {
  if (new TextEncoder().encode(content).length > 1_048_576) throw Error('CSV 上限为 1 MiB。')
  const lines = content.trim().split(/\r?\n/)
  const delimiters = [',', ';', '\t'].filter((delimiter) => content.includes(delimiter))
  if (delimiters.length !== 1) throw Error('CSV 请统一使用一种分隔符。')
  const columns = (text: string) =>
    text.split(delimiters[0]).map((v) =>
      v
        .trim()
        .replace(/^"([^"]*)"$/, '$1')
        .trim(),
    )
  const header = columns(lines[0]).join(',').toLowerCase()
  const actual = header === detailed
  if (actual || profiles.includes(header)) lines.shift()
  if (lines.length !== 24) throw Error('请使用 EnergyStorageLab 园区模板或 24 小时结果 CSV。')
  const segments = lines.map((line, hour) => {
    const [key, ...fields] = columns(line)
    const hh = String(hour).padStart(2, '0')
    if (
      ![String(hour), hh, hour + ':00', hh + ':00'].includes(key) ||
      fields.length !== (actual ? 11 : 3) ||
      !fields.every((field) => /^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(field))
    )
      throw Error('请核对 CSV 第 ' + (hour + 1) + ' 个小时的顺序与列数。')
    const [load, pv, price, grid, charge, discharge, energy, soc, curtailed, loss, cost] =
      fields.map(Number)
    return rowAt(
      { hour, load, pv, price, grid, charge, discharge, energy, soc, curtailed, loss, cost },
      hour,
      actual,
    )
  })
  return { source: 'lab', label: actual ? active : plain, segments }
}
