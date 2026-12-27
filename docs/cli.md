# 在命令行复算 FeederScope

在项目根目录打开终端，使用 Node.js 24 或更新版本。以下命令只读取本地文件，不需要安装 npm 包或启动网站。

```sh
node scripts/flow.mjs
node scripts/flow.mjs examples/studio.json --at 18:00
node scripts/flow.mjs --demo shared --at 18:00
node scripts/flow.mjs --demo original --at 17:55:20
node scripts/flow.mjs --demo campus --compare-sites
node scripts/flow.mjs --demo studio --limit
```

第二、三条命令适合一起看。同是 18:00，单支路的末端电压从 375.9832 V 升到 381.8185 V。去掉 `--at` 再比较全天结果，会发现分摊放电后最低电压出现在 21:00。

## 选择输入和查询

| 参数 | 用法 |
| --- | --- |
| `--demo campus` | 默认的四节点光储算力园区 |
| `--demo original` | 含电池组截断的原计划回放，26 段 |
| `--demo studio` | 重排后的单支路计划，24 段 |
| `--demo shared` | 将放电分摊到三个小时的对照计划，24 段 |
| `文件名.json` 或 `-` | 读取本地文件或标准输入。与 `--demo` 三选一 |
| `--at HH:MM[:SS]` | 查看一个时刻，允许 00:00:00–23:59:59 |
| `--compare-sites` | 固定计划，依次将储能接到电源和各受电节点，比较全天结果 |
| `--limit` | 求单支路的正向末端净取电功率上限 |
| `--format summary\|json\|csv` | 中文摘要、结构化报告或逐行数据，默认为摘要 |
| `--help` 或 `-h` | 显示用法 |

省略查询选项时计算全天。`--at`、`--compare-sites`、`--limit` 互斥，可分别搭配任一输出格式。

自备输入请用网页导出的 **FeederScope v1 实验存档**，格式见 [studio.json](../examples/studio.json)。需要同时提供线路 `grid` 与交流功率时间线 `timeline`。上游计划可先在网页中导入并配好线路，再保存实验存档。CLI 只复算已有实验。

时间以当天零点后的分钟记录，可以有小数。每段包含起点、不包含终点，覆盖完整一天并在每个整点分段，共 24–288 段。原计划在 17:55:19.633 左右停止放电，`--at 17:55:19` 和 `--at 17:55:20` 因此得到不同的功率。摘要中的时间最多保留到毫秒，JSON 与 CSV 保留计算所用的小数分钟。

## 核对结果

| 算例 | 全天越限 min | 最低线电压 V | 全天线损 kWh |
| --- | ---: | ---: | ---: |
| `original` | 124.6728 | 375.9832 | 62.7202 |
| `studio` | 120 | 375.9832 | 62.5016 |
| `shared` | 0 | 381.0555 | 60.2913 |
| `campus` | 660 | 370.9175 | 116.7993 |

- **全天统计**按各段真实时长积分。`flaggedMinutes` 统计任一节点欠压、过压或过流的时间并集。在 `campus` 中，欠压 420 分钟、过流 540 分钟，二者有重叠。
- **接入点排序**先比未收敛时间，再比越限时间，最后比全天线损，各项从小到大。只调整电池位置，保留原充放电计划。排名靠前的方案仍可能越限。
- **末端上限**要求只有一个受电点、负荷与光伏份额均为 1、负荷功率因数为 1、储能接在末端。`studio` 的电压下限先起作用，计算值为 126.316732 kW。向下取整至整瓦得到 126.316 kW。该数值限制末端净需求，电源还要承担线损。多支路无法套用此公式。

## 供脚本或表格读取

```sh
node scripts/flow.mjs --demo original --format json
node scripts/flow.mjs --demo campus --at 11:00 --format csv
node scripts/flow.mjs --compare-sites --format csv
```

输出写到标准输出，输入错误写到标准错误。可以用终端重定向保存结果，例如 `node scripts/flow.mjs --format csv > campus-branches.csv`。重定向会覆盖同名文件，请选择新的文件名。

- **JSON** 的 `kind` 为 `FeederScopeReport`。全天模式返回 `summary` 和 `rows`，指定时刻只返回命中的一条 `rows` 记录。每条记录有输入段 `segment` 和计算结果 `flow`，可在 `flow.residuals` 查逐轮电压变化。接入点模式返回 `sites`，上限模式返回 `limit`。报告不包含上游调度上下文，复算时请保留原始实验存档。
- **CSV** 在全天或时刻模式下每个时段每条支路一行。`lossKW` 是支路损耗。`totalLossKW`、`sourceKW` 和各项全网输入在同一时段的各行重复出现，积分时每段只取一次。`status` 取 `IN_RANGE`、`FLAGGED` 或 `NON_CONVERGENCE`。接入点模式每个候选点一行，上限模式仅一行。由 `=`、`+`、`-` 或 `@` 开头的文本标识会加英文单引号前缀，原始节点名可从 JSON 读取。

## 退出码

| 退出码 | 含义 |
| ---: | --- |
| 0 | 查询完成。可能存在已判明的越限，需另看越限字段 |
| 1 | 参数、文件或输入数据无效 |
| 2 | 查询范围内至少一个时段未收敛。JSON 中该段 `flow` 为 `null`，`failure` 保存迭代史。CSV 中该段的测量值留空 |
| 3 | 当前网架不适用 `--limit`，JSON 返回 `limit: null`，CSV 标为 `UNSUPPORTED` |

全天或某个候选接入点有未收敛时段时，该日的 `sourceKWh` 和 `lossKWh` 均为未知。输入计划仍可算出净需求 `receivedKWh`。电压极值和越限统计只覆盖已收敛时段。`--at` 的退出码只针对所选时段。

[阅读潮流原理和手算例](flow.md) · [继续做四个课堂实验](labs.md)
