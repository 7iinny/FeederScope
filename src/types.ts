/** A receiving bus and its incoming series branch, with per-phase impedance. */
export type Bus = {
  id: string
  parent: string
  rOhm: number
  xOhm: number
  limitA: number
  loadShare: number
  pvShare: number
  pf: number
}
/** Line-line reference and percent limits, e.g. 400, 95, 105. Source ID is grid. */
export type Grid = {
  voltageV: number
  floorPct: number
  ceilPct: number
  nodes: Bus[]
  batteryNode: string
}
/** Three-phase AC kW, all nonnegative. PV denotes power actually used. */
export type Frame = { load: number; pv: number; charge: number; discharge: number }
export type NodeFlow = {
  id: string
  voltageV: number
  angleDeg: number
  currentA: number
  loadingPct: number
  sendKW: number
  sendKvar: number
  receiveKW: number
  receiveKvar: number
  lossKW: number
  low: boolean
  high: boolean
  overloaded: boolean
}
export type Flow = {
  nodes: NodeFlow[]
  sourceKW: number
  sourceKvar: number
  lossKW: number
  minV: number
  maxV: number
  maxLoadingPct: number
  iterations: number
  /** Max per-iteration voltage change, V. */
  residuals: number[]
  balanceKW: number
}
export type Segment = Frame & {
  /** Start inclusive and end exclusive, fractional minutes since midnight. No hour crossings. */
  start: number
  end: number
  availablePv?: number
  /** Mark a period after a battery-group cutoff. */
  clipped?: boolean
}
export type Timeline = {
  source: 'lab' | 'wattshift' | 'packreplay' | 'demo'
  label: string
  segments: Segment[]
  capacityKWh?: number
  /** Optional validated upstream payload, never used directly for solving the grid. */
  context?: unknown
}
export type Experiment = { kind: 'FeederScope'; version: 1; grid: Grid; timeline: Timeline }
