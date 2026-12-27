# 四站互通与重排复核

用同一组输入核对三个问题。电池是否完整执行了计划？执行时末端电压与线路电流是否在范围内？把线路折算成园区受端限额再重排，能否同时满足两侧约束？

## 先跑一次完整回环

1. 打开 [FeederScope 的单支路重排后算例](https://7iinny.github.io/FeederScope/?case=studio&lang=zh)。这个 108 kWh 电池的调度 SOC 上限为 82%，各组物理上限仍为 90%。单支路额定线电压 400 V，下限 95%，载流 250 A，负荷功率因数为 1。原计划购电峰值 150 kW。
2. 点 **交回 WattShift**，核对受端上限 **126.316 kW**。选择 **发送到 WattShift**，在新页的预览中展开逐时上限，点 **确认应用**。离线时可下载重排 JSON，在 WattShift 选择 **导入**。
3. 新联合计划的开工时刻为 02、11、21 时，成本约 1,177.95 元。原有 794 个满足并发约束的组合中，170 个满足全部购电上限。原计划与限额重排计划在合成电价下同价，峰值分别为 150 和 126.316 kW。可撤销、切到其他目标或调整线路后再次求解。
4. 在 WattShift 选 **导出 → 发送到 FeederScope**，确认载入。保持原单支路，重新检查全天各时段。算例的最低线电压约为 380.0001 V，全天越限和未收敛时间均为零。
5. 再将同一联合计划送到 PackReplay，载入后核对单组是否受限。此例无截断。在 **导出实验** 中把实际回放送回 FeederScope。新页可能默认显示四支路园区。在 **校核网架** 选择 **示例单支路**，预览 380.00012 V 后 **确认载入**。从顶部切换算例会把刚收到的功率曲线一并替换。若使用自定义线路，回到原 FeederScope 页面导入回放文件，选择 **沿用当前网架**。

返回这组数据时，保留调度目标、费率、碳参数、任务窗口与手动锁定、并发限制、原电池和实际单组参数。原计划中由优化器选出的开工时间不会自动变成手动锁定。达到单组上限后，是否先缩小电池调度上限由 PackReplay 实验决定。

## 选择正确的来源

在 FeederScope 中点 **接入数据** 打开上游站点，再在上游的导出菜单点 **发送到 FeederScope**。也可直接从上游发送到新页面。载入前先看预览。上游文件默认沿用当前网架，也可在「校核网架」选用一个示例网架。完整 FeederScope 实验 JSON 同时恢复网架和时序。

| 来源 | 文件与传输内容 | 对应的潮流输入 |
| --- | --- | --- |
| [EnergyStorageLab 1.4+](https://7iinny.github.io/EnergyStorageLab/#lab) | 微网或单任务的 **计算结果 CSV**，或在线发送所选方案 | 24 个小时的总负荷、可用光伏和实际交流侧充放电。已排入的任务不再叠加。 |
| EnergyStorageLab 输入 | **可复现实验 JSON** 或四列园区 CSV | JSON 的负荷与光伏倍率各应用一次。曲线中没有已执行的电池指令，按储能空闲处理。未排定任务不计入。 |
| [WattShift 1.2+](https://7iinny.github.io/WattShift/) | **完整计算结果** JSON，或在线发送联合计划 | 总负荷由基础负荷、作业窗口和联合开工时刻重建。核对有功平衡、电池边界、日末电量、成本与已有净购电上限。 |
| [PackReplay 1.1+](https://7iinny.github.io/PackReplay/) | **完整回放 JSON**，或在线发送实际回放 | 沿用原计划的任务和园区曲线。用实际各组的容量和初始 SOC 检查每个截断时刻及交付电量，再按截断时刻拆段。 |
| [FeederScope](https://7iinny.github.io/FeederScope/) | **完整实验 JSON** | 还原线路参数、总功率曲线和可用的调度条件。先核对原计划是否与所存曲线相符。 |

园区模板列为 `hour,load_kw,pv_kw,price`，按 0 至 23 点排列共 24 行，功率单位 kW。完整 JSON 不超过 8 MiB，CSV 不超过 1 MiB。微网的策略对比汇总表、电池包参数表、单独的 WattShift 输入和 PackReplay 逐时账本缺少必要的实际时序或园区数据。请按上表选择文件。

### 不能把半小时截断改成整小时均功率

若某小时以 80 kW 放电，在第 15 分钟停止，电量是 20 kWh。前 15 分钟潮流使用 80 kW，后 45 分钟使用 0 kW。用整小时 20 kW 代替会低估某些时段的电流与压降。若在整点立刻中断，只保留停机段。每段起点包含在内，终点不包含在内，时刻按午夜起算的分钟保存。

来自三站的计划均采用余光限发。按每段的实际负荷、充电和放电重新计算消纳的光伏功率，并保留可用光伏。充电中断后可以增加弃光，放电中断后可以增加购电。交流侧动作已包含转换环节的影响，不再乘电池直流参考效率。

## 限额的适用范围

只对一条支路、负荷功率因数为 1、全部负荷及光储都在受端的模型推算统一上限。多个节点的电流可能相互抵消，单一园区限额不能验证每条支路。此时可以保留原功率曲线，单独选择 **以单支路复算** 作为对照。该对照不证明原网架合规。

受端上限以 kW 计，不含线路损耗，向下取整到瓦。WattShift 的可选字段 `importCaps` 是从 0 点到 23 点的 24 个非负数。重复回传逐时取已有值和新上限中的较小值。需要重新放宽时，先在 WattShift 选择 **解除限额并重算**。联合计划、条件开工扫描和前沿执行限额，另外三组方案可超限，仅作对照。若没有排程能满足所有上限，WattShift 会保留原实验。

电压与电流仍需按新功率曲线复算。这里只核对提供的数据是否相互一致，不认证上游计划的最优性或来源。所有结果仅用于教学模拟。

## 传输与隐私

- 在线传输只允许同源的四个指定项目路径，以及本机回环测试站点。接收端核对窗口来源、路径和请求方向，用单独的 MessageChannel 完成握手。收到数据仅展示预览。
- 在线消息把任务编号与名称改成通用序号，仍会包含负荷、费率、碳参数和电池参数。下载的 JSON 保留原任务标识，分享前请核对。
- 弹窗受限、浏览器阻止通信或使用本地 HTML 时，改用文件交接。含 `importCaps` 的 WattShift 输入、完整结果和 PackReplay 存档均标记为 v2，需用 WattShift 1.2、PackReplay 1.1 或更高版本打开。旧版会拒绝 v2，避免遗漏限额。无上限的旧文件仍可按原格式导入。

## English quick check

Open the [single-line case](https://7iinny.github.io/FeederScope/?case=studio&lang=en). Return the **126.316 kW** receiving-end ceiling to WattShift. Preview the 24 hourly limits and apply them. The joint peak falls from 150 to 126.316 kW. Of 794 placements satisfying the concurrency rule, 170 satisfy the import ceilings. The three comparisons remain unconstrained. Return the joint plan to the original feeder for a full day check and send it to PackReplay to verify group limits.

Use EnergyStorageLab's hourly results CSV for dispatched AC actions. Its input JSON and four-column CSV provide load and PV only, with storage idle. WattShift requires full results and PackReplay requires its archive. Battery interruptions split the hour at the actual event minute. Compare both sides of the cutoff. Files retain job labels, while direct handoffs replace them with generic IDs and names. Repeated transfers retain the stricter ceiling each hour.

Use WattShift 1.2 or later and PackReplay 1.1 or later for capped studies. Their input, result and archive files use v2 when import ceilings are present. Uncapped v1 files remain supported.

## 开发验证

在同一目录下检出四个同名仓库，各自安装依赖。用 Node.js 24 和 Playwright，Windows 默认使用 Edge。以下命令在 FeederScope 源码目录运行。第二条命令通过浏览器路由拦截使用本地内存构建，最后一条需先在各仓库运行 `pnpm build`。

```sh
node --test tests/bridge.test.ts tests/bridge-link.test.ts
pnpm test:interop
node tests/interop-live.mjs --offline
```

核对旧文件兼容性时，分别准备 EnergyStorageLab 1.3.0、WattShift 1.1.0 与 PackReplay 1.0.0 的离线 HTML。将下面的示例路径替换为三个文件的实际路径。测试会在断网的浏览器中读取旧版输出，检查小时截断时刻和任务标签，并确认旧版拒绝带限额的 v2 文件。

```sh
node tests/interop-versions.mjs old/EnergyStorageLab.html old/WattShift.html old/PackReplay.html
```

在线验收可运行 `node tests/interop-live.mjs https://7iinny.github.io`。此命令使用新的浏览器上下文和合成数据。原计划与电池包输入的白名单校验沿用 [PackReplay 的 MIT 许可代码](https://github.com/7iinny/PackReplay/tree/main/src/bridge)，没有在 FeederScope 内实现排程优化器。
