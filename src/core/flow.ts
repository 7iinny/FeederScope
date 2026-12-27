import type { Bus, Flow, Frame, Grid, NodeFlow } from '../types.ts'

export type FlowErrorCode = 'INVALID_GRID' | 'INVALID_FRAME' | 'NON_CONVERGENCE'

export class FlowError extends Error {
  readonly code: FlowErrorCode
  readonly history: number[]
  readonly iterations: number

  constructor(code: FlowErrorCode, message: string, history: number[] = []) {
    super(message)
    this.name = 'FlowError'
    this.code = code
    this.history = history.slice()
    this.iterations = history.length
  }
}

const SHARE_TOLERANCE = 1e-8
const MAX_ITERATIONS = 256
const VOLTAGE_TOLERANCE_V = 1e-10
const LIMIT_TOLERANCE_PCT = 1e-9

function check(ok: boolean, message: string): asserts ok {
  if (!ok) throw new FlowError('INVALID_GRID', message)
}

function inRange(x: number, min: number, max: number): boolean {
  return Number.isFinite(x) && x >= min && x <= max
}

function validId(id: string): boolean {
  return (
    typeof id === 'string' &&
    id.length > 0 &&
    id.length <= 64 &&
    id === id.trim() &&
    !/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(id)
  )
}

/** A breadth-first traversal supports arbitrary input order and detects islands/cycles. */
function topology(grid: Grid) {
  check(grid != null && typeof grid === 'object', '缺少配电网配置')
  check(inRange(grid.voltageV, 100, 35000), '额定线电压应在 100–35000 V 之间')
  check(inRange(grid.floorPct, 80, 100), '电压下限应在 80%–100% 之间')
  check(inRange(grid.ceilPct, 100, 120), '电压上限应在 100%–120% 之间')
  check(
    Array.isArray(grid.nodes) && grid.nodes.length >= 1 && grid.nodes.length <= 32,
    '请设置 1–32 个非电源节点',
  )

  const ids = new Set(['grid'])
  const children = new Map<string, Bus[]>()
  let loadSum = 0
  let pvSum = 0
  for (const b of grid.nodes) {
    check(b != null && validId(b.id), '节点名需为 1–64 个字符，不能有控制字符或首尾空白')
    check(!ids.has(b.id), '节点名重复或使用了保留名 grid')
    ids.add(b.id)
    check(validId(b.parent) && b.parent !== b.id, '上游节点名无效或节点连接自身')
    check(inRange(b.rOhm, 0, 100) && inRange(b.xOhm, 0, 100), '每相电阻和电抗应在 0–100 Ω 之间')
    check(inRange(b.limitA, 0.1, 1e5), '支路载流限值应在 0.1–100000 A 之间')
    check(inRange(b.pf, 0.7, 1), '负荷功率因数应在 0.7–1 之间')
    check(
      inRange(b.loadShare, 0, 1) && inRange(b.pvShare, 0, 1),
      '负荷和光伏的分配比例应在 0–1 之间',
    )
    loadSum += b.loadShare
    pvSum += b.pvShare
    const siblings = children.get(b.parent) ?? []
    siblings.push(b)
    children.set(b.parent, siblings)
  }
  check(ids.has(grid.batteryNode), '储能接入点不存在')
  check(Math.abs(loadSum - 1) <= SHARE_TOLERANCE, '各节点负荷分配比例之和须为 1')
  check(Math.abs(pvSum - 1) <= SHARE_TOLERANCE, '各节点光伏分配比例之和须为 1')
  for (const id of children.keys()) check(ids.has(id), '上游节点不存在')
  const order = [...(children.get('grid') ?? [])]
  for (const b of order) order.push(...(children.get(b.id) ?? []))
  check(order.length === grid.nodes.length, '拓扑包含环路或无法从 grid 到达的节点')
  return { order, loadSum, pvSum }
}

export function validateGrid(grid: Grid): void {
  topology(grid)
}

function validateFrame(frame: Frame): void {
  if (
    frame == null ||
    ![frame.load, frame.pv, frame.charge, frame.discharge].every((v) => inRange(v, 0, 1e7))
  ) {
    throw new FlowError('INVALID_FRAME', '各项交流功率应在 0–10000000 kW 之间')
  }
  if (frame.charge > 0 && frame.discharge > 0) {
    throw new FlowError('INVALID_FRAME', '同一时段不能同时充电和放电')
  }
}

// V = √3 times phase voltage (source at angle zero), J = √3 times line current.
// Then V conj(J) is three-phase complex power in VA, and the drop is Z J in V.
type Point = { vr: number; vi: number; jr: number; ji: number }
type Branch = Point & { bus: Bus; parent: Point; pW: number; qVar: number }

function sweepBack(branches: Branch[], root: Point, history: number[]): void {
  root.jr = root.ji = 0
  for (const b of branches) {
    const v2 = b.vr * b.vr + b.vi * b.vi
    if (!(v2 > 0) || !Number.isFinite(v2)) {
      throw new FlowError('NON_CONVERGENCE', '潮流未收敛，节点电压为零或数值异常', history)
    }
    b.jr = (b.pW * b.vr + b.qVar * b.vi) / v2
    b.ji = (b.pW * b.vi - b.qVar * b.vr) / v2
  }
  for (let i = branches.length - 1; i >= 0; i--) {
    const b = branches[i]!
    b.parent.jr += b.jr
    b.parent.ji += b.ji
  }
}

function sweepForward(branches: Branch[]): number {
  let maxChange = 0
  for (const b of branches) {
    const { rOhm, xOhm } = b.bus
    const vr = b.parent.vr - (rOhm * b.jr - xOhm * b.ji)
    const vi = b.parent.vi - (xOhm * b.jr + rOhm * b.ji)
    maxChange = Math.max(maxChange, Math.hypot(vr - b.vr, vi - b.vi))
    b.vr = vr
    b.vi = vi
  }
  return maxChange
}

function report(b: Branch, grid: Grid): NodeFlow {
  const { jr, ji, parent, bus } = b
  const voltageV = Math.hypot(b.vr, b.vi)
  const currentA = Math.hypot(jr, ji) / Math.sqrt(3)
  const loadingPct = (currentA / bus.limitA) * 100
  const voltagePct = (voltageV / grid.voltageV) * 100
  // An exact boundary is allowed. Ignore round-off smaller than a billionth of a point.
  return {
    id: bus.id,
    voltageV,
    angleDeg: (Math.atan2(b.vi, b.vr) * 180) / Math.PI,
    currentA,
    loadingPct,
    sendKW: (parent.vr * jr + parent.vi * ji) / 1000,
    sendKvar: (parent.vi * jr - parent.vr * ji) / 1000,
    receiveKW: (b.vr * jr + b.vi * ji) / 1000,
    receiveKvar: (b.vi * jr - b.vr * ji) / 1000,
    lossKW: ((jr * jr + ji * ji) * bus.rOhm) / 1000,
    low: voltagePct < grid.floorPct - LIMIT_TOLERANCE_PCT,
    high: voltagePct > grid.ceilPct + LIMIT_TOLERANCE_PCT,
    overloaded: loadingPct > 100 + LIMIT_TOLERANCE_PCT,
  }
}

/** Balanced radial constant-PQ load flow. A failed solve never returns a partial Flow. */
export function solve(grid: Grid, frame: Frame): Flow {
  const { order, loadSum, pvSum } = topology(grid)
  validateFrame(frame)
  const battery = frame.charge - frame.discharge
  const root: Point = { vr: grid.voltageV, vi: 0, jr: 0, ji: 0 }
  const points = new Map<string, Point>([['grid', root]])
  let loadKvar = 0
  const branches: Branch[] = order.map((bus) => {
    const load = frame.load * (bus.loadShare / loadSum)
    const pv = frame.pv * (bus.pvShare / pvSum)
    const pW = (load - pv + (bus.id === grid.batteryNode ? battery : 0)) * 1000
    // Factoring 1 − pf² avoids cancellation near unity power factor.
    const qVar = ((load * Math.sqrt((1 - bus.pf) * (1 + bus.pf))) / bus.pf) * 1000
    loadKvar += qVar / 1000
    const point = { ...root, bus, parent: points.get(bus.parent)!, pW, qVar }
    points.set(bus.id, point)
    return point
  })

  const residuals: number[] = []
  for (;;) {
    sweepBack(branches, root, residuals)
    const delta = sweepForward(branches)
    if (!Number.isFinite(delta)) {
      throw new FlowError('NON_CONVERGENCE', '潮流未收敛，电压变化异常', residuals)
    }
    residuals.push(delta)
    if (delta <= VOLTAGE_TOLERANCE_V) break
    if (residuals.length >= MAX_ITERATIONS) {
      throw new FlowError(
        'NON_CONVERGENCE',
        `潮流在 ${MAX_ITERATIONS} 次迭代内未收敛，无法判断越限`,
        residuals,
      )
    }
  }
  // Re-evaluate currents at the converged voltages. Source power is measured
  // from the root phasor and current, independently of the I²R loss total.
  sweepBack(branches, root, residuals)
  const sourceKW = (root.vr * root.jr) / 1000 + (grid.batteryNode === 'grid' ? battery : 0)
  const sourceKvar = root.ji === 0 ? 0 : (-root.vr * root.ji) / 1000
  const reports = new Map<string, NodeFlow>()
  let lossKW = 0
  let lossKvar = 0
  for (const b of branches) {
    const n = report(b, grid)
    reports.set(n.id, n)
    lossKW += n.lossKW
    lossKvar += ((b.jr * b.jr + b.ji * b.ji) * b.bus.xOhm) / 1000
  }
  const balanceKW = sourceKW - (frame.load - frame.pv + battery) - lossKW
  const balanceKvar = sourceKvar - loadKvar - lossKvar
  const tolerance = 1e-8 + 1e-11 * (frame.load + frame.pv + Math.abs(battery))
  if (!(Math.abs(balanceKW) <= tolerance && Math.abs(balanceKvar) <= tolerance)) {
    throw new FlowError('NON_CONVERGENCE', '潮流功率平衡未通过校验，无法判断越限', residuals)
  }
  const nodes = grid.nodes.map((b) => reports.get(b.id)!)
  return {
    nodes,
    sourceKW,
    sourceKvar,
    lossKW,
    iterations: residuals.length,
    residuals,
    balanceKW,
    minV: Math.min(...nodes.map((n) => n.voltageV)),
    maxV: Math.max(...nodes.map((n) => n.voltageV)),
    maxLoadingPct: Math.max(...nodes.map((n) => n.loadingPct)),
  }
}
