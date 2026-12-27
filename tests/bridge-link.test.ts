import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isOnline, openSource } from '../src/bridge/index.ts'
import { listen } from '../src/bridge/link.ts'

const origin = 'https://7iinny.github.io'
const peer = (path: string) => ({ location: new URL(path, origin), closed: false })
function sandbox(site: string) {
  const opener = peer('/WattShift/')
  const opened: ReturnType<typeof peer>[] = []
  const handlers = new Set<(event: unknown) => void>()
  let serial = 0
  const timers = new Map<number, () => void>()
  const self = {
    ...peer(site),
    opener,
    open: (url: string) => {
      const child = peer(url)
      opened.push(child)
      return child
    },
    addEventListener: (_: string, h: (e: unknown) => void) => handlers.add(h),
    removeEventListener: (_: string, h: (e: unknown) => void) => handlers.delete(h),
    setTimeout: (cb: () => void) => {
      timers.set(++serial, cb)
      return serial
    },
    clearTimeout: (id: number) => timers.delete(id),
  }
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window')
  Object.defineProperty(globalThis, 'window', { value: self, configurable: true })
  const restore = () => {
    if (previous) Object.defineProperty(globalThis, 'window', previous)
    else Reflect.deleteProperty(globalThis, 'window')
  }
  function offer(patch: Record<string, unknown> = {}) {
    const replies: string[] = []
    const port = {
      replies,
      closed: false,
      onmessage: null as null | ((event: { data: unknown }) => void),
      postMessage: (reply: string) => replies.push(reply),
      close: () => {
        port.closed = true
      },
    }
    const event = {
      source: opener,
      origin,
      data: { channel: 'FeederScope/1', from: 'wattshift', to: 'scope' },
      ports: [port],
      ...patch,
    }
    handlers.forEach((h) => h(event))
    return port
  }
  return { opener, self, opened, timers, restore, offer }
}

test('matching origin alone cannot offer a port, paths and the actual sender are checked twice', () => {
  const s = sandbox('/FeederScope/')
  const calls: unknown[] = []
  const stop = listen('scope', (from, value) => {
    calls.push([from, value])
  })
  try {
    assert.ok(isOnline())
    for (const bad of [
      { origin: 'https://7iinny.github.io.example.org' },
      { origin: 'null' },
      { source: null },
      { source: s.self },
      { source: peer('/WattShift/') },
      { ports: [] },
      { ports: [{}, {}] },
      { data: { channel: 'PackReplay/1', from: 'wattshift', to: 'scope' } },
      { data: { channel: 'FeederScope/1', from: 'replay', to: 'scope' } },
      { data: { channel: 'FeederScope/1', from: 'wattshift', to: 'lab' } },
      { data: { channel: 'FeederScope/1', from: 'constructor', to: 'scope' } },
    ])
      assert.deepEqual(s.offer(bad).replies, [])
    for (const path of [
      '/WattShift/x',
      '/WattShift-evil/',
      '/WattShift/index.html/',
      'https://example.com/WattShift/',
    ]) {
      s.opener.location = new URL(path, origin)
      assert.deepEqual(s.offer().replies, [])
    }
    s.opener.location = new URL('/WattShift/index.html', origin)
    const changed = s.offer()
    assert.deepEqual(changed.replies, ['ready'])
    s.opener.location = new URL('/other/', origin)
    changed.onmessage!({ data: 'ignored' })
    assert.equal(changed.closed, true)
    assert.deepEqual(calls, [])
    const child = openSource('lab')
    assert.equal(s.opened[0].location.href, origin + '/EnergyStorageLab/#lab')
    const accepted = s.offer({
      source: child,
      data: { channel: 'FeederScope/1', from: 'lab', to: 'scope' },
    })
    assert.deepEqual(calls, [])
    accepted.onmessage!({ data: 'demo' })
    assert.deepEqual(calls, [['lab', 'demo']])
    assert.deepEqual(accepted.replies, ['ready', 'accepted'])
    assert.equal(accepted.closed, true)
    s.opener.location = new URL('/WattShift/', origin)
    const cancelled = s.offer()
    stop()
    assert.equal(cancelled.closed, true)
    assert.equal(s.timers.size, 0)
    assert.deepEqual(s.offer().replies, [])
  } finally {
    stop()
    s.restore()
  }
})

test('scope hosting allows exact project paths and loopback origins, never file URLs', () => {
  const s = sandbox('/FeederScope/index.html')
  try {
    for (const url of [
      'https://7iinny.github.io/FeederScope/index.html',
      'http://127.0.0.1:5173/FeederScope/',
      'http://localhost/FeederScope/',
      'https://[::1]/FeederScope/',
    ]) {
      s.self.location = new URL(url)
      assert.equal(isOnline(), true)
    }
    for (const url of [
      'file:///FeederScope/index.html',
      'http://7iinny.github.io/FeederScope/',
      'https://example.org/FeederScope/',
      'https://7iinny.github.io/FeederScope/other',
      'http://localhost:5173/',
    ]) {
      s.self.location = new URL(url)
      assert.equal(isOnline(), false)
      assert.throws(() => openSource('lab'))
    }
  } finally {
    s.restore()
  }
})

test('legacy protocol cannot carry caps to an unaware replan receiver', () => {
  const s = sandbox('/WattShift/')
  const calls: unknown[] = []
  s.opener.location = new URL('/PackReplay/', origin)
  const stop = listen('wattshift', (_, value) => calls.push(value))
  try {
    const offer = (channel: string) =>
      s.offer({ data: { channel, from: 'replay', to: 'wattshift' } })
    const old = offer('PackReplay/1')
    const payload = { importCaps: Array(24).fill(42) }
    old.onmessage!({ data: payload })
    assert.deepEqual(old.replies, ['ready', 'rejected'])
    assert.deepEqual(calls, [])
    const current = offer('FeederScope/1')
    current.onmessage!({ data: payload })
    assert.deepEqual(current.replies, ['ready', 'accepted'])
    assert.deepEqual(calls, [payload])
  } finally {
    stop()
    s.restore()
  }
})
