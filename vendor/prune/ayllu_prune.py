"""Ayllu profiles shared by CLI, opt-in hooks and the local tool-output proxy."""

import os
from pathlib import Path
import re
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent / "plugins" / "prune-engine"))
import cli
import prune
from engine import proxy
from engine.formats import POTENTIAL_DIAGNOSTIC
from engine.reduce import compact_auto

# Only fold adjacent log records. Leave raw source, diffs, structured output,
# diagnostics and test summaries to the upstream reducers.
LOG = re.compile(rb"^(?:# )?(DEBUG|TRACE|INFO) [^\r\n]+\r?\n$")
KEEP = re.compile(rb"\b(?:skip\w*|todo|cancel\w*|invalid|timeout|denied|missing|erro\w*|falh\w*|aviso\w*|alert\w*|resumo)\b", re.I)


def profile():
    marker = os.getenv("AYLLU_PRUNE_ACTIVE_FILE")
    if marker:
        try:
            with open(marker, "rb") as stream:
                return stream.read(16).decode("ascii", "ignore")
        except OSError:
            return "off"
    return os.getenv("AYLLU_PRUNE_NIVEL", "economico")


def reduce_output(data, *, command=None):
    mode = profile()
    if mode == "off":
        return data
    reduced = compact_auto(data, command=command)
    if mode not in ("forte", "maximo") or b"\0" in reduced or reduced.startswith(b"diff --git "):
        return reduced
    minimum, edge = (5, 1) if mode == "forte" else (2, 0)
    result = []
    group = []

    def flush():
        if len(group) >= minimum:
            notice = b"[prune] %d %s lines omitted\n" % (len(group) - 2 * edge, level)
            shorter = [group[0], notice, group[-1]] if edge else [notice]
            if sum(map(len, shorter)) < sum(map(len, group)):
                group[:] = shorter
        result.extend(group)
        group.clear()

    level = None
    for line in reduced.splitlines(keepends=True):
        match = LOG.fullmatch(line)
        current = match[1] if match and not POTENTIAL_DIAGNOSTIC.search(line) and not KEEP.search(line) else None
        if current != level:
            flush()
            level = current
        (group if current else result).append(line)
    flush()
    return b"".join(result)


prune.compact_auto = proxy.compact_auto = reduce_output

if __name__ == "__main__":
    raise SystemExit(prune.main() if sys.argv[1:2] == ["--format"] else cli.main())
