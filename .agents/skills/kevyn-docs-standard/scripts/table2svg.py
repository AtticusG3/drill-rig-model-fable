#!/usr/bin/env python3
"""table2svg.py: turn a CSV into a shaded SVG table for docs/assets/.

Usage:
  python3 table2svg.py in.csv out.svg [--status-col NAME] [--title TEXT]

Header row is shaded dark slate with white text, body rows are zebra
striped, and cells in the status column are tinted by meaning
(🟢/ok/pass/done/low, 🟡/watch/partial/medium, 🔴/fail/blocked/high,
🔵/info/planned). The cell text is kept, so colour is never the only
signal. Standard library only.
"""
import argparse, csv, html, sys

PAL = {
    "good": ("#c8e6c9", "#1b5e20"), "watch": ("#fff9c4", "#5d4037"),
    "bad": ("#ffcdd2", "#b71c1c"), "info": ("#e3f2fd", "#0d47a1"),
}
KEYS = {
    "good": ("🟢", "ok", "pass", "done", "low", "green", "current", "yes"),
    "watch": ("🟡", "watch", "partial", "medium", "review", "amber", "warn"),
    "bad": ("🔴", "fail", "blocked", "high", "red", "stop", "wrong", "no"),
    "info": ("🔵", "info", "planned", "todo", "blue"),
}


def tone(text):
    t = text.strip().lower()
    for k, keys in KEYS.items():
        if any(t.startswith(x) or x in t.split() for x in keys):
            return k
    return None


def width(s):
    return sum(14 if ord(c) > 0x2000 else 7.2 for c in s)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("csv")
    ap.add_argument("svg")
    ap.add_argument("--status-col")
    ap.add_argument("--title")
    a = ap.parse_args()
    with open(a.csv, newline="", encoding="utf-8") as f:
        rows = [r for r in csv.reader(f) if r]
    if not rows:
        sys.exit("empty CSV")
    head, body = rows[0], rows[1:]
    n = len(head)
    body = [r + [""] * (n - len(r)) for r in body]
    sc = head.index(a.status_col) if a.status_col in head else None
    pad, rh, font = 12, 30, 13
    cw = [max(width(r[i]) for r in [head] + body) + 2 * pad for i in range(n)]
    W = int(sum(cw)) + 2
    top = 34 if a.title else 0
    H = top + rh * (len(body) + 1) + 2
    out = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" '
           f'font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="{font}" role="img">']
    out.append(f"<title>{html.escape(a.title or 'Table')}</title>")
    out.append(f'<rect x="0" y="0" width="{W}" height="{H}" fill="#ffffff"/>')
    if a.title:
        out.append(f'<text x="2" y="22" font-size="15" font-weight="bold" fill="#263238">{html.escape(a.title)}</text>')
    y = top + 1
    x = 1
    out.append(f'<rect x="1" y="{y}" width="{W-2}" height="{rh}" fill="#37474f"/>')
    for i, h in enumerate(head):
        out.append(f'<text x="{x+pad}" y="{y+rh/2+font/2.8:.1f}" fill="#ffffff" font-weight="bold">{html.escape(h)}</text>')
        x += cw[i]
    for r_i, row in enumerate(body):
        y += rh
        zebra = "#f5f7f8" if r_i % 2 else "#ffffff"
        out.append(f'<rect x="1" y="{y}" width="{W-2}" height="{rh}" fill="{zebra}"/>')
        x = 1
        for i, cell in enumerate(row):
            fg = "#263238"
            t = tone(cell) if i == sc else None
            if t:
                bg, fg = PAL[t]
                out.append(f'<rect x="{x}" y="{y}" width="{cw[i]}" height="{rh}" fill="{bg}"/>')
            bold = ' font-weight="bold"' if t else ""
            out.append(f'<text x="{x+pad}" y="{y+rh/2+font/2.8:.1f}" fill="{fg}"{bold}>{html.escape(cell)}</text>')
            x += cw[i]
    out.append(f'<rect x="1" y="{top+1}" width="{W-2}" height="{H-top-2}" fill="none" stroke="#b0bec5"/>')
    out.append("</svg>")
    with open(a.svg, "w", encoding="utf-8") as f:
        f.write("\n".join(out))
    print(f"wrote {a.svg} ({len(body)} rows)")


if __name__ == "__main__":
    main()
