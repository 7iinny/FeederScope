# FeederScope · 离线课堂指南 / Offline lab guide

解压整个 `FeederScope-study.zip`，进入 `FeederScope` 文件夹，打开 `START-HERE.html`。选择中文或英文入口即可启动本地 `FeederScope.html`。内置实验不需要联网、登录或启动服务器。建议先用 10 分钟做下面的对比，再按[课程练习](labs.md)继续。

Extract the entire `FeederScope-study.zip`. Open `START-HERE.html` in the extracted `FeederScope` folder and choose **Open the lab in English**. The local app runs without a server, account or internet connection. Allow ten minutes for the first comparison.

## 先预测，再核对 / Predict, then check

**01　同样的电费，能少两小时低压吗？** 选择「重排后」，看 18:00 的末端线电压。再选「分三小时放电」，比较 18:00 的读数和全天最低点。两套方案在末端计费时的费用相同，17:00 至 20:00 共放电 73.769613 kWh。试着解释为什么调整这三小时还会影响线路损耗。

**01　Can changing the timing prevent two hours of low voltage?** Compare **Replanned** and **Three-hour split** at 18:00. Both deliver 73.769613 kWh between 17:00 and 20:00 at the same downstream cost. Record the lowest voltage of each day and its time. Why do the line losses change?

**02　小时平均值会漏掉什么？** 在「原计划回放」里找 17:55:19 和 17:55:20 所在的两段。负荷与光伏保持不变，储能放电从 80 kW 降为 0。用实际段长算低压时长，再试一次整小时平均功率。两次结果相差约 4.67279 分钟。

**02　What does an hourly average hide?** In **Clipped replay**, compare the intervals containing 17:55:19 and 17:55:20. Battery discharge drops from 80 kW to zero. Averaging those intervals hides about 4.67279 minutes below the voltage limit.

**03　净负荷为零，哪里还有电流？** 在「光储算力园区」选 11:00，比较 B2 和 B3 的首端功率，解释正负号。接着把储能接入点从 B3 换到电网，对照低压分钟数、总越限分钟数和全天线损。

**03　Can a branch overload with zero net demand?** In **Solar compute park** at 11:00, inspect the sending power on B2 and B3. A negative value means power flows upstream. Move the battery from B3 to the grid and compare low-voltage minutes, total flagged minutes and daily losses.

## 数据和自检 / Inputs and checks

| 输入 / Input | 时段 / Intervals | 最低线电压 / Min V | 越限 / Flagged min | 线损 / Loss kWh |
| --- | ---: | ---: | ---: | ---: |
| [原计划 / Clipped replay](../examples/original.json) | 26 | 375.9832 | 124.6728 | 62.7202 |
| [重排后 / Replanned](../examples/studio.json) | 24 | 375.9832 | 120 | 62.5016 |
| [分摊 / Three-hour split](../examples/shared.json) | 24 | 381.0555 | 0 | 60.2913 |
| [园区 / Solar compute park](../examples/campus.json) | 24 | 370.9175 | 660 | 116.7993 |

解压后的 `examples` 含四份 `*-branches.csv`。每行对应一条支路和一个时段。`startMinute`、`endMinute` 是自零点起的分钟。`lossKW` 是这条支路的损耗，`totalLossKW` 是全网同期损耗。全网字段只按时段计一次，算电量时乘以 `(endMinute − startMinute) / 60`。

The four `*-branches.csv` files in `examples` contain one row per branch and interval. For interval energy, multiply kW by `(endMinute − startMinute) / 60`. Sum branch `lossKW` or take `totalLossKW` once per interval. The latter repeats on every branch row.

四张表共 170 条支路记录，对应 98 个时段。压缩包内的 `SHA256SUMS.txt` 列出解压后的文件校验值。发布页面上的同名文件用于核对独立 HTML 和整个 ZIP。

The four tables contain 170 branch records across 98 intervals. The enclosed `SHA256SUMS.txt` lists the files inside the ZIP. The release page has a separate checksum file for the standalone HTML and the ZIP itself.

## 从解压目录复算 / Reproduce from the extracted folder

在 `FeederScope` 文件夹打开终端。下面两条只用 Python 标准库。已有 Jupyter 时，也可执行[笔记本](../examples/FeederScope.ipynb)全部单元格，先记录预测，再改参数。

Run the following commands from the extracted `FeederScope` folder. Python alone is sufficient. If you already use Jupyter, the notebook includes six code cells and saved outputs.

```sh
python examples/check_flow.py examples/studio.json
python verification/test_newton.py -v
```

可选用 Node.js 24 或更高版本运行网页同款内核，无需安装 npm 包。最后一条命令对照包内保存的 pandapower 结果。

With Node.js 24 or later, run the same solver as the web app without installing npm packages. The final command checks it against the bundled pandapower results.

```sh
node scripts/flow.mjs --demo original --at 17:55:20
node scripts/flow.mjs --demo campus --compare-sites
node --test tests/reference.test.ts
```

[潮流原理 / Model](flow.md) · [命令行 / CLI](cli.md) · [实验指导 / Labs](labs.md) · [数值校核 / Validation](validation.md) · [数据交接 / Data exchange](interop.md) · [源码许可 / License](../LICENSE) · [算例许可 / Sample license](sample-license.txt)

**适用范围**　合成算例按平衡三相辐射网稳态计算。未收敛的时段无法判断是否越限。改变调度目标后重新优化需要另备 WattShift。第三方独立重算需要额外安装 pandapower。外部资料链接需联网。

**Scope**　These synthetic exercises use a balanced, steady-state radial model. An unresolved interval has unknown limit status. Optimizing a new schedule requires WattShift. Rebuilding the external reference requires installing pandapower. Online sources are optional. Use this model for study only.
