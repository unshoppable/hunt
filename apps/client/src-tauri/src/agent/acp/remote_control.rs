//! `/remote-control`, which `claude-agent-acp` answers itself, without a turn: it connects the session to claude.ai and
//! the Claude mobile app. The adapter refuses the prompt while Claude works, also in a turn Claude Code runs on its own
//! and Hunt may not know of yet, so Hunt sends it again until the adapter takes it (see `run_turn`).

use std::time::Duration;

use agent_client_protocol::{Error, ErrorCode};

/// How long Hunt waits before it sends a `/remote-control` the adapter refused again.
pub const RETRY_INTERVAL: Duration = Duration::from_secs(2);

/// Whether `error` is the adapter refusing `/remote-control` for now: Claude works, or another `/remote-control` is
/// still being answered. Both refusals are invalid requests that name Remote Control and ask to try again.
pub fn is_refused_for_now(error: &Error) -> bool {
    error.code == ErrorCode::InvalidRequest && error.message.contains("Remote Control") && error.message.contains("Try again")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_refusals_of_a_working_agent_are_for_now() {
        let refusal = |message: &str| Error::new(i32::from(ErrorCode::InvalidRequest), message);
        assert!(is_refused_for_now(&refusal("Remote Control can't be changed while Claude is working. Try again when the turn ends.")));
        assert!(is_refused_for_now(&refusal("Remote Control is already being changed. Try again in a moment.")));
    }

    #[test]
    fn other_errors_are_final() {
        assert!(!is_refused_for_now(&Error::new(i32::from(ErrorCode::InvalidRequest), "Could not start Remote Control")));
        assert!(!is_refused_for_now(&Error::internal_error()));
    }
}
