"""Render the README statistics from a validated build. No network or new dependencies."""
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta, timezone
import json
import os
from pathlib import Path

from pipeline.charts import GROUPS, WIDTH, figure, signed, total

ROOT = Path(__file__).resolve().parents[1]
BEGIN = "<!-- rule-statistics:start -->"
END = "<!-- rule-statistics:end -->"
WINDOW = 10
ZONE = timezone(timedelta(hours=8))


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def snapshot(root, report):
    """Count actual exported entries. JSON and SRS represent the same rule sets."""
    counts = report["rule_counts"]
    if set(counts) != set(GROUPS):
        raise ValueError("Review chart categories against the new policy")
    loon = singbox = 0
    path = root / "subscriptions"
    for group in GROUPS:
        lines = (path / "loon" / f"{group}.list").read_text(encoding="utf-8").splitlines()
        size = sum(1 for line in lines if line.strip() and not line.lstrip().startswith("#"))
        omitted = report["format_limitations"][group]["loon_unsupported"]
        if size + len(omitted) != counts[group]:
            raise ValueError(f"Unexpected Loon export size for {group}")
        loon += size
        data = read(path / "sing-box" / f"{group}.json")
        singbox += sum(len(items) for rule in data["rules"] for items in rule.values())
    return {"counts": {k: counts[k] for k in GROUPS}, "loon": loon, "singbox": singbox}


def roll(history, current, day, release_id, scheduled):
    """One UTC+8 close per day. Same-day rebuilds replace the close, never the baseline."""
    rows = history["days"]
    if not rows:
        raise ValueError("Seed statistics with the last published day's totals")
    latest = date.fromisoformat(rows[-1]["date"])
    if not scheduled and release_id == history["release_id"]:
        day = latest  # A manual rebuild of an unchanged release is not a new observation.
    if day < latest:
        raise ValueError("Refusing to replace a newer statistics window")
    seen = {date.fromisoformat(row["date"]): row for row in rows}
    seen[day] = {"date": day.isoformat(), **current}
    # During a gap the last published subscriptions remain in effect.
    start = max(min(seen), day - timedelta(days=WINDOW))
    previous = seen[max(d for d in seen if d <= start)]
    window = []
    while start <= day:
        previous = seen.get(start, {**previous, "date": start.isoformat(), "carried": True})
        window.append(previous)
        start += timedelta(days=1)
    if len(window) < 2:
        raise ValueError("A prior close is required for daily changes")
    return {"release_id": release_id, "days": window}


def duplicate_count(report):
    peers = defaultdict(set)
    for entry in report["retained_exact_duplicates"]:
        peers[json.dumps(entry["rule"], sort_keys=True)].update(entry["categories"])
    return sum(len(names) - 1 for names in peers.values())


def section(days, report, checks):
    first, yesterday, last = days[0], days[-2], days[-1]
    n = len(days) - 1
    count, change = total(last), total(last) - total(yesterday)
    distinct = count - duplicate_count(report)

    def picture(stem, alt):
        path = "reports/figures/" + stem
        return (f'<picture><source media="(prefers-color-scheme: dark)" srcset="{path}-dark.svg">'
                f'<img width="{WIDTH}" src="{path}.svg" alt="{alt}"></picture>')

    def client(row, prior, key):
        return f'{row[key]:,} ({signed(row[key] - prior[key])})'

    lines = [
        f'**{last["date"]}** · [校验通过 / Checks passed](reports/validation.json) '
        f'**{checks.total()}/{checks.total()}**',
        "", '<p align="center">',
        picture("total", f'规则总量 / Total entries · {count:,}'),
        picture("change", f'每日净变动 / Daily net change · {signed(change)}'),
        '</p>', "",
        f'**Loon** {client(last, yesterday, "loon")} · **sing-box** {client(last, yesterday, "singbox")}',
    ]
    regex = sum(rule["type"] == "domain_regex" for limits in report["format_limitations"].values()
                for rule in limits["loon_unsupported"])
    if regex and last["singbox"] == count and regex == count - last["loon"]:
        lines[-1] += "<br>"
        lines += [f"sing-box 另含 {regex:,} 条域名正则规则。<br>",
                  f"The sing-box export includes {regex:,} additional domain regex rules."]
    lines += ["", "<details>", "<summary>分类明细与统计口径 / Breakdown and notes</summary>", "",
              "#### 按分类统计 / By category", "",
              f"| 分类<br>Category | 条数<br>Total | 日变动<br>1d net | {n} 日变动<br>{n}d net |",
              "| :--- | ---: | ---: | ---: |"]
    for key in GROUPS:
        v = last["counts"][key]
        lines.append(f'| {key} | {v:,} | {signed(v - yesterday["counts"][key])} | '
                     f'{signed(v - first["counts"][key])} |')
    lines += [
        f'| **合计 / Total** | **{count:,}** | **{signed(change)}** | **{signed(count-total(first))}** |',
        "", f"总量为导出前各分类条数之和。跨分类去重后共 {distinct:,} 条。<br>",
        f"The total counts entries in each category before export. Removing duplicates leaves {distinct:,} distinct entries.",
        "", "#### 每日条数与净变动 / Daily totals and net changes", "",
        "| 日期 / Date | Loon | sing-box |", "| :--- | ---: | ---: |",
    ]
    for i in range(n, 0, -1):
        row, prev = days[i], days[i-1]
        mark = "†" if row.get("carried") else ""
        lines.append(f'| {row["date"][5:]}{mark} | {client(row, prev, "loon")} | {client(row, prev, "singbox")} |')
    if any(r.get("carried") for r in days[1:]):
        lines += ["", "† 当日无新记录，沿用上一版。 / No new snapshot. Previous totals carried forward."]
    lines += [
        "", f'按 UTC+8 统计，括号内为较前一日的净变动。{first["date"]} 的基数为 '
        f'Loon {first["loon"]:,} 条、sing-box {first["singbox"]:,} 条。<br>',
        f'Days use UTC+8. Parentheses show daily changes. On {first["date"]}, '
        f'Loon had {first["loon"]:,} entries and sing-box had {first["singbox"]:,}.',
        "", "#### 分流校验 / Routing checks", "",
        f'Loon {checks["loon"]}/{checks["loon"]} · sing-box {checks["singbox"]}/{checks["singbox"]}',
        "", "校验仅覆盖分流匹配结果，不涉及网络连通性或速度。<br>",
        "These checks verify rule matches. They do not measure connectivity or speed.",
        "", "[统计数据 / Statistics](reports/statistics.json) · "
        "[冲突报告 / Conflicts](reports/conflicts.md) · [校验结果 / Validation](reports/validation.json)",
        "", "</details>",
    ]
    return "\n".join(lines)


def replace_section(markdown, block):
    if markdown.count(BEGIN) != 1 or markdown.count(END) != 1 or markdown.index(END) < markdown.index(BEGIN):
        raise ValueError("Expected exactly one ordered rule statistics block")
    return markdown.split(BEGIN)[0] + BEGIN + "\n" + block + "\n" + END + markdown.split(END)[1]


def refresh(root, day, scheduled=False):
    reports = root / "reports"
    validation = read(reports / "validation.json")
    probes = validation["probes"]
    if not validation["passed"] or not all(p["passed"] for p in probes):
        raise ValueError("Refusing to publish failed validation")
    checks = Counter(p["client"] for p in probes)
    if set(checks) != {"loon", "singbox"}:
        raise ValueError("Missing client checks")
    report = read(reports / "conflicts.json")
    state = reports / "statistics.json"
    current = snapshot(root, report)
    history = roll(read(state), current, day, read(reports / "release.json")["release_id"], scheduled)
    days = history["days"]
    readme = root / "README.md"
    updated = replace_section(readme.read_text(encoding="utf-8"), section(days, report, checks))
    output = {readme: updated, state: json.dumps(history, indent=2) + "\n"}
    for stem in ("total", "change"):
        for dark in (False, True):
            name = stem + ("-dark" if dark else "") + ".svg"
            output[reports / "figures" / name] = figure(days, stem == "change", dark)
    for path, data in output.items():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(data, encoding="utf-8")


if __name__ == "__main__":
    refresh(ROOT, datetime.now(ZONE).date(), scheduled=os.getenv("GITHUB_EVENT_NAME") == "schedule")
