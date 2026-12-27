import { useMemo, useState, useRef, useEffect, type KeyboardEvent } from 'react'
import { Grid3X3, ArrowUpRight } from 'lucide-react'
import { gridHours, type Measure, type Cell } from './core/compare.ts'
import { type Day } from './core/study.ts'
import { type T, type SelectPoint, boundary, duration, fmt, pad, clamp } from './base.ts'
import type { Grid } from './types.ts'

type Props = {
  t: T
  day: Day
  grid: Grid
  node: string
  minute: number
  point: SelectPoint
  open: SelectPoint
}
const hours = Array.from({ length: 24 }, (_, i) => i)
const metrics = ['peak', 'minV', 'maxV'] as const

function level(cell: Cell, metric: Measure, grid: Grid) {
  if (cell.value == null) return 'unknown'
  if (cell.flag) return metric === 'minV' ? 'low' : metric === 'maxV' ? 'high' : 'over'
  const ratio =
    metric === 'peak'
      ? cell.value / 100
      : metric === 'minV'
        ? (100 - (cell.value / grid.voltageV) * 100) / Math.max(1e-9, 100 - grid.floorPct)
        : ((cell.value / grid.voltageV) * 100 - 100) / Math.max(1e-9, grid.ceilPct - 100)
  return 'grade-' + clamp(Math.floor(ratio * 5), 0, 4)
}
export function Heatmap({ grid, t, day, node, minute, point, open }: Props) {
  const [metric, choose] = useState<Measure>('peak')
  const cells = useMemo(() => gridHours(day, grid, metric), [day, grid, metric])
  const unit = metric === 'peak' ? '%' : ' V'
  const names = {
    peak: t('峰值负载率', 'Peak loading'),
    minV: t('最低电压', 'Minimum V'),
    maxV: t('最高电压', 'Maximum V'),
  }
  const root = useRef<HTMLDivElement>(null)
  const col = Math.floor(minute / 60)
  const row = Math.max(
    0,
    grid.nodes.findIndex((b) => b.id === node),
  )
  const selected = cells[row][col]
  const bus = grid.nodes[row]
  function describe(c: Cell) {
    return c.flow
      ? fmt(c.value, metric === 'peak' ? 1 : 2) +
          unit +
          ' · ' +
          (c.flag ? t('越限 ', 'Flagged ') + duration(c.duration, t) : t('范围内', 'In range'))
      : t('时段未收敛', 'Unresolved interval')
  }
  function select(i: number, h: number) {
    point(cells[i][h].row.segment.start, grid.nodes[i].id)
  }
  function move(e: KeyboardEvent<HTMLButtonElement>, i: number, h: number) {
    switch (e.key) {
      case 'ArrowUp':
        i--
        break
      case 'ArrowDown':
        i++
        break
      case 'ArrowLeft':
        h--
        break
      case 'ArrowRight':
        h++
        break
      case 'Home':
        h = 0
        if (e.ctrlKey) i = 0
        break
      case 'End':
        h = 23
        if (e.ctrlKey) i = cells.length - 1
        break
      default:
        return
    }
    e.preventDefault()
    i = clamp(i, 0, cells.length - 1)
    h = clamp(h, 0, 23)
    select(i, h)
    root.current
      ?.querySelector<HTMLButtonElement>('[data-slot="' + (i * 24 + h) + '"]')
      ?.focus({ preventScroll: true })
  }
  useEffect(() => {
    const scroll = root.current
    const button = scroll?.querySelector<HTMLButtonElement>(
      '[data-slot="' + (row * 24 + col) + '"]',
    )
    if (!scroll || !button) return
    const reveal = () => {
      const el = button.getBoundingClientRect(),
        frame = scroll.getBoundingClientRect()
      if (el.left < frame.left + 78 || el.right > frame.right - 6)
        scroll.scrollLeft += el.left - frame.left - scroll.clientWidth / 2
      if (el.top < frame.top + 34 || el.bottom > frame.bottom - 5)
        scroll.scrollTop += el.top - frame.top - scroll.clientHeight / 2
    }
    reveal()
    const observer = new ResizeObserver(reveal)
    observer.observe(scroll)
    return () => observer.disconnect()
  }, [row, col])
  return (
    <section className="panel heat">
      <div className="panel-top heat-heading">
        <div className="panel-title">
          <Grid3X3 size={18} />
          <h2>{t('支路与时段', 'Branch by hour')}</h2>
        </div>
        <div className="segments mini" role="group" aria-label={t('热力图指标', 'Heatmap measure')}>
          {metrics.map((key) => (
            <button key={key} aria-pressed={metric === key} onClick={() => choose(key)}>
              {names[key]}
            </button>
          ))}
        </div>
      </div>
      <p id="heat-help" className="ledger-hint">
        {t(
          '每格取这一小时的极值。选格或用方向键定位原始时段，未收敛的小时优先标为未知。',
          'Hourly extremes. Select a cell or use arrow keys to inspect its exact interval. Any unresolved segment marks the hour as unknown.',
        )}
      </p>
      <div className="scroll heat-scroll" ref={root}>
        <table className="heat-table" aria-label={names[metric]} aria-describedby="heat-help">
          <thead>
            <tr>
              <th scope="col">{t('节点', 'Bus')}</th>
              {hours.map((h) => (
                <th scope="col" key={h} className={col === h ? 'heat-time' : ''}>
                  {pad(h)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {cells.map((line, i) => {
              const id = grid.nodes[i].id
              return (
                <tr key={id}>
                  <th scope="row" title={id} className={row === i ? 'heat-time' : ''}>
                    {id}
                  </th>
                  {line.map((c, h) => {
                    const label =
                      id + ' · ' + pad(h) + ':00 · ' + names[metric] + ' · ' + describe(c)
                    const active = i === row && h === col
                    return (
                      <td key={h}>
                        <button
                          className={'tile ' + level(c, metric, grid)}
                          data-slot={i * 24 + h}
                          title={label}
                          aria-label={label}
                          tabIndex={active ? 0 : -1}
                          aria-pressed={active}
                          onClick={() => select(i, h)}
                          onKeyDown={(e) => move(e, i, h)}
                        >
                          {!c.flow
                            ? '?'
                            : c.flag
                              ? metric === 'minV'
                                ? '↓'
                                : metric === 'maxV'
                                  ? '↑'
                                  : '!'
                              : ''}
                        </button>
                      </td>
                    )
                  })}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <div className="heat-caption">
        <div className="heat-key">
          <span>{t('裕量大', 'More margin')}</span>
          <span className="heat-ramp">
            {[0, 1, 2, 3, 4].map((i) => (
              <i key={i} className={'grade-' + i} />
            ))}
          </span>
          <span>{t('接近限值', 'Near limit')}</span>
          <b>
            {metric === 'minV' ? '↓' : metric === 'maxV' ? '↑' : '!'} {t('越限', 'Flagged')}
          </b>
        </div>
        <span className="note">{t('时刻为各小时的起点', 'Columns show the starting hour')}</span>
      </div>
      <div className="heat-detail">
        <div role="status">
          <b>{bus.id}</b>
          <span>
            {boundary(selected.row.segment.start)} – {boundary(selected.row.segment.end)}
          </span>
          <strong className={selected.flag ? 'orange' : ''}>{describe(selected)}</strong>
        </div>
        <button className="small-link" onClick={() => open(selected.row.segment.start, bus.id)}>
          {t('回放这段', 'Inspect interval')}
          <ArrowUpRight />
        </button>
      </div>
    </section>
  )
}
