"""Small, dependency-free SVG figures for the repository's Markdown renderer."""
from datetime import date
from math import ceil, floor, log10
from xml.sax.saxutils import escape

WIDTH = 354
HEIGHT = 327
GROUPS = ("US", "Crypto", "Overseas", "Direct")
NAMES = ("美区", "加密", "海外", "直连")
LIGHT = dict(bg="#ffffff", ink="#153651", navy="#173f66", blue="#2a6899",
             red="#b54437", label="#425d71", plot="#e9eff3", grid="#ffffff",
             axis="#b6c7d2", bars=("#336995", "#bb8424", "#39877e", "#c36151"))
DARK = dict(bg="#0d1117", ink="#edf4fc", navy="#bddcf4", blue="#8cbfe6",
            red="#ff9a8b", label="#bfd1de", plot="#192836", grid="#364c5c",
            axis="#5b7386", bars=("#6fa5d1", "#eab751", "#6dc1b0", "#e18472"))


def total(row):
    return sum(row["counts"].values())


def signed(number):
    return f"{number:+,}" if number else "0"


def ticks(low, high, intervals=4):
    """Choose integer steps and keep flat series readable."""
    target = max(1, (high - low) / intervals)
    power = 10 ** floor(log10(target))
    step = next(int(m * power) for m in (1, 2, 2.5, 5, 10) if int(m * power) >= target)
    start, end = floor(low / step) * step, ceil(high / step) * step
    if start == end:
        start, end = max(0, start - 2), end + 2
    return list(range(start, end + 1, step))


def figure(days, change, dark):
    """Plot totals or signed category deltas. days[0] is the unplotted baseline."""
    p = DARK if dark else LIGHT
    values = [total(row) for row in days[1:]]
    diffs = [[b["counts"].get(k, 0) - a["counts"].get(k, 0) for k in GROUPS]
             for a, b in zip(days, days[1:])]
    net = values[-1] - total(days[0])
    average = f"{net / len(values):+.1f}".removesuffix(".0") if net else "0"
    name = "每日净变动 / Daily net change" if change else "规则总量 / Total entries"
    primary = signed(sum(diffs[-1])) if change else f"{values[-1]:,}"
    secondary = average if change else signed(net)
    text = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{WIDTH}" height="{HEIGHT}" '
            f'viewBox="0 0 {WIDTH} {HEIGHT}" role="img" aria-labelledby="title desc">',
            f'<title id="title">{name}</title>',
            f'<desc id="desc">{days[1]["date"]} – {days[-1]["date"]} · {primary}</desc>',
            '<g font-family="Arial, Helvetica, PingFang SC, Microsoft YaHei, Noto Sans CJK SC, sans-serif">']

    def rect(x, y, w, h, color):
        text.append(f'<rect x="{x:.2f}" y="{y:.2f}" width="{w:.2f}" height="{h:.2f}" fill="{color}"/>')

    def label(x, y, s, size=13, color="label", anchor="start", bold=False, serif=False):
        family = ' font-family="Songti SC, SimSun, Noto Serif CJK SC, serif"' if serif else ""
        weight = ' font-weight="700"' if bold else ""
        text.append(f'<text x="{x:.2f}" y="{y:.2f}" fill="{p[color]}" font-size="{size}" '
                    f'text-anchor="{anchor}"{weight}{family}>{escape(str(s))}</text>')

    rect(0, 0, WIDTH, HEIGHT, p["bg"])
    rect(6, 3, 342, 3, p["navy"])
    label(6, 32, "B" if change else "A", 18, "blue", bold=True)
    cn, en = name.split(" / ")
    label(29, 32, cn, 18, "ink", bold=True, serif=True)
    label(29 + len(cn) * 18 + 9, 32, en, 16, "navy", bold=True)
    label(6, 81, primary, min(38, 238 / len(primary)), "red" if change else "navy", bold=True)
    right = 348 - max(48, len(secondary) * 13 + 10)
    label(right, 60, f"{len(values)} 日均值" if change else f"{len(values)} 日净变动", anchor="end")
    label(right, 78, f"{len(values)}-day average" if change else f"{len(values)}-day net", anchor="end")
    label(348, 74, secondary, 22, "navy", "end", True)

    if change:
        bottom = [sum(min(v, 0) for v in row) for row in diffs]
        top = [sum(max(v, 0) for v in row) for row in diffs]
        axis = ticks(min(bottom), max(top), 5)
    else:
        axis = ticks(min(values), max(values))
    left = max(34, 8 * max(len(f"{t:,}") for t in axis) + 10)
    step = (348 - left) / len(values)
    xs = [left + step * (i + .5) for i in range(len(values))]
    y0, y1 = 115 if change else 104, 247

    def y(v):
        return y1 - (v - axis[0]) * (y1 - y0) / (axis[-1] - axis[0])

    rect(left, 98, 348 - left, 157, p["plot"])
    for t in axis:
        rect(left, y(t) - .5, 348 - left, 1.2, p["axis" if t == 0 else "grid"])
        label(left - 6, y(t) + 4.4, f"{t:,}", 13, anchor="end")

    dates = [date.fromisoformat(row["date"]) for row in days]
    for i, (x, d) in enumerate(zip(xs, dates[1:])):
        start = i == 0 or d.day == 1
        label(x, 273, f"{d.month}/{d.day}" if start else d.day, 12.5 if start else 13,
              "navy" if i == len(xs) - 1 else "label", "middle", i == len(xs) - 1)

    if change:
        for x, row in zip(xs, diffs):
            pos = neg = 0
            # Stack gains and losses separately so offsetting changes stay visible.
            for i in (2, 0, 1, 3):
                amount = row[i]
                if amount == 0:
                    continue
                if amount > 0:
                    lo, hi = pos, pos + amount
                    pos = hi
                else:
                    lo, hi = neg + amount, neg
                    neg = lo
                w = min(21, step * .64)
                rect(x - w / 2, y(hi), w, y(lo) - y(hi), p["bars"][i])
            n = sum(row)
            label(x, y(pos) - 5, n, min(13, 42 / len(str(n))), "navy" if n else "label",
                  "middle", bool(n))
        for i, (cn, group) in enumerate(zip(NAMES, GROUPS)):
            x, line = (9, 169)[i % 2], 295 + 19 * (i // 2)
            rect(x, line - 10, 10, 10, p["bars"][i])
            label(x + 17, line, f"{cn} {group}", 13.5)
    else:
        points = " ".join(f"{x:.2f},{y(v):.2f}" for x, v in zip(xs, values))
        text.append(f'<polyline points="{points}" stroke="{p["blue"]}" stroke-width="2.6" '
                    'stroke-linejoin="round" fill="none"/>')
        for i, (x, v) in enumerate(zip(xs, values)):
            final = i == len(xs) - 1
            fill = p["red" if final else "blue"]
            text.append(f'<circle cx="{x:.2f}" cy="{y(v):.2f}" r="{4.7 if final else 3.4}" '
                        f'fill="{fill}" stroke="{p["bg"]}" stroke-width="1.3"/>')
        d = dates[0]
        label(8, 295, f"{d.month} 月 {d.day} 日基数", 13.5)
        label(8, 314, f"{d.day} {d:%b} baseline", 13.5)
        label(346, 306, f"{total(days[0]):,}", 18, "navy", "end", True)
    rect(6, 324, 342, 1, p["axis"])
    return "\n".join(text + ["</g></svg>", ""])
