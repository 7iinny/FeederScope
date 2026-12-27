"""Build the offline FeederScope classroom ZIP with Python stdlib and Node.js 24+."""

import csv
from hashlib import sha256
from html.parser import HTMLParser
import io
import json
from math import isclose
from pathlib import Path
import posixpath
import re
import subprocess
import sys
from tempfile import TemporaryDirectory
from urllib.parse import unquote, urlsplit
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


ROOT = Path(__file__).resolve().parents[1]
APP = "FeederScope.html"
ARCHIVE = "FeederScope-study.zip"
SUMS = "SHA256SUMS.txt"
PREFIX = "FeederScope/"
CASES = ("original", "studio", "shared", "campus")
PYTHON = (sys.executable, "-I", "-B", "-X", "utf8")

# An explicit list keeps local experiments, caches and build dependencies out.
SOURCES = """
LICENSE
docs/study-pack.md docs/flow.md docs/cli.md docs/labs.md docs/validation.md
docs/interop.md docs/sample-license.txt
examples/original.json examples/studio.json examples/shared.json examples/campus.json
examples/dispatch.json examples/check_flow.py examples/FeederScope.ipynb examples/summarize_trials.py
verification/reference.json verification/requirements.txt
verification/test_newton.py verification/pandapower_check.py verification/test_trials.py
scripts/flow.mjs src/types.ts src/core/flow.ts src/core/study.ts src/core/compare.ts src/core/csv.ts
tests/flow.test.ts tests/flow-tree.test.ts tests/flow-lessons.test.ts tests/day.test.ts
tests/cli.test.ts tests/compare.test.ts tests/reference.test.ts tests/exports.test.ts
""".split()


def require(condition, message):
    if not condition:
        raise ValueError(message)


def run(root, *args):
    result = subprocess.run(args, cwd=root, capture_output=True, timeout=120)
    if result.returncode:
        log = (result.stdout + result.stderr).decode("utf-8", errors="replace")
        raise RuntimeError(f"{args[0]} failed ({result.returncode})\n{log[-3000:]}")
    return result.stdout


def start_page():
    """A compact, script-free bilingual entry. The full handout stays in docs."""
    resources = []
    for name in CASES:
        resources.append(
            f'<li><strong>{name}</strong>'
            f'<a href="examples/{name}.json" aria-label="{name} JSON">JSON</a>'
            f'<a href="examples/{name}-branches.csv" aria-label="{name} CSV">CSV</a></li>'
        )
    page = """<!doctype html>
<html lang="zh-CN"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>FeederScope · 离线课堂 / Offline lab</title>
<style>
*{box-sizing:border-box}
:root{--ink:#202149;--indigo:#37338b;--sea:#006b63;--line:#d6d9ec}
body{margin:0;background:#f5f6fc;color:var(--ink);font:16px/1.6 system-ui,"Microsoft YaHei",sans-serif}
main,header,footer{max-width:1060px;margin:auto;padding:0 clamp(16px,4vw,40px)}
header{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;
padding-block:24px;border-bottom:1px solid var(--line)}
h1,h2,h3,p{margin:0}h1{font-size:25px;letter-spacing:-.04em;display:flex;align-items:center;gap:10px}
h2{font-size:clamp(23px,3.2vw,31px);line-height:1.28;letter-spacing:-.025em;text-wrap:balance}
h3{font-size:19px}a{color:var(--indigo);text-underline-offset:4px;text-decoration-thickness:1px}
a:hover{color:var(--sea);text-decoration-thickness:2px}
a:focus-visible{outline:3px solid #a74b00;outline-offset:5px;border-radius:3px}
nav,footer{display:flex;gap:10px 22px;flex-wrap:wrap}
.lessons{display:grid;grid-template-columns:1fr 1fr;gap:4vw;padding-block:30px}
article{display:flex;flex-direction:column;align-items:flex-start;gap:14px;scroll-margin:20px}
.label{font-size:14px;font-weight:700;color:var(--sea);letter-spacing:.04em}
.launch{margin-top:auto;display:inline-block;padding:11px 19px;border-radius:9px;color:#fff;
background:var(--indigo);text-decoration:none;font-weight:650}
.launch:hover{background:var(--sea);color:white}
section{padding:20px clamp(14px,2.8vw,24px);border:1px solid var(--line);border-radius:14px;background:white}
ul{margin:14px 0 0;padding:0;list-style:none;display:grid;grid-template-columns:repeat(4,1fr);gap:12px}
li{border-top:2px solid var(--sea);padding-top:8px;display:flex;flex-wrap:wrap;gap:4px 16px}li strong{width:100%}
li a{padding:4px 0;font-size:15px}
.notes{display:grid;gap:14px;padding-block:22px}
pre{margin:0;padding:12px 16px;background:#e8eaf8;color:#24255c;border-left:3px solid var(--sea);
white-space:pre-wrap;overflow-wrap:anywhere;font:14px/1.7 Consolas,monospace}
footer{padding-block:18px 30px;border-top:1px solid var(--line);font-size:14px;color:#42456c}
footer p{flex-basis:100%}
@media(max-width:760px){.lessons{grid-template-columns:1fr;gap:26px}
article+article{border-top:1px solid var(--line);padding-top:22px}ul{grid-template-columns:1fr 1fr}}
@media(max-width:360px){li{gap:3px 9px}li a{font-size:14px}}
@media print{body{font-size:10pt;background:#fff}header{padding-block:8px}header nav{display:none}
.lessons{grid-template-columns:1fr 1fr;gap:22px;padding-block:16px}article{gap:8px}
article+article{padding-top:0;border:0}h2{font-size:15pt}h3{font-size:12pt}
.launch{background:transparent;color:var(--indigo);padding:0}ul{grid-template-columns:repeat(4,1fr)}
section,.notes,footer,pre{padding-block:10px;break-inside:avoid}footer,pre{font-size:9pt}}
</style></head><body>
<header><h1><svg aria-hidden="true" width="36" height="36" viewBox="0 0 36 36">
<rect width="36" height="36" rx="10" fill="#37338b"/>
<path d="M9 18h9V9h9M18 18v9h9" stroke="white" fill="none" stroke-width="2"/>
<g fill="#6ee7cd"><circle cx="9" cy="18" r="3"/><circle cx="27" cy="9" r="3"/>
<circle cx="27" cy="27" r="3"/></g></svg>FeederScope</h1>
<nav aria-label="语言 / Language"><a href="#zh">中文</a><a lang="en" href="#en">English</a></nav></header>
<main>
<div class="lessons">
<article id="zh" tabindex="-1">
<p class="label">离线课堂　·　10 分钟对比</p>
<h2>同样的电费，能少两小时低压吗？</h2>
<p>先看「重排后」18:00 的末端电压。再选「分三小时放电」，记下全天最低点和线损。两套方案在 17:00 至 20:00 都放出 73.7696 kWh。哪个小时变成了最低点？</p>
<a class="launch" href="FeederScope.html?lang=zh&amp;case=studio">打开中文实验室</a>
<nav aria-label="中文实验"><a href="FeederScope.html?lang=zh&amp;case=studio&amp;lab=split#experiments">三小时对比</a>
<a href="FeederScope.html?lang=zh#guide">操作指南</a></nav>
</article>
<article id="en" lang="en" tabindex="-1">
<p class="label">Offline lab · 10 minutes</p>
<h2>Can we prevent two hours of low voltage at the same cost?</h2>
<p>Check the voltage at 18:00 in Replanned. Switch to Three-hour split.
Compare daily losses and the time of the lowest voltage. Both plans deliver the same energy.</p>
<a class="launch" href="FeederScope.html?lang=en&amp;case=studio">Open the lab in English</a>
<nav aria-label="English lab"><a href="FeederScope.html?lang=en&amp;case=studio&amp;lab=split#experiments">Compare plans</a>
<a href="FeederScope.html?lang=en#guide">App guide</a></nav>
</article>
</div>
<section aria-labelledby="files">
<h3 id="files">实验输入与支路数据 · <span lang="en">Inputs and branch results</span></h3>
<ul lang="en">__FILES__</ul>
</section>
<div class="notes">
<nav aria-label="实验资料 / Study materials">
<a href="docs/study-pack.md">课堂指南 / <span lang="en">Handout</span></a>
<a href="examples/FeederScope.ipynb">笔记本 / <span lang="en">Notebook</span></a>
<a href="docs/labs.md">实验 / <span lang="en">Labs</span></a>
<a href="docs/flow.md">原理 / <span lang="en">Model</span></a>
<a href="docs/validation.md">校核 / <span lang="en">Validation</span></a>
<a href="docs/interop.md">数据交接 / <span lang="en">Data exchange</span></a></nav>
<p>可选复算 · <span lang="en">Optional checks from the extracted folder</span> ·
<a href="examples/check_flow.py" lang="en">Python</a> / <a href="docs/cli.md" lang="en">Node.js 24+</a></p>
<pre><code>python examples/check_flow.py examples/studio.json
node scripts/flow.mjs --demo campus --at 11:00</code></pre>
</div></main>
<footer><p>合成教学算例，仅用于稳态计算练习。<span lang="en">Synthetic examples for steady-state studies only.</span></p>
<a href="LICENSE">项目许可 / <span lang="en">License</span></a>
<a href="docs/sample-license.txt">数据许可 / <span lang="en">Sample license</span></a>
<a href="SHA256SUMS.txt" lang="en">SHA-256</a></footer>
</body></html>
"""
    return page.replace("__FILES__", "\n".join(resources)).encode("utf-8")


def sums(files):
    return "".join(f"{sha256(data).hexdigest()}  {name}\n"
                   for name, data in files.items()).encode("ascii")


def collect(release):
    path = release / APP
    require(path.is_file(), f"Build release/{APP} first with pnpm build.")
    app = path.read_bytes()
    for marker in (b'<script type="module">', b'id="licenses"', b'id="root"', b'FeederScope'):
        require(marker in app, f"Expected a self-contained app. Missing {marker!r}")
    assets = {name: (ROOT / name).read_bytes() for name in SOURCES}
    assets[APP] = app
    assets["START-HERE.html"] = start_page()
    # The classroom module scope exposes only the two dependency-free commands.
    project = json.loads((ROOT / "package.json").read_bytes())
    package = {k: project[k] for k in ("name", "version", "private", "type", "license", "engines")}
    package["scripts"] = {k: project["scripts"][k] for k in ("flow", "test")}
    assets["package.json"] = (json.dumps(package, indent=2) + "\n").encode()
    for name in SOURCES:
        if name.endswith(".md"):
            assets[name] = assets[name].replace(b"https://7iinny.github.io/FeederScope/",
                                                b"../FeederScope.html")
    for case in CASES:
        assets[f"examples/{case}-branches.csv"] = run(
            ROOT, "node", "scripts/flow.mjs", "--demo", case, "--format", "csv")
    assets[SUMS] = sums(dict(sorted(assets.items())))
    return assets


class LocalPage(HTMLParser):
    """Collect navigational targets and reject non-embedded browser dependencies."""

    def __init__(self):
        super().__init__()
        self.targets = []
        self.ids = set()
        self.in_style = False

    def handle_starttag(self, tag, attrs):
        self.in_style = tag == "style"
        attrs = dict(attrs)
        if "id" in attrs:
            self.ids.add(attrs["id"])
        for key in ("src", "href", "poster", "srcset"):
            value = attrs.get(key)
            if value and not value.startswith("data:"):
                require(tag == "a" and key == "href", f"Unbundled asset on {tag}: {value[:120]}")
                self.targets.append(value)

    def handle_endtag(self, tag):
        if tag == "style":
            self.in_style = False

    def handle_data(self, data):
        if self.in_style:
            require("@import" not in data, "External stylesheet import")
            for url in re.findall(r"""url\(\s*['"]?([^'")]+)""", data):
                require(url.startswith(("data:", "#")), f"Unbundled CSS asset: {url[:120]}")


def check_links(assets):
    count = 0
    for name, data in assets.items():
        text = data.decode("utf-8")
        if name.endswith(".html"):
            page = LocalPage()
            page.feed(text)
            page.close()
            targets = page.targets
            # Vite may reference a public asset from inside the module, outside HTML tags.
            assets_in_js = re.findall(
                r"""new URL\(\s*["']([^"']+)["']\s*,\s*import\.meta\.url\s*\)""", text)
            for asset in assets_in_js:
                require(asset.startswith("data:"), f"Unbundled module asset: {asset[:80]}")
        elif name.endswith((".md", ".ipynb")):
            if name.endswith(".ipynb"):
                text = "\n".join("".join(c["source"]) for c in json.loads(text)["cells"]
                                 if c["cell_type"] == "markdown")
            targets = re.findall(r"\[[^\]\n]+\]\(([^)\n]+)\)", text)
        elif name.endswith((".ts", ".mjs")):
            imports = re.findall(r"""(?:\bfrom\s+|\bimport\s*\(?\s*)['"]([^'"]+)['"]""", text)
            targets = [s for s in imports if not s.startswith("node:")]
            require(all(t.startswith(".") for t in targets), f"Package dependency in {name}")
        else:
            continue
        for target in targets:
            url = urlsplit(target)
            if url.scheme == "https" and name.endswith((".md", ".ipynb")):
                continue  # Optional citations are never accessed by the packager.
            require(not url.scheme and not url.netloc, f"Unexpected link {name} -> {target}")
            if url.path:
                path = posixpath.normpath(posixpath.join(posixpath.dirname(name), unquote(url.path)))
                require(path in assets, f"Missing target {name} -> {target}")
            elif name.endswith(".html"):
                require(url.fragment in page.ids, f"Missing anchor {name} -> {target}")
            count += 1
    return count


# Run only the explicit, repository-owned example notebook in a fresh interpreter.
NOTEBOOK_CHECK = r'''
import io
import json
from contextlib import redirect_stdout
from pathlib import Path

book = json.loads(Path("examples/FeederScope.ipynb").read_bytes())
cells = [c for c in book["cells"] if c["cell_type"] == "code"]
if book["nbformat"] != 4 or len(cells) != 6:
    raise ValueError("Expected six runnable notebook cells")
scope = {}
for index, cell in enumerate(cells, 1):
    stream = io.StringIO()
    with redirect_stdout(stream):
        exec(compile("".join(cell["source"]), cell["id"], "exec"), scope)
    saved = "".join("".join(o["text"]) for o in cell["outputs"])
    if saved != stream.getvalue() or cell["execution_count"] != index:
        raise ValueError("Stale notebook output in " + cell["id"])
print(f"Verified {len(cells)} notebook cells.")
'''


def check_branches(data, expected, case):
    records = list(csv.DictReader(io.StringIO(data.decode("utf-8-sig"))))
    branches = [(row, n) for row in expected["rows"] for n in row["nodes"]]
    require(len(records) == len(branches), f"{case}: branch row count")
    for record, (row, node) in zip(records, branches):
        tag = f"{case} at {row['start']} min on {node['id']}"
        require(record["id"] == node["id"], f"{tag}: node mismatch")
        flagged = any(node[k] for k in ("low", "high", "overloaded"))
        require(record["status"] == ("FLAGGED" if flagged else "IN_RANGE"), f"{tag}: status")
        for key in ("low", "high", "overloaded"):
            require(record[key] == str(node[key]).lower(), f"{tag}: {key}")
        values = dict(startMinute=row["start"], endMinute=row["end"], sourceKW=row["sourceKW"],
                      sourceKvar=row["sourceKvar"], totalLossKW=row["lossKW"])
        for field in ("voltageV", "angleDeg", "currentA", "loadingPct", "sendKW", "sendKvar",
                      "receiveKW", "receiveKvar", "lossKW"):
            values[field] = node[field]
        for key, target in values.items():
            require(isclose(float(record[key]), target, rel_tol=0, abs_tol=1e-7), f"{tag}: {key}")
    return len(records)


def check_handout(guide, case, expected):
    """Verify the displayed figures against the independent, unrounded Python output."""
    link = f"](../examples/{case}.json)"
    rows = [line for line in guide.splitlines() if line.startswith("|") and link in line]
    require(len(rows) == 1, f"Missing handout table row for {case}")
    fields = rows[0].strip("|").split("|")[1:]
    totals = expected["totals"]
    values = [len(expected["rows"]), totals["minV"], totals["flaggedMinutes"], totals["lossKWh"]]
    require(len(fields) == len(values) and all(
        isclose(float(text), value, rel_tol=0, abs_tol=0.00005)
        for text, value in zip(fields, values)), f"Stale handout results for {case}")


def verify_extracted(root):
    guide = (root / "docs/study-pack.md").read_text(encoding="utf-8")
    intervals = branches = 0
    for case in CASES:
        name = f"examples/{case}.json"
        data = run(root, "node", "scripts/flow.mjs", name, "--format", "csv")
        require(data == (root / f"examples/{case}-branches.csv").read_bytes(),
                f"CSV changed after extraction for {case}")
        expected = json.loads(run(root, *PYTHON, "examples/check_flow.py", name, "--json"))
        check_handout(guide, case, expected)
        intervals += len(expected["rows"])
        branches += check_branches(data, expected, case)
    require((intervals, branches) == (98, 170), "Unexpected classroom case dimensions")
    print(f"Cross-checked the handout, {intervals} intervals and {branches} branch rows.")
    print(run(root, *PYTHON, "-c", NOTEBOOK_CHECK).decode().strip())
    run(root, *PYTHON, "verification/test_newton.py", "-v")
    run(root, *PYTHON, "verification/test_trials.py", "-v")
    run(root, "node", "--test", "tests/*.test.ts")
    print("Passed extracted Python and Node.js tests.")


def write_zip(path, assets):
    with ZipFile(path, "w") as archive:
        for name, data in sorted(assets.items()):
            entry = ZipInfo(PREFIX + name, (1980, 1, 1, 0, 0, 0))
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, data, ZIP_DEFLATED, compresslevel=9)


def build(release):
    assets = collect(release)
    links = check_links(assets)
    with TemporaryDirectory(prefix=".study-", dir=release) as stage:
        folder = Path(stage)
        bundle = folder / ARCHIVE
        write_zip(bundle, assets)
        with ZipFile(bundle) as archive:
            require(archive.namelist() == [PREFIX + name for name in sorted(assets)],
                    "Unexpected ZIP members")
            require(archive.testzip() is None, "ZIP CRC failure")
            archive.extractall(folder)
        extracted = folder / PREFIX
        for name, data in assets.items():
            require((extracted / name).read_bytes() == data, f"ZIP changed {name}")
        verify_extracted(extracted)

        # Stage on the same volume. Preserve the previous ZIP if the sums cannot be updated.
        checksums = folder / SUMS
        checksums.write_bytes(sums({APP: assets[APP], ARCHIVE: bundle.read_bytes()}))
        require((release / APP).read_bytes() == assets[APP], "HTML changed while packaging. Retry.")
        target = release / ARCHIVE
        previous = target.read_bytes() if target.exists() else None
        bundle.replace(target)
        try:
            checksums.replace(release / SUMS)
        except OSError:
            if previous is None:
                target.replace(bundle)
            else:
                bundle.write_bytes(previous)
                bundle.replace(target)
            raise
    print(f"Verified {len(assets)} files, {links} local references. Wrote {ARCHIVE} and {SUMS}.")


if __name__ == "__main__":
    build(ROOT / "release")
