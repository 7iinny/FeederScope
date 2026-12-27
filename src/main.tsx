import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Activity,
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  Download,
  FlaskConical,
  GitFork,
  Github,
  Moon,
  Network,
  Redo2,
  RotateCcw,
  Sun,
  Table2,
  Undo2,
  Unplug,
  X,
  Factory,
} from 'lucide-react'

import { Dashboard, FlowDetails } from './Dashboard.tsx'
import { Feeder } from './Feeder.tsx'
import { Editor } from './Editor.tsx'
import { Experiments } from './Experiments.tsx'
import { Ledger } from './Ledger.tsx'
import { Guide } from './Guide.tsx'
import { Dialog, Intake, Preview, Exporter, Handoff, received } from './Exchange.tsx'
import { at, runDay } from './core/study.ts'
import { listenScope, canReturn } from './bridge/index.ts'
import {
  type Work,
  type Page,
  type Lab,
  type Locale,
  type Preset,
  initial,
  seed,
  pages,
  labs,
  presets,
  repo,
  planName,
  getStorage,
  setStorage,
  translate,
  originName,
  errorText,
  fmt,
  clamp,
  lastMinute,
  changeGrid,
} from './base.ts'
import './styles.css'
import './sections.css'
import './responsive.css'
import './heat.css'

const mark = document.querySelector<HTMLLinkElement>('link[rel="icon"]')!.href
const search = new URLSearchParams(location.search)
function option<T extends string>(value: string | null, choices: readonly T[], fallback: T): T {
  return choices.find((x) => x === value) ?? fallback
}
const initialPreset = option(search.get('case'), presets, 'campus')
const parsePage = () => option(location.hash.slice(1), pages, 'flow')
const sampleTime = (p: Preset) => (p === 'campus' ? 660 : p === 'original' ? 17 * 60 + 57 : 1080)
const bestNode = (w: Work) => w.grid.nodes.find((n) => n.id === 'B3')?.id ?? w.grid.nodes[0].id
const startTime = () => {
  const text = search.get('at') ?? ''
  if (!/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(text)) return sampleTime(initialPreset)
  const [h, m, s = 0] = text.split(':').map(Number)
  return h * 60 + m + s / 60
}
type Modal = 'data' | 'export' | 'preview' | 'error' | 'handoff' | 'detail' | 'map' | 'case'
type Snapshot = { work: Work; minute: number; node: string }
function App() {
  const [lang, language] = useState<Locale>(() =>
    option(search.get('lang') ?? getStorage('lang'), ['zh', 'en'], 'zh'),
  )
  const t = translate(lang)
  const [dark, shade] = useState(() => (search.get('theme') ?? getStorage('theme')) === 'dark')
  const [page, pageTo] = useState<Page>(parsePage)
  const [lab, chooseLab] = useState<Lab>(() => option(search.get('lab'), labs, 'split'))
  const [work, setWork] = useState<Work>(() => initial(initialPreset))
  const [node, pick] = useState(() => bestNode(work))
  const [minute, seek] = useState(() =>
    parsePage() === 'experiments' && !search.has('at')
      ? lab === 'split'
        ? 1080
        : lab === 'shock'
          ? 660
          : startTime()
      : startTime(),
  )
  const [speed, changeSpeed] = useState(1)
  const [live, play] = useState(false)
  const [modal, setModal] = useState<Modal | null>(null)
  const [pending, queue] = useState<Work | null>(null)
  const [warning, warn] = useState('')
  const [dirty, markDirty] = useState(false)
  const [past, back] = useState<Snapshot[]>([])
  const [future, forward] = useState<Snapshot[]>([])
  const [info, note] = useState('')
  const modalOpener = useRef<HTMLElement | null>(null)
  const lastModal = useRef<Modal | null>(null)
  const workRef = useRef(work)
  workRef.current = work
  const dirtyRef = useRef(dirty)
  dirtyRef.current = dirty
  const fromPage = useRef(page)
  const day = useMemo(() => runDay(work.grid, work.timeline), [work])
  const row = at(day, minute)
  const modalTitle = {
    data: t('接入数据', 'Connect data'),
    export: t('导出实验', 'Export study'),
    preview: t('载入预览', 'Import preview'),
    error: t('无法载入', 'Unable to load'),
    handoff: t('交回 WattShift', 'Return to WattShift'),
    detail: t('计算详情', 'Flow details'),
    map: t('配电网络', 'Network'),
    case: t('切换算例', 'Select a case'),
  }
  const nav = {
    flow: t('潮流工作台', 'Power flow'),
    network: t('网络编辑', 'Network'),
    experiments: t('对照实验', 'Experiments'),
    ledger: t('时段账本', 'Ledger'),
    guide: t('实验手册', 'Guide'),
  }
  const title = page === 'flow' ? t('配电网潮流', 'Feeder power flow') : nav[page]
  const open = useCallback((v: Modal) => {
    play(false)
    if (!lastModal.current)
      modalOpener.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null
    lastModal.current = v
    setModal(v)
  }, [])
  function close() {
    setModal(null)
    queue(null)
    lastModal.current = null
    const trigger = modalOpener.current
    requestAnimationFrame(() => {
      if (!lastModal.current && trigger?.isConnected) trigger.focus({ preventScroll: true })
    })
  }
  function point(m: number, id?: string) {
    play(false)
    seek(clamp(m, 0, lastMinute))
    if (id && work.grid.nodes.some((n) => n.id === id)) pick(id)
  }
  function leaveDraft() {
    return (
      !dirtyRef.current ||
      window.confirm(
        t(
          '离开后会丢弃尚未应用的网架编辑。继续吗？',
          'Leave and discard the unapplied grid changes?',
        ),
      )
    )
  }
  function go(next: Page, force = false) {
    if (next !== page && !force && !leaveDraft()) return
    if (modal) close()
    play(false)
    fromPage.current = next
    pageTo(next)
    if (location.hash !== '#' + next) location.hash = next
    window.scrollTo({ top: 0 })
  }
  function snapshot() {
    return { work, minute, node }
  }
  function restore(x: Snapshot, keepDialog = false) {
    markDirty(false)
    setWork(x.work)
    seek(x.minute)
    pick(x.node)
    if (!keepDialog) go('flow', true)
  }
  function apply(next: Work, m = minute, id = bestNode(next), keepDialog = false) {
    back([...past, snapshot()].slice(-30))
    forward([])
    restore(
      {
        work: next,
        minute: m,
        node: next.grid.nodes.some((b) => b.id === id) ? id : bestNode(next),
      },
      keepDialog,
    )
    note(t('已载入，可撤销', 'Loaded. Undo is available.'))
  }
  function undo() {
    if (!past.length || !leaveDraft()) return
    forward([snapshot(), ...future])
    back(past.slice(0, -1))
    restore(past.at(-1)!)
    note(t('已撤销', 'Undone'))
  }
  function redo() {
    if (!future.length || !leaveDraft()) return
    back([...past, snapshot()])
    forward(future.slice(1))
    restore(future[0])
    note(t('已重做', 'Redone'))
  }
  function loadCase(p: Preset) {
    if (leaveDraft()) apply(initial(p), sampleTime(p))
  }
  function launch(target: Lab | 'case' | 'network') {
    if (target === 'case') {
      loadCase('campus')
      return
    }
    if (target === 'network') {
      go('network')
      return
    }
    chooseLab(target)
    go('experiments')
    if (target === 'split') seek(1080)
    else if (target === 'shock') seek(660)
  }
  function preview(x: Work) {
    queue(x)
    open('preview')
  }
  useEffect(() => {
    const callback = () => {
      const next = parsePage()
      if (fromPage.current === next) return
      if (
        dirtyRef.current &&
        !window.confirm(t('丢弃尚未应用的网架编辑？', 'Discard unapplied grid changes?'))
      ) {
        history.replaceState(null, '', '#' + fromPage.current)
        return
      }
      fromPage.current = next
      pageTo(next)
      play(false)
      if (lastModal.current) close()
      window.scrollTo({ top: 0 })
    }
    window.addEventListener('hashchange', callback)
    return () => window.removeEventListener('hashchange', callback)
  }, [lang])
  useEffect(
    () =>
      listenScope(
        (incoming) => {
          try {
            preview(received(incoming, workRef.current))
          } catch (e) {
            warn(errorText(e, t))
            open('error')
          }
        },
        (e) => {
          warn(errorText(e, t))
          open('error')
        },
      ),
    [lang, open],
  )
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en'
    document.title = 'FeederScope · ' + title
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', dark ? '#10151f' : '#f4f6fa')
  }, [dark, lang, title])
  useEffect(() => {
    if (!info) return
    const timeout = setTimeout(() => note(''), 3000)
    return () => clearTimeout(timeout)
  }, [info])
  useEffect(() => {
    if (!live) return
    let last = performance.now()
    const timer = setInterval(() => {
      const now = performance.now()
      const dt = Math.min(250, now - last)
      last = now
      seek((m) => (m + dt * 0.03 * speed) % 1440)
    }, 70)
    return () => clearInterval(timer)
  }, [live, speed])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        lastModal.current ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement ||
        e.target instanceof HTMLTextAreaElement
      )
        return
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        if (e.shiftKey) redo()
        else undo()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  const showCase = page !== 'guide'
  const edited = work.preset && JSON.stringify(work.grid) !== JSON.stringify(seed[work.preset].grid)
  const label = work.preset
    ? edited
      ? t('自定义网架', 'Custom grid')
      : planName(work.preset, t)
    : work.timeline.label
  return (
    <>
      <a
        className="skip"
        href="#workspace"
        onClick={(e) => {
          e.preventDefault()
          document.getElementById('workspace')?.focus()
        }}
      >
        {t('跳至内容', 'Skip to content')}
      </a>
      <header className="topbar">
        <div className="page-wrap header-content">
          <a
            className="wordmark"
            href="#flow"
            onClick={(e) => {
              e.preventDefault()
              go('flow')
            }}
          >
            <img src={mark} width="35" height="35" alt="" />
            <span>
              Feeder<b>Scope</b>
            </span>
          </a>
          <nav aria-label={t('实验导航', 'Experiments')}>
            {pages.map((k, i) => {
              const Icon = [Activity, GitFork, FlaskConical, Table2, BookOpen][i]
              return (
                <a
                  href={'#' + k}
                  key={k}
                  onClick={(e) => {
                    if (!e.metaKey && !e.ctrlKey) {
                      e.preventDefault()
                      go(k)
                    }
                  }}
                  aria-current={page === k ? 'page' : undefined}
                >
                  <Icon />
                  {nav[k]}
                </a>
              )
            })}
          </nav>
          <div className="tools">
            <button
              className="icon lang"
              aria-label={t('EN · Switch to English', '中文 · 切换至中文')}
              onClick={() => {
                const v = lang === 'zh' ? 'en' : 'zh'
                language(v)
                setStorage('lang', v)
              }}
            >
              {t('EN', '中')}
            </button>
            <button
              className="icon"
              aria-label={t('切换主题', 'Toggle theme')}
              onClick={() => {
                shade(!dark)
                setStorage('theme', !dark ? 'dark' : 'light')
              }}
            >
              {dark ? <Sun /> : <Moon />}
            </button>
            <a className="icon" href={repo} aria-label="GitHub" rel="noreferrer" target="_blank">
              <Github />
            </a>
          </div>
        </div>
      </header>
      <main id="workspace" className="page-wrap" tabIndex={-1}>
        <div className="action-bar">
          <div className="action-left">
            <h1>{title}</h1>
            {showCase && (
              <button
                className="case-select"
                title={label}
                aria-label={t('切换算例', 'Select case') + ' · ' + label}
                onClick={() => open('case')}
              >
                <Factory />
                <span>{label}</span>
                <ChevronDown />
              </button>
            )}
          </div>
          <div className="actions global-actions">
            <div className="revisions">
              <button
                className="icon"
                disabled={!past.length}
                title={t('撤销', 'Undo')}
                aria-label={t('撤销', 'Undo')}
                onClick={undo}
              >
                <Undo2 />
              </button>
              <button
                className="icon"
                disabled={!future.length}
                title={t('重做', 'Redo')}
                aria-label={t('重做', 'Redo')}
                onClick={redo}
              >
                <Redo2 />
              </button>
              <button
                className="icon"
                title={t('重置算例', 'Reset case')}
                aria-label={t('重置算例', 'Reset case')}
                onClick={() => loadCase(work.preset ?? initialPreset)}
              >
                <RotateCcw />
              </button>
            </div>
            <button className="btn" onClick={() => open('data')}>
              <Unplug />
              {t('接入数据', 'Connect data')}
            </button>
            <button className="btn primary" onClick={() => open('export')}>
              <Download />
              {t('导出实验', 'Export study')}
            </button>
          </div>
        </div>
        {page === 'flow' && (
          <div className="subtitle">
            <span>
              <i className="ready-dot" />
              {originName(work.timeline, t)}
            </span>
            <span>
              {work.grid.voltageV} V · {t('三相平衡', 'Balanced three-phase')}
            </span>
            <span>
              {work.grid.nodes.length}{' '}
              {t('条支路', work.grid.nodes.length === 1 ? 'branch' : 'branches')}
            </span>
            {work.timeline.capacityKWh != null && (
              <span>
                {t('储能', 'Storage')} {+fmt(work.timeline.capacityKWh, 4)} kWh
              </span>
            )}
            <span>
              {t('参考范围', 'Voltage band')} {work.grid.floorPct}–{work.grid.ceilPct}%
            </span>
          </div>
        )}
        {page === 'flow' && (
          <Dashboard
            day={day}
            t={t}
            work={work}
            node={node}
            pick={(id) => {
              if (work.grid.nodes.some((n) => n.id === id)) pick(id)
            }}
            point={point}
            minute={minute}
            live={live}
            play={play}
            speed={speed}
            changeSpeed={changeSpeed}
            edit={() => go('network')}
            detail={() => open('detail')}
            zoomMap={() => open('map')}
            review={() => open('handoff')}
            ledger={() => go('ledger')}
          />
        )}
        {page === 'network' && (
          <Editor t={t} node={node} work={work} minute={minute} apply={apply} dirty={markDirty} />
        )}
        {page === 'experiments' && (
          <Experiments
            t={t}
            work={work}
            node={node}
            minute={minute}
            setTime={point}
            lab={lab}
            change={(key) => {
              chooseLab(key)
              if (key === 'split') point(1080)
              if (key === 'shock') point(660)
            }}
            apply={apply}
          />
        )}
        {page === 'ledger' && (
          <Ledger
            t={t}
            work={work}
            node={node}
            day={day}
            minute={minute}
            point={point}
            open={(m, id) => {
              point(m, id)
              go('flow')
            }}
          />
        )}
        {page === 'guide' && <Guide t={t} launch={launch} />}
      </main>
      <footer className="page-wrap">
        <span>FeederScope v1.0.0</span>
        <span>
          {t(
            '教学仿真 · 限值为实验参数 · 计算在本机完成',
            'Educational model · User-defined limits · Computed locally',
          )}
        </span>
        <a href={repo + '/blob/main/docs/flow.md'} rel="noreferrer" target="_blank">
          {t('模型说明', 'Model notes')}
          <ArrowRight />
        </a>
      </footer>
      {modal && (
        <Dialog key={modal} t={t} title={modalTitle[modal]} close={close} wide={modal === 'map'}>
          {modal === 'case' && (
            <>
              <p className="explain">
                {t(
                  '每个算例包含网架和一天的功率曲线。切换后可以撤销。',
                  'Each case includes a grid and a full day of power data. Switching can be undone.',
                )}
              </p>
              <div className="menu-list">
                {presets.map((id, i) => (
                  <button key={id} onClick={() => loadCase(id)}>
                    <Network />
                    <div>
                      <b>{planName(id, t)}</b>
                      <small>
                        {
                          [
                            t(
                              '四条支路 · 11 点光伏反送与线路过载',
                              'Four lines · Reverse flow at 11:00',
                            ),
                            t(
                              '单条线路 · 按 PackReplay 截断时刻分段',
                              'Single line · PackReplay interruptions',
                            ),
                            t(
                              '单条线路 · 可交回 WattShift 重排',
                              'Single line · Return to WattShift',
                            ),
                            t(
                              '单条线路 · 等电量、同价的手动对照',
                              'Single line · Equal energy and cost',
                            ),
                          ][i]
                        }
                      </small>
                    </div>
                    {work.preset === id && !edited ? <Check /> : <ArrowRight />}
                  </button>
                ))}
              </div>
            </>
          )}
          {modal === 'data' && <Intake work={work} t={t} preview={preview} />}
          {modal === 'preview' && pending && (
            <Preview
              t={t}
              pending={pending}
              choosable={pending.grid === work.grid}
              close={close}
              accept={(next) => {
                if (leaveDraft()) apply(next, minute)
              }}
            />
          )}
          {modal === 'error' && (
            <p className="warning" role="alert">
              {warning}
            </p>
          )}
          {modal === 'export' && (
            <>
              {page === 'experiments' && (
                <p className="note">
                  {t(
                    '这里导出工作台的当前方案。要保留对照组，请先在实验中应用所选方案，或直接下载对照数据。',
                    'These exports use the workbench case. Apply a scenario first or download the comparison in the experiment.',
                  )}
                </p>
              )}
              {dirty && (
                <p className="warning">
                  {t(
                    '导出的是已应用的网架。请先应用未保存的编辑。',
                    'Exports use the applied grid. Apply pending edits first.',
                  )}
                </p>
              )}
              <Exporter work={work} t={t} day={day} />
            </>
          )}
          {modal === 'handoff' && (
            <Handoff
              work={work}
              t={t}
              close={close}
              useLine={() => {
                if (canReturn(work.timeline))
                  apply(changeGrid(work, seed.studio.grid), minute, 'B1', true)
                else apply(initial('studio'), 1080, 'B1', true)
              }}
            />
          )}
          {modal === 'detail' && <FlowDetails t={t} row={row} id={node} grid={work.grid} />}
          {modal === 'map' && (
            <Feeder
              expanded
              minute={minute}
              t={t}
              grid={work.grid}
              flow={row.flow}
              selected={node}
              onSelect={pick}
            />
          )}
        </Dialog>
      )}
      {info && (
        <div className="toast" role="status">
          <Check />
          {info}
          <button aria-label={t('关闭提示', 'Dismiss')} onClick={() => note('')}>
            <X />
          </button>
        </div>
      )}
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
