import type { T } from './base.ts'
import { fmt, boundary, busStatus } from './base.ts'
import { at, type Day } from './core/study.ts'
import { additionalIssues, firstAdditional } from './core/compare.ts'
import { LocateFixed } from 'lucide-react'

export function Impact({
  t,
  base,
  changed,
  minute,
  seek,
}: {
  t: T
  base: Day
  changed: Day
  minute: number
  seek: (m: number) => void
}) {
  const baseline = at(base, minute),
    altered = at(changed, minute)
  const added = additionalIssues(baseline, altered)
  const earliest = firstAdditional(base, changed)
  return (
    <section className="panel impact">
      <div className="panel-top ledger-head">
        <h2>
          {t('支路变化', 'Branch changes')} · {boundary(altered.segment.start)}–
          {boundary(altered.segment.end)}
        </h2>
        {earliest.minute != null ? (
          <button className="small-link" onClick={() => seek(earliest.minute!)}>
            <LocateFixed />
            {earliest.incomplete
              ? t('已确认的新增越限', 'First confirmed flag')
              : t('首个新增越限', 'First new flag')}{' '}
            · {boundary(earliest.minute)}
          </button>
        ) : (
          <span className="note">
            {earliest.incomplete
              ? t('有未求解时段', 'Incomplete intervals')
              : t('全天未新增越限', 'No new violations')}
          </span>
        )}
      </div>
      {added === null ? (
        <p className="warning">
          {t(
            '此段至少有一组未收敛，不能比较。',
            'At least one case failed to converge here. No comparison is possible.',
          )}
        </p>
      ) : (
        <>
          <div
            className="scroll"
            tabIndex={0}
            role="region"
            aria-label={t('支路变化对比', 'Branch changes')}
          >
            <table>
              <thead>
                <tr>
                  {[
                    t('节点', 'Bus'),
                    t('原电压', 'Base V'),
                    t('扰动后电压', 'Stressed V'),
                    t('电压变化', 'Δ voltage'),
                    t('原负载率', 'Base load'),
                    t('扰动后负载率', 'Stressed load'),
                    t('新增越限', 'New flags'),
                  ].map((s) => (
                    <th key={s}>{s}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {altered.flow!.nodes.map((b) => {
                  const a = baseline.flow!.nodes.find((n) => n.id === b.id)!
                  const issue = added.find((row) => row.id === b.id)
                  const delta = b.voltageV - a.voltageV
                  return (
                    <tr key={b.id} className={issue ? 'marked' : ''}>
                      <td>{b.id}</td>
                      <td>{fmt(a.voltageV)} V</td>
                      <td>{fmt(b.voltageV)} V</td>
                      <td>
                        {delta >= 0.005 ? '+' : ''}
                        {fmt(delta)} V
                      </td>
                      <td>{fmt(a.loadingPct, 1)}%</td>
                      <td>{fmt(b.loadingPct, 1)}%</td>
                      <td className={issue ? 'orange' : ''}>
                        {issue ? busStatus({ ...b, ...issue }, t) : '—'}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <p className="ledger-hint bottom">
            {t(
              '每段与同一时刻的原曲线比较。已存在的越限不会重复记为新增。多条线路在同一时段越限，全天统计只累计一次。',
              'Each branch is compared with the same baseline interval. Existing flags are excluded from new flags. Daily duration counts simultaneous violations only once.',
            )}
          </p>
        </>
      )}
    </section>
  )
}
