import { useRef, useState, useEffect, useLayoutEffect, type ReactNode } from 'react'
import {
  Download,
  ArrowUpRight,
  ArrowRight,
  FileJson,
  FileText,
  FileSpreadsheet,
  Upload,
  AlertTriangle,
  Send,
  ChevronRight,
  Check,
  X,
  Route,
} from 'lucide-react'
import {
  originName,
  fmt,
  json,
  download,
  type T,
  type Work,
  errorText,
  boundary,
  dayStatus,
  seed,
} from './base.ts'
import {
  canReturn,
  parseFile,
  validateContext,
  isOnline,
  openSource,
  returnStudy,
  sendStudy,
  type Peer,
} from './bridge/index.ts'
import {
  experiment,
  importLimit,
  readExperiment,
  readTimeline,
  runDay,
  type Day,
} from './core/study.ts'
import { branchCSV, ledgerCSV, report } from './Reports.ts'
import type { Timeline } from './types.ts'

export function Dialog({
  children,
  t,
  title,
  close,
  wide = false,
}: {
  t: T
  title: string
  close: () => void
  wide?: boolean
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    const y = document.documentElement.style.overflow
    el.showModal()
    document.documentElement.style.overflow = 'hidden'
    return () => {
      el.close()
      document.documentElement.style.overflow = y
    }
  }, [])
  // If a step replaces the focused button, keep keyboard focus inside the dialog.
  useLayoutEffect(() => {
    const el = ref.current
    if (el?.open && !el.contains(document.activeElement)) el.querySelector('button')?.focus()
  }, [children])
  return (
    <dialog
      ref={ref}
      aria-labelledby="dialog-title"
      className={wide ? 'wide' : ''}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) {
          const r = e.currentTarget.getBoundingClientRect()
          if (
            e.clientX < r.left ||
            e.clientX > r.right ||
            e.clientY < r.top ||
            e.clientY > r.bottom
          )
            close()
        }
      }}
    >
      <div className="modal-top">
        <h2 id="dialog-title">{title}</h2>
        <button className="icon" aria-label={t('关闭', 'Close')} onClick={close} autoFocus>
          <X />
        </button>
      </div>
      <div className="modal-body">{children}</div>
    </dialog>
  )
}
function parse(text: string, work: Work): Work {
  if (text.trim().startsWith('{')) {
    const obj = JSON.parse(text.trim())
    if (obj?.kind === 'FeederScope') {
      const parsed = readExperiment(obj)
      return { ...parsed, timeline: validateContext(parsed.timeline), preset: null }
    }
  }
  return { grid: work.grid, timeline: readTimeline(parseFile(text)), preset: null }
}
const peerNames = { lab: 'EnergyStorageLab', wattshift: 'WattShift', replay: 'PackReplay' }
function offlineBlurb(t: T) {
  return t(
    '在线直连可在 GitHub Pages 使用。当前请通过文件交接。',
    'Use files here. Direct links are available on GitHub Pages.',
  )
}
export function Intake({ work, t, preview }: { work: Work; t: T; preview: (work: Work) => void }) {
  const [warning, setWarning] = useState('')
  const [info, update] = useState('')
  const file = useRef<HTMLInputElement>(null)
  const online = isOnline()
  const details = {
    lab: t('基础负荷、光伏或微网逐时账本', 'Load, PV or the microgrid ledger'),
    wattshift: t('联合计划与调度条件', 'Joint plan and operating limits'),
    replay: t('逐组回放后的交流功率与截断时刻', 'Executed AC flow and clipping instants'),
  }
  function launch(key: Peer) {
    try {
      openSource(key)
      update(
        t(
          '已打开新标签页。请在对方页面选择“发送到 FeederScope”。',
          'Choose “Send to FeederScope” in the new tab.',
        ),
      )
      setWarning('')
    } catch {
      setWarning(
        t('浏览器未打开新窗口。可以改用下方文件。', 'Popup unavailable. Use a file below.'),
      )
    }
  }
  async function read(f?: File) {
    if (!f) return
    try {
      if (f.size > 8388608) throw Error('请选择不超过 8 MiB 的文件。')
      const text = await f.text()
      const pending = parse(text, work)
      preview(pending)
    } catch (e) {
      setWarning(
        e instanceof SyntaxError ? t('JSON 格式不正确。', 'Invalid JSON.') : errorText(e, t),
      )
    }
  }
  return (
    <>
      <p className="explain">
        {t(
          '载入前可预览。上游文件可在预览中选择网架。完整实验会同时恢复网架与曲线。',
          'Preview before loading. Choose a network for an upstream file. An experiment restores both the network and its timeline.',
        )}
      </p>
      <div className="menu-list">
        {(['lab', 'wattshift', 'replay'] as const).map((key) => (
          <button key={key} disabled={!online} onClick={() => launch(key)}>
            <span className={'peer-dot ' + key} />
            <div>
              <b>{peerNames[key]}</b>
              <small>{details[key]}</small>
            </div>
            {online && <ArrowUpRight />}
          </button>
        ))}
      </div>
      {!online && <p className="note">{offlineBlurb(t)}</p>}
      {info && (
        <div role="status" className="positive">
          <Check />
          {info}
        </div>
      )}
      <input
        type="file"
        ref={file}
        aria-label={t('选择数据文件', 'Choose file')}
        accept=".csv,.json"
        hidden
        onChange={(e) => {
          void read(e.target.files?.[0])
          e.target.value = ''
        }}
      />
      <button
        className="dropzone"
        onClick={() => file.current?.click()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          void read(e.dataTransfer.files[0])
        }}
      >
        <Upload />
        <b>{t('选择或拖入文件', 'Choose or drop a file')}</b>
        <small>CSV / JSON · 8 MiB</small>
      </button>
      {warning && (
        <div className="warning" role="alert">
          <AlertTriangle />
          {warning}
        </div>
      )}
      <p className="note">
        {t(
          '可用园区四列 CSV、EnergyStorageLab 微网文件、WattShift 完整计算结果、PackReplay 完整回放，以及本站实验 JSON。文件在浏览器内解析。',
          'Supports four-column site profiles, EnergyStorageLab microgrid records, full WattShift results, PackReplay archives and FeederScope JSON. Files are processed locally.',
        )}
      </p>
    </>
  )
}
export function Preview({
  pending,
  t,
  accept,
  close,
  choosable,
}: {
  pending: Work
  t: T
  accept: (next: Work) => void
  close: () => void
  choosable: boolean
}) {
  const [choice, setChoice] = useState('current')
  useEffect(() => setChoice('current'), [pending])
  const { timeline: l } = pending
  const grid =
    choosable && choice !== 'current'
      ? choice === 'studio'
        ? seed.studio.grid
        : seed.campus.grid
      : pending.grid
  const hasCaps = !!(l.context as { study?: { importCaps?: unknown } } | undefined)?.study
    ?.importCaps
  const day = runDay(grid, l)
  const clipped = l.segments.filter((s) => s.clipped)
  return (
    <>
      <div className="identity">
        <b>{originName(l, t)}</b>
        <span>{l.label}</span>
      </div>
      {l.label === 'EnergyStorageLab · load + PV' && (
        <p className="explain">
          {t(
            '该输入只含负荷与光伏。需要执行计划时请从微网导出逐时结果 CSV。',
            'This profile contains only demand and PV. For dispatched power use the microgrid result CSV.',
          )}
        </p>
      )}
      {choosable && (
        <label className="field">
          <span>{t('校核网架', 'Network for this check')}</span>
          <select
            className="select"
            data-testid="preview-grid"
            value={choice}
            onChange={(e) => setChoice(e.target.value)}
          >
            <option value="current">
              {t('沿用当前网架', 'Keep current network')} · {pending.grid.voltageV} V ·{' '}
              {pending.grid.nodes.length}{' '}
              {t('条支路', pending.grid.nodes.length === 1 ? 'line' : 'lines')}
            </option>
            <option value="studio">{t('示例单支路', 'Example single line')} · 400 V · 250 A</option>
            <option value="campus">
              {t('示例四支路园区', 'Example four-branch site')} · 400 V
            </option>
          </select>
        </label>
      )}
      {hasCaps && choosable && (
        <p className="note">
          {t(
            '计划含净购电上限。请选推算上限时的网架。示例单支路不会恢复自定义参数。',
            'This schedule has import caps. Use the grid that produced them. The example line does not restore custom parameters.',
          )}
        </p>
      )}
      <dl className="facts">
        <div>
          <dt>{t('电源与支路', 'Source and branches')}</dt>
          <dd>
            {grid.voltageV} V · {grid.nodes.length}{' '}
            {t('条支路', grid.nodes.length === 1 ? 'line' : 'lines')}
          </dd>
        </div>
        <div>
          <dt>{t('储能', 'Battery')}</dt>
          <dd>
            {l.capacityKWh != null ? fmt(l.capacityKWh, 2) + ' kWh · ' : ''}
            {grid.batteryNode}
          </dd>
        </div>
        <div>
          <dt>{t('全天时段', 'Intervals')}</dt>
          <dd>{l.segments.length} · 00:00 – 24:00</dd>
        </div>
        <div>
          <dt>{t('实际充电 / 放电', 'Charge / discharge')}</dt>
          <dd>
            {fmt(day.chargeKWh)} / {fmt(day.dischargeKWh)} kWh
          </dd>
        </div>
        {clipped.length > 0 && (
          <div>
            <dt>{t('首次截断', 'First cut')}</dt>
            <dd>{boundary(clipped[0].start)}</dd>
          </div>
        )}
        <div>
          <dt>{t('最低线电压', 'Minimum voltage')}</dt>
          <dd>{day.failedMinutes ? '—' : fmt(day.lowest?.value, 5) + ' V'}</dd>
        </div>
        <div>
          <dt>{t('全天诊断', 'Network check')}</dt>
          <dd>{dayStatus(day, t)}</dd>
        </div>
      </dl>
      <p className="note">
        {t(
          '载入后可以撤销。已有调度条件会随匹配的计划保留。',
          'Undo is available after import. Valid scheduling constraints are kept with the plan.',
        )}
      </p>
      <div className="actions end">
        <button className="btn" onClick={close}>
          {t('取消', 'Cancel')}
        </button>
        <button className="btn primary" onClick={() => accept({ ...pending, grid })}>
          {t('确认载入', 'Confirm load')}
          <ArrowRight />
        </button>
      </div>
    </>
  )
}
export function Exporter({ work, t, day }: { work: Work; t: T; day: Day }) {
  const options = [
    {
      Icon: FileJson,
      title: t('完整实验 JSON', 'Experiment JSON'),
      help: t(
        '重新载入网架、功率与可用的调度条件',
        'Reload grid, timeline and available scheduling context',
      ),
      name: 'FeederScope.json',
      type: 'application/json',
      data: () => json(experiment(work.grid, work.timeline)),
    },
    {
      Icon: FileSpreadsheet,
      title: t('时段账本 CSV', 'Interval ledger CSV'),
      help: t('含小时内截断、功率平衡和收敛状态', 'Sub-hour events, power balance and convergence'),
      name: 'FeederScope-ledger.csv',
      type: 'text/csv',
      data: () => ledgerCSV(day),
    },
    {
      Icon: Route,
      title: t('支路明细 CSV', 'Branch flows CSV'),
      help: t('各节点电压、支路潮流及超限标志', 'Bus voltages, line flows and limit flags'),
      name: 'FeederScope-lines.csv',
      type: 'text/csv',
      data: () => branchCSV(day, work.grid),
    },
    {
      Icon: FileText,
      title: t('实验报告 HTML', 'Study report HTML'),
      help: t('独立报告，可用浏览器打印为 PDF', 'Standalone and ready for print or PDF'),
      name: 'FeederScope-report.html',
      type: 'text/html',
      data: () => report(work, day, t),
    },
  ]
  return (
    <>
      <div className="menu-list">
        {options.map(({ Icon, title, help, name, data, type }) => (
          <button key={name} onClick={() => download(name, data(), type)}>
            <Icon />
            <div>
              <b>{title}</b>
              <small>{help}</small>
            </div>
            <Download />
          </button>
        ))}
      </div>
      <p className="note">
        {t(
          '文件可能包含上游任务名、编号、用电与费率。分享前请检查内容。',
          'Files may include upstream job names, IDs, loads and tariffs. Review before sharing.',
        )}
      </p>
    </>
  )
}
export function Handoff({
  work,
  t,
  useLine,
  close,
}: {
  work: Work
  t: T
  useLine: () => void
  close: () => void
}) {
  const [state, set] = useState<'ready' | 'sending' | 'sent' | 'error'>('ready')
  const cap = importLimit(work.grid)
  const ok = canReturn(work.timeline)
  const original = work.timeline.context as { study?: { importCaps?: number[] } } | undefined
  const existing = original?.study?.importCaps
  const limits =
    cap && ok ? returnStudy(work.timeline, Array(24).fill(Math.min(1e9, cap.kw))) : null
  const online = isOnline()
  async function send() {
    if (!limits) return
    set('sending')
    try {
      await sendStudy(limits)
      set('sent')
    } catch {
      set('error')
    }
  }
  if (!cap || !ok)
    return (
      <>
        <div className="warning">
          <AlertTriangle />
          {!ok
            ? t('此曲线没有可复核的联合计划。', 'No verified joint plan is attached.')
            : t(
                '当前网架不能简化成单一购电上限。',
                'This grid cannot be reduced to one import limit.',
              )}
        </div>
        <p className="explain">
          {!ok
            ? t(
                '请载入 WattShift 完整计算结果或 PackReplay 回放。也可切换到内置的重排后算例。',
                'Use full WattShift results, a PackReplay archive or the replanned example.',
              )
            : t(
                '不同节点的电流方向可能相反。只在单支路、负荷功率因数为 1、光储与全部负荷位于末端时，才能推算这里使用的统一上限。',
                'Opposing branch flows can cancel at the meter. This return path requires one line, unity power factor, and all assets at its receiving end.',
              )}
        </p>
        <p className="note">
          {ok
            ? t(
                '切换为示例单支路时保留当前功率曲线，可撤销。',
                'Switching to the example line retains your timeline. Undo is available.',
              )
            : t(
                '切换算例会替换网架和曲线，可撤销。',
                'Loading the example replaces the grid and timeline. Undo is available.',
              )}
        </p>
        <div className="actions end">
          <button className="btn" onClick={close}>
            {t('取消', 'Cancel')}
          </button>
          <button className="btn primary" onClick={useLine}>
            {ok
              ? t('以单支路复算', 'Use a single line')
              : t('载入重排后算例', 'Use replanned demo')}
            <ChevronRight />
          </button>
        </div>
      </>
    )
  const caps = limits!.importCaps!
  const range = [Math.min(...caps), Math.max(...caps)]
  return (
    <>
      <div className="cap-head">
        <small>{t('受端净购电上限', 'Receiving-end import cap')}</small>
        <strong data-testid="cap">
          {fmt(range[0], 3)}
          {range[1] !== range[0] ? ' – ' + fmt(range[1], 3) : ''} kW
        </strong>
        <span>
          {cap.binding === 'current'
            ? t('线路电流限制', 'Current constraint')
            : t('末端电压限制', 'Voltage constraint')}{' '}
          · {t('24 个时段', '24 hours')}
        </span>
      </div>
      <p className="explain">
        {t(
          'WattShift 将按受端有功上限重新求解。该上限不含线路损耗，已向下取整到瓦。保留原有调度目标与电池边界。',
          'WattShift will solve again using the receiving-end limit. The cap excludes line losses and rounds down to whole watts. The objective and battery bounds are retained.',
        )}
      </p>
      {existing && (
        <p className="note">
          {t(
            '已逐时取现有限额与新限额中的较小值。',
            'The stricter of the old and new limits is retained each hour.',
          )}
        </p>
      )}
      <p className="note">
        {t(
          '限额文件使用 v2 格式，请用 WattShift 1.2 及以上版本打开。',
          'Import limits use the v2 format and require WattShift 1.2 or later.',
        )}
      </p>
      <p className="note">
        {t(
          '线上发送替换任务名和编号，保留用电、价格、碳排和约束。下载保留原任务标识。重排后请再经 PackReplay 验证，并将实际功率送回本站。',
          'Online transfers replace job labels and IDs, retaining load, rates, carbon and constraints. Downloads keep original identifiers. Recheck the new plan in PackReplay and return the delivered power here.',
        )}
      </p>
      {state === 'sent' && (
        <div role="status" className="positive">
          {t('已发送，请在 WattShift 预览确认。', 'Sent. Confirm the preview in WattShift.')}
        </div>
      )}
      {state === 'error' && (
        <div role="alert" className="warning">
          {t(
            '窗口被阻止或交接超时，请改用下载的 JSON。',
            'Popup blocked or timed out. Use the JSON file instead.',
          )}
        </div>
      )}
      {!online && <p className="note">{offlineBlurb(t)}</p>}
      <div className="actions end wrap">
        <button className="btn" onClick={() => download('WattShift-feeder.json', json(limits))}>
          <Download />
          {t('下载重排 JSON', 'Download replan JSON')}
        </button>
        {online && (
          <button className="btn primary" disabled={state === 'sending'} onClick={send}>
            <Send />
            {state === 'sending'
              ? t('正在发送', 'Sending')
              : t('发送到 WattShift', 'Send to WattShift')}
          </button>
        )}
      </div>
    </>
  )
}
export function received(timeline: Timeline, work: Work): Work {
  return { grid: work.grid, timeline: validateContext(readTimeline(timeline)), preset: null }
}
