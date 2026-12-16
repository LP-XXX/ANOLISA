//! Claude-style rollout groups retain the dispatch time of each tool call.

use agentsight_opt::{AtifTrajectory, perf};
use agentsight_trajectory_collector::atif::convert_qoder_events;
use serde_json::{Value, json};

fn event(role: &str, second: u32, block: Value) -> Value {
    json!({
        "type": role,
        "timestamp": format!("2026-11-13T00:00:{second:02}Z"),
        "message": {"role": role, "content": [block]}
    })
}

fn call(second: u32, id: &str) -> Value {
    event(
        "assistant",
        second,
        json!({"type":"tool_use","id":id,"name":"read_file","input":{}}),
    )
}

fn result(second: u32, id: &str) -> Value {
    event(
        "user",
        second,
        json!({"type":"tool_result","tool_use_id":id,"content":"ok"}),
    )
}

fn stats(events: &[Value]) -> agentsight_opt::types::PerfStats {
    let doc = convert_qoder_events(events, "claude-code").unwrap();
    let parsed = AtifTrajectory::from_json(&serde_json::to_string(&doc).unwrap()).unwrap();
    perf::compute_stats(&parsed).unwrap()
}

#[test]
fn grouped_calls_use_their_own_dispatch_time() {
    let stats = stats(&[
        event("assistant", 0, json!({"type":"thinking","thinking":"plan"})),
        call(10, "first"),
        call(11, "second"),
        result(13, "first"),
        result(15, "second"),
    ]);
    assert_eq!(stats.tool_calls.len(), 2);
    assert_eq!(stats.tool_calls[0].start, 10.0);
    assert_eq!(stats.tool_calls[0].dur, 3.0);
    assert_eq!(stats.tool_calls[1].start, 11.0);
    assert_eq!(stats.tool_calls[1].dur, 4.0);
    assert_eq!(stats.tool_secs, 5.0);
    assert_eq!(stats.wall_secs, 15.0);
}

#[test]
fn missing_or_out_of_order_times_keep_step_fallback() {
    for timestamp in [Value::Null, json!("invalid"), json!("2026-11-13T00:00:01Z")] {
        let mut tool = call(10, "one");
        tool["timestamp"] = timestamp;
        let stats = stats(&[
            event("assistant", 5, json!({"type":"text","text":"plan"})),
            tool,
            result(13, "one"),
        ]);
        assert_eq!(stats.tool_calls[0].start, 0.0);
        assert_eq!(stats.tool_calls[0].dur, 8.0);
    }
}
