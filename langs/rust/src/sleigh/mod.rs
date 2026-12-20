//! SLEIGH: compile a processor spec, decode bytes, lift to p-code, encode back.
//!
//! The Sem layer's whole claim rests on this. It now decodes for real: the
//! precompiled x86-64 `.sla` from `sleigh-config` is instantiated through
//! `libsla`, and `89 d8` decodes to a `Copy` (mov eax, ebx).
//!
//! The module is behind the `sleigh` feature so a build without the crate still
//! produces a vessel — with a refusal row, which is the delivered state in that
//! case.

pub mod decode;
pub mod encode;
pub mod lift;
pub mod pcode;

use crate::gate::GateRow;

/// The refusal a caller gets when the decoder is unavailable.
pub const NO_DECODER: &str = "no SLEIGH decoder present";

/// The Sem layer's gate row: measured when decode works, refused when it does
/// not. Never a zero standing in for a measurement.
pub fn sem_row(decoded: Option<u64>) -> GateRow {
    match decoded {
        Some(n) => GateRow::measured("sem.decode", n as f64),
        None => GateRow::refused("sem.decode", NO_DECODER),
    }
}

/// Whether the compiled decoder path is available in this build.
pub fn available() -> bool {
    decode::probe()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::gate::adm;

    #[test]
    fn sem_row_is_measured_when_decoded() {
        let r = sem_row(Some(3));
        assert!(adm(&r));
        assert_eq!(r.value, Some(3.0));
    }

    #[test]
    fn sem_row_is_a_refusal_when_not_decoded() {
        let r = sem_row(None);
        assert!(adm(&r));
        assert_eq!(r.value, None);
        assert_eq!(r.reason.as_deref(), Some(NO_DECODER));
    }
}
