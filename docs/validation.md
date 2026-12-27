# 潮流数值校核与算例来源

**四个算例共 98 个时段、170 条支路时段记录。** 对每个时段，网页使用的 TypeScript 前推回代、Python 直角坐标牛顿法和 pandapower 交流潮流在下述容差内一致。核对内容包括支路首末端功率、电压、电流及全天汇总。数据来自合成教学算例，校核范围限于同一个平衡三相稳态模型。

## 在本机复算

从项目或课堂包根目录运行。以下三条只需 Python 标准库，实测 Python 3.13。第二条输出各时段、支路及牛顿残差序列，输入文件也可换成网页导出的 FeederScope v1 实验 JSON。

```sh
python examples/check_flow.py examples/studio.json
python examples/check_flow.py examples/original.json --json
python verification/test_newton.py -v
```

[check_flow.py](../examples/check_flow.py) 从 `grid` 与 `timeline.segments` 重新计算，忽略上游调度上下文。所有时段应无缝覆盖 0 至 1440 分钟，不跨整点。遇到输入错误或不收敛时，脚本以非零状态退出。网页可以保留其他已收敛时段，并将全天线损和电源电量标记为不完整。

[离线测试](../verification/test_newton.py) 读取已保存的 [pandapower 结果](../verification/reference.json)，此外检查等电量分摊与计费、小时内截断、阈值、反送、零阻抗、储能接在电网、异常输入及不收敛。要直接核对网页内核，在源码仓库根目录用 Node.js 24 执行 `node --test tests/reference.test.ts`，不需安装前端依赖。

## 结果摘要

| 输入 | 时段数 | 最低线电压 V | 最大载流率 % | 低压 min | 过载 min | 任一越限 min | 线损 kWh |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| [原计划回放](../examples/original.json) | 26 | 375.983168 | 92.1345 | 124.672790 | 0 | 124.672790 | 62.720235 |
| [重排后](../examples/studio.json) | 24 | 375.983168 | 92.1345 | 120 | 0 | 120 | 62.501564 |
| [分三小时放电](../examples/shared.json) | 24 | 381.055527 | 72.7264 | 0 | 0 | 0 | 60.291317 |
| [光储算力园区](../examples/campus.json) | 24 | 370.917547 | 150.5300 | 420 | 540 | 660 | 116.799250 |

四例均无过压、无失败时段。每个时段按实际持续时间加权。同类越限有多处同时发生时只计一次，任一越限取三类事件的时间并集。园区有 300 分钟同时低压和过载，所以并集为 $420+540-300=660$ 分钟。低压节点时长相加会得到 600 节点·分钟，含义不同。

### 三种算法相差多少？

下表取四个算例的最大绝对差。电压、电流和相角逐支路对照，有功和无功取电源处的值，电能差逐日对照。保留三位有效数字用于复查，末位会受平台和数值库影响。

| 观测量 | TypeScript 对 pandapower | 标准库 Python 对 pandapower |
| --- | ---: | ---: |
| 线电压 V | 6.68 × 10⁻¹¹ | 6.86 × 10⁻¹¹ |
| 相角 ° | 2.77 × 10⁻¹² | 2.86 × 10⁻¹² |
| 电流 A | 6.50 × 10⁻¹⁰ | 6.51 × 10⁻¹⁰ |
| 电源有功 kW | 4.50 × 10⁻¹⁰ | 4.51 × 10⁻¹⁰ |
| 电源无功 kvar | 4.20 × 10⁻¹¹ | 4.20 × 10⁻¹¹ |
| 全天线损 kWh | 5.15 × 10⁻¹¹ | 5.17 × 10⁻¹¹ |

测试对各数值字段按表头所示单位采用绝对容差 $10^{-7}$，逐项检查节点顺序与越限布尔值。支路还对照载流率、首末端 P/Q 和有功损耗。对比使用原始浮点数，避免以页面四舍五入后的数值判断临界状态。

## 可选的第三方复算

需要首次联网安装依赖。Windows PowerShell 可在新虚拟环境中运行下列命令。macOS 或 Linux 将解释器替换为 `.venv/bin/python`。已保存结果不依赖网络，安装依赖只为重新求解外部参考值。

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r verification/requirements.txt
.\.venv\Scripts\python.exe verification/pandapower_check.py
```

参考环境为 Python 3.13.14、pandapower 3.5.6、NumPy 2.4.6、SciPy 1.18.1、pandas 2.3.3 和 Node.js 24.24.0。[依赖文件](../verification/requirements.txt) 固定 pandapower 版本，传递依赖由 pip 解析。默认命令会对照保存结果，只有维护算例时才加 `--write` 重建 `verification/reference.json`。重建后应重新运行两组离线测试，并核对变更原因。

[外部校核脚本](../verification/pandapower_check.py) 直接读取算例，将负荷、光伏、储能充电、储能放电分别建模。线路用等值 1 km 长度，每公里电阻、电抗直接取支路给定的每相总值，并联电容和电导均为零。电源 1 pu、相角 0°，系统基准容量 1 MVA。电压、电流和功率分别按 kV、kA、MW/Mvar 输入。

- 使用平衡交流 `runpp`，算法 `nr`，每段平起动，指定 `tolerance_mva=1e-12`、最多 30 轮，关闭电压依赖负荷、Numba 和 lightsim2grid。参数含义见 [pandapower 平衡交流潮流文档](https://pandapower.readthedocs.io/en/stable/powerflow/ac.html)。
- 电压按 `vm_pu × voltageV` 还原，电流按 `i_ka × 1000` 换算。pandapower 两端功率均以流入线路为正，转为本项目父节点指向子节点时，末端 `p_to_mw` 和 `q_to_mvar` 需取反。参见 [pandapower 线路模型与结果字段](https://pandapower.readthedocs.io/en/stable/elements/line.html)。
- 这四例的每条线路都有非零阻抗。第三方脚本不对零阻抗线路添加虚构阻抗。零阻抗边界另由本地测试覆盖。

## 为什么标准库实现可以独立核对？

网页逐轮回代支路电流、前推节点电压，记录相邻两次电压相量的最大变化，量纲为 V。[算法与单位说明](flow.md)给出了换算。标准库脚本改用**各节点本地吸收的相电流**作未知量，直接解所有节点的恒功率方程。

记从电源到节点 $i$ 的线路集合为 $\mathcal P_i$，定义公共路径阻抗矩阵

$$
Z_{ij}=\sum_{\ell\in\mathcal P_i\cap\mathcal P_j}(R_\ell+jX_\ell).
$$

例如园区中 B2 与 B4 的公用路径只有电网至 B1，故 $Z_{24}=0.021+j0.008\ \Omega$。B3 与 B4 共用两段，$Z_{34}=0.060+j0.025\ \Omega$。这里下标为节点编号，虚数单位写成 $j$。

设 $U_0=400/\sqrt3$ V 为本例电源相电压，$I_i=x_i+jy_i$ 为节点本地净吸收电流，$S_i$ 为三相复功率，单位 kVA。节点方程采用每相 VA。

$$
U_i=U_0-\sum_j Z_{ij}I_j,\qquad
F_i=U_i\overline{I_i}-\frac{1000}{3}S_i=0.
$$

令 $\delta_{ik}$ 表示 $i=k$ 时为 1、其余为 0。对电流实部和虚部求导可得

$$
\frac{\partial F_i}{\partial x_k}=\delta_{ik}U_i-Z_{ik}\overline{I_i},\qquad
\frac{\partial F_i}{\partial y_k}=-j(\delta_{ik}U_i+Z_{ik}\overline{I_i}).
$$

把每个 $F_i$ 的实部、虚部分成两行，得到 $2n$ 阶实雅可比矩阵。初值为零电流，采用列主元高斯消元求修正量。若整步不能降低最大残差，逐次减半试探。脚本记录的 `residualsKVA` 为 $3\max_i|F_i|/1000$，包含初值，停止阈值为 $10^{-11}+10^{-14}\max_i |S_i|$ kVA。

以「重排后」18:00 为例，残差约为 $150\to8.894\to0.03970\to8.05\times10^{-7}\to2.18\times10^{-14}$ kVA。收敛后把下游吸收电流相加求各支路电流，再检查电源复功率与总净需求、三相串联损耗的平衡。四例的最大末次节点残差约为 $6.28\times10^{-12}$ kVA。牛顿法与网页使用不同未知量、更新方式及停止量，迭代次数不能直接比较。

## 算例从哪里来？

原始数据取自 PackReplay 已公开的同一版示例。链接锁定提交，便于复查。上游数据按 [MIT 许可](sample-license.txt) 使用。

| 本项目输入 | 上游依据与变换 |
| --- | --- |
| `original.json` | [原计划回放](https://github.com/7iinny/PackReplay/blob/604a6d0919eeccc4b2bcea1803b8c4f68ba02411/examples/studio.json)与 [WattShift 原计划](https://github.com/7iinny/PackReplay/blob/604a6d0919eeccc4b2bcea1803b8c4f68ba02411/examples/WattShift-result.json)。截断前使用指令功率，之后充放电置零。 |
| `studio.json` | [重排回放](https://github.com/7iinny/PackReplay/blob/604a6d0919eeccc4b2bcea1803b8c4f68ba02411/examples/studio-replanned.json)与 [WattShift 重排结果](https://github.com/7iinny/PackReplay/blob/604a6d0919eeccc4b2bcea1803b8c4f68ba02411/examples/WattShift-replanned-result.json)。联合任务开工小时为 2、11、21，调度 SOC 上限为 82%。 |
| `shared.json` | 固定重排输入，仅把 17:00 至 20:00 的 73.769613 kWh 调整为三小时等取电并再次回放。详见[实验二](labs.md)。 |
| `campus.json` | 与 `studio.json` 共用功率时序，另设四个受电节点、各自的功率因数与线路参数，储能接在 B3。 |

仓库中的 `scripts/fixtures.mjs` 负责生成算例，需同级上游源码才能重新生成。上面的独立校核命令直接读保存的四份 JSON，无需访问其他项目。光伏按实际消纳量进入潮流，储能使用已执行的交流指令，不在潮流计算里重复乘效率。

**解释边界。** 三方共用同一组网络和时段输入。外部参考的逐时物理求解独立，全天汇总与 Python 共用分段积分函数，TypeScript 另行汇总。数值一致支持对既定模型的实现校核，无法验证实测线路参数、调度全局最优性、电池组动态、保护配合或现场安全。
