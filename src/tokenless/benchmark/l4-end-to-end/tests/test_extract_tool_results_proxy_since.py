import json
import subprocess
import sys
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "assets" / "scripts" / "extract_tool_results.py"


def _make_proxy_entry(call_id: str, timestamp: object = ..., include_ts: bool = True) -> dict:
    message = {"role": "tool", "tool_call_id": call_id, "content": f"before-{call_id}"}
    row = {
        "request_messages": [message],
        "compressed_messages": [dict(message, content=call_id)],
    }
    if include_ts and timestamp is not ...:
        row["timestamp"] = timestamp
    return row


def _run_proxy(tmp_path: Path, entries: list[dict], since: str = "2026-12-04T00:00:00Z") -> dict:
    log_path = tmp_path / "proxy.jsonl"
    out_path = tmp_path / "results.json"
    log_path.write_text("\n".join(json.dumps(e) for e in entries) + "\n", encoding="utf-8")
    res = subprocess.run(
        [
            sys.executable,
            str(SCRIPT),
            "--arm",
            "c",
            "--since",
            since,
            "--proxy-log",
            str(log_path),
            "--min-chars",
            "0",
            "--output",
            str(out_path),
        ],
        capture_output=True,
        text=True,
        check=False,
    )
    assert res.returncode == 0, res.stderr
    return json.loads(out_path.read_text(encoding="utf-8"))


def test_proxy_since_excludes_missing_malformed_and_non_string_timestamps(tmp_path: Path) -> None:
    entries = [
        _make_proxy_entry("missing_key", include_ts=False),
        _make_proxy_entry("null_ts", None),
        _make_proxy_entry("numeric_ts", 1700000000),
        _make_proxy_entry("bool_ts", True),
        _make_proxy_entry("empty_ts", ""),
        _make_proxy_entry("malformed_ts", "not-a-time"),
        _make_proxy_entry("old_ts", "2026-12-03T23:59:59Z"),
        _make_proxy_entry("boundary_offset", "2026-12-04T08:00:00+08:00"),
        _make_proxy_entry("later_naive_utc", "2026-12-04T00:00:01"),
        _make_proxy_entry("later_z", "2026-12-04T00:00:02Z"),
    ]
    data = _run_proxy(tmp_path, entries)
    assert data["changed_results"] == 3
    assert [row["call_id"] for row in data["rows"]] == [
        "boundary_offset",
        "later_naive_utc",
        "later_z",
    ]


def test_proxy_tool_names_require_agreement(tmp_path: Path) -> None:
    cases = [
        (["read"], "read"),
        (["read", "read"], "read"),
        (["read", "list"], None),
        (["list", "read"], None),
        (["read", "list", "read"], None),
        ([None], None),
        ([None, "read"], None),
        (["read", None], None),
        ([], None),
    ]
    for names, expected in cases:
        entry = _make_proxy_entry("id", "2026-12-04T00:00:00Z")
        calls = [
            {"id": "id", "function": {"name": name} if name else {}} for name in names
        ]
        entry["request_messages"].insert(0, {"role": "assistant", "tool_calls": calls})
        data = _run_proxy(tmp_path, [entry])
        assert data["changed_results"] == 1
        assert data["unpaired_tool_results"] == 0
        (row,) = data["rows"]
        assert (row["original"], row["compressed"]) == ("before-id", "id")
        assert row["tool_name"] == expected, names
