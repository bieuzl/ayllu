"""Summarize the legacy PRUNE log and the logs scoped to Ayllu agents."""

from collections import defaultdict
import json
import os
from pathlib import Path
import re
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent / "plugins" / "prune-engine"))
from engine.stats import _summarize_bucket, load_stats

fields = ("runs", "compacted_runs", "raw_bytes", "out_bytes")
paths = [Path(os.environ["PRUNE_STATS_PATH"])]
agents = Path(sys.argv[1])
if not agents.is_symlink() and agents.is_dir():
    paths.extend(file for file in agents.iterdir() if re.fullmatch(r"[0-9a-f]{64}\.jsonl", file.name)
                 and file.is_file() and not file.is_symlink())

totals = [0, 0, 0, 0]
tools = defaultdict(lambda: [0, 0, 0, 0])


def add(bucket, parsed):
    for index, field in enumerate(fields):
        bucket[index] += parsed[field]


for file in paths:
    stats = load_stats({"PRUNE_STATS_PATH": str(file)})
    add(totals, stats)
    for tool, data in stats["tools"].items():
        add(tools[tool], data)

print(json.dumps({**_summarize_bucket(*totals),
                  "tools": {tool: _summarize_bucket(*counts) for tool, counts in tools.items()}}))
