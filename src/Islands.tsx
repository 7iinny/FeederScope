import { memo } from 'react'

/* The drawing is a projected one-line diagram, not a geographic basemap.
   One set of primitives keeps all equipment on the same ground plane. */
type Pt = [number, number, number]
type Face = [string, string, string]
const light: Face = ['#fcfdff', '#cad9ec', '#91a9ca']
const gray: Face = ['#e7f0fa', '#93a9c8', '#6582a7']
const blue: Face = ['#6099f9', '#3169db', '#2550ad']
const dark: Face = ['#60799c', '#3b5376', '#2a3e5f']
const glass: Face = ['#87c5ff', '#4c8ed9', '#3764aa']
const green: Face = ['#67ddb9', '#14ae8a', '#088575']
const n = (v: number) => Math.round(v * 100) / 100
function pt(x: number, y: number, z = 0) {
  return [n((x - y) * 0.92), n((x + y) * 0.45 - z)]
}
const poly = (...pts: Pt[]) => pts.map((p) => pt(...p).join(',')).join(' ')
function block(
  x: number,
  y: number,
  z: number,
  w: number,
  d: number,
  h: number,
  paint: Face = light,
  key?: number | string,
) {
  const u = x + w,
    v = y + d,
    k = z + h
  return (
    <g key={key} strokeLinejoin="round" strokeWidth={0.4}>
      <polygon
        points={poly([x, v, z], [u, v, z], [u, v, k], [x, v, k])}
        fill={paint[1]}
        stroke={paint[1]}
      />
      <polygon
        points={poly([u, y, z], [u, v, z], [u, v, k], [u, y, k])}
        fill={paint[2]}
        stroke={paint[2]}
      />
      <polygon
        points={poly([x, y, k], [u, y, k], [u, v, k], [x, v, k])}
        fill={paint[0]}
        stroke={paint[0]}
      />
    </g>
  )
}
const times = (l: number, render: (i: number) => React.ReactNode) =>
  Array.from({ length: l }, (_, i) => render(i))
function Tree({ x, y, h = 14 }: { x: number; y: number; h?: number }) {
  const [sx, sy] = pt(x, y, 0)
  return (
    <g transform={'translate(' + sx + ' ' + sy + ') scale(' + h / 16 + ')'}>
      <ellipse cx="2" cy="1" rx="6" ry="2.5" fill="#344a78" opacity=".19" />
      <path d="M0 0V-9" stroke="#507566" strokeWidth="1.7" />
      <path d="M-5 -8Q-6 -13 0 -21Q6 -14 5 -8Q5 -4 0 -4Q-5 -4 -5 -8" fill="#199675" />
      <path d="M0 -21 Q-6 -15 -5 -8 Q-4 -5 0 -4Z" fill="#48c99a" />
      <path d="M0 -21Q2 -14 1 -9L-4 -8Q-5 -12 0 -21" fill="#75d7a7" />
    </g>
  )
}
function Platform({
  w,
  d,
  active,
  alert,
  uid,
}: {
  uid: string
  w: number
  d: number
  active: boolean
  alert: boolean
}) {
  const x = -w / 2,
    y = -d / 2
  const base: Face = ['var(--pad-top)', 'var(--pad-left)', 'var(--pad-right)']
  return (
    <g>
      <polygon
        points={poly([x, y, -11], [-x, y, -11], [-x, -y, -11], [x, -y, -11])}
        transform="translate(0 4)"
        fill="var(--pad-shadow)"
        filter={'url(#' + uid + '-soft)'}
      />
      {active && (
        <polygon
          points={poly(
            [x - 7, y - 7, -6],
            [-x + 7, y - 7, -6],
            [-x + 7, -y + 7, -6],
            [x - 7, -y + 7, -6],
          )}
          fill="var(--map-focus)"
          fillOpacity=".09"
          stroke="var(--map-focus)"
          strokeLinejoin="round"
          strokeWidth="2"
        />
      )}
      {block(x, y, -8, w, d, 7, base)}
      {block(x, y, -3, w, d, 3, base)}
      {active && (
        <polygon
          points={poly([x, y, 0], [-x, y, 0], [-x, -y, 0], [x, -y, 0])}
          stroke="var(--map-focus)"
          strokeWidth="1.4"
          fill="none"
        />
      )}
      {alert && (
        <g stroke="var(--map-hot)" strokeWidth="2">
          <line x1={0} y1={(w + d) * 0.225 + 4} x2={-13} y2={(w + d) * 0.225 - 2} />
          <line x1={0} y1={(w + d) * 0.225 + 4} x2={13} y2={(w + d) * 0.225 - 2} />
        </g>
      )}
    </g>
  )
}
function Tower() {
  return (
    <g>
      {[-1, 1].flatMap((i) =>
        [-1, 1].map((j) => block(16 * i - 4, 16 * j - 4, 0, 8, 8, 4, gray, 'foot' + i + j)),
      )}
      <ellipse rx="24" ry="6.5" cx="7" cy="3" fill="#32476c" opacity=".13" />
      <g fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path
          d="M-28 -2L-11 -48L-7 -86L0 -113L7 -86L11 -48L28 -2M0 -16L5 -52L3 -91"
          stroke="#6783a9"
          strokeWidth="2.8"
        />
        <path
          d="M0 12L-3 -41L-2 -82L0 -113L7 -86L11 -48L28 -2M-28 -2L-11 -48L-7 -86"
          stroke="#3c5d84"
          strokeWidth="2.5"
        />
        <path
          d="M-28 -2L-3 -41L-7 -86M0 12L-11 -48L-2 -82L-11 -62L-3 -41L11 -48L-2 -82L7 -86L-7 -86L-2 -82L7 -68L-7 -67L7 -86M28 -2L-3 -41M0 12L11 -48L-11 -48M-19 -25L0 -16L19 -25M-20 -25L-3 -41L20 -25L-1 -14L-19 -25M-7 -86L1 -93L7 -86M-1 -14L-11 -48M-1 -14L11 -48"
          stroke="#4d6e92"
          strokeWidth="1.4"
        />
        <path d="M-26 -2L-10 -48L-6 -86L0 -112M1 9L-2 -41" stroke="#bfd1e8" strokeWidth=".9" />
        {[-87, -66, -46].map((y, i) => {
          const len = 27 + i * 4
          return (
            <g key={y} transform={'translate(0 ' + y + ') rotate(-9)'}>
              <path
                d={'M-' + len + ' 0L0 -11L' + len + ' 0L0 4Z'}
                fill="#e0eaf7"
                stroke="#456488"
                strokeWidth="1.5"
              />
              <path
                d={'M-' + len + ' 0H' + len + 'M-12 -4L-6 1L0 -10L7 2L12 -4'}
                stroke="#4d6b94"
                strokeWidth="1.3"
              />
              {[-1, 1].map((sign) => (
                <g key={sign} transform={'translate(' + sign * (len - 3) + ' 0)'}>
                  <path d="M0 1V12" stroke="#3e5778" strokeWidth="1.3" />
                  <path d="M-2.6 3H2.6M-2.6 6H2.6M-2.6 9H2.6" stroke="#3b80dc" strokeWidth="1.8" />
                </g>
              ))}
            </g>
          )
        })}
      </g>
      <path d="M-10 -72L-2 -64L-9 -58L-3 -52" fill="none" stroke="#477da8" strokeWidth=".8" />
      <Tree x={-22} y={5} h={13} />
      <Tree x={-12} y={21} h={20} />
      <Tree x={24} y={9} h={15} />
    </g>
  )
}
function Transformer() {
  return (
    <g>
      <Tree x={-30} y={-8} h={21} />
      <Tree x={-27} y={-18} h={16} />
      {block(-18, -21, 0, 34, 32, 4, dark)}
      {block(-17, -20, 4, 32, 30, 26, gray)}
      {times(10, (i) => block(-15 + 3 * i, 10, 6, 1.3, 4, 22, gray, i))}
      {times(8, (i) => block(15, -18 + 3.5 * i, 6, 4, 1.4, 22, dark, i))}
      {block(-19, -22, 30, 36, 34, 3, light)}
      {[-12, 0, 12].map((x) => (
        <g key={x}>
          {[-14, 0].map((y) => {
            const [px, py] = pt(x, y, 33)
            return (
              <g key={y} transform={'translate(' + px + ' ' + py + ')'}>
                <path d="M0 0V-19" stroke="#354d71" strokeWidth="2.5" />
                {times(5, (i) => (
                  <ellipse
                    key={i}
                    cy={-3 - i * 2.9}
                    rx="3.5"
                    ry="1.6"
                    fill={i === 4 ? '#4f8dd8' : '#345887'}
                    stroke="#dde8ff"
                    strokeWidth=".55"
                  />
                ))}
              </g>
            )
          })}
        </g>
      ))}
      {block(-28, 17, 0, 35, 10, 18, light)}
      {block(-28, 17, 17, 35, 10, 2.2, blue)}
      {times(3, (i) => block(-26 + i * 11, 27, 4, 9, 0.6, 11, gray, i))}
      {times(3, (i) => block(-25 + i * 11, 27.7, 10, 5, 0.5, 2, blue, i))}
      <Tree x={28} y={-8} h={16} />
      <Tree x={23} y={14} h={20} />
    </g>
  )
}
function Solar({ uid }: { uid: string }) {
  return (
    <g>
      <Tree x={-40} y={-18} h={20} />
      <Tree x={-42} y={0} h={12} />
      {times(3, (j) => (
        <g key={j}>
          {times(3, (i) => {
            const x = i * 26 - 36,
              y = j * 20 - 29
            const p = (u: number, v: number): Pt => [x + u * 24, y + v * 17, 13 - v * 8]
            return (
              <g key={i}>
                {block(x + 3, y + 6, 0, 2, 2, 10, dark)}
                {block(x + 19, y + 6, 0, 2, 2, 10, dark)}
                <polygon
                  points={poly(
                    [x + 2, y + 1, 0],
                    [x + 25, y + 1, 0],
                    [x + 25, y + 19, 0],
                    [x + 2, y + 19, 0],
                  )}
                  opacity=".19"
                  fill="#233764"
                />
                <polygon
                  points={poly(p(0, 0), p(1, 0), p(1, 1), p(0, 1))}
                  fill={'url(#' + uid + '-panel)'}
                  stroke="#263f73"
                  strokeWidth="1"
                />
                {times(4, (l) => (
                  <polyline
                    key={l}
                    points={poly(p(l / 4, 0), p(l / 4, 1))}
                    stroke="#8cceff"
                    strokeWidth=".5"
                  />
                ))}
                {times(3, (l) => (
                  <polyline
                    key={l}
                    points={poly(p(0, l / 3), p(1, l / 3))}
                    stroke="#9dd2ff"
                    strokeWidth=".6"
                  />
                ))}
              </g>
            )
          })}
        </g>
      ))}
      <Tree x={42} y={-16} h={14} />
      <Tree x={43} y={-6} h={19} />
    </g>
  )
}
function Fan({ x, y, z }: { x: number; y: number; z: number }) {
  const [a, b] = pt(x + 4, y + 4, z + 4)
  return (
    <g>
      {block(x, y, z, 8, 8, 4, gray)}
      <ellipse cx={a} cy={b} rx="3.8" ry="2" fill="#465f7d" stroke="#edf4ff" strokeWidth=".8" />
      <ellipse cx={a} cy={b} rx="1.2" ry=".8" fill="#afc5e1" />
    </g>
  )
}
function Server() {
  return (
    <g>
      <Tree x={-37} y={-8} h={19} />
      {block(-28, -28, 0, 58, 40, 3, gray)}
      {block(-27, -27, 3, 56, 38, 35, light)}
      {block(-26, -26, 13, 56, 38, 20, dark)}
      {times(7, (i) => block(-23 + i * 7.6, 12, 14, 5.8, 1, 18, blue, i))}
      {times(7, (i) => block(-23 + i * 7.6, 13, 16, 1, 1, 14, glass, i))}
      {times(5, (i) => block(30, -23 + i * 7, 14, 1, 5, 18, glass, i))}
      {block(-29, -29, 33, 61, 43, 4, blue)}
      {block(-29, -29, 37, 61, 43, 3, light)}
      {block(-25, -25, 40, 52, 35, 1, gray)}
      {block(-15, -19, 41, 37, 16, 1, light)}
      {times(3, (i) => (
        <Fan key={i} x={-12 + i * 11} y={-15} z={42} />
      ))}
      {block(-17, 0, 41, 18, 6, 3, light)}
      {block(-24, 12, 2, 14, 1.4, 9, dark)}
      <Tree x={37} y={-18} h={24} />
      <Tree x={38} y={-8} h={16} />
      <Tree x={31} y={23} h={13} />
    </g>
  )
}
function Office() {
  return (
    <g>
      <Tree x={-24} y={-18} h={22} />
      {block(-21, -21, 0, 39, 37, 6, gray)}
      {block(-19, -19, 6, 35, 33, 55, glass)}
      {times(6, (i) => block(-20, -20, 5 + i * 9, 37, 35, 2.8, light, i))}
      {times(4, (i) => block(-18 + 10 * i, 14, 7, 1.4, 1.5, 51, light, i))}
      {times(4, (i) => block(16, -18 + 9 * i, 7, 1.5, 1, 51, gray, i))}
      {block(-21, -21, 59, 39, 37, 4, light)}
      {block(-17, -17, 63, 31, 29, 1, gray)}
      {block(-12, -11, 64, 15, 14, 7, light)}
      <Fan x={6} y={0} z={64} />
      {block(-12, 16, 0, 19, 6, 11, light)}
      {block(-13, 15, 10, 21, 8, 2, blue)}
      {block(-9, 22, 0, 12, 1, 8, dark)}
      <Tree x={-19} y={19} h={16} />
      <Tree x={23} y={-13} h={22} />
      <Tree x={21} y={15} h={17} />
    </g>
  )
}
export function Rack() {
  const [x, y] = pt(0, 29, 9)
  return (
    <g>
      {block(-20, 15, 0, 40, 14, 2, dark)}
      {block(-20, 15, 2, 40, 14, 16, light)}
      {block(-20, 15, 16, 40, 14, 2.5, green)}
      {times(4, (i) => block(-18 + i * 5, 29.3, 5, 3.7, 0.3, 9, gray, i))}
      {block(5, 29, 3, 12, 0.5, 12, green)}
      <path
        transform={'translate(' + (x + 10) + ' ' + (y + 4) + ') skewY(25)'}
        d="M0 -5L-3 1H0L-1 5L4 -1H1L2 -5Z"
        fill="#fff"
      />
    </g>
  )
}
export const Island = memo(function Island({
  uid,
  kind,
  active,
  alert,
  battery = false,
}: {
  uid: string
  kind: 'tower' | 'transformer' | 'solar' | 'server' | 'office'
  active: boolean
  alert: boolean
  battery?: boolean
}) {
  const [w, d] = {
    tower: [74, 64],
    transformer: [75, 69],
    solar: [97, 67],
    server: [90, 73],
    office: [68, 63],
  }[kind]
  return (
    <g>
      <Platform uid={uid} w={w} d={d} active={active} alert={alert} />
      {kind === 'tower' ? (
        <Tower />
      ) : kind === 'transformer' ? (
        <Transformer />
      ) : kind === 'solar' ? (
        <Solar uid={uid} />
      ) : kind === 'server' ? (
        <Server />
      ) : (
        <Office />
      )}
      {battery && <Rack />}
    </g>
  )
})
