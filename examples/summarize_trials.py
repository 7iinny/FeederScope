"""复算 FeederScope 实验 CSV。运行示例见 docs/labs.md。"""

import argparse
import csv
import math


def number(row, key):
    try:
        value = float(row[key])
    except ValueError:
        raise ValueError(f"{key} 为空或不是数字") from None
    if not math.isfinite(value) or value < 0:
        raise ValueError(f"{key} 应为非负有限数")
    return value


def flag(row, key):
    if row[key] not in ("0", "1"):
        raise ValueError(f"{key} 应为 0 或 1")
    return row[key] == "1"


def interval(row):
    start, end = number(row, "start_min"), number(row, "end_min")
    if not start < end <= 1440 or end > 60 * (int(start / 60) + 1):
        raise ValueError(f"时段 {start}–{end} 分钟无效或跨过整点")
    return start, end


def day(rows):
    previous = loss = flagged = failed = 0
    minimum = math.inf
    for row in rows:
        start, end = interval(row)
        if start != previous:
            raise ValueError(f"第 {previous:g} 分钟后有缺段、重叠或乱序")
        previous = end
        minutes = end - start
        if not flag(row, "converged"):
            if any(row[key] for key in ("loss_kw", "min_v", "low", "high", "overload")):
                raise ValueError("未收敛的时段不应有损耗、电压或越限判定")
            failed += minutes
            continue
        # 一小时内可能有多段。功率乘以实际小时数才是电量。
        loss += number(row, "loss_kw") * (minutes / 60)
        minimum = min(minimum, number(row, "min_v"))
        limits = [flag(row, key) for key in ("low", "high", "overload")]
        if any(limits):  # 同时低压和过载也只算一段
            flagged += minutes
    if previous != 1440:
        raise ValueError("缺少全天末尾记录")
    if not math.isfinite(loss):
        raise ValueError("线损总量超出数值范围")
    total = f"线损 {loss:.6f} kWh，最低电压 {minimum:.6f} V"
    if failed:
        total = "全天线损和最低电压未知"
    return f"{len(rows)} 段，{total}，已知越限 {flagged:.9g} 分钟，未收敛 {failed:.9g} 分钟"


def sweeps(rows):
    for i, row in enumerate(rows, 1):
        start, end = interval(row)
        scale = number(row, "impedance_pct")
        solved = flag(row, "case_converged")
        if i == 1:
            trial = start, end, scale, solved
        if trial != (start, end, scale, solved) or number(row, "sweep") != i:
            raise ValueError("迭代条件不一致或轮次不连续")
        last = number(row, "max_voltage_change_v")
    if solved and last > 1e-10:
        raise ValueError("末轮电压变化量超过收敛阈值，请检查是否缺行")
    status = "已收敛" if solved else "未收敛"
    return (f"{start:.9g}–{end:.9g} 分钟，阻抗 {scale:g}%，共 {i} 轮，"
            f"末轮最大电压变化 {last:.6e} V，{status}")


def summarize(file):
    reader = csv.DictReader(file, strict=True)
    rows = list(reader)
    if not rows:
        raise ValueError("没有数据行")
    columns = set(reader.fieldnames)
    if len(columns) != len(reader.fieldnames):
        raise ValueError("表头有重复列")
    if any(None in row or None in row.values() for row in rows):
        raise ValueError("数据列数与表头不符")
    if "sweep" in columns:
        required = "sweep impedance_pct case_converged max_voltage_change_v"
    else:
        required = "case storage_at loss_kw min_v low high overload converged"
    missing = set(required.split()) | {"start_min", "end_min"}
    missing -= columns
    if missing:
        raise ValueError("缺少列 " + ", ".join(sorted(missing)))
    if "sweep" in columns:
        return [sweeps(rows)]

    # 选址实验里各组 case 都是 site，还要按储能接入点区分。
    groups = {}
    for row in rows:
        key = row["case"], row["storage_at"]
        if not all(key):
            raise ValueError("缺少方案名或储能接入点")
        groups.setdefault(key, []).append(row)
    return [f"{name}（接入 {bus}）  {day(group)}" for (name, bus), group in groups.items()]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("files", nargs="+", help="网页实验导出的一个或多个 CSV")
    args = parser.parse_args()
    for path in args.files:
        try:
            with open(path, encoding="utf-8-sig", newline="") as file:
                print(path, *summarize(file), sep="\n")
        except (OSError, ValueError, csv.Error) as error:
            parser.error(f"{path} 未能读取。{error}")
