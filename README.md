# FeederScope · 配电网潮流与储能选址

**[打开实验室](https://7iinny.github.io/FeederScope/?lang=zh) · [下载单文件离线版](https://github.com/7iinny/FeederScope/releases/latest/download/FeederScope.html) · [下载课堂包](https://github.com/7iinny/FeederScope/releases/latest/download/FeederScope-study.zip) · [English](README.en.md)**

光伏发电 167 kW，储能放电 25 kW，园区负荷 192 kW。**净需求正好为零，为什么还有一条支路过载？**

[打开 11 点的园区](https://7iinny.github.io/FeederScope/?case=campus&lang=zh&at=11:00)。点 B2，再选「计算详情」，查看送端功率 −109.655 kW。负号表示光伏区向上游反送。关掉详情，点 B3 检查算力楼进线。电流约 179.49 A，超过这条线路的 166 A 参考限值。功率在园区内部流动，电源还要补足约 7.83 kW 的线路损耗。

[![FeederScope 11 点潮流工作台，左侧是园区馈线与功率方向，右侧是算力楼的电压、电流和负载率](docs/images/campus.png)](https://7iinny.github.io/FeederScope/?lang=zh)

## 从一个问题开始

| 要验证的猜想 | 直接动手 |
| --- | --- |
| 总表读数小，各条线路就都有余量吗？ | 打开[时段账本](https://7iinny.github.io/FeederScope/?lang=zh#ledger)，切换峰值负载率、最低电压和最高电压。选格或用方向键定位原始时段。 |
| 电费与放电量相同，电压也一样吗？ | 进入[同价调度](https://7iinny.github.io/FeederScope/?lang=zh&lab=split#experiments)，比较 18 点，再找到全天最低点。 |
| 储能接在电源侧还是负荷侧？ | 在[储能选址](https://7iinny.github.io/FeederScope/?lang=zh&lab=site#experiments)中保持原调度，比较所有候选点。也可在[网络编辑](https://7iinny.github.io/FeederScope/?lang=zh#network)中拖放储能、增删支路、改变上游、分配负荷与光伏。 |
| 光伏减少后，哪条线新增了低压？ | 在[工况扰动](https://7iinny.github.io/FeederScope/?lang=zh&lab=shock#experiments)中比较同一时刻的逐支路数值。也可以改变负荷或让储能停运。 |
| 迭代停下就代表收敛吗？ | 打开[15 点的潮流收敛](https://7iinny.github.io/FeederScope/?lang=zh&lab=solver&at=15:00#experiments)，把线路阻抗从 100% 调到 500%，导出逐轮记录。 |

[![深色时段账本，橙色格表示该支路在这一小时内至少出现过一次相应指标越限](docs/images/ledger.png)](https://7iinny.github.io/FeederScope/?lang=zh&theme=dark#ledger)

## 一次可复算的同价对照

固定 400 V 电源、每相 0.06 + j0.02 Ω 的单支路、末端 108 kWh 储能与合成电价。17 至 20 点共放出 73.769613 kWh，按 WattShift 的末端计费口径，两套方案全天成本均为 1,177.95 元，含 1,165.34 元购电费和 12.61 元储能折旧，未计上游线路损耗。

| 方案 | 受端峰值 | 全天最低线电压 | 低于 380 V | 全天线损 |
| --- | ---: | ---: | ---: | ---: |
| [重排后](https://7iinny.github.io/FeederScope/?lang=zh&case=studio) | 150 kW | 375.9832 V | 120 分钟 | 62.5016 kWh |
| [手动分三小时放电](https://7iinny.github.io/FeederScope/?lang=zh&case=shared) | 120 kW | 381.0555 V | 0 分钟 | 60.2913 kWh |

电量相同，电流随时间的分布不同。每条支路的三相有功损耗是 **3I²R**。把新增线损也按逐时电价计入，第二组的全天费用低约 2.83 元。它的最低电压出现在 21 点，单看 18 点会漏掉这一点。[推导、反例与实验记录](docs/labs.md)

<details>
<summary>查看三组电压曲线和手机界面</summary>

![同价调度对照与全天结果](docs/images/compare.png)

<img src="docs/images/mobile.png" width="350" alt="手机端的园区接线与全天电压曲线">

</details>

## 四个项目怎样接力

| 项目 | 负责的环节 | 交给 FeederScope 的数据 |
| --- | --- | --- |
| [EnergyStorageLab 1.4](https://github.com/7iinny/EnergyStorageLab) | 电池与园区微网实验 | 负荷、光伏或计划执行后的逐时功率 |
| [WattShift 1.2](https://github.com/7iinny/WattShift) | 作业与储能联合调度 | 联合方案、目标、费率与约束 |
| [PackReplay 1.1](https://github.com/7iinny/PackReplay) | 按电池组检查指令能否执行 | 实际交流功率和小时内的截断时刻 |
| **FeederScope 1.0** | 沿馈线计算潮流，比较接入点与扰动 | 输出支路结果，在适用网架上将受端净购电限额交回 WattShift |

**试一次反馈。** 打开[单支路算例](https://7iinny.github.io/FeederScope/?lang=zh&case=studio)，选「交回 WattShift」，把 126.316 kW 上限交给调度器。确认应用后，把新计划交给 PackReplay，点「载入回放」，再从「导出实验」发送到 FeederScope。把「校核网架」设为「示例单支路」，点「确认载入」。这个合成案例的最低电压约为 380.00012 V，全天无截断、无越限。这里的结果来自**带限额重新求解**，与上表的手动分配是两个独立实验。

只有一条支路、负荷功率因数为 1、负荷和光储都集中在末端时，才提供这个统一上限。单线结果不能代替多支路逐点校核。限额文件使用 v2，需 WattShift ≥ 1.2、PackReplay ≥ 1.1。见[四站操作步骤、文件格式和隐私说明](docs/interop.md)。

在线直连通过同源页面间的浏览器消息完成，需要使用上述同一 GitHub Pages 站点。离线版通过文件交接。载入前有预览，可以撤销。下载的完整文件可能保留任务名称、编号、负荷和费率，分享前请先检查。

## 课程与复现

练习参考浙江大学本科生院公布的[2026 级储能科学与工程专业培养方案](https://bksy.zju.edu.cn/2026/0823/c94272a3196448/page.htm)，由项目自行设计。大一可以从 Python、微积分与线性代数做起，之后接入计算方法、电工电子学及实验、电力储能技术，以及电储方向的电网络分析、电力系统稳态分析和智能电网系统基础。[课程与学期对应表](docs/labs.md) · [六个实验入口](https://7iinny.github.io/FeederScope/?lang=zh#guide)

- **直接体验**　浏览器打开下载的 HTML，或者解压课堂包后打开 `START-HERE.html`。包内有四份网架与曲线、支路 CSV、[Jupyter 笔记本](examples/FeederScope.ipynb)和独立校核程序。
- **保存成果**　完整 JSON 用于复现，CSV 保留逐段读数，HTML 报告可直接打印。四个对照实验各有独立的 CSV 导出入口。
- **复算模型**　Node.js 24 可直接运行命令行内核。Python 版本使用标准库独立求解。以下命令在仓库根目录执行。

```sh
node scripts/flow.mjs --demo studio --limit
node scripts/flow.mjs --demo campus --compare-sites
python examples/check_flow.py examples/shared.json
python verification/test_newton.py -v
```

网页采用前推回代，独立 Python 程序使用直角坐标牛顿法。另用 [pandapower](https://pandapower.readthedocs.io/en/latest/powerflow/ac.html) 校核。四份算例共 98 个时段、170 条支路记录，网页内核与保存的参考解之间最大线电压绝对差为 6.68 × 10⁻¹¹ V。这个误差描述同一数学模型下的数值一致性。见[校核方法和结果](docs/validation.md)及[潮流方程](docs/flow.md)。

## 开发

```sh
pnpm install --frozen-lockfile
pnpm dev
```

使用 Node.js 24 和 pnpm 11。前端使用 React、TypeScript 和 Vite。园区图用 SVG 绘制，曲线采用 [D3 的阶梯插值](https://d3js.org/d3-shape/curve)，图标使用 [Lucide](https://github.com/lucide-icons/lucide)，色阶采用 [Radix Colors](https://www.radix-ui.com/colors)。字体和依赖随离线文件打包。

[本地构建、测试与贡献](CONTRIBUTING.md) · [命令行说明](docs/cli.md) · [课堂指南](docs/study-pack.md) · [版本与校验文件](https://github.com/7iinny/FeederScope/releases/latest) · [MIT 许可](LICENSE) · [样例来源和许可](docs/sample-license.txt)

**使用范围**　合成教学数据，平衡三相辐射网、固定电源线电压、每相串联阻抗、恒功率负荷。参考限值可调，未收敛的时段标为未知。模型没有三相不平衡、故障暂态、保护动作、分接头或逆变器动态控制。仅供学习和软件验证，不用于设备控制、接入审批或保护整定。
