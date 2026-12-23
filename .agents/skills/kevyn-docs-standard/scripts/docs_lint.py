#!/usr/bin/env python3
"""docs_lint.py: no-install docs checker for kevyn-docs-standard.

Usage:
  python3 docs_lint.py [PATH ...] [--wiki] [--fix-backlinks] [--strict]
                       [--stale-days N] [--skip DIR] [--json] [--quiet]

Checks markdown files for broken relative links and anchors, em dashes,
banned phrases, US spellings, missing or stale 'Last reviewed' stamps,
missing 'See also' / 'Linked from' sections, wall-of-text runs, long
procedures with no diagram, styles that Gitea/GitHub strip, and possible
internal addresses. Exit code 1 when errors are found (or warnings with
--strict). Python 3.8+ standard library only.

Allow-list repo terms (for example a 'catalog' feature name) with --allow WORD
or a .docs-lint-allow file (one word or phrase per line) in the path you lint.
Suppress checks for a block with <!-- docs-lint: off --> ... <!-- docs-lint: on -->
or for one line with <!-- docs-lint: ignore --> at the end of the line.
"""
import argparse, datetime as dt, json, os, re, sys, unicodedata
from collections import defaultdict

SKIP_DIRS = {".git", "node_modules", "vendor", "dist", "build", ".venv", "venv",
             "__pycache__", ".next", "target", ".cache", "third_party"}
NO_STAMP = {"changelog.md", "agents.md", "claude.md", "license.md", "_sidebar.md",
            "_footer.md", "security.md", "contributing.md", "code_of_conduct.md",
            "pull_request_template.md"}

BANNED = [
    r"leverag(e|es|ed|ing)", r"utili[sz](e|es|ed|ing|ation)", r"seamless(ly)?", r"robust",
    r"cutting[- ]edge", r"state[- ]of[- ]the[- ]art", r"best[- ]in[- ]class", r"world[- ]class",
    r"next[- ]generation", r"game[- ]chang(er|ing)", r"revolutionar(y|ise|ize)", r"delve",
    r"deep dive", r"dive into", r"unlock(s|ed|ing)? the", r"unleash", r"empower(s|ed|ing)?",
    r"elevate(s|d)?", r"supercharg(e|es|ed|ing)", r"harness(es|ed|ing)? the power",
    r"in today'?s fast[- ]paced", r"ever[- ]evolving", r"at the end of the day",
    r"it'?s (important|worth) (to note|noting)", r"please note that", r"needless to say",
    r"in order to", r"prior to", r"subsequent to", r"holistic", r"synerg(y|ies)", r"paradigm",
    r"click here", r"comprehensive suite", r"i hope this helps", r"great question",
    r"(?<![\w-])simply(?![\w-])", r"(?<![\w-])obviously(?![\w-])",
]
BANNED_RE = re.compile(r"\b(" + "|".join(BANNED) + r")\b", re.I)

US_AU = {
    "color": "colour", "colors": "colours", "colored": "coloured", "coloring": "colouring",
    "center": "centre", "centers": "centres", "centered": "centred", "meter": "metre (length)",
    "meters": "metres (length)", "liter": "litre", "liters": "litres", "organize": "organise",
    "organized": "organised", "organizing": "organising", "organization": "organisation",
    "organizations": "organisations", "analyze": "analyse", "analyzed": "analysed",
    "analyzing": "analysing", "behavior": "behaviour", "behaviors": "behaviours",
    "catalog": "catalogue", "gray": "grey", "defense": "defence", "fulfill": "fulfil",
    "aluminum": "aluminium", "favor": "favour", "favorite": "favourite", "honor": "honour",
    "labor": "labour", "neighbor": "neighbour", "optimize": "optimise", "optimized": "optimised",
    "optimization": "optimisation", "prioritize": "prioritise", "recognize": "recognise",
    "customize": "customise", "customized": "customised", "initialize": "initialise",
    "initialized": "initialised", "normalize": "normalise", "serialize": "serialise",
    "summarize": "summarise", "minimize": "minimise", "maximize": "maximise",
    "authorize": "authorise", "authorized": "authorised", "authorization": "authorisation",
    "standardize": "standardise", "synchronize": "synchronise", "visualize": "visualise",
    "modeling": "modelling", "labeled": "labelled", "labeling": "labelling",
    "canceled": "cancelled", "canceling": "cancelling", "traveled": "travelled",
    "tire": "tyre", "tires": "tyres", "license": "licence (noun) / license (verb): check",
    "practicing": "practising", "judgment": "judgement", "artifact": "artefact",
    "artifacts": "artefacts", "program's": "program's", "dialog": "dialogue (prose)",
    "fiber": "fibre", "theater": "theatre", "percent": "per cent (or %)",
}
US_AU.pop("program's")
US_RE = re.compile(r"(?<![\w`/.-])(" + "|".join(sorted(map(re.escape, US_AU), key=len, reverse=True)) + r")(?![\w`/-])", re.I)

INTERNAL_RE = re.compile(
    r"\b(10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}"
    r"|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}|[a-z0-9-]+\.ts\.net|[a-z0-9-]+\.tail[a-z0-9]+\.ts\.net)\b", re.I)
STAMP_RE = re.compile(r"Last reviewed:?\**\s*:?\s*\**\s*(\d{4}-\d{2}-\d{2}|YYYY-MM-DD)", re.I)
LINK_RE = re.compile(r"(?<!!)\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+\"[^\"]*\")?\s*\)")
IMG_RE = re.compile(r"!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?")
HEAD_RE = re.compile(r"^(#{1,6})\s+(.*?)\s*#*\s*$")
STRIPPED_RE = re.compile(r"<(td|th|tr|table)[^>]*\b(style|bgcolor)=|<font\b|<svg\b", re.I)
EMOJI_RE = re.compile("[\U0001F300-\U0001FAFF\u2600-\u27BF\u2B00-\u2BFF]")


def slugify(text, seen):
    t = re.sub(r"<[^>]+>", "", text)
    t = re.sub(r"`([^`]*)`", r"\1", t)
    t = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", t)
    t = t.strip().lower()
    out = []
    for ch in t:
        cat = unicodedata.category(ch)
        if ch in " -":
            out.append("-" if ch == " " else ch)
        elif ch == "_" or cat[0] in ("L", "N") or cat == "Mn":
            out.append(ch)
    s = "".join(out)
    base, n = s, seen.get(s, 0)
    if n:
        s = f"{base}-{n}"
    seen[base] = n + 1
    return s


class Doc:
    def __init__(self, path, root):
        self.path = path
        self.rel = os.path.relpath(path, root)
        with open(path, encoding="utf-8", errors="replace") as f:
            self.text = f.read()
        self.lines = self.text.splitlines()
        self.anchors, self.prose, self.links, self.title = set(), [], [], None
        self.has_mermaid = "```mermaid" in self.text
        self._parse()

    def _parse(self):
        seen, in_code, fence, off, in_bl = {}, False, "", False, False
        fm_end = 0
        if self.lines and self.lines[0].strip() == "---":
            for j, l in enumerate(self.lines[1:], 2):
                if l.strip() == "---":
                    fm_end = j
                    break
        for i, raw in enumerate(self.lines, 1):
            if i <= fm_end:
                self.prose.append((i, None))
                continue
            s = raw.strip()
            if re.match(r"^(```|~~~)", s):
                if not in_code:
                    in_code, fence = True, s[:3]
                elif s.startswith(fence):
                    in_code = False
                self.prose.append((i, None))
                continue
            if in_code:
                self.prose.append((i, None))
                continue
            for m in re.finditer(r"<a\s+(?:name|id)=\"([^\"]+)\"", raw):
                self.anchors.add(m.group(1).lower())
            h = HEAD_RE.match(raw)
            if h:
                slug = slugify(h.group(2), seen)
                self.anchors.add(slug)
                if self.title is None and len(h.group(1)) == 1:
                    self.title = re.sub(r"<!--.*?-->", "", h.group(2)).strip()
            if "backlinks:start" in raw:
                in_bl = True
            if "backlinks:end" in raw:
                in_bl = False
            if "docs-lint: off" in raw:
                off = True
            if "docs-lint: on" in raw:
                off = False
                self.prose.append((i, None))
                continue
            nocode = re.sub(r"`[^`]*`", "", raw)
            if not in_bl:
                for m in LINK_RE.finditer(nocode):
                    self.links.append((i, m.group(2)))
                for m in IMG_RE.finditer(nocode):
                    self.links.append((i, m.group(2)))
            ignore = off or "docs-lint: ignore" in raw
            clean = re.sub(r"`[^`]*`", "", raw)
            clean = re.sub(r"<!--.*?-->", "", clean)
            clean = re.sub(r"\]\([^)]*\)", "]", clean)
            clean = re.sub(r"https?://\S+", "", clean)
            self.prose.append((i, None if ignore else clean))
        if self.title is None:
            self.title = os.path.splitext(os.path.basename(self.path))[0]


def find_md(paths, skip):
    files = []
    for p in paths:
        if os.path.isfile(p):
            files.append(os.path.abspath(p))
            continue
        for dp, dns, fns in os.walk(p):
            dns[:] = [d for d in dns if d not in SKIP_DIRS and d not in skip and not d.startswith(".") or d in (".gitea", ".github")]
            files += [os.path.abspath(os.path.join(dp, f)) for f in fns if f.lower().endswith(".md")]
    return sorted(set(files))


def resolve(doc, target, wiki, by_path, by_wiki):
    if re.match(r"^[a-z][a-z0-9+.-]*:", target, re.I) or target.startswith("//"):
        return "external", None, None
    path, _, anchor = target.partition("#")
    path = path.split("?")[0]
    from urllib.parse import unquote
    path = unquote(path)
    if not path:
        return "ok", doc, anchor
    if wiki and not os.path.splitext(path)[1]:
        key = os.path.basename(path).replace(" ", "-").lower()
        d = by_wiki.get(key)
        return ("ok", d, anchor) if d else ("missing", None, anchor)
    base = os.path.dirname(doc.path)
    full = os.path.normpath(os.path.join(base, path)) if not path.startswith("/") else None
    if full is None:
        return "external", None, None
    if os.path.isdir(full):
        for idx in ("README.md", "index.md", "Home.md"):
            if os.path.exists(os.path.join(full, idx)):
                return "ok", by_path.get(os.path.join(full, idx)), anchor
        return "ok", None, None
    if os.path.exists(full):
        return "ok", by_path.get(full), anchor
    return "missing", None, anchor


def lint(docs, args, root):
    issues = []
    add = lambda d, ln, lvl, code, msg: issues.append(dict(file=d.rel, line=ln, level=lvl, code=code, msg=msg))
    by_path = {d.path: d for d in docs}
    by_wiki = {os.path.splitext(os.path.basename(d.path))[0].replace(" ", "-").lower(): d for d in docs}
    graph = defaultdict(set)
    today = dt.date.today()
    for d in docs:
        name = os.path.basename(d.path).lower()
        is_tpl = "/templates/" in d.path.replace("\\", "/") or "Template:" in d.text[:300]
        # links
        for ln, tgt in ([] if is_tpl else d.links):
            state, td, anchor = resolve(d, tgt, args.wiki, by_path, by_wiki)
            if state == "missing":
                add(d, ln, "ERROR", "broken-link", f"link target not found: {tgt}")
            elif state == "ok" and td is not None:
                if td is not d:
                    graph[td.path].add(d.path)
                if anchor and not re.match(r"^L\d+", anchor) and anchor.lower() not in td.anchors:
                    add(d, ln, "ERROR", "broken-anchor", f"no heading '#{anchor}' in {td.rel}")
        # prose checks
        para_run, para_start, in_para, steps, wall_flagged = 0, 0, False, 0, set()
        for ln, txt in d.prose:
            if txt is None:
                in_para = False
                continue
            if "\u2014" in txt:
                add(d, ln, "ERROR", "em-dash", "em dash found; use a full stop, comma, colon or brackets")
            if "\u2015" in txt:
                add(d, ln, "ERROR", "em-dash", "horizontal bar found; rewrite")
            for m in BANNED_RE.finditer(txt):
                if m.group(0).lower() in args.allow:
                    continue
                add(d, ln, "WARN", "banned-phrase", f"'{m.group(0)}': see reference/style.md")
            for m in US_RE.finditer(txt):
                w = m.group(0)
                if w.lower() in args.allow:
                    continue
                add(d, ln, "WARN", "us-spelling", f"'{w}' -> {US_AU.get(w.lower(), '?')}")
            if not args.public_ok:
                for m in INTERNAL_RE.finditer(txt):
                    add(d, ln, "WARN", "internal-address", f"possible internal address '{m.group(0)}'; use a placeholder in public or mirrored repos")
            if STRIPPED_RE.search(txt):
                add(d, ln, "WARN", "stripped-html", "style/bgcolor on table cells, <font> and inline <svg> are stripped by Gitea and GitHub")
            if re.search(r"<span[^>]*style=", txt, re.I) and not EMOJI_RE.search(txt) and not re.search(r">\s*\w", txt):
                add(d, ln, "WARN", "colour-only", "coloured span with no emoji or text; colour must not be the only signal")
            s = txt.strip()
            if re.match(r"^\d+\.\s", s):
                steps += 1
            structural = (not s or s.startswith(("#", "|", ">", "-", "*", "+", "<", "![")) or re.match(r"^\d+\.\s", s))
            if s and not structural:
                if not in_para:
                    para_run += 1
                    if para_run == 1:
                        para_start = ln
                    in_para = True
            elif s:
                para_run, in_para = 0, False
            else:
                in_para = False
            if para_run > 5 and para_start not in wall_flagged:
                wall_flagged.add(para_start)
                add(d, para_start, "WARN", "wall-of-text", "more than 5 paragraphs in a row; add a table, list, diagram or callout")
        if steps >= 8 and not d.has_mermaid and not is_tpl:
            add(d, 1, "INFO", "no-diagram", f"{steps} numbered steps and no Mermaid diagram; add a flowchart if it's a process")
        # stamps and nav
        is_doc_page = (("/docs/" in "/" + d.rel.replace("\\", "/")) or args.wiki) and name not in NO_STAMP
        if is_tpl:
            continue
        if name not in NO_STAMP and (is_doc_page or name == "readme.md"):
            m = STAMP_RE.search(d.text)
            if not m:
                add(d, 1, "WARN", "no-stamp", "missing 'Last reviewed: YYYY-MM-DD'")
            elif m.group(1) == "YYYY-MM-DD":
                add(d, 1, "WARN", "stamp-placeholder", "Last reviewed still YYYY-MM-DD")
            else:
                age = (today - dt.date.fromisoformat(m.group(1))).days
                if age > args.stale_days:
                    add(d, 1, "WARN", "stale", f"last reviewed {age} days ago (limit {args.stale_days})")
        if is_doc_page and not name.startswith("_") and name != "home.md":
            if not re.search(r"^#{2,3}\s+See also\s*$", d.text, re.M | re.I):
                add(d, 1, "WARN", "no-see-also", "missing '## See also' section")
            if "backlinks:start" not in d.text:
                add(d, 1, "WARN", "no-backlinks", "missing '## Linked from' block with <!-- backlinks:start/end --> markers")
    return issues, graph


def fix_backlinks(docs, graph, args):
    changed = 0
    by_path = {d.path: d for d in docs}
    pat = re.compile(r"(<!--\s*backlinks:start\s*-->)(.*?)(<!--\s*backlinks:end\s*-->)", re.S)
    for d in docs:
        if "backlinks:start" not in d.text:
            continue
        srcs = sorted(graph.get(d.path, ()), key=lambda p: by_path[p].title.lower())
        items = []
        for p in srcs:
            if args.wiki:
                href = os.path.splitext(os.path.basename(p))[0].replace(" ", "-")
            else:
                href = os.path.relpath(p, os.path.dirname(d.path)).replace(os.sep, "/")
            items.append(f"- [{by_path[p].title}]({href})")
        body = "\n" + ("\n".join(items) if items else "- _Nothing links here yet._") + "\n"
        new = pat.sub(lambda m: m.group(1) + body + m.group(3), d.text, count=1)
        if new != d.text:
            with open(d.path, "w", encoding="utf-8") as f:
                f.write(new)
            d.text = new
            changed += 1
    return changed


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("paths", nargs="*", default=["."])
    ap.add_argument("--wiki", action="store_true", help="wiki mode: extension-less page links")
    ap.add_argument("--fix-backlinks", action="store_true", help="rewrite backlinks blocks from the link graph")
    ap.add_argument("--strict", action="store_true", help="exit 1 on warnings too")
    ap.add_argument("--stale-days", type=int, default=180)
    ap.add_argument("--skip", action="append", default=[], help="extra directory name to skip")
    ap.add_argument("--public-ok", action="store_true", help="skip internal-address check (private Gitea-only repo)")
    ap.add_argument("--allow", action="append", default=[], help="word or phrase to allow (repeatable)")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--quiet", action="store_true", help="errors only")
    args = ap.parse_args()
    root = os.path.commonpath([os.path.abspath(p) if os.path.isdir(p) else os.path.dirname(os.path.abspath(p)) for p in args.paths])
    allow = {w.lower() for w in args.allow}
    for p in args.paths:
        f = os.path.join(p if os.path.isdir(p) else os.path.dirname(p) or ".", ".docs-lint-allow")
        if os.path.exists(f):
            with open(f, encoding="utf-8") as fh:
                allow |= {l.strip().lower() for l in fh if l.strip() and not l.startswith("#")}
    args.allow = allow
    files = find_md(args.paths, set(args.skip))
    docs = [Doc(f, root) for f in files]
    issues, graph = lint(docs, args, root)
    if args.fix_backlinks:
        n = fix_backlinks(docs, graph, args)
        print(f"backlinks: updated {n} file(s)", file=sys.stderr)
    errs = sum(i["level"] == "ERROR" for i in issues)
    warns = sum(i["level"] == "WARN" for i in issues)
    if args.json:
        print(json.dumps(dict(files=len(docs), errors=errs, warnings=warns, issues=issues), indent=1))
    else:
        for i in issues:
            if args.quiet and i["level"] != "ERROR":
                continue
            print(f"{i['file']}:{i['line']}: {i['level']} [{i['code']}] {i['msg']}")
        print(f"\n{len(docs)} file(s): {errs} error(s), {warns} warning(s), {len(issues) - errs - warns} info", file=sys.stderr)
    sys.exit(1 if errs or (args.strict and warns) else 0)


if __name__ == "__main__":
    main()
