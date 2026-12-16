//! Physical snapshot boundaries and executed-call replay ordinals.

use crate::atif::AtifStep;

pub(super) fn is_request_context_snapshot(step: &AtifStep) -> bool {
    step.extra
        .as_ref()
        .and_then(|extra| extra.get(agentsight_atif::EXTRA_REQUEST_CONTEXT_SNAPSHOT))
        .and_then(serde_json::Value::as_bool)
        == Some(true)
}

pub(super) fn replay_end_ordinals(steps: &[AtifStep], call_count: usize) -> Vec<usize> {
    let mut ends = vec![call_count; steps.len()];
    let mut calls_before_or_at = call_count;
    let mut next_end = call_count;
    for (step, end) in steps.iter().zip(&mut ends).rev() {
        *end = next_end;
        calls_before_or_at = calls_before_or_at.saturating_sub(usize::from(step.is_agent()));
        // A snapshot replaces earlier history before its own content and call.
        // Copied rows still impose the boundary but do not execute a call.
        if is_request_context_snapshot(step) {
            next_end = calls_before_or_at;
        }
    }
    ends
}
