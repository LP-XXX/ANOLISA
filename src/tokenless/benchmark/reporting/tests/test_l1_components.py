# Copyright 2026 Alibaba Cloud
# Licensed under the Apache License, Version 2.0.

import json
from pathlib import Path

from reportgen.__main__ import main
from reportgen.loaders import l1
from reportgen.statistics import summary


def test_l1_reports_keep_unmeasured_component_rows(tmp_path: Path) -> None:
    source = tmp_path / "l1.json"
    rows = [
        {
            "sample_id": "headroom-no-entry",
            "input": "no applicable rule",
            "entry": None,
            "tokens_before": 12,
            "disposition": "no-entry",
        },
        {
            "case": {"id": "invalid-evidence", "input": "no independent evidence"},
            "mechanism": None,
            "tokens_before": 14,
            "disposition": "invalid-evidence",
        },
        {
            "case": {"id": "measured", "input": "an independently measured input"},
            "mechanism": "json_cleanup",
            "tokens_before": 20,
            "tokens_after": 10,
        },
    ]
    source.write_text(json.dumps({"rows": rows}), encoding="utf-8")
    output = tmp_path / "reports"

    assert main(["--l1", str(source), "--out", str(output)]) == 0
    for name in ("tokenless-report_zh.md", "comparison-report_zh.md"):
        report = (output / name).read_text(encoding="utf-8")
        assert "14→未知" in report
        assert "结构化文本格式整理" in report
    comparison = (output / "comparison-report_zh.md").read_text(encoding="utf-8")
    assert "12→未知" in comparison
    assert comparison.count("原测量未提供已知处理标记") == 2
    metrics = summary(l1(source))
    assert metrics["measured"] == 1
    assert metrics["weighted"] == 0.5
