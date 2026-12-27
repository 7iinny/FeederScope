import { useRef, useState, useEffect } from 'react'
import { area, line, curveStepAfter } from 'd3-shape'
import { ChartNoAxesCombined, Pause, Play, SkipBack, SkipForward, LocateFixed } from 'lucide-react'
import type { Grid } from './types.ts'
import { at, type Day, type Observation } from './core/study.ts'
import { fmt, clamp, time, type T, clockTime, type SelectPoint, issue } from './base.ts'
export type Metric = 'voltage' | 'current' | 'loss' | 'loading'
type Track = { day: Day; label: string; color: string }
type Props = {
  tracks: Track[]
  grid: Grid
  node?: string
  metric: Metric
  t: T
  minute: number
  setTime: (m: number) => void
  zoom?: boolean
  short?: boolean
}
type Dot = { m: number; v: number | null }
export const unit = (metric: Metric) =>
  ({ voltage: 'V', current: 'A', loss: 'kW', loading: '%' })[metric]
function val(row: Observation, metric: Metric, node?: string): number | null {
  const f = row.flow
  if (!f) return null
  const n = node ? f.nodes.find((n) => n.id === node) : undefined
  switch (metric) {
    case 'voltage':
      return n?.voltageV ?? f.minV
    case 'current':
      return n?.currentA ?? Math.max(...f.nodes.map((b) => b.currentA))
    case 'loading':
      return n?.loadingPct ?? f.maxLoadingPct
    case 'loss':
      return n?.lossKW ?? f.lossKW
  }
}
export function Profile({
  tracks,
  grid,
  node,
  metric,
  t,
  minute,
  setTime,
  zoom = false,
  short,
}: Props) {
  const root = useRef<HTMLDivElement>(null)
  const [width, resize] = useState(720)
  const [point, hover] = useState<number | null>(null)
  useEffect(() => {
    const r = new ResizeObserver((e) => resize(Math.floor(e[0].contentRect.width)))
    r.observe(root.current!)
    return () => r.disconnect()
  }, [])
  const w = Math.max(width, 220),
    small = w < 450
  const l = small ? 38 : 47,
    r = w - (small ? 18 : 27),
    top = 14,
    bottom = short ? 126 : small ? 158 : 174,
    h = bottom + 33
  // Keep the two-hour viewport still while scrubbing across the hour boundary.
  const [anchor, anchorAt] = useState<number | null>(null)
  const start = zoom
    ? anchor !== null && minute >= anchor && minute < anchor + 120
      ? anchor
      : clamp(Math.floor(minute / 60) * 60 - 60, 0, 1320)
    : 0
  useEffect(() => anchorAt(zoom ? start : null), [zoom, start])
  const end = start + (zoom ? 120 : 1440)
  const rows = tracks.map((k) => {
    const data: Dot[] = []
    for (const row of k.day.rows) {
      const s = row.segment
      if (s.end <= start || s.start >= end) continue
      const v = val(row, metric, node)
      const m = Math.max(s.start, start)
      if (v == null && data.length) data.push({ m, v: data.at(-1)!.v })
      data.push({ m, v })
    }
    data.push({ m: end, v: data.at(-1)?.v ?? null })
    return data
  })
  const values = rows.flatMap((d) => d.flatMap((pt) => (pt.v == null ? [] : [pt.v])))
  const volts = metric === 'voltage'
  const low = volts ? (grid.voltageV * grid.floorPct) / 100 : 0
  const high = volts
    ? (grid.voltageV * grid.ceilPct) / 100
    : metric === 'current'
      ? grid.nodes.find((n) => n.id === node)?.limitA
      : metric === 'loading'
        ? 100
        : undefined
  const min = Math.min(...values, low)
  const max = Math.max(...values, high ?? 0, volts ? grid.voltageV : 1)
  const span = Math.max(1, max - min)
  const exp = 10 ** Math.floor(Math.log10(span / 4))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * exp).find((v) => v >= span / 5) ?? exp * 10
  const a = Math.floor((min - (volts ? span * 0.035 : 0)) / step) * step,
    z = Math.ceil((max + span * 0.04) / step) * step
  const X = (m: number) => l + ((r - l) * (m - start)) / (end - start)
  const Y = (v: number) => bottom - ((bottom - top) * (v - a)) / (z - a)
  const d3 = line<Dot>()
    .defined((d) => d.v !== null)
    .x((d) => X(d.m))
    .y((d) => Y(d.v!))
    .curve(curveStepAfter)
  const fill = area<Dot>()
    .defined((d) => d.v !== null)
    .x((d) => X(d.m))
    .y0(bottom)
    .y1((d) => Y(d.v!))
    .curve(curveStepAfter)
  const axis = (v: number) =>
    Math.abs(v) > 9999 ? +fmt(v / 1000, 2) + 'k' : String(+fmt(v, step < 1 ? 2 : 1))
  const labels = small ? 4 : zoom ? 6 : 8
  const focus = clamp(point ?? minute, start, Math.min(1439.99999, end - 1 / 60000))
  const cursor = X(focus)
  const get = (clientX: number, svg: SVGSVGElement) => {
    const rect = svg.getBoundingClientRect()
    return clamp(
      Math.round(
        (start + ((((clientX - rect.left) * w) / rect.width - l) / (r - l)) * (end - start)) * 60,
      ) / 60,
      start,
      Math.min(end - 1 / 60, 1439 + 59 / 60),
    )
  }
  const baseId = 'voltage-' + metric + (short ? '-small' : '')
  return (
    <div className="profile" ref={root}>
      <div className="track-list">
        {tracks.map(({ day, color, label }, i) => (
          <span key={i}>
            <i className={'line-key ' + (i === 1 ? 'dash' : '')} style={{ color }} />
            {label}
            <b>
              {fmt(val(at(day, focus), metric, node), 2)} {unit(metric)}
            </b>
          </span>
        ))}
        {point != null && <strong className="hover-time">{time(focus, true)}</strong>}
      </div>
      <svg
        role="img"
        aria-label={tracks
          .map((k) => k.label + ' ' + fmt(val(at(k.day, focus), metric, node)) + ' ' + unit(metric))
          .join(', ')}
        viewBox={'0 0 ' + w + ' ' + h}
        style={{ height: h }}
        onPointerLeave={() => hover(null)}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          const m = get(e.clientX, e.currentTarget)
          hover(m)
          setTime(m)
        }}
        onPointerMove={(e) => {
          const m = get(e.clientX, e.currentTarget)
          hover(m)
          if (e.buttons === 1 && e.currentTarget.hasPointerCapture(e.pointerId)) setTime(m)
        }}
        onPointerUp={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId))
            e.currentTarget.releasePointerCapture(e.pointerId)
          hover(null)
        }}
      >
        <defs>
          <linearGradient id={baseId} x1="0" y1="0" x2="0" y2="1">
            <stop stopColor={tracks[0].color} stopOpacity=".17" />
            <stop offset="1" stopColor={tracks[0].color} stopOpacity=".025" />
          </linearGradient>
        </defs>
        {volts && (
          <rect x={l} y={Y(low)} width={r - l} height={bottom - Y(low)} fill="var(--chart-warn)" />
        )}
        {high !== undefined && (
          <rect
            x={l}
            y={top}
            width={r - l}
            height={Math.max(0, Y(high) - top)}
            fill="var(--chart-warn)"
          />
        )}
        {Array.from({ length: Math.round((z - a) / step) + 1 }, (_, i) => a + i * step).map((v) => (
          <g key={v}>
            <line x1={l} x2={r} y1={Y(v)} y2={Y(v)} className="plot-line" />
            <text x={l - 9} y={Y(v) + 4} textAnchor="end">
              {axis(v)}
            </text>
          </g>
        ))}
        {Array.from({ length: labels + 1 }, (_, i) => start + (i * (end - start)) / labels).map(
          (m) => (
            <text
              key={m}
              x={X(m)}
              y={bottom + 22}
              textAnchor={small && m === end ? 'end' : 'middle'}
            >
              {time(m)}
            </text>
          ),
        )}
        {[...(volts ? [low] : []), ...(high === undefined ? [] : [high])].map((v, i) => (
          <line
            key={i}
            x1={l}
            x2={r}
            y1={Y(v)}
            y2={Y(v)}
            stroke="var(--warn)"
            strokeOpacity=".72"
            strokeDasharray="4 4"
          />
        ))}
        {rows.length === 1 && <path d={fill(rows[0]) ?? ''} fill={'url(#' + baseId + ')'} />}
        {rows.map((path, i) => (
          <path
            key={i}
            d={d3(path) ?? ''}
            fill="none"
            stroke={tracks[i].color}
            strokeWidth={i === 0 ? 2.4 : 2.1}
            strokeLinejoin="round"
            strokeDasharray={i === 1 ? '5 3' : undefined}
          />
        ))}
        {tracks[0].day.rows.map(({ segment: s, flow }, i) => {
          const n = flow?.nodes.find((b) => b.id === node)
          if (s.start >= end || s.end <= start) return
          const value = n
            ? metric === 'voltage'
              ? n.low || n.high
              : metric === 'current' || metric === 'loading'
                ? n.overloaded
                : false
            : false
          const left = X(Math.max(start, s.start)),
            right = X(Math.min(end, s.end))
          if (!flow)
            return (
              <rect
                key={i}
                x={left}
                width={right - left}
                y={top}
                height={bottom - top}
                opacity=".14"
                fill="var(--muted)"
              />
            )
          if (!value) return
          return (
            <line
              key={i}
              stroke="var(--warn)"
              strokeWidth={3}
              x1={left}
              x2={right}
              y1={Y(val({ segment: s, flow }, metric, node)!)}
              y2={Y(val({ segment: s, flow }, metric, node)!)}
            />
          )
        })}
        <line
          x1={cursor}
          x2={cursor}
          y1={top - 3}
          y2={bottom + 2}
          stroke="var(--accent)"
          strokeWidth="1.2"
          strokeDasharray="4 3"
        />
        {tracks.map((k, i) => {
          const v = val(at(k.day, focus), metric, node)
          return v == null ? null : (
            <circle
              key={i}
              cx={cursor}
              cy={Y(v)}
              r="4.8"
              fill={k.color}
              stroke="var(--surface)"
              strokeWidth="2"
            />
          )
        })}
      </svg>
      {values.length === 0 && (
        <p className="warning">
          {t('该视窗没有收敛结果。', 'No converged intervals in this view.')}
        </p>
      )}
    </div>
  )
}
export function Transport({
  t,
  minute,
  setTime,
  day,
  live,
  play,
  speed,
  changeSpeed,
}: {
  t: T
  minute: number
  setTime: SelectPoint
  day: Day
  live: boolean
  play: (run: boolean) => void
  speed: number
  changeSpeed: (s: number) => void
}) {
  const label = live ? t('暂停', 'Pause') : t('播放', 'Play')
  const steps = day.rows.map((row) => row.segment.start)
  const timestamp = live ? time(Math.floor(minute * 60) / 60, true) : clockTime(minute)
  function jump() {
    if (day.firstEvent != null) {
      const row = at(day, day.firstEvent)
      setTime(day.firstEvent, row.flow?.nodes.find(issue)?.id)
    } else setTime(day.lowest?.minute ?? 0, day.lowest?.id)
  }
  const seek = (delta: number) =>
    setTime(
      delta < 0
        ? ([...steps].reverse().find((v) => v < minute - 0.000001) ?? 0)
        : (steps.find((v) => v > minute + 0.000001) ?? 0),
    )
  return (
    <div className="transport">
      <div className="buttons">
        <button
          className="icon"
          aria-label={t('上一时段', 'Previous interval')}
          onClick={() => seek(-1)}
        >
          <SkipBack />
        </button>
        <button className="play" onClick={() => play(!live)} aria-label={label}>
          {live ? <Pause /> : <Play />}
        </button>
        <button
          className="icon"
          aria-label={t('下一时段', 'Next interval')}
          onClick={() => seek(1)}
        >
          <SkipForward />
        </button>
      </div>
      <output className={timestamp.includes('.') ? 'precise' : undefined}>{timestamp}</output>
      <input
        type="range"
        min="0"
        max="86399"
        step="1"
        value={Math.round(minute * 60)}
        aria-valuetext={timestamp}
        aria-label={t('回放时刻', 'Replay time')}
        onChange={(e) => setTime(e.currentTarget.valueAsNumber / 60)}
      />
      <div className="buttons">
        <button
          title={t('切换倍速', 'Cycle speed')}
          className="speed"
          onClick={() => changeSpeed(speed === 4 ? 1 : speed * 2)}
        >
          {speed}×
        </button>
        <button className="small-link" onClick={jump}>
          <LocateFixed />
          {day.firstEvent != null ? t('首个异常', 'First issue') : t('最低电压', 'Lowest V')}
        </button>
      </div>
    </div>
  )
}
export function MetricTabs({
  metric,
  onChange,
  t,
}: {
  metric: Metric
  onChange: (m: Metric) => void
  t: T
}) {
  return (
    <div className="segments mini" role="group" aria-label={t('曲线指标', 'Metric')}>
      {(
        [
          ['voltage', t('电压', 'Voltage')],
          ['current', t('电流', 'Current')],
          ['loss', t('损耗', 'Loss')],
        ] as const
      ).map(([id, s]) => (
        <button key={id} aria-pressed={metric === id} onClick={() => onChange(id)}>
          {s}
        </button>
      ))}
    </div>
  )
}
export function ChartTitle({ t }: { t: T }) {
  return (
    <div className="panel-title">
      <ChartNoAxesCombined size={18} />
      <h2>{t('全天曲线', 'Daily profile')}</h2>
    </div>
  )
}
