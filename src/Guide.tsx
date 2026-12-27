import {
  FlaskConical,
  ArrowUpRight,
  ArrowRight,
  BookOpenCheck,
  FileCode2,
  Github,
  Download,
  BookMarked,
} from 'lucide-react'
import { type Lab, type T, repo, fileBase, curriculum } from './base.ts'
export function Guide({ t, launch }: { t: T; launch: (lab: Lab | 'case' | 'network') => void }) {
  const lessons = [
    [
      'case',
      t('园区净需求为零，线路为何过载？', 'Can a balanced site still overload a branch?'),
      t('工程图学 · Python程序设计', 'Engineering drawing · Python'),
      t(
        '回到 11 点的光储算力园区。用 192 − 167 − 25 算净需求，再查看 B2 的送端有功与 B3 的支路电流。',
        'Open the park at 11:00. Compute 192 − 167 − 25, then compare B2 sending power and the current entering B3.',
      ),
    ],
    [
      'network',
      t('多一段电缆会改变什么？', 'What changes when cable impedance rises?'),
      t('电工电子学及实验 · 电网络分析', 'Electronics lab · Network analysis'),
      t(
        '记录改动前后的电压和电流。只调每相电阻，以 3I²R 复算一条支路的三相损耗。',
        'Vary only line resistance. Record voltage and current and compute three-phase loss as 3I²R.',
      ),
    ],
    [
      'solver',
      t('潮流迭代为什么需要停止条件？', 'When should the iteration stop?'),
      t('线性代数（甲） · 计算方法', 'Linear algebra · Numerical methods'),
      t(
        '从一个 400 V 电源出发，追踪前推回代的每一轮，再与课堂包中独立的牛顿法比较。',
        'Trace successive voltage updates, then compare with the independent Newton solver in the study kit.',
      ),
    ],
    [
      'split',
      t('同价放电能否改善末端电压？', 'Can shifting a discharge improve voltage?'),
      t('电力储能技术 · 电力系统稳态分析', 'Power storage · Steady-state analysis'),
      t(
        '固定 73.77 kWh 近似放电量，比较 17 至 20 点的电压与全天最低电压。用逐时账本检查 21 点。',
        'Hold discharge near 73.77 kWh. Compare the evening interval with the daily minimum, including 21:00.',
      ),
    ],
    [
      'site',
      t('电池接在上游还是末端？', 'Place the battery near the source or load?'),
      t('储能原理 · 科研训练基础', 'Storage principles · Research training'),
      t(
        '固定网架和指令，只移动储能接入点。记录越限时长、全天线损和无法求解的时段。',
        'Move only the connection point. Record violations, losses and any failed intervals.',
      ),
    ],
    [
      'shock',
      t('光伏下降时，哪段线路需要复查？', 'Which branch is affected by a drop in PV?'),
      t('智能电网系统基础 · 能源工程伦理与管理', 'Smart grids · Engineering ethics'),
      t(
        '改变日照或负荷，分清稳态试验、原始调度和实际设备保护的区别。',
        'Vary PV or load. Identify the limits of a steady-state scenario and the role of hardware protection.',
      ),
    ],
  ] as const
  return (
    <div className="stack guide">
      <section className="panel pad guide-title">
        <div className="question">
          <span>FeederScope · 01–06</span>
          <h2>{t('从功率平衡到支路潮流', 'From energy balance to branch flows')}</h2>
          <p>
            {t(
              '按浙江大学 2026 级储能科学与工程培养方案自拟。电网络分析、电力系统稳态分析和智能电网系统基础属于电储方向。下列内容供自主练习，实际课程安排以学校为准。',
              'Independent exercises informed by the 2026 Energy Storage Science and Engineering curriculum at Zhejiang University. Network analysis, steady-state analysis and smart grids are on the electrical track.',
            )}
          </p>
        </div>
        <a className="btn" href={curriculum} target="_blank" rel="noreferrer">
          {t('查看培养方案', 'View curriculum')}
          <ArrowUpRight />
        </a>
      </section>
      <div className="lesson-grid">
        {lessons.map(([target, q, course, task], i) => (
          <article key={target} className="panel pad lesson">
            <div className="lesson-meta">
              <span>0{i + 1}</span>
              {course}
            </div>
            <h3>{q}</h3>
            <p>{task}</p>
            <button className="small-link" onClick={() => launch(target)}>
              {t('进入实验', 'Try it')}
              <ArrowRight />
            </button>
          </article>
        ))}
      </div>
      <section className="panel pad stack">
        <div className="panel-title">
          <BookOpenCheck size={18} />
          <h2>{t('读懂计算边界', 'Model boundaries')}</h2>
        </div>
        <div className="two-cols">
          <div>
            <h3>{t('平衡三相辐射网', 'Balanced radial network')}</h3>
            <p>
              {t(
                '固定电源线电压。每条支路用每相串联阻抗表示，所有设备处于同一折算电压侧。负荷取恒 P、Q，光伏与储能单位功率因数。配电站图标指示节点，未单独模拟变压器分接头。',
                'One fixed-voltage source, one equivalent voltage level and a series impedance per phase. Loads are constant PQ, PV and storage operate at unity power factor. A substation symbol does not model transformer taps.',
              )}
            </p>
          </div>
          <div>
            <h3>{t('看全精度与时长', 'Precision and duration')}</h3>
            <p>
              {t(
                '功率在相邻事件间保持不变。电量按真实时长积分，越限按未舍入数值判定。多条线路同时越限只计一段时长。未收敛的区间状态未知。',
                'Power is constant between events. Energy uses actual interval length. Flags use unrounded values. Simultaneous events count once. Unresolved intervals have unknown status.',
              )}
            </p>
          </div>
          <div>
            <h3>{t('跨项目交接', 'Four-project workflow')}</h3>
            <p>
              {t(
                '从 EnergyStorageLab 获取园区与光伏数据，从 WattShift 获取联合计划，从 PackReplay 载入执行结果。符合条件的单线网架可以把购电上限交回 WattShift。重排后还需按原组参数复验。',
                'Import the site from EnergyStorageLab, a plan from WattShift or actual commands from PackReplay. Return an eligible receiving-end cap to WattShift, replan and verify again.',
              )}
            </p>
          </div>
          <div>
            <h3>{t('研究用途', 'Research scope')}</h3>
            <p>
              {t(
                '示例为合成数据，参考限值由实验者设置。没有故障电流、保护动作、三相不平衡、频率动态或逆变器控制模型。不可据此控制设备、审批接网或整定保护。',
                'Examples are synthetic with user-defined thresholds. No fault, protection, unbalance, frequency or inverter-control models. Do not use for equipment control, approvals or protection settings.',
              )}
            </p>
          </div>
        </div>
      </section>
      <section className="panel pad stack">
        <div className="panel-title">
          <FileCode2 size={18} />
          <h2>{t('独立复算', 'Reproduce the study')}</h2>
        </div>
        <pre>
          node scripts/flow.mjs --demo studio --limit{'\n'}python examples/check_flow.py
          examples/studio.json
        </pre>
        <div className="actions wrap">
          <a className="btn primary" href={fileBase + '-study.zip'}>
            <Download />
            {t('离线课堂包', 'Study kit')}
          </a>
          <a
            className="btn"
            href={repo + '/blob/main/docs/labs.md'}
            target="_blank"
            rel="noreferrer"
          >
            <BookMarked />
            {t('课程讲义', 'Lab notes')}
          </a>
          <a
            className="btn"
            href={repo + '/blob/main/docs/validation.md'}
            target="_blank"
            rel="noreferrer"
          >
            <FlaskConical />
            {t('独立校核', 'Validation')}
          </a>
          <a className="btn" href={repo} target="_blank" rel="noreferrer">
            <Github />
            GitHub
          </a>
        </div>
      </section>
    </div>
  )
}
