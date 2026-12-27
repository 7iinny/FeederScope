import { useState, useEffect, useRef } from 'react'
import { Heatmap } from './Heatmap.tsx'
import { AlertTriangle, ChevronRight, Download, Table2, ListFilter } from 'lucide-react'
import {
  type T,
  type SelectPoint,
  type Work,
  boundary,
  fmt,
  duration,
  download,
  busStatus,
  nodeName,
  issue,
} from './base.ts'
import { type Day, at, flagged, demand } from './core/study.ts'
import { ledgerCSV, branchCSV, rowStatus } from './Reports.ts'

type Props = {
  day: Day
  minute: number
  point: SelectPoint
  t: T
  work: Work
  node: string
  open: SelectPoint
}
export function Ledger({ day, t, minute, work, point, node, open }: Props) {
  const [only, set] = useState(false)
  const active = at(day, minute)
  const issues = day.rows.filter((r) => !r.flow || flagged(r.flow))
  const shown = only ? issues : day.rows
  const g = work.grid
  const windowRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = windowRef.current
    const cursor = el?.querySelector('tr.current')
    if (!el || !cursor) return
    const rect = cursor.getBoundingClientRect(),
      frame = el.getBoundingClientRect()
    if (rect.top < frame.top + 48 || rect.bottom > frame.bottom)
      el.scrollTop += rect.top - frame.top - el.clientHeight / 2
  }, [active, only])
  return (
    <div className="stack">
      <div className="panel metrics">
        <div>
          <span>{t('电源净供电', 'Net energy supplied')}</span>
          <strong>
            {fmt(day.sourceKWh)} <small>kWh</small>
          </strong>
        </div>
        <div>
          <span>{t('全天线损', 'Line losses')}</span>
          <strong>
            {fmt(day.lossKWh)} <small>kWh</small>
          </strong>
        </div>
        <div>
          <span>{t('电压偏低', 'Undervoltage')}</span>
          <strong>{duration(day.lowMinutes, t)}</strong>
        </div>
        <div>
          <span>{t('电压偏高', 'Overvoltage')}</span>
          <strong>{duration(day.highMinutes, t)}</strong>
        </div>
        <div>
          <span>{t('线路过载', 'Overcurrent')}</span>
          <strong>{duration(day.ampMinutes, t)}</strong>
        </div>
      </div>
      {!!day.failedMinutes && (
        <p className="warning">
          <AlertTriangle />
          {t('越限时长仅统计收敛时段。未收敛', 'Converged intervals only. Unresolved')} ·{' '}
          {duration(day.failedMinutes, t)}
        </p>
      )}
      <Heatmap t={t} node={node} minute={minute} day={day} grid={g} point={point} open={open} />
      <section className="panel">
        <div className="panel-top ledger-head">
          <div className="panel-title">
            <Table2 size={18} />
            <h2>{t('时段明细', 'Interval detail')}</h2>
          </div>
          <div className="actions wrap">
            <button
              className={'btn compact ' + (only ? 'quiet-blue' : '')}
              onClick={() => set(!only)}
              aria-pressed={only}
            >
              <ListFilter />
              {t('仅看异常', 'Issues only')} · {issues.length}
            </button>
            <button
              className="btn compact"
              onClick={() => download('FeederScope-ledger.csv', ledgerCSV(day), 'text/csv')}
            >
              <Download /> CSV
            </button>
          </div>
        </div>
        <p className="ledger-hint">
          {t(
            '选择时段查看支路。截断发生时分段计量，所有功率按该段恒定值显示。',
            'Select an interval for branch details. Each constant-power interval ends at an hour boundary or an interruption.',
          )}
        </p>
        <div
          ref={windowRef}
          className="scroll table-scroll"
          tabIndex={0}
          role="region"
          aria-label={t('逐段潮流结果', 'Interval flow results')}
        >
          <table data-testid="ledger">
            <thead>
              <tr>
                {[
                  t('起点', 'Start'),
                  t('终点', 'End'),
                  t('净需求', 'Net'),
                  t('电源', 'Source'),
                  t('线损', 'Loss'),
                  t('最低', 'Min'),
                  t('最高', 'Max'),
                  t('负载率', 'Loading'),
                  t('迭代', 'Steps'),
                  t('状态', 'Status'),
                ].map((h, i) => (
                  <th key={i}>
                    {h}
                    <small>{['', '', 'kW', 'kW', 'kW', 'V', 'V', '%', '', ''][i]}</small>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((row) => {
                const { segment: s, flow: f } = row
                const isActive = active === row
                return (
                  <tr
                    key={s.start}
                    className={isActive ? 'current' : !f || flagged(f) ? 'marked' : ''}
                  >
                    <td>
                      <button
                        className="small-link"
                        aria-pressed={isActive}
                        onClick={() => point(s.start)}
                      >
                        {boundary(s.start)}
                      </button>
                    </td>
                    <td>{boundary(s.end)}</td>
                    <td>{fmt(demand(s))}</td>
                    <td>{fmt(f?.sourceKW)}</td>
                    <td>{fmt(f?.lossKW, 3)}</td>
                    <td>{fmt(f?.minV)}</td>
                    <td>{fmt(f?.maxV)}</td>
                    <td>{fmt(f?.maxLoadingPct, 1)}</td>
                    <td>{f?.iterations ?? '—'}</td>
                    <td className="wrap-status">
                      <button
                        className={'small-link ' + (!f || flagged(f) ? 'orange' : '')}
                        onClick={() => open(s.start, f?.nodes.find(issue)?.id)}
                      >
                        {s.clipped ? t('电池截断 · ', 'Cut · ') : ''}
                        {rowStatus(row, t)} <ChevronRight />
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {shown.length === 0 && (
          <p className="empty">
            {t('当前曲线没有越限或未收敛的时段。', 'No violated or unresolved intervals.')}
          </p>
        )}
      </section>
      <section className="panel">
        <div className="panel-top ledger-head">
          <div className="panel-title">
            <h2>{t('支路潮流', 'Branch flows')}</h2>
            <span className="note">
              {boundary(active.segment.start)} – {boundary(active.segment.end)}
            </span>
          </div>
          <button
            className="btn compact"
            onClick={() => download('FeederScope-lines.csv', branchCSV(day, g), 'text/csv')}
          >
            <Download />
            CSV
          </button>
        </div>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {[
                  t('支路', 'Line'),
                  t('节点', 'Bus'),
                  t('电压 V', 'Voltage V'),
                  t('相角 °', 'Angle °'),
                  t('电流 A', 'Current A'),
                  t('送端 kW', 'Send kW'),
                  t('受端 kW', 'Receive kW'),
                  t('损耗 kW', 'Loss kW'),
                  t('状态', 'Status'),
                ].map((s) => (
                  <th key={s}>{s}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {g.nodes.map((b) => {
                const n = active.flow?.nodes.find((v) => v.id === b.id)
                return (
                  <tr key={b.id}>
                    <td>
                      <button
                        className="small-link"
                        onClick={() => open(active.segment.start, b.id)}
                      >
                        {b.parent} → {b.id}
                      </button>
                    </td>
                    <td>{nodeName(b.id, g, t)}</td>
                    <td>{fmt(n?.voltageV)}</td>
                    <td>{fmt(n?.angleDeg, 3)}</td>
                    <td>{fmt(n?.currentA, 3)}</td>
                    <td>{fmt(n?.sendKW, 3)}</td>
                    <td>{fmt(n?.receiveKW, 3)}</td>
                    <td>{fmt(n?.lossKW, 4)}</td>
                    <td className={issue(n) ? 'orange' : ''}>{busStatus(n, t)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <p className="ledger-hint bottom">
          {t(
            '负号表示反送。送端和受端均取上游到下游为正，二者之差为三相有功损耗。',
            'Both ends use parent-to-child flow as positive. Negative means reverse. The difference is three-phase real loss.',
          )}
        </p>
      </section>
    </div>
  )
}
