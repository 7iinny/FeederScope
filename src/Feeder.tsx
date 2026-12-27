import { useEffect, useState, useRef, useId } from 'react'
import {
  Boxes,
  GitFork,
  Maximize2,
  RotateCcw,
  ArrowLeftRight,
  TriangleAlert,
  BatteryCharging,
  MoveRight,
} from 'lucide-react'
import type { Grid, Flow } from './types.ts'
import { fmt, type T, nodeName, busStatus, issue, clamp, time, campus } from './base.ts'
import { Island } from './Islands.tsx'

type Point = [number, number]
type Places = Map<string, Point>
type Display = { w: number; h: number; points: Places; scale: number }
type Props = {
  grid: Grid
  minute: number
  invalid?: boolean
  flow: Flow | null
  t: T
  selected: string
  onSelect: (id: string) => void
  flat?: boolean
  expanded?: boolean
  onExpand?: () => void
  moveBattery?: (to: string) => void
}
function layout(g: Grid, small: boolean): Display {
  const first = g.nodes[0].id
  if (g.nodes.length === 1)
    return small
      ? {
          w: 380,
          h: 253,
          scale: 0.98,
          points: new Map([
            ['grid', [71, 142]],
            [first, [291, 142]],
          ]),
        }
      : {
          w: 900,
          h: 386,
          scale: 1.69,
          points: new Map([
            ['grid', [175, 221]],
            [first, [719, 221]],
          ]),
        }
  return small
    ? {
        w: 384,
        h: 366,
        scale: 0.68,
        points: new Map([
          ['grid', [61, 98]],
          ['B1', [193, 98]],
          ['B2', [319, 98]],
          ['B3', [100, 272]],
          ['B4', [283, 272]],
        ]),
      }
    : {
        w: 900,
        h: 408,
        scale: 1.16,
        points: new Map([
          ['grid', [96, 199]],
          ['B1', [310, 199]],
          ['B2', [525, 91]],
          ['B3', [525, 293]],
          ['B4', [783, 169]],
        ]),
      }
}
function schematic(g: Grid, small: boolean): Display {
  // A leaf occupies one row. Parent y lies midway between its outermost children.
  let leaf = 0,
    depth = 0
  const all: Places = new Map()
  function visit(id: string, level: number): number {
    depth = Math.max(depth, level)
    const children = g.nodes.filter((b) => b.parent === id)
    const lines = children.map((b) => visit(b.id, level + 1))
    const row = lines.length ? (lines[0] + lines[lines.length - 1]) / 2 : leaf++
    all.set(id, [level, row])
    return row
  }
  visit('grid', 0)
  const w = small ? Math.max(350, leaf * 138) : Math.max(680, depth * 195 + 154)
  const h = small ? Math.max(255, depth * 127 + 80) : Math.max(260, leaf * 115)
  for (const [id, [lv, row]] of all)
    all.set(
      id,
      small
        ? [((row + 0.5) * w) / leaf, 39 + (lv * (h - 78)) / depth]
        : [75 + (lv * (w - 150)) / depth, ((row + 0.5) * h) / leaf],
    )
  return { w, h, points: all, scale: 1 }
}
const cut = (x: string, n: number) =>
  Array.from(x).length <= n
    ? x
    : Array.from(x)
        .slice(0, n - 1)
        .join('') + '…'
const tone = (reverse: boolean, flag: boolean) =>
  flag ? 'var(--map-hot)' : reverse ? 'var(--map-back)' : 'var(--map-wire)'
function useNarrow() {
  const ref = useRef<HTMLDivElement>(null)
  const [width, set] = useState(820)
  useEffect(() => {
    const el = ref.current!
    const s = new ResizeObserver((entries) => set(Math.floor(entries[0].contentRect.width)))
    s.observe(el)
    return () => s.disconnect()
  }, [])
  return { ref, width }
}
export function Feeder({
  grid: g,
  flow,
  t,
  minute,
  invalid,
  selected,
  onSelect,
  flat,
  expanded,
  onExpand,
  moveBattery,
}: Props) {
  const { ref, width } = useNarrow()
  const uid = useId().replace(/[^a-z0-9_-]/gi, '')
  const [diagram, choose] = useState(false)
  const [drag, setDrag] = useState<string | null>(null)
  const small = width < 590
  const canModel = g.nodes.length === 1 || campus(g)
  const simple = !!flat || diagram || !canModel
  const { w, h, points, scale } = simple ? schematic(g, small) : layout(g, small)
  const [showArrows, arrows] = useState(true)
  const color = (id: string) => flow?.nodes.find((n) => n.id === id)
  const rectWidth = simple ? 112 : small ? 105 : 148
  const viewOnly = !!flat
  const stepSize = simple ? 1 : clamp(w / Math.max(width, 1), 0.95, small ? 1.06 : 1.18)
  const battery = g.batteryNode
  useEffect(() => {
    if (!simple || !ref.current) return
    const map = ref.current.querySelector<HTMLElement>('.map-area')
    const bus = Array.from(ref.current.querySelectorAll<SVGGElement>('[data-bus]')).find(
      (el) => el.dataset.bus === selected,
    )
    if (!bus || !map) return
    const bringIntoView = () => {
      const frame = map.getBoundingClientRect(),
        box = bus.getBoundingClientRect()
      if (box.left < frame.left + 4 || box.right > frame.right - 4)
        map.scrollLeft += (box.left + box.right) / 2 - frame.left - map.clientWidth / 2
      if (box.top < frame.top + 5 || box.bottom > frame.bottom - 5)
        map.scrollTop += (box.top + box.bottom) / 2 - frame.top - map.clientHeight / 2
    }
    bringIntoView()
    const observer = new ResizeObserver(bringIntoView)
    observer.observe(map)
    return () => observer.disconnect()
  }, [simple, selected, ref, g.nodes, width])
  function label(id: string) {
    return nodeName(id, g, t)
  }
  function pick(id: string) {
    if (id !== 'grid') onSelect(id)
  }
  const tip = (id: string) => {
    const b = color(id)
    return (
      (id === 'grid' || id === label(id) ? label(id) : id + ' ' + label(id)) +
      ' · ' +
      fmt(id === 'grid' ? g.voltageV : b?.voltageV) +
      ' V' +
      (id === 'grid' ? '' : ' · ' + busStatus(b, t))
    )
  }
  return (
    <section
      ref={ref}
      className={'map-panel panel' + (viewOnly ? ' map-compact' : '')}
      aria-label={t('配电网络', 'Network')}
    >
      <div className="panel-top">
        <div className="panel-title">
          <GitFork size={18} />
          <h2>{viewOnly ? t('接线预览', 'Connection preview') : t('配电网络', 'Network')}</h2>
          {!small && (
            <span className="context-hint">{time(Math.floor(minute * 60) / 60, true)}</span>
          )}
        </div>
        <div className="actions">
          {canModel && !viewOnly && (
            <div className="segments mini" role="group" aria-label={t('视图', 'View')}>
              <button type="button" aria-pressed={!simple} onClick={() => choose(false)}>
                <Boxes />
                {t('立体', '3D')}
              </button>
              <button type="button" aria-pressed={simple} onClick={() => choose(true)}>
                <GitFork />
                {t('接线', 'Lines')}
              </button>
            </div>
          )}
          {!!onExpand && (
            <button
              className="icon"
              onClick={onExpand}
              aria-label={t('放大配电网络', 'Expand network')}
              title={t('放大配电网络', 'Expand network')}
            >
              <Maximize2 />
            </button>
          )}
        </div>
      </div>
      <div className={'map-area' + (simple ? ' map-flat' : '') + (expanded ? ' map-expanded' : '')}>
        <svg
          className="grid-scene"
          viewBox={'0 0 ' + w + ' ' + h}
          style={simple ? { minWidth: w + 'px', height: h + 'px', maxHeight: 'none' } : undefined}
          aria-label={t(
            '选中节点查看电压与上游支路',
            'Select a receiving bus to inspect its incoming branch',
          )}
          role="group"
        >
          <defs>
            <filter id={uid + '-soft'} x="-50%" y="-50%" width="200%" height="240%">
              <feGaussianBlur stdDeviation="5" />
            </filter>
            <linearGradient id={uid + '-panel'} x1="0" y1="0" x2=".9" y2="1">
              <stop stopColor="#569efc" />
              <stop offset=".55" stopColor="#2860c9" />
              <stop offset="1" stopColor="#153c86" />
            </linearGradient>
          </defs>
          {!simple && !small && (
            <g className="streets">
              <path d="M-35 315L158 220L450 220L780 55M205 392L388 303L568 392M445 0L271 86L64 -13M734 392L950 284M679 18L924 139" />
              <path d="M-35 315L158 220L450 220L780 55M205 392L388 303L568 392M445 0L271 86L64 -13M734 392L950 284M679 18L924 139" />
            </g>
          )}
          {g.nodes.map((b) => {
            const f = color(b.id)
            const [x, y] = points.get(b.parent)!,
              [a, c] = points.get(b.id)!
            const reverse = (f?.sendKW ?? 0) < -1e-7
            const alert = !!f && issue(f)
            const ink = f ? tone(reverse, alert) : 'var(--muted)'
            const middle = 'L' + (x + a) / 2 + ' ' + (y + c) / 2
            const fork = simple && g.nodes.some((n) => n.parent === b.parent && n.id !== b.id)
            const start = 'M' + x + ' ' + y
            const stem = start + (small ? 'V' + (y + c) / 2 : 'H' + (x + a) / 2)
            const tail = small ? 'H' + a + 'V' + c : 'V' + c + 'H' + a
            const lead = fork
              ? 'M' + (small ? x : (x + a) / 2) + ' ' + (small ? (y + c) / 2 : y)
              : stem
            const d = simple ? lead + tail : start + middle + 'L' + a + ' ' + c
            const selectedLine = selected === b.id
            const glyph = reverse ? '←' : '→'
            const direction = simple ? (small ? 90 : 0) : (Math.atan2(c - y, a - x) * 180) / Math.PI
            const multi = g.nodes.length > 1
            const mx = simple ? (small ? a : fork ? a - 0.39 * (a - x) : (x + a) / 2) : (x + a) / 2
            const my = simple
              ? small
                ? fork
                  ? c - 0.36 * (c - y)
                  : (y + c) / 2
                : c
              : (y + c) / 2
            const full = Math.abs(f?.sendKW ?? 0) > 1e-6
            const offset = small ? -14 : -21
            const showAmount = !simple && (!small || g.nodes.length === 1)
            return (
              <g key={b.id} className="branch" aria-hidden="true">
                {fork && <path d={stem} fill="none" strokeWidth="2.4" stroke="var(--muted)" />}
                <path
                  d={d}
                  fill="none"
                  stroke="var(--map-road)"
                  strokeWidth={simple ? 7 : selectedLine ? 13 : 10}
                  strokeLinejoin="round"
                />
                <path
                  d={d}
                  fill="none"
                  stroke={ink}
                  strokeWidth={simple ? 2.4 : selectedLine ? 5 : 3.8}
                  strokeLinejoin="round"
                />
                {showArrows && full && (
                  <path
                    d={d}
                    stroke="var(--map-particles)"
                    fill="none"
                    strokeWidth={simple ? 1.5 : 2.5}
                    strokeLinecap="round"
                    strokeDasharray="2 16"
                    className={reverse ? 'charge-stream reverse' : 'charge-stream'}
                  />
                )}
                {full && (
                  <g
                    transform={
                      'translate(' +
                      mx +
                      ' ' +
                      my +
                      ') rotate(' +
                      (direction + (reverse ? 180 : 0)) +
                      ')'
                    }
                  >
                    <path
                      d="M-6 -5L2 0L-6 5"
                      fill="none"
                      stroke={ink}
                      strokeWidth="3.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </g>
                )}
                {showAmount && f && (
                  <g
                    transform={
                      'translate(' +
                      (mx +
                        (multi
                          ? b.id === 'B2'
                            ? -12
                            : b.id === 'B4'
                              ? -16
                              : b.id === 'B3'
                                ? 19
                                : 0
                          : 0)) +
                      ' ' +
                      (my +
                        (multi ? (b.id === 'B3' ? -37 : b.id === 'B4' ? -19 : offset) : offset)) +
                      ')'
                    }
                  >
                    <rect x="-50" y="-12" width="100" height="24" rx="7" className="power-tag" />
                    <text textAnchor="middle" y="4.6" fill={ink} fontSize={13.5} fontWeight="600">
                      {full ? glyph + ' ' : ''}
                      {fmt(Math.abs(f.sendKW), 1)} kW
                    </text>
                  </g>
                )}
              </g>
            )
          })}
          {['grid', ...g.nodes.map((n) => n.id)].map((id, i) => {
            const [x, y] = points.get(id)!,
              src = id === 'grid',
              f = color(id)
            const kind = src
              ? 'tower'
              : g.nodes.length === 1
                ? 'server'
                : id === 'B2'
                  ? 'solar'
                  : id === 'B3'
                    ? 'server'
                    : id === 'B4'
                      ? 'office'
                      : 'transformer'
            const alert = !src && !!f && issue(f),
              active = id === selected,
              bat = battery === id
            const name = label(id),
              enterable = !src || !!moveBattery
            const titleText = name === id ? id : src ? name : id + ' · ' + name
            const ink = alert ? 'var(--map-hot)' : active ? 'var(--map-focus)' : 'var(--ink)'
            const offset = simple
              ? -29
              : small
                ? g.nodes.length === 1
                  ? 42
                  : 34
                : scale > 1.5
                  ? 83
                  : 56
            const fh = simple ? 58 : small ? 44 : 46
            const badgeY = simple ? 0 : offset + fh / 2
            const maxlen = simple ? 12 : small ? 12 : 19
            const compactName: Record<string, string> = {
              B1: g.nodes.length === 1 ? 'Park' : 'Station',
              B2: 'Solar',
              B3: 'Hall',
              B4: 'Office',
            }
            const shownName =
              name !== id &&
              (small || simple) &&
              t('zh', 'en') === 'en' &&
              Object.hasOwn(compactName, id)
                ? id + ' · ' + compactName[id]
                : titleText
            const visibleName = cut(
              shownName,
              !src && name === id ? (small || simple ? 7 : 9) : maxlen,
            )
            const volts = fmt(src ? g.voltageV : f?.voltageV, src ? 0 : 2) + ' V'
            return (
              <g
                key={id}
                transform={'translate(' + x + ' ' + y + ')'}
                className={'scene-island' + (enterable ? ' selectable' : '')}
                data-bus={id}
                role={enterable ? 'button' : 'img'}
                aria-label={
                  visibleName +
                  ' ' +
                  volts +
                  (titleText !== visibleName ? ' · ' + titleText : '') +
                  (!src ? ' · ' + busStatus(f, t) : '') +
                  (bat ? ' · ' + t('储能接入点', 'Storage connection') : '')
                }
                tabIndex={enterable ? 0 : undefined}
                aria-pressed={enterable ? active : undefined}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    if (src && moveBattery) moveBattery(id)
                    else pick(id)
                  }
                }}
                onClick={() => {
                  if (src && moveBattery) moveBattery(id)
                  else pick(id)
                }}
                onDragOver={(e) => {
                  if (
                    moveBattery &&
                    e.dataTransfer.types.includes('application/x-feeder-storage')
                  ) {
                    e.preventDefault()
                    setDrag(id)
                  }
                }}
                onDragLeave={() => setDrag(null)}
                onDrop={(e) => {
                  if (
                    moveBattery &&
                    e.dataTransfer.getData('application/x-feeder-storage') === 'storage'
                  ) {
                    e.preventDefault()
                    moveBattery(id)
                    setDrag(null)
                  }
                }}
              >
                <title>{tip(id)}</title>
                {!simple && (
                  <g transform={'scale(' + scale + ')'}>
                    <Island
                      uid={uid}
                      kind={kind}
                      active={active || id === drag}
                      alert={alert}
                      battery={bat}
                    />
                  </g>
                )}
                <g transform={'translate(0 ' + badgeY + ') scale(' + (simple ? 1 : stepSize) + ')'}>
                  <rect
                    className="bus-box"
                    x={-rectWidth / 2}
                    y={-fh / 2}
                    width={rectWidth}
                    height={fh}
                    rx={simple ? 9 : 10}
                    stroke={
                      drag === id ? 'var(--good)' : active ? 'var(--map-focus)' : 'var(--line)'
                    }
                    strokeWidth={active || drag === id ? 1.9 : 1}
                  />
                  <text
                    y={-4}
                    textAnchor="middle"
                    fontWeight="600"
                    fontSize={simple ? 12.4 : small ? 12.8 : 14.5}
                    fill={active ? 'var(--map-focus)' : 'var(--ink)'}
                  >
                    {visibleName}{' '}
                  </text>
                  <text
                    y={simple ? 16 : 13.5}
                    textAnchor="middle"
                    fontSize={small ? 12.6 : 14}
                    fontWeight="500"
                    fill={f?.low || f?.high ? ink : 'var(--ink)'}
                  >
                    {volts}
                  </text>
                  {alert && (
                    <g transform={'translate(' + (rectWidth / 2 - 3) + ' ' + (-fh / 2 - 3) + ')'}>
                      <circle fill="var(--map-hot)" r="8.5" />
                      <text fill="white" fontWeight="700" fontSize="12" textAnchor="middle" y="4">
                        !
                      </text>
                    </g>
                  )}
                  {bat && (
                    <g transform={'translate(' + (-rectWidth / 2 - 2) + ' ' + (-fh / 2 - 9) + ')'}>
                      <rect x="-6" y="-6" width="24" height="20" rx="6" fill="var(--battery)" />
                      <BatteryCharging color="white" size={16} x="-2" y="-4" strokeWidth={2.2} />
                    </g>
                  )}
                </g>
                <rect
                  x={simple ? -56 : -62 * scale}
                  y={simple ? -30 : -46 * scale}
                  width={simple ? 112 : 124 * scale}
                  height={simple ? 60 : 84 * scale}
                  fill="transparent"
                  opacity="0"
                  data-index={i}
                />
              </g>
            )
          })}
        </svg>
      </div>
      <div className="map-foot">
        <div
          className="keys"
          title={t(
            '箭头表示按上游到下游为正的送端有功',
            'Arrows use signed real power at the sending end',
          )}
        >
          <span>
            <i className="wire-key" />
            {t('正向', 'Forward')}
          </span>
          <span>
            <i className="wire-key back" />
            {t('反送', 'Reverse')}
          </span>
          <span>
            <i className="wire-key danger" />
            {t('越限', 'Flagged')}
          </span>
          {!small && (
            <span>
              <BatteryCharging size={16} color="var(--battery)" />
              {t('储能', 'Storage')}
            </span>
          )}
        </div>
        <button
          className="small-link"
          aria-pressed={showArrows}
          onClick={() => arrows(!showArrows)}
        >
          <ArrowLeftRight size={14} />
          {showArrows ? t('暂停流动', 'Pause flow') : t('显示流动', 'Show flow')}
        </button>
      </div>
      {!flow && (
        <div className="warning">
          <TriangleAlert />
          {invalid
            ? t('请检查支路参数及电压设置。', 'Check the branch and voltage settings.')
            : t(
                '该段潮流未收敛，无法判断电压和载流状态。',
                'No convergence. Voltage and loading are unknown.',
              )}
        </div>
      )}
    </section>
  )
}
export function StorageMover({
  grid: g,
  t,
  move,
}: {
  grid: Grid
  t: T
  move: (id: string) => void
}) {
  const ids = ['grid', ...g.nodes.map((b) => b.id)]
  return (
    <div className="move-strip">
      <span
        draggable="true"
        onDragStart={(e) => {
          e.dataTransfer.effectAllowed = 'move'
          e.dataTransfer.setData('application/x-feeder-storage', 'storage')
        }}
        className="drag-battery"
      >
        <BatteryCharging />
        {t('拖放储能', 'Drag storage')}
      </span>
      <MoveRight size={15} />
      <select
        className="select"
        aria-label={t('储能接入点', 'Storage connection')}
        value={g.batteryNode}
        onChange={(e) => move(e.target.value)}
      >
        {ids.map((id) => (
          <option key={id} value={id}>
            {id === 'grid' || nodeName(id, g, t) === id ? '' : id + ' · '}
            {nodeName(id, g, t)}
          </option>
        ))}
      </select>
      <button
        className="icon"
        aria-label={t('移到首支路', 'Move to first branch')}
        onClick={() => move(g.nodes[0].id)}
      >
        <RotateCcw />
      </button>
    </div>
  )
}
