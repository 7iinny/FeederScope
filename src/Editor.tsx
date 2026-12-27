import { useState, useEffect } from 'react'
import {
  Plus,
  Trash2,
  Check,
  RotateCcw,
  Settings2,
  Network,
  ArrowRight,
  TriangleAlert,
} from 'lucide-react'
import { Feeder, StorageMover } from './Feeder.tsx'
import {
  type T,
  type Work,
  type Apply,
  seed,
  nodeName,
  fmt,
  errorText,
  duration,
  changeGrid,
} from './base.ts'
import type { Grid, Bus } from './types.ts'
import { readGrid, runDay, at, importLimit } from './core/study.ts'

type Data = { grid?: Grid; error?: string }
function assess(grid: Grid, t: T): Data {
  try {
    return { grid: readGrid(grid) }
  } catch (e) {
    return { error: errorText(e, t) }
  }
}
export function NumberField({
  label,
  min,
  max,
  value,
  onChange,
  step = 1,
  unit,
}: {
  label: string
  min: number
  max: number
  value: number
  step?: number
  unit?: string
  onChange: (v: number) => void
}) {
  const [draft, write] = useState(value.toString())
  useEffect(() => {
    if (Number(draft) !== value || (!draft && Number.isFinite(value)))
      write(Number.isFinite(value) ? String(value) : '')
  }, [value, draft])
  return (
    <label className="field">
      <span>{label}</span>
      <div className="input-wrap">
        <input
          aria-label={label}
          aria-invalid={!Number.isFinite(value) || value < min || value > max}
          type="number"
          inputMode="decimal"
          max={max}
          min={min}
          step={step}
          value={draft}
          onChange={(e) => {
            write(e.currentTarget.value)
            onChange(e.currentTarget.valueAsNumber)
          }}
        />
        {unit && <span>{unit}</span>}
      </div>
    </label>
  )
}
function descendants(g: Grid, id: string) {
  const exclude = new Set([id])
  for (let i = 0; i < g.nodes.length; i++) {
    const old = exclude.size
    for (const b of g.nodes) if (exclude.has(b.parent)) exclude.add(b.id)
    if (old === exclude.size) break
  }
  return exclude
}
export function Editor({
  work,
  t,
  node,
  minute,
  apply,
  dirty,
}: {
  work: Work
  t: T
  node: string
  minute: number
  apply: Apply
  dirty: (v: boolean) => void
}) {
  const [g, set] = useState(() => structuredClone(work.grid))
  const [id, select] = useState(node)
  const bus = g.nodes.find((b) => b.id === id) ?? g.nodes[0]
  const skip = descendants(g, bus.id)
  const { grid: valid, error } = assess(g, t)
  const day = valid ? runDay(valid, work.timeline) : null
  const max = valid ? importLimit(valid) : null
  const changed = JSON.stringify(g) !== JSON.stringify(work.grid)
  useEffect(() => {
    dirty(changed)
    return () => dirty(false)
  }, [dirty, changed])
  function update(p: Partial<Grid>) {
    set({ ...g, ...p })
  }
  function edit(p: Partial<Bus>) {
    update({ nodes: g.nodes.map((n) => (n.id === bus.id ? { ...n, ...p } : n)) })
  }
  function move(to: string) {
    update({ batteryNode: to })
  }
  function add() {
    let i = 1
    while (g.nodes.some((b) => b.id === 'B' + i)) i++
    const fresh: Bus = {
      id: 'B' + i,
      parent: bus.id,
      rOhm: 0.01,
      xOhm: 0.005,
      limitA: 120,
      pf: 1,
      loadShare: 0,
      pvShare: 0,
    }
    update({ nodes: [...g.nodes, fresh] })
    select(fresh.id)
  }
  function remove() {
    if (g.nodes.length === 1) return
    const remaining = g.nodes.filter((b) => b.id !== bus.id)
    const target = remaining.find((b) => b.id === bus.parent) ?? remaining[0]
    const nodes = remaining.map((b) => ({
      ...b,
      parent: b.parent === bus.id ? bus.parent : b.parent,
      ...(b.id === target.id
        ? {
            loadShare: Math.min(1, b.loadShare + bus.loadShare),
            pvShare: Math.min(1, b.pvShare + bus.pvShare),
          }
        : {}),
    }))
    update({ nodes, batteryNode: g.batteryNode === bus.id ? target.id : g.batteryNode })
    select(target.id)
  }
  function setShare(key: 'loadShare' | 'pvShare', amount: number) {
    const others = g.nodes.filter((n) => n.id !== bus.id)
    const total = others.reduce((s, n) => s + n[key], 0)
    if (others.length === 0) return
    const v = amount / 100
    if (!Number.isFinite(v) || v < 0 || v > 1) {
      edit({ [key]: v })
      return
    }
    const nodes = g.nodes.map((b) => ({
      ...b,
      [key]: bus.id === b.id ? v : total > 0 ? (b[key] / total) * (1 - v) : (1 - v) / others.length,
    }))
    update({ nodes })
  }
  return (
    <div className="editor-layout">
      <div className="stack">
        <Feeder
          grid={g}
          minute={minute}
          invalid={!!error}
          t={t}
          selected={bus.id}
          flow={day ? at(day, minute).flow : null}
          onSelect={select}
          moveBattery={move}
        />
        <section className="panel pad stack">
          <div className="between">
            <h2>{t('储能接入点', 'Battery connection')}</h2>
            <StorageMover grid={g} t={t} move={move} />
          </div>
          <div className="metrics small-metrics">
            <div>
              <span>{t('全天最低电压', 'Lowest voltage')}</span>
              <strong>{day && !day.failedMinutes ? fmt(day.lowest?.value) : '—'} V</strong>
            </div>
            <div>
              <span>{t('越限时长', 'Flagged time')}</span>
              <strong>
                {day
                  ? day.failedMinutes
                    ? t('未确定', 'Unknown')
                    : duration(day.flaggedMinutes, t)
                  : '—'}
              </strong>
            </div>
            <div>
              <span>{t('全天线损', 'Daily line loss')}</span>
              <strong>{fmt(day?.lossKWh)} kWh</strong>
            </div>
          </div>
          <p className="note">
            {max
              ? t(
                  '此配置可交回 WattShift 的受端购电上限为 ',
                  'This grid supports a receiving-end cap of ',
                ) +
                fmt(max.kw, 3) +
                ' kW' +
                t('。', '.')
              : t(
                  '仅单支路、功率因数为 1 且储能接在末端时可返回单一购电上限。',
                  'A single import cap requires one branch, unity power factor and downstream storage.',
                )}
          </p>
        </section>
        <section className="panel pad">
          <div className="between">
            <h2>{t('网架模板', 'Network templates')}</h2>
            <div className="actions wrap">
              {(['studio', 'campus'] as const).map((k) => (
                <button
                  key={k}
                  className="btn compact"
                  onClick={() => {
                    set(structuredClone(seed[k].grid))
                    select(k === 'studio' ? 'B1' : 'B3')
                  }}
                >
                  {k === 'studio'
                    ? t('单线园区', 'Single feeder')
                    : t('四支路园区', 'Four branches')}
                </button>
              ))}
            </div>
          </div>
          <p className="note space-top">
            {t(
              '模板仅替换待编辑网架，保留当前功率曲线。点击应用后可撤销。',
              'Templates replace the draft grid only and retain the timeline. Applied changes can be undone.',
            )}
          </p>
        </section>
      </div>
      <section className="panel editor-form pad">
        <div className="between">
          <div className="panel-title">
            <Network size={18} />
            <h2>{t('支路参数', 'Branch settings')}</h2>
          </div>
          <button className="small-link" disabled={g.nodes.length >= 32} onClick={add}>
            <Plus />
            {t('新增下游节点', 'Add child bus')}
          </button>
        </div>
        <div className="bus-pills">
          {g.nodes.map((b) => (
            <button key={b.id} aria-pressed={bus.id === b.id} onClick={() => select(b.id)}>
              {b.id}
            </button>
          ))}
        </div>
        <div className="form-pair">
          <label className="field">
            <span>{t('上游节点', 'Upstream bus')}</span>
            <select
              className="select"
              value={bus.parent}
              onChange={(e) => edit({ parent: e.target.value })}
            >
              {['grid', ...g.nodes.map((n) => n.id)]
                .filter((k) => !skip.has(k))
                .map((k) => (
                  <option key={k} value={k}>
                    {k === 'grid' ? t('电网', 'Grid') : k}
                  </option>
                ))}
            </select>
          </label>
          <label className="field">
            <span>{t('当前节点', 'Selected bus')}</span>
            <strong className="bus-value">
              <ArrowRight size={16} />
              {bus.id} {nodeName(bus.id, g, t) !== bus.id ? nodeName(bus.id, g, t) : ''}
            </strong>
          </label>
        </div>
        <div className="form-pair" key={bus.id}>
          <NumberField
            label={t('每相电阻', 'Resistance')}
            value={bus.rOhm}
            min={0}
            max={100}
            step={0.001}
            unit="Ω"
            onChange={(v) => edit({ rOhm: v })}
          />
          <NumberField
            label={t('每相电抗', 'Reactance')}
            value={bus.xOhm}
            min={0}
            max={100}
            step={0.001}
            unit="Ω"
            onChange={(v) => edit({ xOhm: v })}
          />
          <NumberField
            label={t('载流上限', 'Current limit')}
            value={bus.limitA}
            min={0.1}
            max={100000}
            step={0.1}
            unit="A"
            onChange={(v) => edit({ limitA: v })}
          />
          <NumberField
            label={t('负荷功率因数', 'Load power factor')}
            value={bus.pf}
            min={0.7}
            max={1}
            step={0.01}
            onChange={(v) => edit({ pf: v })}
          />
        </div>
        {g.nodes.length > 1 && (
          <>
            <div className="form-pair" key={'s' + bus.id}>
              <NumberField
                label={t('负荷分配', 'Load share')}
                value={+fmt(bus.loadShare * 100, 6)}
                min={0}
                max={100}
                step={1}
                unit="%"
                onChange={(v) => setShare('loadShare', v)}
              />
              <NumberField
                label={t('光伏分配', 'PV share')}
                value={+fmt(bus.pvShare * 100, 6)}
                min={0}
                max={100}
                unit="%"
                onChange={(v) => setShare('pvShare', v)}
              />
            </div>
            <p className="note">
              {t(
                '修改后，其他节点按原比例分配余量。原比例均为零时均分。',
                'Other buses split the remainder proportionally, or equally if their shares were zero.',
              )}
            </p>
            <button className="minor-danger" onClick={remove}>
              <Trash2 size={14} />
              {t('移除此节点并合并负荷', 'Remove bus and merge loads')}
            </button>
          </>
        )}
        <hr />
        <div className="panel-title">
          <Settings2 size={18} />
          <h2>{t('电源与判据', 'Reference and limits')}</h2>
        </div>
        <NumberField
          label={t('电源线电压', 'Source line voltage')}
          min={100}
          max={35000}
          value={g.voltageV}
          unit="V"
          onChange={(v) => update({ voltageV: v })}
        />
        <div className="form-pair">
          <NumberField
            label={t('电压下限', 'Voltage floor')}
            value={g.floorPct}
            min={80}
            max={100}
            unit="%"
            step={0.5}
            onChange={(v) => update({ floorPct: v })}
          />
          <NumberField
            label={t('电压上限', 'Voltage ceiling')}
            value={g.ceilPct}
            min={100}
            max={120}
            unit="%"
            step={0.5}
            onChange={(v) => update({ ceilPct: v })}
          />
        </div>
        {error && (
          <p className="warning" role="alert">
            <TriangleAlert />
            {error}
          </p>
        )}
        {!!day?.failedMinutes && (
          <p className="warning">
            <TriangleAlert />
            {t(
              '含潮流未收敛时段，统计不完整。',
              'Some intervals failed to converge. Totals are incomplete.',
            )}
          </p>
        )}
        <div className="actions editor-apply">
          <button
            className="btn"
            onClick={() => {
              set(structuredClone(work.grid))
              select(node)
            }}
          >
            <RotateCcw />
            {t('还原', 'Revert')}
          </button>
          <button
            className="btn primary"
            disabled={!valid}
            onClick={() => valid && apply(changeGrid(work, valid), minute, bus.id)}
          >
            <Check />
            {t('应用并回放', 'Apply & replay')}
          </button>
        </div>
      </section>
    </div>
  )
}
