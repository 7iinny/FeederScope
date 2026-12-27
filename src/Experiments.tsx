import { useState, useMemo } from 'react'
import {
  ArrowRight,
  Check,
  FlaskConical,
  MapPin,
  Layers3,
  Activity,
  Download,
  Calculator,
  TriangleAlert,
} from 'lucide-react'
import {
  at,
  observe,
  runDay,
  placements,
  stress,
  demand,
  experiment,
  type Shock,
  type Day,
} from './core/study.ts'
import {
  type T,
  type Lab,
  type Work,
  type Apply,
  type Preset,
  seed,
  initial,
  planName,
  fmt,
  time,
  boundary,
  nodeName,
  duration,
  dayStatus,
  download,
  json,
  clamp,
  clockTime,
} from './base.ts'
import { Profile } from './Profile.tsx'
import { Feeder } from './Feeder.tsx'
import { NumberField } from './Editor.tsx'
import { Impact } from './Impact.tsx'
import { additionalIssues } from './core/compare.ts'
import { compareCSV, iterationCSV, type Trial } from './core/csv.ts'

function ComparisonFile({ t, lab, trials }: { t: T; lab: Lab; trials: Trial[] }) {
  return (
    <button
      className="small-link"
      onClick={() => download('FeederScope-' + lab + '.csv', compareCSV(trials), 'text/csv')}
    >
      <Download />
      {t('对照数据 CSV', 'Comparison CSV')}
    </button>
  )
}
type Inputs = {
  t: T
  work: Work
  minute: number
  setTime: (m: number) => void
  apply: Apply
  node: string
}
export function labLabels(t: T) {
  return {
    split: [t('同价调度', 'Equal cost'), t('电力储能技术', 'Power storage')],
    site: [t('储能选址', 'Siting'), t('电网络分析', 'Circuit analysis')],
    shock: [t('工况扰动', 'Stress tests'), t('智能电网系统基础', 'Smart grids')],
    solver: [t('潮流收敛', 'Convergence'), t('计算方法', 'Numerical methods')],
  }
}
export function Experiments(props: Inputs & { lab: Lab; change: (k: Lab) => void }) {
  const { t, lab, change } = props
  const names = labLabels(t)
  return (
    <div className="stack">
      <div className="lab-tabs" role="group" aria-label={t('选择实验', 'Choose an experiment')}>
        {(['split', 'site', 'shock', 'solver'] as const).map((k, i) => {
          const Icon = [Layers3, MapPin, Activity, Calculator][i]
          return (
            <button key={k} aria-pressed={lab === k} onClick={() => change(k)}>
              <Icon />
              <span>
                <b>{names[k][0]}</b>
                <small>{names[k][1]}</small>
              </span>
            </button>
          )
        })}
      </div>
      {lab === 'split' ? (
        <Split {...props} />
      ) : lab === 'site' ? (
        <Site {...props} />
      ) : lab === 'shock' ? (
        <ShockLab {...props} />
      ) : (
        <Iterations {...props} />
      )}
    </div>
  )
}
function TimeSelector({ minute, setTime, t }: Pick<Inputs, 'minute' | 'setTime' | 't'>) {
  return (
    <div className="lab-time">
      <label htmlFor="lab-time">
        {t('观察时刻', 'Time')} <b>{clockTime(minute)}</b>
      </label>
      <input
        id="lab-time"
        aria-label={t('观察时刻', 'Time')}
        aria-valuetext={clockTime(minute)}
        type="range"
        min="0"
        max="86399"
        step="1"
        value={Math.round(minute * 60)}
        onChange={(e) => setTime(e.target.valueAsNumber / 60)}
      />
    </div>
  )
}
const palette = ['var(--copper)', 'var(--accent)', 'var(--good)']
function Split({ t, minute, setTime, apply }: Inputs) {
  const [loc, move] = useState('B1')
  const [r, changeR] = useState(0.06)
  const [focus, choose] = useState<Preset>('shared')
  const g = {
    ...seed.studio.grid,
    batteryNode: loc,
    nodes: [{ ...seed.studio.grid.nodes[0], rOhm: r }],
  }
  const ids: Preset[] = ['original', 'studio', 'shared']
  const list = ids.map((p, i) => ({
    key: p,
    day: runDay(g, seed[p].timeline),
    label: planName(p, t),
    color: palette[i],
  }))
  const item = list.find((k) => k.key === focus)!
  const day = item.day
  const row = at(day, minute)
  const activeWork: Work = { ...initial(focus), grid: g }
  return (
    <>
      <section className="panel pad lab-lead">
        <div className="question">
          <span>{t('固定 108 kWh 算例 · 17–20 时', 'Fixed 108 kWh case · 17:00–20:00')}</span>
          <h2>
            {t('费用和放电量相同，线路表现也一样吗？', 'Same cost and energy. Same voltage?')}
          </h2>
          <p>
            {t(
              '比较重排后的计划与手动分配到三小时的对照组。两组同价时段都放出 73.77 kWh，按 WattShift 的原口径，全天成本均为 1,177.95 元，未计新增线路损耗。原计划回放另作截断对照。',
              'Replanning and a manual three-hour split each deliver 73.77 kWh over the same tariff block. Both cost 1,177.95 CNY for the day before feeder losses. The original clipped schedule adds a third reference.',
            )}
          </p>
        </div>
        <div className="lab-controls">
          <label className="field">
            {t('储能接入点', 'Battery location')}
            <select className="select" value={loc} onChange={(e) => move(e.target.value)}>
              <option value="B1">{t('园区末端', 'Receiving end')}</option>
              <option value="grid">{t('电源首端', 'Source end')}</option>
            </select>
          </label>
          <label className="field">
            <span className="between">
              {t('每相电阻', 'Resistance')}
              <b>{fmt(r * 1000, 0)} mΩ</b>
            </span>
            <input
              aria-label={t('每相电阻', 'Resistance')}
              type="range"
              min="10"
              max="100"
              value={Math.round(r * 1000)}
              onChange={(e) => changeR(e.target.valueAsNumber / 1000)}
            />
          </label>
        </div>
      </section>
      <div className="lab-layout">
        <section className="panel pad">
          <div className="panel-title">
            <Activity size={18} />
            <h2>{t('末端电压', 'Receiving voltage')}</h2>
          </div>
          <Profile
            t={t}
            tracks={list}
            metric="voltage"
            grid={g}
            minute={minute}
            setTime={setTime}
          />
          <TimeSelector minute={minute} setTime={setTime} t={t} />
          <div className="actions wrap jump">
            {[
              seed.original.timeline.segments.find((s) => s.clipped && s.start > 1020)!.start,
              1080,
              1140,
              1260,
            ].map((m) => (
              <button key={m} onClick={() => setTime(m)} className="btn compact">
                {boundary(m)}
              </button>
            ))}
          </div>
        </section>
        <section className="panel pad stack compact-stack">
          <h2>{t('此刻的三组读数', 'Three readings now')}</h2>
          {list.map(({ label, key, day: d, color }) => {
            const s = at(d, minute)
            return (
              <button
                key={key}
                className="sample-read"
                aria-pressed={focus === key}
                onClick={() => choose(key)}
              >
                <b>
                  <i style={{ background: color }} />
                  {label}
                </b>
                <strong>{fmt(s.flow?.minV)} V</strong>
                <small>
                  {t('放电', 'Output')} {fmt(s.segment.discharge)} kW
                </small>
                <small>{fmt(s.flow?.nodes[0].currentA, 1)} A</small>
              </button>
            )
          })}
          <button className="btn primary full" onClick={() => apply(activeWork, minute, 'B1')}>
            {t('在工作台打开此组', 'Open selected case')}
            <ArrowRight />
          </button>
        </section>
      </div>
      <section className="panel">
        <div className="panel-top ledger-head">
          <h2>{t('全天结果', 'Daily comparison')}</h2>
          <div className="actions wrap">
            <ComparisonFile
              t={t}
              lab="split"
              trials={list.map((v) => ({ name: v.key, day: v.day, grid: g }))}
            />
            <button
              className="small-link"
              onClick={() =>
                download('FeederScope-' + focus + '.json', json(experiment(g, activeWork.timeline)))
              }
            >
              <Download />
              {t('保存此组', 'Save case')}
            </button>
          </div>
        </div>
        <div
          className="scroll"
          tabIndex={0}
          role="region"
          aria-label={t('实验对照表', 'Experiment comparison')}
        >
          <table>
            <thead>
              <tr>
                {[
                  t('方案', 'Plan'),
                  t('最低电压', 'Minimum V'),
                  t('出现时刻', 'Time'),
                  t('低于下限', 'Below floor'),
                  t('全天线损', 'Line losses'),
                  t('支路受端峰值', 'Peak at receiving end'),
                ].map((s) => (
                  <th key={s}>{s}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {list.map(({ label, key, day: d }) => (
                <tr key={key} className={key === focus ? 'current' : ''}>
                  <td>
                    <button className="small-link" onClick={() => choose(key)}>
                      {label}
                    </button>
                  </td>
                  <td>{d.failedMinutes ? '—' : fmt(d.lowest?.value) + ' V'}</td>
                  <td>
                    <button
                      disabled={!d.lowest || !!d.failedMinutes}
                      className="small-link"
                      onClick={() => {
                        choose(key)
                        setTime(d.lowest!.minute)
                      }}
                    >
                      {d.lowest && !d.failedMinutes ? time(d.lowest.minute) : '—'}
                    </button>
                  </td>
                  <td>{d.failedMinutes ? '—' : duration(d.lowMinutes, t)}</td>
                  <td>{fmt(d.lossKWh)} kWh</td>
                  <td>
                    {fmt(
                      Math.max(
                        ...d.rows.map((r) =>
                          g.batteryNode === 'grid'
                            ? r.segment.load - r.segment.pv
                            : demand(r.segment),
                        ),
                      ),
                    )}{' '}
                    kW
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="ledger-hint bottom">
          {t(
            '先比较 18 点，再检查 21 点。电源侧接入时，放电不会减少这条下游支路的负荷。',
            'Check 18:00 and then 21:00. Placing storage at the source leaves the downstream line carrying the full local demand.',
          )}{' '}
          {item.label} · {boundary(row.segment.start)}–{boundary(row.segment.end)}
        </p>
      </section>
    </>
  )
}
function Site({ work, t, minute, apply, setTime }: Inputs) {
  const [where, set] = useState(work.grid.batteryNode)
  const g = { ...work.grid, batteryNode: where }
  const results = useMemo(() => placements(work.grid, work.timeline), [work])
  const best = results[0]
  const selected = results.find((v) => v.id === where) ?? best
  return (
    <>
      <section className="panel pad question">
        <span>{t('固定当前负荷与调度', 'Fixed demand and dispatch')}</span>
        <h2>
          {t(
            '同一块电池接在哪个节点，全天损耗更小？',
            'Where does this battery reduce line losses?',
          )}
        </h2>
        <p>
          {t(
            '按未收敛时长、越限时长、全天线损依次从小到大排列。选择接入点查看对应潮流。该排序仅比较当前候选点和固定指令。',
            'Rank by unresolved duration, violation duration and daily loss, in that order. Select a row to inspect a fixed-dispatch placement. This is a comparison of candidates only.',
          )}
        </p>
      </section>
      <div className="lab-layout">
        <div className="stack">
          <Feeder
            grid={g}
            minute={minute}
            t={t}
            selected={where}
            flow={at(selected.day, minute).flow}
            onSelect={set}
            moveBattery={set}
          />
          <div className="panel pad">
            <TimeSelector minute={minute} setTime={setTime} t={t} />
          </div>
        </div>
        <section className="panel pad stack compact-stack">
          <div className="between lab-export">
            <h2>{t('固定指令下的选址对照', 'Placement comparison')}</h2>
            <ComparisonFile
              t={t}
              lab="site"
              trials={results.map(({ day, id }) => ({
                name: 'site',
                grid: { ...g, batteryNode: id },
                day,
              }))}
            />
          </div>
          <label className="field">
            {t('接入点', 'Location')}
            <select className="select" value={where} onChange={(e) => set(e.currentTarget.value)}>
              {results.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.id}
                  {r.id !== nodeName(r.id, g, t) ? ' · ' + nodeName(r.id, g, t) : ''}
                </option>
              ))}
            </select>
          </label>
          <div className="site-choices">
            {results.map(({ id, day: d }) => (
              <button
                key={id}
                className="sample-read"
                aria-pressed={where === id}
                onClick={() => set(id)}
              >
                <b>
                  {id} {where === id && <Check size={14} />}
                </b>
                <strong>{fmt(d.lossKWh)} kWh</strong>
                <small>{dayStatus(d, t)}</small>
                <small>{d.failedMinutes ? '—' : fmt(d.lowest?.value) + ' V'}</small>
              </button>
            ))}
          </div>
          <button
            className="btn primary full"
            onClick={() =>
              apply({ ...work, grid: g }, minute, where === 'grid' ? g.nodes[0].id : where)
            }
          >
            {t('应用接入位置', 'Apply placement')}
            <ArrowRight />
          </button>
        </section>
      </div>
    </>
  )
}
function ShockLab({ t, work, minute, setTime, apply }: Inputs) {
  const [x, set] = useState<Shock>({ kind: 'cloud', hour: 11, duration: 2, percent: 55 })
  const base = useMemo(() => runDay(work.grid, work.timeline), [work])
  const overLimit =
    x.kind === 'load' &&
    work.timeline.segments.some(
      (s) =>
        s.start >= x.hour * 60 &&
        s.start < (x.hour + x.duration) * 60 &&
        s.load * (1 + x.percent / 100) > 10_000_000,
    )
  const altered = useMemo(
    () => (overLimit ? work.timeline : stress(work.timeline, x)),
    [work, x, overLimit],
  )
  const changed = useMemo(() => runDay(work.grid, altered), [work.grid, altered])
  const desc = [t('原曲线', 'Baseline'), t('扰动后', 'Stressed')]
  const selected = [base, changed]
  const newFlags = additionalIssues(at(base, minute), at(changed, minute))
  const trialName =
    x.kind +
    ' @' +
    x.hour +
    'h x' +
    x.duration +
    'h' +
    (x.kind === 'battery' ? '' : ' ' + x.percent + '%')
  const report = (d: Day) =>
    d.failedMinutes ? t('未确定', 'Unknown') : fmt(d.lowest?.value) + ' V'
  return (
    <>
      <div className="lab-layout">
        <section className="panel pad stack question">
          <span>{t('静态工况对比', 'Steady-state comparison')}</span>
          <h2>
            {x.kind === 'cloud'
              ? t('光伏突然下降，哪段线路先出现问题？', 'Which branch is exposed when PV drops?')
              : x.kind === 'battery'
                ? t(
                    '储能停运时，最低电压还在范围内吗？',
                    'Does voltage stay in range without storage?',
                  )
                : t('园区负荷增加，哪些线路会越限？', 'Which lines are exposed to higher demand?')}
          </h2>
          <p>
            {t(
              '保持其余交流功率不变。对各段分别求稳态潮流，未模拟故障暂态或后续 SOC 补偿。',
              'Other AC commands stay fixed. These are steady-state scenarios, without fault transients or subsequent SOC correction.',
            )}
          </p>
          {overLimit ? (
            <p role="alert" className="warning">
              {t(
                '增加后的负荷超过每段 10⁷ kW 的输入上限。请调低变化幅度或更改时段。',
                'Demand exceeds the 10⁷ kW input limit. Reduce the change or adjust the interval.',
              )}
            </p>
          ) : (
            <>
              <div className="between lab-export">
                <h3>{t('各时刻最低节点电压', 'Minimum bus voltage over time')}</h3>
                <ComparisonFile
                  lab="shock"
                  t={t}
                  trials={selected.map((day, i) => ({
                    name: i ? trialName : 'baseline',
                    grid: work.grid,
                    day,
                  }))}
                />
              </div>
              <Profile
                t={t}
                tracks={selected.map((day, i) => ({ day, label: desc[i], color: palette[i + 1] }))}
                metric="voltage"
                grid={work.grid}
                minute={minute}
                setTime={setTime}
              />
              <TimeSelector minute={minute} setTime={setTime} t={t} />
              <div
                className="scroll"
                tabIndex={0}
                role="region"
                aria-label={t('实验对照表', 'Experiment comparison')}
              >
                <table>
                  <thead>
                    <tr>
                      <th>{t('方案', 'Case')}</th>
                      <th>{t('最低电压', 'Minimum voltage')}</th>
                      <th>{t('越限', 'Violations')}</th>
                      <th>{t('线损', 'Losses')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selected.map((d, i) => (
                      <tr key={i}>
                        <td>{desc[i]}</td>
                        <td>{report(d)}</td>
                        <td>{dayStatus(d, t)}</td>
                        <td>{fmt(d.lossKWh)} kWh</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!!changed.failedMinutes && (
                <p className="warning">
                  <TriangleAlert />
                  {t(
                    '扰动后存在未收敛时段，不能据此判断是否可执行。',
                    'Some stressed intervals did not converge. Feasibility is unknown.',
                  )}
                </p>
              )}
            </>
          )}
        </section>
        <section className="panel pad stack">
          <div className="panel-title">
            <FlaskConical size={18} />
            <h2>{t('工况设置', 'Parameters')}</h2>
          </div>
          <label className="field">
            {t('扰动类型', 'Disturbance')}
            <select
              className="select"
              value={x.kind}
              onChange={(e) => set({ ...x, kind: e.target.value as Shock['kind'] })}
            >
              <option value="cloud">{t('光伏下降', 'PV reduction')}</option>
              <option value="load">{t('负荷增加', 'Demand increase')}</option>
              <option value="battery">{t('储能停运', 'Storage outage')}</option>
            </select>
          </label>
          <div className="form-pair">
            <label className="field">
              {t('起点', 'Start')}
              <select
                className="select"
                value={x.hour}
                onChange={(e) => {
                  const hour = +e.target.value
                  set({ ...x, hour, duration: Math.min(x.duration, 24 - hour) })
                  setTime(hour * 60)
                }}
              >
                {Array.from({ length: 24 }, (_, h) => (
                  <option key={h} value={h}>
                    {time(h * 60)}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              {t('持续时长', 'Duration')}
              <select
                className="select"
                value={x.duration}
                onChange={(e) => set({ ...x, duration: +e.target.value })}
              >
                {Array.from({ length: 24 - x.hour }, (_, i) => (
                  <option key={i} value={i + 1}>
                    {i + 1} h
                  </option>
                ))}
              </select>
            </label>
          </div>
          {x.kind !== 'battery' && (
            <label className="field">
              {t('变化幅度', 'Change')} · {x.percent}%
              <input
                type="range"
                value={x.percent}
                min="0"
                max="100"
                aria-label={t('变化幅度', 'Change')}
                onChange={(e) => set({ ...x, percent: +e.target.value })}
              />
            </label>
          )}
          <p className="note">
            {t(
              '应用后移除原计划的调度上下文。实际使用前仍需重新调度和电池组回放。',
              'Applying the trial clears the scheduling context. Replan and recheck group limits before interpreting feasibility.',
            )}
          </p>
          <button
            className="btn primary"
            disabled={overLimit}
            onClick={() =>
              apply({ ...work, preset: null, timeline: altered }, minute, newFlags?.[0]?.id)
            }
          >
            {t('查看扰动回放', 'Replay trial')}
            <ArrowRight />
          </button>
        </section>
      </div>
      {!overLimit && <Impact t={t} base={base} changed={changed} minute={minute} seek={setTime} />}
    </>
  )
}
function Iterations({ work, t, minute, setTime }: Inputs) {
  const [scale, change] = useState(100)
  const s = at(
    useMemo(() => runDay(work.grid, work.timeline), [work]),
    minute,
  ).segment
  const p = Number.isFinite(scale) ? clamp(scale, 10, 500) : 100
  const g = {
    ...work.grid,
    nodes: work.grid.nodes.map((b) => ({
      ...b,
      rOhm: Math.min(100, (b.rOhm * p) / 100),
      xOhm: Math.min(100, (b.xOhm * p) / 100),
    })),
  }
  const out = observe(g, s)
  const values = out.flow?.residuals ?? out.failure ?? []
  const max = Math.max(0, ...values.map((v) => Math.log10(Math.max(v, 1e-14))))
  return (
    <div className="lab-layout">
      <div className="panel pad stack">
        <div className="question">
          <span>{t('前推回代 · 收敛判据 10⁻¹⁰ V', 'Backward/forward sweep · 10⁻¹⁰ V')}</span>
          <h2>
            {t('每轮计算后，电压还在变化多少？', 'How much does voltage change on each sweep?')}
          </h2>
          <p>
            {t(
              '先沿树从末端汇总电流，再由电源向外更新电压。观察相邻两轮间最大的线电压相量变化。条形长度按对数刻度显示，下限为 10⁻¹⁴ V。',
              'Sum currents from the leaves, then update voltages from the root. Bars show the largest change in line-voltage phasor on a logarithmic scale, floored at 10⁻¹⁴ V.',
            )}
          </p>
        </div>
        <div
          className="iterations"
          role="region"
          aria-label={t('逐轮电压变化', 'Voltage change per sweep')}
          tabIndex={0}
        >
          {values.map((v, i) => (
            <div key={i}>
              <b>{i + 1}</b>
              <span>
                <i
                  style={{
                    width: (100 * (Math.log10(Math.max(v, 1e-14)) + 14)) / (max + 14) + '%',
                  }}
                />
              </span>
              <em>{v.toExponential(4)} V</em>
            </div>
          ))}
        </div>
        <TimeSelector minute={minute} setTime={setTime} t={t} />
      </div>
      <section className="panel pad stack">
        <div className="between lab-export">
          <h2>{t('迭代条件', 'Solver trial')}</h2>
          <button
            className="small-link"
            disabled={p !== scale || !values.length}
            onClick={() => download('FeederScope-sweeps.csv', iterationCSV(out, p), 'text/csv')}
          >
            <Download />
            {t('迭代记录 CSV', 'Sweep history CSV')}
          </button>
        </div>
        <NumberField
          label={t('线路阻抗比例', 'Impedance scale')}
          value={scale}
          unit="%"
          min={10}
          max={500}
          step={10}
          onChange={change}
        />
        <input
          type="range"
          aria-label={t('调节阻抗比例', 'Adjust impedance scale')}
          min={10}
          max={500}
          value={p}
          onChange={(e) => change(e.target.valueAsNumber)}
        />
        {scale !== p && (
          <p role="alert" className="warning">
            {t('请输入 10–500 之间的数值。当前按 ', 'Enter a value from 10 to 500. Previewing ')}
            {p}%
          </p>
        )}
        <p className="note">
          {t(
            '各段电阻、电抗同比例缩放，单项上限 100 Ω。试验不会改动原网架。',
            'R and X are scaled together and capped at 100 Ω each. The original grid stays unchanged.',
          )}
        </p>
        <dl className="facts">
          <div>
            <dt>{t('时段', 'Interval')}</dt>
            <dd>
              {boundary(s.start)} – {boundary(s.end)}
            </dd>
          </div>
          <div>
            <dt>{t('净需求', 'Net demand')}</dt>
            <dd>{fmt(demand(s))} kW</dd>
          </div>
          <div>
            <dt>{t('迭代', 'Sweeps')}</dt>
            <dd>{values.length}</dd>
          </div>
          <div>
            <dt>{t('最低电压', 'Lowest voltage')}</dt>
            <dd>{fmt(out.flow?.minV, 4)} V</dd>
          </div>
          <div>
            <dt>{t('有功平衡残差', 'Power mismatch')}</dt>
            <dd>{out.flow?.balanceKW.toExponential(3) ?? '—'} kW</dd>
          </div>
        </dl>
        {!out.flow && (
          <p className="warning">
            <TriangleAlert />
            {t(
              '未收敛。该算法在当前条件下没有得到可信解。',
              'No convergence. There is no verified numerical result here.',
            )}
          </p>
        )}
      </section>
    </div>
  )
}
