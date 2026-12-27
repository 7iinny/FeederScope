import { useState } from 'react'
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Check,
  ChevronRight,
  Clock3,
  Expand,
  Info,
  Boxes,
  Route,
  SlidersHorizontal,
  TriangleAlert,
  ChartColumnIncreasing,
} from 'lucide-react'
import { Feeder } from './Feeder.tsx'
import { at, importLimit, type Day, type Observation } from './core/study.ts'
import type { Grid, NodeFlow } from './types.ts'
import { Profile, MetricTabs, Transport, ChartTitle, type Metric } from './Profile.tsx'
import {
  type Work,
  type T,
  type SelectPoint,
  fmt,
  nodeName,
  boundary,
  issue,
  busStatus,
  duration,
  clamp,
  lastMinute,
} from './base.ts'
function Status({ flow, t }: { flow?: NodeFlow; t: T }) {
  const ok = !issue(flow)
  return (
    <span className={'badge ' + (ok ? 'fine' : flow ? 'bad' : 'unknown')}>
      {ok ? <Check /> : <AlertTriangle />}
      {busStatus(flow, t)}
    </span>
  )
}
function Meter({ node, t }: { node: NodeFlow; t: T }) {
  const max = Math.max(125, Math.ceil(node.loadingPct / 25) * 25)
  return (
    <div className="meter">
      <div className="between">
        <span>{t('支路负载率', 'Current loading')}</span>
        <b className={node.overloaded ? 'orange' : ''}>{fmt(node.loadingPct, 1)}%</b>
      </div>
      <div
        className="meter-bed"
        role="img"
        aria-label={t('支路负载率', 'Loading') + fmt(node.loadingPct, 1) + '%'}
      >
        <i style={{ width: (Math.min(node.loadingPct, 100) / max) * 100 + '%' }} />
        {node.overloaded && (
          <i className="over" style={{ width: ((node.loadingPct - 100) / max) * 100 + '%' }} />
        )}
        <em style={{ left: 10000 / max + '%' }} />
      </div>
      <div className="ends">
        <span>0</span>
        <span style={{ left: Math.max(13, 10000 / max) + '%' }}>100%</span>
        <span>{fmt(max, 0)}%</span>
      </div>
    </div>
  )
}
export function NodeCard({
  grid: g,
  id,
  t,
  onSelect,
  row,
  edit,
  detail,
}: {
  grid: Grid
  id: string
  t: T
  onSelect: (id: string) => void
  row: Observation
  edit: () => void
  detail: () => void
}) {
  const n = g.nodes.find((b) => b.id === id)!,
    b = row.flow?.nodes.find((v) => v.id === id)
  const ref = g.voltageV
  const delta = b ? (b.voltageV / ref - 1) * 100 : 0
  return (
    <section className="panel node-card">
      <div className="panel-top">
        <div className="panel-title">
          <Activity size={19} />
          <h2>{t('节点监测', 'Bus monitor')}</h2>
        </div>
        <select
          className="bus-choose select"
          aria-label={t('监测节点', 'Monitored bus')}
          value={id}
          onChange={(e) => onSelect(e.target.value)}
        >
          {g.nodes.map((b) => (
            <option key={b.id} value={b.id}>
              {b.id}
              {b.id !== nodeName(b.id, g, t) ? ' · ' + nodeName(b.id, g, t) : ''}
            </option>
          ))}
        </select>
      </div>
      <div className="node-body">
        <div className="between">
          <div className="muted">{t('节点线电压', 'Line voltage')}</div>
          <Status flow={b} t={t} />
        </div>
        <div className="voltage-line">
          <strong data-testid="voltage">{fmt(b?.voltageV)}</strong> <span>V</span>
          {b && (
            <small className={b.low || b.high ? 'orange' : ''}>
              {delta >= 0 ? '+' : ''}
              {fmt(delta, 2)}%
            </small>
          )}
        </div>
        <div className="node-values">
          <div>
            <span>{t('线路电流', 'Current')}</span>
            <b>
              {fmt(b?.currentA, 1)} <small>A</small>
            </b>
          </div>
          <div>
            <span>{t('有功损耗', 'Active loss')}</span>
            <b>
              {fmt(b?.lossKW)} <small>kW</small>
            </b>
          </div>
          <div>
            <span>{t('电压相角', 'Angle')}</span>
            <b>
              {fmt(b?.angleDeg)} <small>°</small>
            </b>
          </div>
        </div>
        {b ? (
          <Meter node={b} t={t} />
        ) : (
          <div className="warning">
            <TriangleAlert />
            {t('计算未收敛，无法判断越限。', 'No converged solution. Check limits and inputs.')}
          </div>
        )}
        <div className="pair-row">
          <span>{t('上游支路', 'Feeding line')}</span>
          <strong>
            {n.parent === 'grid' ? t('电网', 'Grid') : n.parent} → {n.id}
          </strong>
          <b>{fmt(n.limitA, 1).replace(/\.0$/, '')} A</b>
        </div>
        <div className="twin-buttons">
          <button className="btn" onClick={edit}>
            <SlidersHorizontal />
            {t('编辑线路', 'Edit line')}
          </button>
          <button className="btn quiet-blue" onClick={detail}>
            <ChartColumnIncreasing />
            {t('计算详情', 'Details')}
          </button>
        </div>
      </div>
    </section>
  )
}
export function FlowDetails({
  id,
  t,
  row,
  grid: g,
}: {
  id: string
  t: T
  row: Observation
  grid: Grid
}) {
  const b = row.flow?.nodes.find((v) => v.id === id)
  const hist = row.flow?.residuals ?? row.failure ?? []
  const n = g.nodes.find((v) => v.id === id)!
  return (
    <>
      <div className="between">
        <b>
          {n.parent} → {id}
        </b>
        <Status flow={b} t={t} />
      </div>
      <dl className="facts">
        <div>
          <dt>{t('线路每相阻抗', 'Series impedance per phase')}</dt>
          <dd>
            {n.rOhm} + j{n.xOhm} Ω
          </dd>
        </div>
        <div>
          <dt>{t('电压参考范围', 'Voltage band')}</dt>
          <dd>
            {fmt((g.voltageV * g.floorPct) / 100)} – {fmt((g.voltageV * g.ceilPct) / 100)} V
          </dd>
        </div>
        <div>
          <dt>{t('送端功率', 'Sending end')}</dt>
          <dd>
            {fmt(b?.sendKW, 3)} kW · {fmt(b?.sendKvar, 3)} kvar
          </dd>
        </div>
        <div>
          <dt>{t('受端功率', 'Receiving end')}</dt>
          <dd>
            {fmt(b?.receiveKW, 3)} kW · {fmt(b?.receiveKvar, 3)} kvar
          </dd>
        </div>
        <div>
          <dt>{t('实际电流 / 限值', 'Current / limit')}</dt>
          <dd>
            {fmt(b?.currentA, 6)} / {n.limitA} A
          </dd>
        </div>
        <div>
          <dt>{t('支路负载率', 'Current loading')}</dt>
          <dd>{fmt(b?.loadingPct, 6)}%</dd>
        </div>
        <div>
          <dt>{t('三相电阻损耗', 'Three-phase loss')}</dt>
          <dd>{fmt(b?.lossKW, 5)} kW</dd>
        </div>
        <div>
          <dt>{t('全网有功平衡残差', 'Active power mismatch')}</dt>
          <dd>{row.flow?.balanceKW.toExponential(3) ?? '—'} kW</dd>
        </div>
      </dl>
      <div className="note">
        {t('越限按未舍入数值判定，线电压', 'Flags use unrounded values. Line voltage')} ·{' '}
        {fmt(b?.voltageV, 7)} V
      </div>
      <p className="explain">
        {t(
          '送端有功减去受端有功等于该段线路损耗。负值表示有功向上游流动。',
          'The difference between sending and receiving power is the branch loss. A negative sign indicates reverse flow.',
        )}
      </p>
      <h3>
        {t('前推回代记录', 'Sweep history')} · {hist.length}
      </h3>
      <div
        className="scroll dialog-scroll"
        tabIndex={0}
        role="region"
        aria-label={t('迭代记录', 'Iteration history')}
      >
        <table>
          <thead>
            <tr>
              <th>{t('轮次', 'Iteration')}</th>
              <th>{t('最大线电压相量变化', 'Peak line voltage change')} (V)</th>
            </tr>
          </thead>
          <tbody>
            {hist.map((v, i) => (
              <tr key={i}>
                <td>{i + 1}</td>
                <td>{v.toExponential(4)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}
export function TotalCard({
  day,
  t,
  point,
  review,
  toLedger,
}: {
  day: Day
  t: T
  point: SelectPoint
  review: () => void
  toLedger: () => void
}) {
  const fail = !!day.failedMinutes
  const values = [
    { label: t('最低节点电压', 'Lowest voltage'), v: day.lowest, unit: 'V', d: 2 },
    { label: t('最高支路负载率', 'Peak loading'), v: day.busiest, unit: '%', d: 1 },
  ]
  return (
    <section className="panel totals">
      <div className="panel-top">
        <div className="panel-title">
          <Clock3 size={18} />
          <h2>{t('全天诊断', 'Daily checks')}</h2>
        </div>
        <button className="small-link" onClick={toLedger}>
          {t('查看账本', 'Ledger')}
          <ChevronRight />
        </button>
      </div>
      <div className="summary-items">
        {values.map(({ label, v, unit, d }) => (
          <button
            key={label}
            className="sum-row"
            disabled={!v}
            onClick={() => v && point(v.minute, v.id)}
          >
            <span>
              {label}
              {fail ? ' *' : ''}
            </span>
            <b>
              {fmt(v?.value, d)} {unit}
            </b>
            <em>{v ? v.id + ' · ' + boundary(v.minute) : '—'}</em>
          </button>
        ))}
        <div className="sum-row">
          <span>{t('全天线损', 'Daily line loss')}</span>
          <b>{fmt(day.lossKWh)} kWh</b>
        </div>
        <button className="sum-row" onClick={toLedger}>
          <span>{fail ? t('未收敛时长', 'Unresolved') : t('越限时长', 'Any violation')}</span>
          <b className={day.flaggedMinutes || fail ? 'orange' : 'green'}>
            {duration(fail ? day.failedMinutes : day.flaggedMinutes, t)}
          </b>
        </button>
        {fail && <p className="note">* {t('只计收敛时段。', 'Converged intervals only.')}</p>}
      </div>
      <div className="totals-action">
        <button className="btn primary full" onClick={review}>
          <Route />
          {t('交回 WattShift', 'Return to WattShift')}
          <ArrowUpRight />
        </button>
      </div>
    </section>
  )
}
export function LiveBalance({ row, t }: { row: Observation; t: T }) {
  const s = row.segment
  const net = s.charge - s.discharge
  const n = s.load - s.pv + net
  return (
    <section className="panel balance-panel">
      <div className="panel-top">
        <div className="panel-title">
          <Boxes size={18} />
          <h2>{t('此刻的功率平衡', 'Power balance')}</h2>
        </div>
        <span className="note">
          {boundary(s.start)} – {boundary(s.end)}
        </span>
      </div>
      <div className="calc-block">
        {[
          [t('园区负荷', 'Demand'), fmt(s.load), ''],
          [t('光伏消纳', 'Solar used'), fmt(s.pv), '−'],
          [
            net > 0
              ? t('储能充电', 'Charging')
              : net < 0
                ? t('储能放电', 'Discharging')
                : t('储能待机', 'Storage idle'),
            fmt(Math.abs(net)),
            net > 0 ? '+' : '−',
          ],
          [t('净需求', 'Net demand'), fmt(n), '='],
          [t('线路损耗', 'Line loss'), fmt(row.flow?.lossKW), '+'],
          [t('电源有功', 'Source power'), fmt(row.flow?.sourceKW), '='],
        ].map(([name, v, sign]) => (
          <div key={name}>
            <span className="symbol">{sign}</span>
            <div>
              <span>{name}</span>
              <strong>
                {v} <small>kW</small>
              </strong>
            </div>
          </div>
        ))}
      </div>
      {row.flow && Math.abs(n) < 1e-6 && row.flow.lossKW > 0.001 && (
        <p className="note logic">
          <Info size={16} />
          {t(
            '总净需求为零。电能仍在线路上流动，电源补足沿途损耗。',
            'Net demand is zero. Power still moves between buses, and the source supplies the losses.',
          )}
        </p>
      )}
    </section>
  )
}
type Props = {
  work: Work
  t: T
  day: Day
  node: string
  point: SelectPoint
  minute: number
  live: boolean
  play: (live: boolean) => void
  edit: () => void
  detail: () => void
  zoomMap: () => void
  review: () => void
  ledger: () => void
  pick: (id: string) => void
  speed: number
  changeSpeed: (v: number) => void
}
export function Dashboard({
  work,
  t,
  day,
  node,
  minute,
  point,
  live,
  play,
  edit,
  detail,
  zoomMap,
  review,
  ledger,
  pick,
  speed,
  changeSpeed,
}: Props) {
  const [metric, metricTo] = useState<Metric>('voltage')
  const [zoom, toggle] = useState(false)
  const row = at(day, minute)
  const { grid } = work
  const rewind = (m: number, id?: string) => point(clamp(m, 0, lastMinute), id)
  const ceiling = importLimit(grid)
  return (
    <>
      <div className="dashboard">
        <Feeder
          t={t}
          grid={grid}
          minute={minute}
          onSelect={pick}
          flow={row.flow}
          selected={node}
          onExpand={zoomMap}
        />
        <NodeCard
          t={t}
          row={row}
          grid={grid}
          id={node}
          onSelect={pick}
          edit={edit}
          detail={detail}
        />
        <section className="panel graph-card">
          <div className="panel-top">
            <ChartTitle t={t} />
            <MetricTabs metric={metric} onChange={metricTo} t={t} />
          </div>
          <div className="graph-body">
            <div className="graph-note">
              <button className="small-link" onClick={() => toggle(!zoom)}>
                <Expand />
                {zoom ? t('返回全天', 'Full day') : t('放大 2 小时', 'Zoom 2 h')}
              </button>
            </div>
            <Profile
              t={t}
              grid={grid}
              metric={metric}
              minute={minute}
              setTime={rewind}
              zoom={zoom}
              tracks={[{ day, label: node, color: 'var(--accent)' }]}
              node={node}
            />
            <Transport
              day={day}
              t={t}
              live={live}
              play={play}
              minute={minute}
              setTime={rewind}
              speed={speed}
              changeSpeed={changeSpeed}
            />
          </div>
        </section>
        <TotalCard t={t} day={day} point={point} review={review} toLedger={ledger} />
      </div>
      <LiveBalance t={t} row={row} />
      {ceiling && (
        <p className="note limit-note">
          {t('该配置可推算单支路受端净购电上限', 'Receiving-end import cap available')} ·{' '}
          {fmt(ceiling.kw, 3)} kW ·{' '}
          {ceiling.binding === 'current'
            ? t('载流量约束', 'Current bound')
            : t('电压约束', 'Voltage bound')}
        </p>
      )}
    </>
  )
}
