#!/usr/bin/env node
import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { at, importLimit, placements, readExperiment, runDay } from '../src/core/study.ts'

const usage = `FeederScope · 三相辐射网潮流（Node.js 24+）

node scripts/flow.mjs [实验.json | - | --demo 名称] [查询] [--format 格式]

  --demo campus|original|studio|shared    内置示例，默认 campus
  -                                       从标准输入读取 FeederScope v1 实验
  --at HH:MM[:SS]                         仅返回该时刻所在的功率段
  --compare-sites                         按全天表现比较储能接入点
  --limit                                 计算单支路、功率因数 1 的末端购电上限
  --format summary|json|csv               默认 summary，结构化结果写入标准输出
  --help, -h                              显示帮助

查询选项互斥，省略时计算全天。退出码 0 表示完成，1 表示输入错误，
2 表示查询中有未收敛时段，3 表示无法用单支路公式求购电上限。`

function options() {
  const { values, positionals, tokens } = parseArgs({
    allowPositionals: true,
    tokens: true,
    options: {
      demo: { type: 'string' },
      at: { type: 'string' },
      'compare-sites': { type: 'boolean' },
      limit: { type: 'boolean' },
      format: { type: 'string', default: 'summary' },
      help: { type: 'boolean', short: 'h' },
    },
  })
  if (values.help) return { help: true }
  const keys = tokens.filter((t) => t.kind === 'option').map((t) => t.name)
  if (new Set(keys).size !== keys.length) throw Error('请勿重复指定同一个选项。')
  if (positionals.length > 1 || (positionals.length && values.demo !== undefined)) {
    throw Error('请从文件、标准输入和 --demo 中选一个数据源。')
  }
  const demo = values.demo ?? 'campus'
  if (!['campus', 'original', 'studio', 'shared'].includes(demo)) {
    throw Error('--demo 仅支持 campus、original、studio、shared。')
  }
  if (!['summary', 'json', 'csv'].includes(values.format)) {
    throw Error('--format 仅支持 summary、json、csv。')
  }
  const modes = ['at', 'compare-sites', 'limit'].filter((k) => values[k] !== undefined)
  if (modes.length > 1) throw Error('--at、--compare-sites、--limit 只能选一项。')
  let minute
  if (values.at !== undefined) {
    if (!/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(values.at)) {
      throw Error('--at 请用 HH:MM 或 HH:MM:SS，范围为 00:00:00–23:59:59。')
    }
    const [h, m, s = 0] = values.at.split(':').map(Number)
    minute = (h * 3600 + m * 60 + s) / 60
  }
  const input =
    positionals[0] === '-'
      ? 0
      : (positionals[0] ?? new URL(`../examples/${demo}.json`, import.meta.url))
  return {
    input,
    minute,
    mode: modes[0] ?? 'day',
    format: values.format,
    demo: positionals.length ? undefined : demo,
  }
}

function read(input) {
  let json
  try {
    json = readFileSync(input, 'utf8').replace(/^\uFEFF/u, '')
  } catch {
    throw Error('无法读取实验文件，请检查路径与读取权限。')
  }
  let raw
  try {
    raw = JSON.parse(json)
  } catch {
    throw Error('无法解析 JSON，请使用 UTF-8 编码的 FeederScope v1 实验。')
  }
  return readExperiment(raw)
}

function getReport({ grid, timeline }, { mode, minute }) {
  const meta = {
    kind: 'FeederScopeReport',
    version: 1,
    mode,
    source: timeline.source,
    batteryNode: grid.batteryNode,
  }
  if (mode === 'limit') {
    const limit = importLimit(grid)
    if (!limit) process.exitCode = 3
    return { ...meta, limit }
  }
  if (mode === 'compare-sites') {
    const sites = placements(grid, timeline).map(({ id, day }) => {
      const { rows, ...summary } = day
      return { id, ...summary }
    })
    if (sites.some((s) => s.failedMinutes)) process.exitCode = 2
    return { ...meta, sites }
  }
  const day = runDay(grid, timeline)
  if (mode === 'at') {
    const observation = at(day, minute)
    if (!observation.flow) process.exitCode = 2
    return { ...meta, minute, rows: [observation] }
  }
  if (day.failedMinutes) process.exitCode = 2
  const { rows, ...summary } = day
  return { ...meta, summary, rows }
}

const number = (n, digits = 4) => (n == null ? '未知' : String(Number(n.toFixed(digits))))
function clock(minute) {
  if (minute == null) return '无'
  const milliseconds = Math.round(minute * 60000)
  const seconds = Math.floor(milliseconds / 1000)
  const whole = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((n) => String(n).padStart(2, '0'))
    .join(':')
  return milliseconds % 1000 ? whole + '.' + String(milliseconds % 1000).padStart(3, '0') : whole
}
function reading(value, unit) {
  return value ? `${number(value.value)} ${unit} @ ${value.id} ${clock(value.minute)}` : '未知'
}
function status(node) {
  return (
    [node.low && '欠压', node.high && '过压', node.overloaded && '过流']
      .filter(Boolean)
      .join('、') || '范围内'
  )
}

function summary(r, demo) {
  const lines = [`FeederScope · ${demo ?? r.source} · 储能接入 ${r.batteryNode}`]
  if (r.mode === 'limit') {
    const l = r.limit
    if (l) {
      lines.push(
        `末端净购电上限 ${number(l.kw, 3)} kW（向下取整到 W）`,
        `计算值 ${number(l.exact, 9)} kW，约束来自${l.binding === 'voltage' ? '电压下限' : '电流上限'}。`,
      )
    } else
      lines.push('不适用。此公式要求单支路、负荷功率因数为 1、负荷与光伏各占 100%、储能位于末端。')
  } else if (r.mode === 'compare-sites') {
    lines.push('时长单位为分钟，同一时段的多项越限只计一次。')
    lines.push('接入点\t未收敛\t越限\t欠压\t过压\t过流\t线损 kWh\t电源净供电 kWh')
    for (const s of r.sites) {
      lines.push(
        [
          s.id,
          number(s.failedMinutes),
          number(s.flaggedMinutes),
          number(s.lowMinutes),
          number(s.highMinutes),
          number(s.ampMinutes),
          number(s.lossKWh),
          number(s.sourceKWh),
        ].join('\t'),
      )
    }
  } else if (r.mode === 'at') {
    const { segment: s, flow: f, failure } = r.rows[0]
    lines.push(
      `${clock(r.minute)} 所在时段 [${clock(s.start)}, ${clock(s.end)})`,
      `负荷 ${number(s.load)} kW，光伏 ${number(s.pv)} kW，充电 ${number(s.charge)} kW，放电 ${number(s.discharge)} kW`,
    )
    if (!f) lines.push(`未收敛，已记录 ${failure.length} 轮迭代，无法判定越限。`)
    else {
      lines.push(
        `电源 ${number(f.sourceKW)} kW，${number(f.sourceKvar)} kvar，线损 ${number(f.lossKW)} kW，迭代 ${f.iterations} 轮`,
        '节点\t电压 V\t电流 A\t载流率 %\t首端 kW\t末端 kW\t状态',
      )
      for (const n of f.nodes) {
        lines.push(
          [
            n.id,
            number(n.voltageV),
            number(n.currentA),
            number(n.loadingPct),
            number(n.sendKW),
            number(n.receiveKW),
            status(n),
          ].join('\t'),
        )
      }
    }
  } else {
    const d = r.summary
    lines.push(
      `全天 ${r.rows.length} 段，越限 ${number(d.flaggedMinutes)} min，未收敛 ${number(d.failedMinutes)} min`,
      `欠压 ${number(d.lowMinutes)} min，过压 ${number(d.highMinutes)} min，过流 ${number(d.ampMinutes)} min`,
      `首次越限或未收敛 ${clock(d.firstEvent)}`,
      `最低电压 ${reading(d.lowest, 'V')}，最高电压 ${reading(d.highest, 'V')}`,
      `最高载流率 ${reading(d.busiest, '%')}`,
      `净需求 ${number(d.receivedKWh)} kWh，线损 ${number(d.lossKWh)} kWh，电源净供电 ${number(d.sourceKWh)} kWh`,
    )
    if (d.failedMinutes) lines.push('全天结果不完整，极值与越限仅统计已收敛时段。')
  }
  return lines.join('\n')
}

function csvRows(r, grid) {
  if (r.mode === 'limit') {
    return [
      {
        status: r.limit ? 'OK' : 'UNSUPPORTED',
        batteryNode: r.batteryNode,
        limitKW: r.limit?.kw,
        exactKW: r.limit?.exact,
        binding: r.limit?.binding,
      },
    ]
  }
  if (r.mode === 'compare-sites') {
    return r.sites.map((s) => ({
      batteryNode: s.id,
      failedMinutes: s.failedMinutes,
      flaggedMinutes: s.flaggedMinutes,
      lowMinutes: s.lowMinutes,
      highMinutes: s.highMinutes,
      ampMinutes: s.ampMinutes,
      lossKWh: s.lossKWh,
      sourceKWh: s.sourceKWh,
      minV: s.lowest?.value,
      maxV: s.highest?.value,
      maxLoadingPct: s.busiest?.value,
    }))
  }
  return r.rows.flatMap(({ segment: s, flow: f, failure }) => {
    const history = f?.residuals ?? failure
    return grid.nodes.map(({ id, parent }, i) => {
      const n = f?.nodes[i]
      return {
        startMinute: s.start,
        endMinute: s.end,
        batteryNode: r.batteryNode,
        loadKW: s.load,
        pvKW: s.pv,
        chargeKW: s.charge,
        dischargeKW: s.discharge,
        clipped: !!s.clipped,
        id,
        parent,
        status: !f ? 'NON_CONVERGENCE' : n.low || n.high || n.overloaded ? 'FLAGGED' : 'IN_RANGE',
        voltageV: n?.voltageV,
        angleDeg: n?.angleDeg,
        currentA: n?.currentA,
        loadingPct: n?.loadingPct,
        sendKW: n?.sendKW,
        sendKvar: n?.sendKvar,
        receiveKW: n?.receiveKW,
        receiveKvar: n?.receiveKvar,
        lossKW: n?.lossKW,
        low: n?.low,
        high: n?.high,
        overloaded: n?.overloaded,
        sourceKW: f?.sourceKW,
        sourceKvar: f?.sourceKvar,
        totalLossKW: f?.lossKW,
        iterations: history.length,
        residualV: history.at(-1),
        balanceKW: f?.balanceKW,
      }
    })
  })
}

function cell(value) {
  if (value == null) return ''
  if (typeof value !== 'string') return String(value)
  // Keep user-controlled names as plain text when opened in a spreadsheet.
  const safe = /^[=+\-@]/u.test(value) ? "'" + value : value
  return /[",\r\n]/u.test(safe) ? '"' + safe.replaceAll('"', '""') + '"' : safe
}
function csv(rows) {
  const keys = Object.keys(rows[0])
  return [keys.join(','), ...rows.map((row) => keys.map((key) => cell(row[key])).join(','))].join(
    '\r\n',
  )
}

try {
  const args = options()
  if (args.help) console.log(usage)
  else {
    const experiment = read(args.input)
    const report = getReport(experiment, args)
    if (args.format === 'json') console.log(JSON.stringify(report, null, 2))
    else if (args.format === 'csv')
      process.stdout.write(csv(csvRows(report, experiment.grid)) + '\r\n')
    else console.log(summary(report, args.demo))
  }
} catch (error) {
  process.exitCode = 1
  console.error('FeederScope · ' + error.message)
  console.error('运行 node scripts/flow.mjs --help 查看用法。')
}
