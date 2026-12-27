import type { Timeline } from '../types.ts'
import { archive, delivered, joint, planned } from './dispatch.ts'
import { labCSV, labDispatch, labProfile } from './lab.ts'
import { agrees, array, number, parseDispatch, parseStudy, record } from './plan.ts'
import { isHosted, listen, openSite, transfer } from './link.ts'
import type { Dispatch, Study } from './types.ts'

export type { Study } from './types.ts'
export type Peer = 'lab' | 'wattshift' | 'replay'

/** Files retain valid job labels. Rebuild all public input fields from a
 * whitelist, discard unrelated metadata and reject unsupported versions. */
export function parseFile(text: string): Timeline {
  if (
    typeof text !== 'string' ||
    text.length > 8_388_608 ||
    new TextEncoder().encode(text).length > 8_388_608
  )
    throw Error('文件上限为 8 MiB。')
  const body = text.trim()
  if (!body.startsWith('{')) return labCSV(body)
  let parsed: unknown
  try {
    parsed = JSON.parse(body)
  } catch {
    throw Error('JSON 内容无法解析。')
  }
  const value = record(parsed)
  if (value.kind === 'PackReplay') return archive(value)
  if (value.kind === 'EnergyStorageLab-dispatch') return labDispatch(value)
  if (value.kind !== undefined) throw Error('请导入上游计划文件。')
  if ('lab' in value) return labProfile(value)
  return joint(value)
}

/** Recheck that the dispatch context embedded in a saved FeederScope study
 * really describes this timeline. It must never replace unrelated user data. */
function checked(timeline: Timeline): Dispatch {
  if (!['wattshift', 'packreplay', 'demo'].includes(timeline.source))
    throw Error('此来源没有可重排的联合计划。')
  const plan = parseDispatch(timeline.context)
  const basis = timeline.source === 'packreplay' ? delivered(plan) : planned(plan)
  if (timeline.capacityKWh !== undefined)
    agrees(timeline.capacityKWh, plan.study.scenario.battery.capacity, '电池容量')
  if (!Array.isArray(timeline.segments) || basis.length !== timeline.segments.length)
    throw Error('时段数与调度上下文不符。')
  for (const [i, s] of basis.entries()) {
    const actual = timeline.segments[i]
    if (!actual || Boolean(actual.clipped) !== Boolean(s.clipped))
      throw Error('截断标记与调度上下文不符。')
    for (const key of ['start', 'end', 'load', 'pv', 'charge', 'discharge'] as const)
      agrees(actual[key], s[key], key)
    agrees(actual.availablePv ?? actual.pv, s.availablePv ?? s.pv, '可用光伏')
  }
  return plan
}

export function validateContext(timeline: Timeline): Timeline {
  return timeline.context === undefined ? timeline : { ...timeline, context: checked(timeline) }
}

export function canReturn(timeline: Timeline): boolean {
  if (timeline.context === undefined) return false
  try {
    checked(timeline)
    return true
  } catch {
    return false
  }
}

export function returnStudy(timeline: Timeline, caps: number[]): Study & { version: 2 } {
  const { study } = checked(timeline)
  const importCaps = array(caps, 24, '园区购电上限').map((v, h) =>
    Math.min(number(v, 0, 1e9, '园区购电上限'), study.importCaps?.[h] ?? Infinity),
  )
  return { ...study, importCaps, version: 2 }
}

function anonymous(study: Study) {
  study.jobs.forEach((job, i) => {
    job.id = 'job-' + (i + 1)
    job.name = 'Job ' + (i + 1)
  })
}

export function parseTransfer(from: Peer, payload: unknown): Timeline {
  if (from === 'lab') return labDispatch(payload)
  if (from !== 'wattshift' && from !== 'replay') throw Error('无法识别发送方。')
  const value = record(payload)
  if (from === 'wattshift' && value.kind !== undefined) throw Error('请发送 WattShift 联合计划。')
  const timeline = from === 'wattshift' ? joint(value) : archive(value)
  anonymous((timeline.context as Dispatch).study)
  return timeline
}

export const isOnline = () => isHosted('scope')
export function openSource(peer: Peer): Window {
  if (peer !== 'lab' && peer !== 'wattshift' && peer !== 'replay') throw Error('无法识别来源。')
  return openSite('scope', peer)
}

export function listenScope(
  accept: (timeline: Timeline) => void,
  onError?: (error: unknown) => void,
): () => void {
  return listen('scope', (from, payload) => {
    try {
      if (from === 'scope') throw Error('无法识别发送方。')
      accept(parseTransfer(from, payload))
    } catch (error) {
      onError?.(error)
      throw error
    }
  })
}

export async function sendStudy(study: Study): Promise<void> {
  const clean = parseStudy(study)
  if (!clean.importCaps) throw Error('缺少 24 小时购电上限。')
  anonymous(clean)
  await transfer('scope', 'wattshift', { ...clean, version: 2 })
}
